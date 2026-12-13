// The PRONI speed passes (proni-app stream, 11 Nov 2026; w53-proni-speed, 13 Dec 2026) changed how
// search, count and node read PRONI_DB, not what they answer. Every comparison runs twice: on the
// catalogue as it is live (proni's own years stale, the searches reading ext) and after migration
// 0002 (proni's years filled from ext and indexed, the searches walking the year index). These tests hold that: over a generated catalogue full of score
// ties, every page of every query is compared with the one-pass SQL the endpoints ran before, and
// every count with the joined count; node's one batch answers as its four round trips did; and a
// replica that fails is retried on the primary.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, installCaches, context } from '../records/d1-shim.mjs';
import * as search from '@civgraph/api/handlers/proni/search.js';
import * as count from '@civgraph/api/handlers/proni/count.js';
import * as node from '@civgraph/api/handlers/proni/node.js';
import { buildFilters, buildMatch, prefixable, PREFIX_MIN } from '@civgraph/api/handlers/proni/_query.js';
import { PRONI_DATASET, resetYearsOnProni, withPrimaryRetry, yearsOnProni } from '@civgraph/api/handlers/proni/_read.js';
import { serverTiming, stamp, stopwatch } from '@civgraph/api/handlers/proni/_timing.js';
import { fromD1 } from '@civgraph/storage/d1.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { catalogue, migrate } from './proni-fixture.mjs';

// The endpoints' SQL before the speed pass, as the reference answer.
const COLS = (preview) => `p.ref, p.slug, p.title, p.level, p.dates, p.parent,
  p.parent_slug AS parentSlug, p.has_children AS hasChildren, p.fond,
  p.access, p.digital_record AS digitalRecord, ext.ext_start_year AS startYear, ext.ext_end_year AS endYear,
  substr(p.description,1,${preview + 1}) AS descPreview, length(p.description) AS descLen`;
const ORDER = { relevance: 'bm25(proni_fts)', ref: 'p.ref', title: 'p.title', date: 'ext.ext_start_year', level: 'p.level' };
const and = (where) => (where.length ? ' AND ' + where.join(' AND ') : '');

