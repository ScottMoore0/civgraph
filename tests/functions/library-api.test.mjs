// The Irish University Libraries Search's endpoints (28 Nov 2026, not bound anywhere yet): search, record, figures,
// export and the /libraries pages, over a fixture in the build's schema (library-fixture.mjs), through the real
// handlers. What matters most is held here: one result per work with its "Held by" list, each holder linked to its
// own library's record; the library filter takes any of the ticked libraries and shows that library's record; the
// per-library counts leave the library filter out; a record page is one library's record, never another's fields;
// and with no LIBRARY_DB binding /libraries answers 404 (so landing the code publishes nothing), never indexed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, context } from '../records/d1-shim.mjs';
import * as search from '@civgraph/api/handlers/libraries/search.js';
import * as record from '@civgraph/api/handlers/libraries/record.js';
import * as exportCsv from '@civgraph/api/handlers/libraries/export.js';
import { serveLibraries, serveLibraryShell } from '@civgraph/api/handlers/libraries/page.js';
import { catalogue, LIBRARIES, mmsOf } from './library-fixture.mjs';

const env = () => ({ LIBRARY_DB: d1(catalogue(), { readOnly: false }) });
const get = async (/** @type {(c: any) => Promise<Response>} */ handler, /** @type {string} */ url, e = env()) => handler(context(url, e));
const [QUB, GALWAY, UL] = /** @type {typeof LIBRARIES} */ (LIBRARIES);

test('search: one result per work, each with its Held by list and every holder linked to its own record', async () => {
  const res = await get(search.onRequestGet, '/_api/libraries/search?limit=60');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.total, 30, 'works, not records');
  assert.equal(body.results.length, 30);
  const five = body.results.find((/** @type {{ workKey: string }} */ r) => r.workKey === 'work:5');
  assert.deepEqual(five.heldBy.map((/** @type {{ library: string }} */ h) => h.library), ['qub', 'galway', 'ul'], 'in Held by order');
  assert.equal(five.library, 'qub', 'the first holder is shown');
  assert.equal(five.title, 'Belfast elections 5 : QUB edition', "QUB's own title");
  for (const h of five.heldBy) {
    assert.equal(h.holdingUrl, `https://example.org/${h.library}/${h.mmsId}`);
    assert.equal(h.url, `/libraries/${h.library}/${h.mmsId}`);
  }
  assert.deepEqual(body.libraryCounts, [{ library: 'qub', n: 22, capped: false }, { library: 'galway', n: 14, capped: false }, { library: 'ul', n: 14, capped: false }]);
});

test('search: the library filter takes any ticked library, shows its record, and leaves the per-library counts alone', async () => {
  const ul = await (await get(search.onRequestGet, '/_api/libraries/search?lib=ul&limit=60')).json();
  assert.deepEqual(ul.libraries, ['ul']);
  assert.equal(ul.total, 14);
  for (const r of ul.results) {
    assert.equal(r.library, 'ul', "UL's record is shown");
    assert.match(r.title, /: UL edition$/);
    assert.ok(r.heldBy.some((/** @type {{ library: string }} */ h) => h.library === 'ul'));
  }
  assert.equal(ul.libraryCounts.find((/** @type {{ library: string }} */ c) => c.library === 'qub').n, 22, 'the count for QUB ignores the UL filter');
  const either = await (await get(search.onRequestGet, '/_api/libraries/search?lib=galway,ul')).json();
  assert.equal(either.total, 22, 'Galway or UL: 8 + 8 + 6');
  const bogus = await (await get(search.onRequestGet, '/_api/libraries/search?lib=XX1,../')).json();
  assert.deepEqual(bogus.libraries, [], 'ids that are not library ids are dropped');
  assert.equal(bogus.total, 30);
});

test('search: words, topics, formats, years and the order are QUB\'s (shared code)', async () => {
  const words = await (await get(search.onRequestGet, '/_api/libraries/search?q=townlands')).json();
  assert.equal(words.total, 6);
  const galwayNote = await (await get(search.onRequestGet, '/_api/libraries/search?q=notes:"Galway note"')).json();
  assert.equal(galwayNote.total, 14, 'any holder\'s words find the work');
  const tag = await (await get(search.onRequestGet, '/_api/libraries/search?tag=B,G')).json();
  assert.equal(tag.total, 6);
  assert.ok(tag.results.every((/** @type {{ tags: string[] }} */ r) => r.tags.includes('B') && r.tags.includes('G')));
  const maps = await (await get(search.onRequestGet, '/_api/libraries/search?format=map')).json();
  assert.equal(maps.total, 6);
  const years = await (await get(search.onRequestGet, '/_api/libraries/search?from=1851&to=1855&sort=year&dir=desc')).json();
  assert.deepEqual(years.results.map((/** @type {{ year: number }} */ r) => r.year), [1855, 1854, 1853, 1852, 1851]);
  const page2 = await (await get(search.onRequestGet, '/_api/libraries/search?sort=year&limit=10&offset=10')).json();
  assert.equal(page2.total, null, 'counted on the first page only');
  assert.deepEqual(page2.libraryCounts, []);
  assert.equal(page2.results.length, 11, 'one more than the limit while more follow');
  assert.equal(page2.results[0].year, 1861);
});

