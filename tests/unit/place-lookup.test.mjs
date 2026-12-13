import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  byBody, contestsOf, foldPlaceName, layerParts, lookupHtml, lookupQuery, matchNames, nameKey, readPostcode, placeContext,
  postcodePlaceId, shardFile, shardOf,
} from '@civgraph/core/place-lookup.mjs';
import { lookupAnswer } from '@civgraph/api/handlers/elections/lookup.js';
import { openDataView, releaseElection, releaseSummary } from '@civgraph/api/handlers/elections/open-data.js';
import { lookupRedirect, withView } from '@civgraph/api/handlers/elections/app-head.js';
import { memoryBlobStore } from '@civgraph/storage/blob.js';
import { ELECTION_DATA } from '@civgraph/config';

const cases = JSON.parse(readFileSync(new URL('../fixtures/place-lookup/fold-cases.json', import.meta.url), 'utf8')).cases;

test('names fold as the Python build folds them (the shared cases)', () => {
  for (const c of cases) assert.equal(foldPlaceName(c.input), c.folded, c.input);
  assert.equal(nameKey('bally mac ward'), 'ba');
  assert.equal(nameKey('a'), 'a_');
});

test('a postcode is read to its district and sector; the rest is dropped', () => {
  assert.deepEqual(readPostcode('bt9'), { district: 'BT9', sector: null });
  assert.deepEqual(readPostcode('BT9 5'), { district: 'BT9', sector: 'BT9 5' });
  assert.deepEqual(readPostcode('BT09 5AB'), { district: 'BT9', sector: 'BT9 5' });
  assert.deepEqual(readPostcode('bt95ab'), { district: 'BT9', sector: 'BT9 5' });
  assert.deepEqual(readPostcode('BT94'), { district: 'BT94', sector: null });
  assert.equal(readPostcode('Ballymacward'), null);
  assert.equal(lookupQuery('BT9 5AB'), 'BT9 5', 'a full postcode never reaches the address bar or the request');
  assert.equal(lookupQuery('  Kill   Glebe '), 'Kill Glebe');
  assert.equal(postcodePlaceId('BT9 5'), 'pc-BT9-5');
});

test('places files are found by FNV-1a of the id, as the Python build writes them', () => {
  assert.equal(shardOf('pc-BT9-5', 256), 226);
  assert.equal(shardFile(7), '007.json');
});

test('a name finds its exact matches first, else the names it starts', () => {
  /** @type {import('@civgraph/core/place-lookup.mjs').NameEntry[]} */
  const entries = [
    ['tl-cork-1', 'Ballymacward', 'townland', 'Cork', 'Kilmeen', ''],
    ['tl-galway-2', 'Ballymacward', 'townland', 'Galway', 'Ballymacward', ''],
    ['ed-3', 'Ballymacward', 'ed', 'Galway', '', ''],
    ['tl-galway-4', 'Ballymacwardbeg', 'townland', 'Galway', 'Ballymacward', ''],
  ];
  assert.deepEqual(matchNames(entries, 'ballymacward').map((m) => m.id), ['tl-cork-1', 'tl-galway-2', 'ed-3']);
  assert.deepEqual(matchNames(entries, 'Ballymacw').map((m) => m.id), ['tl-cork-1', 'tl-galway-2', 'ed-3', 'tl-galway-4']);
  assert.deepEqual(matchNames(entries, ''), []);
  assert.equal(placeContext({ kind: 'townland', county: 'Galway', ed: 'Ballymacward' }), 'Townland, electoral division of Ballymacward, County Galway');
});

test('parts expand to every election layer of a boundary file', () => {
  assert.deepEqual(layerParts([[0, '7', 1000], [1, '3', 400]], [{ layerIds: ['pc-2008-vector', 'assembly-areas-2008-alias'] }, { layerIds: ['deas-2012-vector'] }]), [
    ['pc-2008-vector', '7', 1], ['assembly-areas-2008-alias', '7', 1], ['deas-2012-vector', '3', 0.4],
  ]);
});

const row = (/** @type {Record<string, unknown>} */ over) => ({
  key: 'e__2011-05-05', slug: 'e-2011-05-05', title: '2011 election', body: 'Assembly', bodySlug: 'assembly', date: '2011-05-05', kind: 'general',
  seq: 1, contest: 'North Down', contestSlug: 'north-down', seats: 6, share: 1, winner: 'A Member', party: 'Alliance', personSlug: 'a-member-1', ...over,
});

test('the contests query rows become contests with their winners, by body, oldest first', () => {
  const cs = contestsOf([
    row({}), row({ winner: 'B Member', personSlug: 'b-member-2' }),
    row({ key: 'w__2010-05-06', slug: 'w-2010-05-06', body: 'Commons', bodySlug: 'commons', date: '2010-05-06', seq: 3, share: 0.4, winner: 'C Member', personSlug: null }),
    row({ key: 'w__2019-12-12', slug: 'w-2019-12-12', body: 'Commons', bodySlug: 'commons', date: '2019-12-12', seq: 3, winner: null }),
  ]);
  assert.deepEqual(cs.map((c) => c.key), ['w__2010-05-06', 'e__2011-05-05', 'w__2019-12-12']);
  assert.equal(cs[1]?.winners.length, 2);
  assert.equal(cs[2]?.winners.length, 0);
  assert.deepEqual(byBody(cs).map((g) => [g.bodySlug, g.contests.length]), [['commons', 2], ['assembly', 1]]);
});