function referenceSearch(db, url) {
  const g = (k) => (url.searchParams.get(k) || '').trim();
  const q = g('q');
  const from = parseInt(g('from'), 10); const to = parseInt(g('to'), 10);
  const sort = g('sort') || 'relevance';
  const dir = g('dir').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(parseInt(g('limit'), 10) || 25, 60);
  const offset = Math.max(parseInt(g('offset'), 10) || 0, 0);
  const top = g('top') === '1';
  const match = buildMatch(q, {});
  const { where, binds } = buildFilters({ letter: g('letter'), from, to, top, level: g('level'), access: g('access') });
  if (!match && !where.length) return [];
  const out = [];
  if (!offset && q && !/\s/.test(q) && !q.includes(':') && sort === 'relevance') {
    out.push(...db.prepare(`SELECT ${COLS(160)} FROM proni p LEFT JOIN ext ON ext.ref = p.ref WHERE p.ref = ?1 LIMIT 1`).all(q.toUpperCase()));
  }
  let rows;
  if (match) {
    const order = top ? 'p.ref ASC' : (sort === 'relevance' ? 'bm25(proni_fts), p.ref' : `${ORDER[sort] || 'p.ref'} ${dir}, p.ref`);
    rows = db.prepare(`SELECT ${COLS(160)} FROM proni_fts f JOIN proni p ON p.rowid = f.rowid LEFT JOIN ext ON ext.ref = p.ref
      WHERE proni_fts MATCH ?${and(where)} ORDER BY ${order} LIMIT ? OFFSET ?`).all(match, ...binds, limit, offset);
  } else {
    const order = top ? 'p.ref ASC' : `${ORDER[sort] && sort !== 'relevance' ? ORDER[sort] : 'p.ref'} ${dir}, p.ref`;
    rows = db.prepare(`SELECT ${COLS(160)} FROM proni p LEFT JOIN ext ON ext.ref = p.ref WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...binds, limit, offset);
  }
  const seen = new Set(out.map((r) => r.ref));
  return [...out, ...rows.filter((r) => !seen.has(r.ref))].map((r) => r.ref);
}

function referenceCount(db, url) {
  const g = (k) => (url.searchParams.get(k) || '').trim();
  const from = parseInt(g('from'), 10); const to = parseInt(g('to'), 10);
  const match = buildMatch(g('q'), {});
  const { where, binds } = buildFilters({ letter: g('letter'), from, to, top: g('top') === '1', level: g('level'), access: g('access') });
  if (!match && !where.length) return 0;
  const jx = Number.isFinite(from) || Number.isFinite(to) ? ' LEFT JOIN ext ON ext.ref = p.ref' : '';
  const sql = match
    ? `SELECT COUNT(*) AS n FROM proni_fts f JOIN proni p ON p.rowid = f.rowid${jx} WHERE proni_fts MATCH ?${and(where)}`
    : `SELECT COUNT(*) AS n FROM proni p${jx} WHERE ${where.join(' AND ')}`;
  return db.prepare(sql).get(...(match ? [match, ...binds] : binds)).n;
}

const QUERIES = [
  'q=belfast', 'q=ba', 'q=church', 'q=title%20deeds', 'q=%22title%20deeds%22', 'q=belfast%20-church', 'q=D101', 'q=D101%2F9A',
  'q=lease&from=1750&to=1850', 'from=1800&to=1820', 'from=1900', 'letter=D&top=1', 'q=map&letter=T', 'q=church&sort=date&dir=asc',
  'q=church&sort=date', 'q=school&sort=title&dir=asc', 'q=letter&sort=level', 'q=derry&sort=ref&dir=desc', 'q=lease&level=Item',
  'q=minutes&access=Closed', 'q=belfast&sort=constructor', 'q=title%3Adeeds', 'q=description%3Along', 'level=Item&access=Open',
  // by date and in year ranges (the year walk, and where it must not walk)
  'q=church&sort=date&from=1750&to=1800', 'q=church&sort=date&dir=asc&to=1800', 'q=church&sort=date&dir=asc&from=1800',
  'q=belfast&sort=date&letter=D', 'q=belfast&sort=date&dir=asc&letter=T', 'q=belfast&sort=date&level=Item', 'q=lease&sort=date&from=1800',
  'q=church&from=1750', 'q=map&sort=title&from=1700&to=1800', 'q=deeds&sort=date&dir=asc', 'q=a&sort=date', 'q=letter&sort=date&top=1',
  'q=belfast&sort=date&to=1720', 'q=school&sort=level&to=1800', 'q=derry&sort=ref&from=1900',
];
const MODES = [{ migrated: false }, { migrated: true }];

test('every page of every search answers as the one-pass query did, before and after migration 0002', async () => {
  for (const mode of MODES) {
  installCaches();
  resetYearsOnProni();
  const db = catalogue(mode);
  const env = { PRONI_DB: d1(db) };
  for (const qs of QUERIES) {
    for (const offset of [0, 25, 50, 75, 100, 125, 400]) {
      for (const limit of [25, 10]) {
        globalThis.caches = { default: { async match() { return undefined; }, async put() {} } };
        const url = new URL(`https://civgraph.net/_api/proni/search?${qs}&offset=${offset}&limit=${limit}`);
        const res = await search.onRequestGet(context(url.pathname + url.search, env));
        const body = await res.json();
        if (qs.includes('constructor')) { assert.equal(res.status, 200, qs); continue; } // used to fail in SQL
        assert.equal(res.status, 200, `${qs} ${offset}`);
        assert.deepEqual(body.results.map((r) => r.ref), referenceSearch(db, url), `${JSON.stringify(mode)} ${qs} offset ${offset} limit ${limit}`);
      }
    }
  }
  }
});

