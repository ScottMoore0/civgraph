// /proni/<reference> is rendered on the server (QA 2026-11-11, M7): the record's body in the
// shell's #viewRecord, written by the app's own record-view.js, and a real 404 for a reference
// the catalogue does not hold. Since w53-proni-speed (13 Dec 2026) the page is one D1 query (it was
// eleven), its head written from that same record, and kept at the edge under the catalogue's
// version; the page itself is unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { d1, installCaches, context } from '../records/d1-shim.mjs';
import { fillRecordView, hashText, pageCacheKey, refFromPath, serveRecordPage } from '@civgraph/api/handlers/proni/page.js';
import { proniRecordHead, renderProniShell } from '@civgraph/api/handlers/proni/shell.js';
import { PRONI } from '@civgraph/api/queries/proni.js';
import { siteNumber } from '@civgraph/core/format.js';
import { PRONI_DATASET } from '@civgraph/api/handlers/proni/_read.js';
import { loadNode } from '@civgraph/api/handlers/proni/node.js';
import { fromD1 } from '@civgraph/storage/d1.js';
import { recordHtml } from '@civgraph/ui/templates/proni/record-view.js';
import { onRequestGet as proniPath } from '../../functions/proni/[[path]].js';
import { catalogue } from './proni-fixture.mjs';

const SHELL = readFileSync(path.join(REPO_ROOT, 'site/apps/proni-search/index.html'), 'utf8');
const serveShell = async () => new Response(SHELL, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=3600' } });
// The page's parts with the head left as the shell's, so these tests see the body alone.
const shell = { serveShell, shellHtml: async () => ({ ok: true, html: SHELL }), withHead: (/** @type {string} */ html) => html };
/** A D1 binding that counts the statements it is asked to run. */
function counting(binding) {
  const seen = { statements: 0 };
  const wrapped = { ...binding, prepare: (sql) => { seen.statements += 1; return binding.prepare(sql); }, batch: (s) => binding.batch(s) };
  return { seen, binding: { ...wrapped, withSession: () => wrapped } };
}

test('a reference is read from the address as the app reads it', () => {
  assert.equal(refFromPath('/proni/LA/7/1/CA/1/3'), 'LA/7/1/CA/1/3');
  assert.equal(refFromPath('/proni/D%20100/2/'), 'D 100/2');
  assert.equal(refFromPath('/proni'), null);
  assert.equal(refFromPath('/proni/'), null);
  assert.equal(refFromPath('/proni/%E0%A4%A'), null);
});

test('the shell still has the markup the body goes into', () => {
  const out = fillRecordView(SHELL, '<p>body</p>', 'D1/"2"');
  assert.ok(out.includes('<div id="viewRecord" data-ssr-ref="D1/&quot;2&quot;"><p>body</p></div>'));
  assert.ok(out.includes('<div id="viewSearch" hidden>'));
  assert.equal(fillRecordView('<html></html>', '<p>x</p>', 'D1'), '<html></html>');
  // a body with $& or $1 in it goes in as written
  assert.ok(fillRecordView(SHELL, 'cost $& and $1', 'D1').includes('cost $& and $1'));
});

test('a record page carries the record, its levels, siblings and children, without JavaScript', async () => {
  installCaches();
  const db = catalogue();
  const env = { PRONI_DB: d1(db) };
  const res = await serveRecordPage(context('/proni/D100/9A', env), shell);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'text/html; charset=utf-8');
  const html = await res.text();
  const view = html.slice(html.indexOf('<div id="viewRecord"'), html.indexOf('<div id="viewEcat"'));
  const row = db.prepare('SELECT title, level FROM proni WHERE ref = ?').get('D100/9A');
  assert.ok(view.includes('data-ssr-ref="D100/9A"'));
  assert.ok(view.includes(`<h2 class="ps-rec__title">${row.title}</h2>`), 'title');
  assert.ok(view.includes(`<th scope="row">Level</th><td>${row.level}</td>`), 'level');
  assert.ok(view.includes('href="/proni/D100" data-go="/proni/D100"'), 'breadcrumb');
  assert.ok(view.includes('href="/proni/D100/8"'), 'previous sibling');
  assert.ok(view.includes('[9 – 29]'), 'position');
  // it is the markup the app draws for the same record
  const node = await loadNode(fromD1(env.PRONI_DB), 'D100/9A');
  assert.ok(view.includes(recordHtml(/** @type {any} */ (node))));
  // the head is the shell's
  assert.equal(html.slice(0, html.indexOf('</head>')), SHELL.slice(0, SHELL.indexOf('</head>')));
});