test('record: one library\'s record, its credit and link, and every holder of the work', async () => {
  const id = mmsOf(5, GALWAY);
  const res = await get(record.onRequestGet, `/_api/libraries/record?lib=galway&id=${id}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.item.mmsId, id);
  assert.equal(body.item.title, 'Belfast elections 5 : Galway edition');
  assert.deepEqual(body.item.notes, ['A Galway note'], "Galway's own fields");
  assert.equal(body.library.short, 'Galway');
  assert.equal(body.credit, 'Galway credit line.');
  assert.equal(body.holdingUrl, `https://example.org/galway/${id}`);
  assert.deepEqual(body.heldBy.map((/** @type {{ library: string }} */ h) => h.library), ['qub', 'galway', 'ul']);
  assert.equal(body.heldBy[0].holdingUrl, `https://example.org/qub/${mmsOf(5, QUB)}`);
  assert.equal(body.heldBy[2].url, `/libraries/ul/${mmsOf(5, UL)}`);
  assert.equal((await get(record.onRequestGet, `/_api/libraries/record?lib=galway&id=${mmsOf(2, GALWAY)}`)).status, 404, 'Galway does not hold work 2');
  assert.equal((await get(record.onRequestGet, '/_api/libraries/record?lib=galway&id=abc')).status, 400);
  assert.equal((await get(record.onRequestGet, `/_api/libraries/record?id=${id}`)).status, 400, 'a record needs its library');
});

test('record with no id: the figures, the libraries with their credits, the topics', async () => {
  const body = await (await get(record.onRequestGet, '/_api/libraries/record')).json();
  assert.equal(body.records, 50);
  assert.equal(body.works, 30);
  assert.equal(body.multiHeld, 14);
  assert.deepEqual(body.libraries.map((/** @type {{ id: string, works: number, records: number }} */ l) => [l.id, l.works, l.records]), [['qub', 22, 22], ['galway', 14, 14], ['ul', 14, 14]]);
  assert.equal(body.libraries[0].credit, 'QUB credit line.');
  assert.equal(body.tags.length, 8);
  assert.equal(body.tags.find((/** @type {{ tag: string }} */ t) => t.tag === 'C').count, 6);
});

test('export: one row per library record of each matching work, its links, then the credits', async () => {
  const res = await get(exportCsv.onRequestGet, '/_api/libraries/export?q=belfast');
  assert.equal(res.status, 200);
  assert.match(String(res.headers.get('content-disposition')), /irish-university-libraries-\d{4}-\d{2}-\d{2}\.csv/);
  const lines = (await res.text()).replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines[0], exportCsv.HEADER.join(','));
  const rows = lines.slice(1).filter((l) => l.startsWith('work:'));
  assert.equal(rows.length, 18, 'six works, each held by all three');
  assert.ok(rows[0]?.includes('https://example.org/qub/'));
  assert.ok(rows[0]?.endsWith(`/libraries/qub/${mmsOf(5, QUB)}`));
  assert.ok(lines.includes('QUB credit line.') && lines.includes('UL credit line.'));
});

test('the pages: 404 with no binding; the shell, a record\'s head, never indexed', async () => {
  const shell = '<html><head><title>Irish University Libraries Search</title><meta name="description" content="x"></head><body></body></html>';
  const assets = { fetch: async () => new Response(shell, { status: 200 }) };
  const withDb = { ...env(), ASSETS: assets };
  assert.equal((await serveLibraries(context('/libraries', { ASSETS: assets }))).status, 404, 'unbound: nothing is published');
  const shellAt = (/** @type {object} */ e) => serveLibraryShell({ ...context('/apps/library-search/', e), next: async () => new Response('the static page') });
  assert.equal((await shellAt({})).status, 404, 'unbound: nor at the shell\'s own address');
  assert.equal(await (await shellAt(env())).text(), 'the static page', 'bound: the static page');
  for (const [handler, url] of /** @type {const} */ ([[search.onRequestGet, 'search?q=x'], [record.onRequestGet, 'record'], [exportCsv.onRequestGet, 'export?q=x']])) {
    assert.equal((await get(handler, `/_api/libraries/${url}`, /** @type {any} */ ({}))).status, 404, `unbound: ${url}`);
  }
  const home = await serveLibraries(context('/libraries', withDb));
  assert.equal(home.status, 200);
  assert.match(String(home.headers.get('x-robots-tag')), /noindex/);
  assert.equal((await serveLibraries(context('/libraries/sources', withDb))).status, 200);
  const rec = await serveLibraries(context(`/libraries/ul/${mmsOf(3, UL)}`, withDb));
  assert.equal(rec.status, 200);
  const html = await rec.text();
  assert.match(html, /<title>Census of Ireland 3 : UL edition – Glucksman Library, University of Limerick catalogue record – Civgraph<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/civgraph\.net\/libraries\/ul\/99/);
  assert.equal((await serveLibraries(context(`/libraries/galway/${mmsOf(3, GALWAY)}`, withDb))).status, 404);
  assert.equal((await serveLibraries(context('/libraries/a/b/c', withDb))).status, 404);
});