test('every count answers as the joined count did, before and after migration 0002', async () => {
  for (const mode of MODES) {
    resetYearsOnProni();
    const db = catalogue(mode);
    const env = { PRONI_DB: d1(db) };
    for (const qs of QUERIES) {
      globalThis.caches = { default: { async match() { return undefined; }, async put() {} } };
      const url = new URL(`https://civgraph.net/_api/proni/count?${qs}`);
      const body = await (await count.onRequestGet(context(url.pathname + url.search, env))).json();
      assert.equal(body.count, referenceCount(db, url), `${JSON.stringify(mode)} ${qs}`);
    }
  }
});

test('migration 0002 fills proni\'s years from ext, writes nothing on a second run, and the live fixture is stale', () => {
  const stale = catalogue();
  const differ = 'SELECT COUNT(*) AS n FROM proni p LEFT JOIN ext ON ext.ref = p.ref WHERE p.start_year IS NOT ext.ext_start_year OR p.end_year IS NOT ext.ext_end_year';
  assert.ok(stale.prepare(differ).get().n > 0, 'the fixture models the stale live columns');
  const db = catalogue({ migrated: true });
  assert.equal(db.prepare(differ).get().n, 0);
  assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'proni_years_%' ORDER BY name").all().map((r) => r.name), ['proni_years_asc', 'proni_years_desc']);
  const before = db.prepare('SELECT total_changes() AS n').get().n;
  migrate(db);
  assert.equal(db.prepare('SELECT total_changes() AS n').get().n, before, 'idempotent: no row written again');
});

test('the lead statements answer the pages they can: FTS5 ranking for relevance, the year walk by date', async () => {
  resetYearsOnProni();
  const db = catalogue({ migrated: true });
  const binding = d1(db);
  let alls = 0;
  const store = fromD1(binding);
  const counted = { ...store, all: (sql, p) => { alls += 1; return store.all(sql, p); } };
  assert.equal(await yearsOnProni(counted), true);
  const plan = (qs) => {
    const u = new URLSearchParams(qs);
    const from = parseInt(u.get('from') || '', 10); const to = parseInt(u.get('to') || '', 10);
    return search.searchPlan({ match: buildMatch(u.get('q') || '', {}), filters: { letter: u.get('letter') || '', from, to, top: false, level: u.get('level') || '', access: '' },
      sort: u.get('sort') || 'relevance', dir: u.get('dir') === 'asc' ? 'ASC' : 'DESC', limit: 25, offset: 0, years: true });
  };
  assert.equal(plan('q=belfast').lead?.settles, 'top');
  assert.equal(plan('q=belfast&sort=date').lead?.settles, 'walk');
  assert.equal(plan('q=belfast&sort=date&dir=asc&to=1800').lead?.settles, 'walk');
  assert.equal(plan('q=belfast&sort=date&from=1800&to=1850').lead?.settles, 'walk');
  assert.equal(plan('q=belfast&sort=date&dir=asc&from=1800').lead, null, 'oldest first from a year: no walk');
  assert.equal(plan('q=belfast&sort=date&level=Item').lead, null, 'level is not in the index');
  assert.equal(plan('q=belfast&from=1800').lead, null, 'relevance in a range: the full query, on proni\'s years');
  const inner = plan('q=belfast&from=1800').full.sql.split('FROM (')[1].split(') h')[0];
  assert.ok(inner.includes('p.end_year >= ?') && !inner.includes('ext'), 'the matches are not joined to ext');
  for (const qs of ['q=belfast', 'q=deeds&sort=date', 'q=lease&sort=date&dir=asc', 'q=school&sort=date&from=1750&to=1800']) {
    alls = 0;
    await search.runSearch(counted, plan(qs), null);
    assert.equal(alls, 0, `${qs}: the lead settled page 1`);
  }
  // a page past the last match is settled by the walk only if it is full: otherwise the full query
  const deep = { ...plan('q=deeds&sort=date'), limit: 25 };
  deep.lead = { ...deep.lead, params: deep.lead.params.map((v, i, a) => (i >= a.length - 2 ? [25, 5000][i - a.length + 2] : v)) };
  alls = 0;
  await search.runSearch(counted, deep, null);
  assert.equal(alls, 1);
});