test('a fond lists its first 200 children and counts the rest', async () => {
  installCaches();
  const db = catalogue();
  const add = db.prepare("INSERT INTO proni VALUES (?, ?, '', ?, 'Item', 'B103', 'B103', 0, 'B103', '', 'Open', '', NULL, NULL)");
  for (let i = 30; i < 1235; i += 1) add.run(`B103/${i}`, `Item ${i}`, `B103~${i}`);
  const html = await (await serveRecordPage(context('/proni/B103', { PRONI_DB: d1(db) }), shell)).text();
  assert.ok(html.includes('Records within B103 <span class="ps-rec__count">(1,234)</span>'));
  assert.ok(html.includes('…and 1,034 more.'));
  assert.equal((html.match(/<li><a href="\/proni\/B103\//g) || []).length, 200);
});

test('a reference not in the catalogue is a 404 with the app\'s not-found body', async () => {
  installCaches();
  const env = { PRONI_DB: d1(catalogue()) };
  const res = await serveRecordPage(context('/proni/ZZZ/999/NOTREAL', env), shell);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('Cache-Control'), 'public, max-age=60, s-maxage=86400');
  const html = await res.text();
  assert.ok(html.includes('No record found for reference <b>ZZZ/999/NOTREAL</b>.'));
  assert.ok(html.includes('<script type="module" src="/apps/proni-search/app.js'), 'the app still loads');
});

test('the search page, the eCatalogue guide and an outage get the shell as it is', async () => {
  installCaches();
  const env = { PRONI_DB: d1(catalogue()) };
  for (const url of ['/proni', '/proni/D100?ecat=D100']) {
    const res = await serveRecordPage(context(url, env), shell);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), SHELL);
  }
  const noShell = await serveRecordPage(context('/proni/D100', env), { ...shell, shellHtml: async () => ({ ok: false, html: 'oops' }) });
  assert.deepEqual([noShell.status, await noShell.text() === SHELL], [200, true], 'a shell that failed to load: serveShell answers');
  const broken = { prepare() { throw new Error('D1_ERROR'); }, batch() { throw new Error('D1_ERROR'); } };
  const down = await serveRecordPage(context('/proni/D100', { PRONI_DB: broken }), shell);
  assert.deepEqual([down.status, await down.text() === SHELL], [200, true]);
  const unbound = await serveRecordPage(context('/proni/D100', {}), shell);
  assert.deepEqual([unbound.status, await unbound.text() === SHELL], [200, true]);
});

test('functions/proni/[[path]].js serves the rendered page', async () => {
  installCaches();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(SHELL, { status: 200 });
  try {
    const env = { PRONI_DB: d1(catalogue()), ASSETS: { fetch: async () => new Response(SHELL, { status: 200 }) } };
    const ok = await proniPath(context('/proni/D100', env));
    assert.equal(ok.status, 200);
    assert.ok((await ok.text()).includes('data-ssr-ref="D100"'));
    const missing = await proniPath(context('/proni/NOPE', env));
    assert.equal(missing.status, 404);
  } finally { globalThis.fetch = realFetch; }
});