test('the page shows the form, a choice, nothing found, or the place with its shares, all escaped', () => {
  assert.match(lookupHtml(null), /<form class="el-lookup-form"/);
  const choose = lookupHtml({ schemaVersion: 1, query: 'Ballymacward', matches: [{ id: 'tl-a', name: 'Ballymacward', kind: 'townland', county: 'Cork', ed: '', district: '' }, { id: 'ed-b', name: 'Ballymacward', kind: 'ed', county: 'Galway', ed: '', district: '' }], place: null, contests: [] });
  assert.match(choose, /href="\/elections\/lookup\/\?place=tl-a"/);
  assert.match(lookupHtml({ schemaVersion: 1, query: 'Nowhere', matches: [], place: null, contests: [] }), /data-lookup-none/);
  const page = lookupHtml({
    schemaVersion: 1, query: 'BT9 5', matches: [], place: { id: 'pc-BT9-5', name: 'BT9 5', kind: 'postcode-sector', county: '', ed: '', district: 'BT9' },
    contests: contestsOf([row({ share: 0.35, winner: '<script>' })]), credits: { 'postcode-sector': 'Postcode areas: compiled by Civgraph' },
  });
  assert.match(page, /35% of the place/);
  assert.match(page, /href="\/elections\/e-2011-05-05\/north-down\/"/);
  assert.ok(!page.includes('<script>'));
  assert.match(page, /Postcode areas: compiled by Civgraph\./);
  assert.match(lookupHtml(null, { unavailable: true }), /not available yet/);
});

test('the place page writes dates as the site does (24 Nov 1885) and parties as abbreviations with the full name kept', () => {
  const page = lookupHtml({
    schemaVersion: 1, query: 'Dingle', matches: [], place: { id: 'ed-kerry-1', name: 'Dingle', kind: 'ed', county: 'Kerry', ed: '', district: '' },
    contests: contestsOf([
      row({ key: 'w__1885-11-24', slug: 'w-1885-11-24', body: 'Commons', bodySlug: 'commons', date: '1885-11-24', party: 'Irish Parliamentary Party' }),
      row({ key: 'd__2024-11-29', slug: 'd-2024-11-29', body: 'Dáil', bodySlug: 'dail', date: '2024-11-29', party: 'Sinn Féin' }),
      row({ key: 'd__2020-02-08', slug: 'd-2020-02-08', body: 'Dáil', bodySlug: 'dail', date: '2020-02-08', party: 'Dingle Ratepayers' }),
    ]),
  });
  assert.match(page, />24 Nov 1885<\/a>/);
  assert.match(page, />29 Nov 2024<\/a>/);
  assert.ok(!page.includes('1885-11-24<'), 'no ISO date is shown');
  // The abbreviation is seen, the full name is the title and what a screen reader reads.
  assert.match(page, /<abbr class="party-abbr" title="Sinn Féin"><span aria-hidden="true">SF<\/span><span class="visually-hidden">Sinn Féin<\/span><\/abbr>/);
  assert.match(page, /title="Irish Parliamentary Party"><span aria-hidden="true">IPP</);
  // A party with no abbreviation of its own is written out.
  assert.match(page, /\(Dingle Ratepayers\)/);
});

/** A records store answering the contests query with `rows`, recording what it was asked. */
function fakeDb(/** @type {Record<string, unknown>[]} */ rows) {
  /** @type {unknown[][]} */
  const asked = [];
  return { asked, all: async (/** @type {string} */ _sql, /** @type {unknown[]} */ params) => { asked.push(params); return rows; }, first: async () => null };
}

const lookupFiles = () => {
  const L = ELECTION_DATA.lookup;
  const sector = 'pc-BT9-5';
  return memoryBlobStore({
    [`${L}index.json`]: JSON.stringify({ schemaVersion: 1, shards: 256, layers: [{ layerIds: ['pc-2008-vector', 'assembly-areas-2008-alias'] }], credits: { 'postcode-sector': 'Postcode areas: compiled by Civgraph' } }),
    [`${L}places/${shardFile(shardOf(sector, 256))}`]: JSON.stringify({ places: { [sector]: { name: 'BT9 5', kind: 'postcode-sector', county: '', ed: '', district: 'BT9', parts: [[0, '4', 1000]] } } }),
    [`${L}places/${shardFile(shardOf('tl-galway-2', 256))}`]: JSON.stringify({ places: { 'tl-galway-2': { name: 'Ballymacward', kind: 'townland', county: 'Galway', ed: 'Ballymacward', district: '', parts: [] } } }),
    [`${L}names/ba.json`]: JSON.stringify({ entries: [['tl-cork-1', 'Ballymacward', 'townland', 'Cork', '', ''], ['tl-galway-2', 'Ballymacward', 'townland', 'Galway', 'Ballymacward', ''], ['tl-galway-9', 'Ballyvaughan', 'townland', 'Galway', '', '']] }),
  });
};