test('a ranked page whose last score ties past what FTS5 handed over is answered by the full query', () => {
  assert.equal(search.leadSettles('top', [], 25), true);
  assert.equal(search.leadSettles('top', [{ complete: 1 }, { complete: 1 }], 2), true);
  assert.equal(search.leadSettles('top', [{ complete: 0 }, { complete: 0 }], 2), false);
  assert.equal(search.leadSettles('walk', Array(25).fill({}), 25), true);
  assert.equal(search.leadSettles('walk', Array(24).fill({}), 25), false);
});

test('the walk falls back to the full query if its indexes have gone (migration 0002 rolled back)', async () => {
  resetYearsOnProni();
  const db = catalogue({ migrated: true });
  const env = { PRONI_DB: d1(db, { readOnly: false }) };
  const url = '/_api/proni/search?q=church&sort=date&limit=25';
  globalThis.caches = { default: { async match() { return undefined; }, async put() {} } };
  const before = await (await search.onRequestGet(context(url, env))).json();
  db.exec('DROP INDEX proni_years_asc; DROP INDEX proni_years_desc;');
  const after = await (await search.onRequestGet(context(url, env))).json();
  assert.deepEqual(after.results.map((r) => r.ref), before.results.map((r) => r.ref));
});

test('the years are read from proni only once the migration\'s indexes are there, and a no is asked again', async () => {
  resetYearsOnProni();
  let asks = 0;
  const store = (n) => ({ first: async () => { asks += 1; return { n }; } });
  assert.equal(await yearsOnProni(store(0), 0), false);
  assert.equal(await yearsOnProni(store(2), 1000), false, 'a no is kept for ten minutes');
  assert.equal(await yearsOnProni(store(2), 11 * 60 * 1000), true);
  assert.equal(await yearsOnProni(store(0), 99 * 60 * 1000), true, 'a yes is kept');
  assert.equal(asks, 2);
  resetYearsOnProni();
  assert.equal(await yearsOnProni({ first: async () => { throw new Error('D1_ERROR'); } }, 0), false);
  assert.equal(await yearsOnProni(store(2), 1), true, 'a failed ask is asked again at once');
});

test('search, count and node say where their answer came from and how long it took', async () => {
  installCaches();
  resetYearsOnProni();
  const env = { PRONI_DB: d1(catalogue()) };
  for (const [handler, url] of [[search, '/_api/proni/search?q=belfast'], [count, '/_api/proni/count?q=belfast'], [node, '/_api/proni/node?ref=D100']]) {
    const first = await handler.onRequestGet(context(url, env));
    assert.equal(first.headers.get('X-Cache'), 'd1', url);
    assert.match(first.headers.get('Server-Timing'), /^edge;dur=\d+, d1;dur=\d+, total;dur=\d+$/, url);
    await new Promise((r) => setTimeout(r, 0));
    const again = await handler.onRequestGet(context(url, env));
    assert.equal(again.headers.get('X-Cache'), 'edge', url);
    assert.deepEqual(await again.json(), await first.json(), url);
  }
  const kvStore = new Map();
  const kv = { get: async (k) => kvStore.get(k) ?? null, put: async (k, v) => { kvStore.set(k, v); } };
  installCaches();
  const kvEnv = { ...env, PRONI_KV: kv };
  const fromDb = await search.onRequestGet(context('/_api/proni/search?q=church', kvEnv));
  await fromDb.text();
  await new Promise((r) => setTimeout(r, 0));
  installCaches();
  const fromKv = await search.onRequestGet(context('/_api/proni/search?q=church', kvEnv));
  assert.equal(fromKv.headers.get('X-Cache'), 'kv');
  assert.match(fromKv.headers.get('Server-Timing'), /^edge;dur=\d+, kv;dur=\d+, total;dur=\d+$/);
});