test('a record page is the page it was before: the same head, the same body, in one D1 query', async () => {
  installCaches();
  const db = catalogue();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(SHELL, { status: 200 });
  try {
    for (const ref of ['D100', 'D100/9A', 'L102/26', 'B103/1', 'T101/18A']) {
      installCaches();
      const { seen, binding } = counting(d1(db));
      const env = { PRONI_DB: binding, ASSETS: { fetch: async () => new Response(SHELL, { status: 200 }) } };
      const res = await proniPath(context(`/proni/${ref}`, env));
      const html = await res.text();
      // before: serveShell wrote the head from its own PRONI.item lookup, page.js the body from loadNode
      const item = db.prepare(PRONI.item).get(ref);
      const node = await loadNode(fromD1(d1(db)), ref, { childLimit: 200 });
      const expected = fillRecordView(renderProniShell(SHELL, proniRecordHead(item)), recordHtml(/** @type {any} */ (node), { fmt: (n) => siteNumber(n) }), ref);
      assert.equal(res.status, 200, ref);
      assert.equal(html, expected, ref);
      assert.equal(seen.statements, 1, `${ref}: one query`);
    }
  } finally { globalThis.fetch = realFetch; }
});

test('a record page is kept at the edge: asked again it costs no query, is not counted, and answers 304 to its ETag', async () => {
  installCaches();
  const db = catalogue();
  const { seen, binding } = counting(d1(db));
  const env = { PRONI_DB: binding };
  const first = await serveRecordPage(context('/proni/D100/9A', env), shell);
  const body = await first.text();
  assert.deepEqual([first.status, first.headers.get('X-Cache'), first.headers.get('Cache-Control')], [200, 'd1', 'public, max-age=300, s-maxage=2592000']);
  assert.match(first.headers.get('Server-Timing'), /^shell;dur=\d+, edge;dur=\d+, d1;dur=\d+, total;dur=\d+$/);
  const etag = first.headers.get('ETag');
  assert.equal(etag, pageCacheKey(new URL('https://civgraph.net/proni/D100/9A'), SHELL).etag);
  assert.ok(etag.includes(PRONI_DATASET));
  await new Promise((r) => setTimeout(r, 0));
  const ctx = { ...context('/proni/D100/9A', env), data: {} };
  const again = await serveRecordPage(ctx, shell);
  assert.deepEqual([again.status, again.headers.get('X-Cache'), await again.text() === body, seen.statements], [200, 'edge', true, 1]);
  assert.equal(Object.values(ctx.data).length, 1, 'marked as an edge hit');
  const conditional = context('/proni/D100/9A', env);
  const cond = await serveRecordPage({ ...conditional, request: new Request(conditional.request.url, { headers: { 'If-None-Match': etag } }) }, shell);
  assert.deepEqual([cond.status, await cond.text(), cond.headers.get('ETag')], [304, '', etag]);
  // a missing reference is kept too, for a day; an outage is not kept at all
  await serveRecordPage(context('/proni/NOPE/1', env), shell);
  await new Promise((r) => setTimeout(r, 0));
  const missing = await serveRecordPage(context('/proni/NOPE/1', env), shell);
  assert.deepEqual([missing.status, missing.headers.get('X-Cache'), seen.statements], [404, 'edge', 2]);
  const broken = { prepare() { throw new Error('D1_ERROR'); }, batch() { throw new Error('D1_ERROR'); } };
  const store = installCaches();
  await serveRecordPage(context('/proni/D100', { PRONI_DB: broken }), shell);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(store.size, 0);
});

test('a new shell or a reloaded catalogue is a new cache key', () => {
  const url = new URL('https://civgraph.net/proni/D100?x=1');
  const a = pageCacheKey(url, SHELL);
  const b = pageCacheKey(url, `${SHELL} `);
  assert.notEqual(a.key, b.key);
  assert.ok(a.key.includes(PRONI_DATASET) && a.key.endsWith('/proni/D100?x=1'));
  assert.equal(hashText(''), '811c9dc5');
  assert.match(hashText(SHELL), /^[0-9a-f]{8}$/);
});