test('a postcode is answered from its sector, the contests asked for by every layer of its boundary file', async () => {
  const db = fakeDb([row({})]);
  const a = await lookupAnswer(/** @type {any} */ (db), lookupFiles(), { q: 'bt9 5ab' });
  assert.equal(a?.query, 'BT9 5');
  assert.equal(a?.place?.id, 'pc-BT9-5');
  assert.equal(a?.contests.length, 1);
  assert.deepEqual(JSON.parse(String(db.asked[0]?.[0])), [['pc-2008-vector', '4', 1], ['assembly-areas-2008-alias', '4', 1]]);
});

test('a district with no sector held falls back to the district; a name with two places asks which', async () => {
  const none = await lookupAnswer(/** @type {any} */ (fakeDb([])), lookupFiles(), { q: 'BT1' });
  assert.equal(none?.place, null);
  const two = await lookupAnswer(/** @type {any} */ (fakeDb([])), lookupFiles(), { q: 'ballymacward' });
  assert.equal(two?.matches.length, 2);
  assert.equal(two?.place, null);
  const chosen = await lookupAnswer(/** @type {any} */ (fakeDb([])), lookupFiles(), { place: 'tl-galway-2' });
  assert.equal(chosen?.place?.county, 'Galway');
  assert.deepEqual(chosen?.contests, []);
  assert.equal((await lookupAnswer(/** @type {any} */ (fakeDb([])), lookupFiles(), { place: '../etc' }))?.place, null);
  assert.equal(await lookupAnswer(/** @type {any} */ (fakeDb([])), memoryBlobStore({}), { q: 'BT9' }), null, 'not published: null');
});

test('the open data view answers the release, or one election, from the bucket', async () => {
  const O = ELECTION_DATA.openData;
  const index = { schemaVersion: 1, elections: [{ key: 'dail-eireann__2020-02-08', slug: 'dail-eireann-2020-02-08', files: { json: 'elections/dail-eireann__2020-02-08.json' } }], files: [{ path: 'x' }] };
  const bucket = memoryBlobStore({ [`${O}index.json`]: JSON.stringify(index), [`${O}elections/dail-eireann__2020-02-08.json`]: '{"schemaVersion":1}' });
  assert.equal(releaseElection(index, 'dail-eireann-2020-02-08')?.key, 'dail-eireann__2020-02-08');
  assert.equal('files' in releaseSummary(index), false);
  const json = (/** @type {unknown} */ p, status = 200) => new Response(typeof p === 'string' ? p : JSON.stringify(p), { status });
  /** An R2 binding over the same files (get, text, json: what fromR2 calls). */
  const r2 = { get: async (/** @type {string} */ k) => { const v = await bucket.text(k); return v === null ? null : { body: v, size: v.length, text: async () => v, json: async () => JSON.parse(v) }; }, put: async () => {}, list: async () => ({ objects: [] }) };
  const view = (/** @type {Record<string, unknown>} */ env, /** @type {string} */ qs) => openDataView(/** @type {any} */ (env), new URL(`https://x/_api/elections?view=open-data${qs}`), json);
  assert.equal((await view({}, '')).status, 503, 'no bucket bound');
  const all = await view({ MAPS_BUCKET: r2 }, '');
  assert.equal(all.status, 200);
  assert.equal('files' in /** @type {object} */ (await all.json()), false);
  assert.deepEqual(await (await view({ MAPS_BUCKET: r2 }, '&key=dail-eireann-2020-02-08')).json(), { schemaVersion: 1 });
  assert.equal((await view({ MAPS_BUCKET: r2 }, '&key=nope')).status, 404);
  assert.equal((await view({ MAPS_BUCKET: { get: async () => null, put: async () => {}, list: async () => ({ objects: [] }) } }, '')).status, 404, 'not published');
});

test('the server writes the lookup page into the shell in place of the loading line', () => {
  const shell = '<main id="main-content"><div id="el-view">\n<p class="el-loading">Loading…</p>\n<noscript><p>x</p></noscript>\n</div>\n  </main>';
  const out = withView(shell, '<h1>Look up a place</h1>');
  assert.match(out, /<div id="el-view" data-ssr="lookup"><h1>Look up a place<\/h1><\/div>/);
  assert.ok(!out.includes('Loading…'));
});

test('an address with a full postcode is sent to the sector only', () => {
  const r = lookupRedirect(new URL('https://civgraph.net/elections/lookup/?q=BT9+5AB'));
  assert.equal(r?.status, 302);
  assert.equal(r?.headers.get('Location'), '/elections/lookup/?q=BT9+5');
  assert.equal(lookupRedirect(new URL('https://civgraph.net/elections/lookup/?q=BT9+5')), null);
  assert.equal(lookupRedirect(new URL('https://civgraph.net/elections/data/?q=BT9+5AB')), null);
});