test('Server-Timing is well formed, and stamping keeps the answer', async () => {
  assert.equal(serverTiming([{ name: 'd1', dur: 12.6 }, { name: 'bad name', dur: 1 }, { name: 'total', dur: -2 }]), 'd1;dur=13, total;dur=0');
  let t = 100;
  const watch = stopwatch(() => t);
  await watch.time('d1', async () => { t += 40; });
  t += 5;
  assert.deepEqual(watch.entries(), [{ name: 'd1', dur: 40 }, { name: 'total', dur: 45 }]);
  const out = stamp(new Response('{"a":1}', { status: 404, headers: { 'Content-Type': 'application/json' } }), 'edge', watch.entries());
  assert.deepEqual([out.status, out.headers.get('Content-Type'), out.headers.get('X-Cache'), await out.text()], [404, 'application/json', 'edge', '{"a":1}']);
});

test('the catalogue version in the cache keys is the latest recorded load', () => {
  const loads = JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/proni/catalogue-loads.json'), 'utf8')).loads;
  const latest = loads.map((l) => l.date).sort().at(-1);
  assert.equal(PRONI_DATASET, latest, 'record-load.mjs recorded a reload: set PRONI_DATASET in packages/api/src/handlers/proni/_read.js to its date');
});

test('the fast count paths are used only where the catalogue being closed makes them exact', () => {
  const filters = (o) => buildFilters(o);
  assert.match(count.countStatement('"belfast"*', filters({}), false).sql, /^SELECT COUNT\(\*\) AS n FROM proni_fts WHERE/);
  assert.match(count.countStatement(null, filters({ from: 1800, to: 1900 }), true).sql, /FROM ext WHERE/);
  assert.match(count.countStatement('"belfast"*', filters({ from: 1800 }), true).sql, /JOIN proni p/);
  assert.match(count.countStatement(null, filters({ letter: 'D', from: 1800 }), true).sql, /FROM proni p/);
  assert.match(count.countStatement('"belfast"*', filters({}), false, false).sql, /JOIN proni p/);
  assert.match(count.countStatement(null, filters({ from: 1800 }), true, false).sql, /FROM proni p/);
});

test('a failed count is not cached', async () => {
  const store = installCaches();
  const broken = { prepare() { throw new Error('D1_ERROR: overloaded'); }, batch() { throw new Error('x'); } };
  const res = await count.onRequestGet(context('/_api/proni/count?q=belfast', { PRONI_DB: broken }));
  assert.equal(res.status, 200);
  assert.deepEqual([(await res.json()).count, res.headers.get('Cache-Control')], [null, 'no-store']);
  assert.equal(store.size, 0);
});

// node.js before w53-proni-speed: ten statements in one batch, as the reference answer.
const CHILD = 'ref, slug, title, level, dates, has_children AS hasChildren';
const SEG = "substr(ref, CASE WHEN ?1 = '' THEN 1 ELSE length(?1) + 2 END)";
const KSEG = 'substr(ref, length(?1) + 2)';
const NAT = (d) => `ORDER BY CAST(${SEG} AS INTEGER) ${d}, ${SEG} ${d}`;
function referenceNode(db, ref, childLimit) {
  const parts = ref.split('/');
  const anc = parts.slice(1).map((_, i) => parts.slice(0, i + 1).join('/'));
  const parent = anc.at(-1) ?? '';
  const seg = parent === '' ? ref : ref.slice(parent.length + 1);
  const segInt = parseInt(seg, 10) || 0;
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const item = one(PRONI_ITEM, ref);
  if (!item) return null;
  const kids = db.prepare(`SELECT ${CHILD} FROM proni WHERE parent = ?1 ORDER BY CAST(${KSEG} AS INTEGER), ${KSEG}${childLimit ? ' LIMIT ?2' : ''}`).all(...(childLimit ? [ref, childLimit] : [ref]));
  const byRef = new Map(anc.length ? db.prepare(`SELECT ref, slug, title FROM proni WHERE ref IN (${anc.map((_, i) => `?${i + 1}`).join(',')})`).all(...anc).map((a) => [a.ref, a]) : []);
  return {
    item: {
      ref: item.ref, slug: item.slug, title: item.title || item.ref, level: item.level || '', dates: item.dates || '',
      description: item.description || '', access: item.access || '', digitalRecord: item.digitalRecord || '',
      hasChildren: !!item.hasChildren, fond: item.fond || '',
      extractedDates: item.ext_undated != null ? { display: item.ext_display || '', startYear: item.ext_start_year, endYear: item.ext_end_year,
        circa: !!item.ext_circa, estimated: !!item.ext_estimated, bound: item.ext_bound || '', undated: !!item.ext_undated } : null,
    },
    ancestors: anc.map((r) => byRef.get(r)).filter(Boolean).map((a) => ({ ref: a.ref, slug: a.slug, title: a.title || a.ref })),
    nav: {
      parent,
      first: one(`SELECT ref FROM proni WHERE parent = ?1 ${NAT('ASC')} LIMIT 1`, parent)?.ref || null,
      last: one(`SELECT ref FROM proni WHERE parent = ?1 ${NAT('DESC')} LIMIT 1`, parent)?.ref || null,
      prev: one(`SELECT ref FROM proni WHERE parent = ?1 AND (CAST(${SEG} AS INTEGER), ${SEG}) < (?2, ?3) ${NAT('DESC')} LIMIT 1`, parent, segInt, seg)?.ref || null,
      next: one(`SELECT ref FROM proni WHERE parent = ?1 AND (CAST(${SEG} AS INTEGER), ${SEG}) > (?2, ?3) ${NAT('ASC')} LIMIT 1`, parent, segInt, seg)?.ref || null,
      total: one('SELECT COUNT(*) AS n FROM proni WHERE parent = ?1', parent).n || 0,
      position: one(`SELECT COUNT(*) AS n FROM proni WHERE parent = ?1 AND (CAST(${SEG} AS INTEGER), ${SEG}) <= (?2, ?3)`, parent, segInt, seg).n || 0,
    },
    children: kids.map((r) => ({ ref: r.ref, slug: r.slug, title: r.title || r.ref, level: r.level || '', dates: r.dates || '', hasChildren: !!r.hasChildren })),
    ...(childLimit ? { childCount: one('SELECT COUNT(*) AS n FROM proni WHERE parent = ?1', ref).n } : {}),
  };
}
const PRONI_ITEM = `SELECT proni.ref, proni.slug, proni.title, proni.level, proni.dates, proni.description, proni.access, proni.digital_record AS digitalRecord,
  proni.has_children AS hasChildren, proni.fond, ext.ext_display, ext.ext_start_year, ext.ext_end_year, ext.ext_circa, ext.ext_estimated, ext.ext_bound, ext.ext_undated
  FROM proni LEFT JOIN ext ON ext.ref = proni.ref WHERE proni.ref = ?1 LIMIT 1`;

test('node answers in one query exactly as its ten did, and childLimit keeps the first children', async () => {
  installCaches();
  const db = catalogue();
  // a record with children in natural order past 9, letter suffixes and a deep chain of ancestors
  const add = db.prepare("INSERT INTO proni VALUES (?, ?, '', ?, 'Item', ?, ?, 0, 'D100', '', 'Open', '', NULL, NULL)");
  for (const r of ['D100/9A/1', 'D100/9A/2', 'D100/9A/10', 'D100/9A/2B', 'D100/9A/10/1']) {
    const parent = r.split('/').slice(0, -1).join('/');
    add.run(r, `Part ${r}`, r.replace(/\//g, '~'), parent, parent.replace(/\//g, '~'));
  }
  const binding = d1(db);
  let statements = 0; let batches = 0;
  const counting = { ...binding, prepare: (sql) => { statements += 1; return binding.prepare(sql); }, batch: (s) => { batches += 1; return binding.batch(s); } };
  const store = fromD1(counting);
  const refs = db.prepare('SELECT ref FROM proni ORDER BY ref').all().map((r) => r.ref).filter((_, i) => i % 7 === 0).concat(['D100', 'D100/9A', 'D100/9A/10/1', 'NOPE/1', 'B103']);
  for (const ref of refs) {
    for (const childLimit of [undefined, 2, 200]) {
      statements = 0; batches = 0;
      const got = await node.loadNode(store, ref, childLimit ? { childLimit } : {});
      assert.deepEqual(got, referenceNode(db, ref, childLimit), `${ref} ${childLimit}`);
      assert.deepEqual([statements, batches], [1, 0], `${ref}: one statement`);
    }
  }
  const full = await node.loadNode(store, 'D100');
  assert.deepEqual(Object.keys(full), ['item', 'ancestors', 'nav', 'children']);
  assert.deepEqual(full.children.slice(0, 3).map((c) => c.ref), ['D100/1', 'D100/2', 'D100/3']);
  assert.deepEqual((await node.loadNode(store, 'D100/9A')).children.map((c) => c.ref), ['D100/9A/1', 'D100/9A/2', 'D100/9A/2B', 'D100/9A/10']);
  const res = await node.onRequestGet(context('/_api/proni/node?ref=D100%2F9A', { PRONI_DB: binding }));
  assert.deepEqual(await res.json(), JSON.parse(JSON.stringify(await node.loadNode(store, 'D100/9A'))));
});

test('a replica that fails is retried once on the primary', async () => {
  let calls = 0;
  assert.equal(await withPrimaryRetry(async () => { calls += 1; throw new Error('cold replica'); }, async () => 'primary'), 'primary');
  assert.equal(calls, 1);
  installCaches();
  const db = catalogue();
  const binding = d1(db);
  const flaky = {
    prepare: (sql) => binding.prepare(sql),
    batch: (s) => binding.batch(s),
    withSession: () => ({ prepare() { throw new Error('D1_ERROR: replica unavailable'); }, batch() { throw new Error('D1_ERROR: replica unavailable'); } }),
  };
  const res = await search.onRequestGet(context('/_api/proni/search?q=belfast', { PRONI_DB: flaky }));
  assert.equal(res.status, 200);
  assert.ok((await res.json()).results.length > 0);
});

test('buildMatch: the last word is a prefix only at four or more characters (owner, 13 Dec 2026)', () => {
  assert.equal(PREFIX_MIN, 4);
  assert.equal(buildMatch('leas'), '"leas"*');
  assert.equal(buildMatch('lease'), '"lease"*');
  assert.equal(buildMatch('ba'), '"ba"');
  assert.equal(buildMatch('bel'), '"bel"');
  assert.equal(buildMatch('antrim min'), '"antrim" "min"');
  assert.equal(buildMatch('antrim minu'), '"antrim" "minu"*');
  assert.equal(buildMatch('BG/1'), '"BG/1"');
  assert.equal(buildMatch('D1071'), '"D1071"*');
  assert.equal(buildMatch('"home rule"'), '"home rule"*');
  assert.equal(buildMatch('"rule of"'), '"rule of"');
  assert.equal(buildMatch('Séan'), '"Séan"*');
  assert.equal(buildMatch('church -map'), '"church"* NOT "map"');
  assert.equal(buildMatch('title:lease'), 'title:"lease"');
  assert.equal(prefixable('a/b/1234'), true);
  assert.equal(prefixable('1234/a'), false);
});
