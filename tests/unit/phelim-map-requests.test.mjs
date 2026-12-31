// The maps Phelim Birch asked for on 24 December 2026 (approved by the owner on 26 December): each is drawn
// from its publisher's own file (scripts/ingest/idb-phelim/phelim_map_requests.py), with the names, sources
// and label fields of their descriptions document, and the maps they replace still open at their addresses.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { repoPath } from '@civgraph/config/node';
import { BARONY_PLACE_ALIASES } from '@civgraph/core/barony-place-aliases.js';
import { resolveEntitySlugAlias } from '@civgraph/core/entity-slug-aliases.js';

const readJson = (/** @type {string} */ rel) => JSON.parse(readFileSync(repoPath(rel), 'utf8'));
/** @typedef {{ id: string, name: string, labelProperty?: string, licence?: string, licenceReview?: string, provider: string[] }} MapRecord */
/** @typedef {{ id: string, labelProperty: string | null, promoteId: string, tileUrl: string, labelPointsUrl?: string, tilePackage: { sourceSha256: string } }} Layer */
/** @type {MapRecord[]} */
const maps = readJson('data/database/maps.json').maps;
/** @type {Layer[]} */
const layers = readJson('render/metadata/maps-test.json').layers;
const counts = readJson('data/database/map-feature-counts.json').counts;
const catalogue = readJson('data/catalogue/catalogue.json');
const about = readJson('data/catalogue/map-about.json');

/** @type {Array<{ id: string, name?: string, count: number, label: string | null, key: string }>} */
const REQUESTED = [
  { id: 'baronies-all-island', name: 'Baronies', count: 328, label: 'NAME_EN', key: 'OSM_ID' },
  { id: 'baronies-roi', name: 'Baronies (Republic of Ireland) (Ungeneralised)', count: 281, label: 'ENG_NAME_VALUE', key: 'BDY_ID' },
  { id: 'baronies-roi-20m', name: 'Baronies (Republic of Ireland) (Generalised 20m)', count: 280, label: 'ENGLISH', key: 'BY_ID' },
  { id: 'baronies-ni', name: 'Baronies (Northern Ireland)', count: 59, label: 'BAR_NAME', key: 'BAR_NAME' },
  { id: 'civil-parishes-all-island', name: 'Civil Parishes', count: 2509, label: 'NAME_EN', key: 'OSM_ID' },
  { id: 'civil-parishes-roi', name: 'Civil Parishes (Republic of Ireland)', count: 2556, label: 'ENG_NAME_VALUE', key: 'BDY_ID' },
  { id: 'civil-parishes-ni', name: 'Civil Parishes (Northern Ireland)', count: 275, label: 'PARISH', key: 'PARISH' },
  { id: 'env-noise-belfast-international-airport-lden', count: 20, label: null, key: 'civ_fid' },
  { id: 'translink-bus-stops-2026-11', count: 17275, label: 'CommonName', key: 'AtcoCode' },
];

for (const { id, name, count, label, key } of REQUESTED) {
  test(`${id}: record, tiles and count agree`, () => {
    const map = /** @type {MapRecord} */ (maps.find((m) => m.id === id));
    const layer = /** @type {Layer} */ (layers.find((l) => l.id === `${id}-vector`));
    if (name) assert.equal(map.name, name);
    assert.equal(map.labelProperty ?? null, label);
    assert.equal(layer.labelProperty, label);
    assert.equal(layer.promoteId, key);
    assert.ok(layer.tileUrl.endsWith(`/${id}-vector-2026-12-26.pmtiles`), layer.tileUrl);
    assert.match(layer.tilePackage.sourceSha256, /^[0-9a-f]{64}$/);
    assert.equal(counts[id], count);
    assert.equal(catalogue.maps[id].features, count);
  });
}

test('the maps they replace, and their parts, open the new ones', () => {
  for (const [old, now] of /** @type {const} */ ([
    ['baronies-all-ireland-ungeneralised', 'baronies-all-island'], ['baronies-all-ireland', 'baronies-all-island'],
    ['baronies', 'baronies-all-island'], ['roi-baronies', 'baronies-roi-20m'],
    ['civil-parishes-by-province', 'civil-parishes-all-island'], ['civil-parishes', 'civil-parishes-all-island'],
    ['civil-parishes-connacht', 'civil-parishes-all-island'], ['civil-parishes-leinster', 'civil-parishes-all-island'],
    ['civil-parishes-munster', 'civil-parishes-all-island'], ['civil-parishes-ulster', 'civil-parishes-all-island'],
  ])) assert.equal(catalogue.mapLinks[old]?.map, now, old);
});

test('the bus stops of November 2026 are the row\'s map, with the earlier dates as its versions', () => {
  const row = catalogue.series.find((/** @type {{ id: string }} */ s) => s.id === 'rail-and-public-transport-bus');
  const member = (/** @type {string} */ id) => row.members.find((/** @type {{ id: string }} */ m) => m.id === id);
  assert.equal(member('translink-bus-stops-2026-11').version, 'November 2026');
  for (const id of ['translink-bus-stops-2026', 'translink-bus-stops-2024']) {
    assert.equal(member(id).of, 'translink-bus-stops-2026-11');
    assert.equal(catalogue.maps[id].unit, 'Bus Stops');
  }
});

test('the Northern Ireland pair, which came with no licence, shows none', () => {
  for (const id of ['baronies-ni', 'civil-parishes-ni']) {
    const map = /** @type {MapRecord} */ (maps.find((m) => m.id === id));
    assert.equal(map.licence, undefined);
    assert.ok(map.licenceReview);
    assert.equal(catalogue.maps[id].licence, undefined, id);
    // Credited to OSNI, in OSNI's own words; never said to be under the Open Government Licence (owner, 26 Dec 2026).
    assert.deepEqual(map.provider, ['Land & Property Services (OSNI)']);
    const shown = JSON.stringify([map.references, about.maps[id]]);
    assert.match(shown, /share it on request, with the understanding that it is not an official product/, id);
    assert.doesNotMatch(shown, /OGL|Open Government/, id);
  }
});

test('every Browse page of the old barony map leads to a barony of the new one', () => {
  const ids = (/** @type {string} */ layer) => readJson(`render/metadata/feature-indexes/${layer}.json`).items
    .map((/** @type {{ id: string | number }} */ item) => String(item.id).replace('-', ''));
  const idOf = (/** @type {string} */ slug) => slug.slice(slug.lastIndexOf('-') + 1);
  const now = new Set(ids('baronies-all-island-vector'));
  assert.deepEqual(BARONY_PLACE_ALIASES.map(([old]) => idOf(old)), ids('baronies-all-ireland-ungeneralised-vector'), 'each old page once');
  for (const [old, slug] of BARONY_PLACE_ALIASES) {
    assert.ok(now.has(idOf(slug)), slug);
    assert.equal(resolveEntitySlugAlias('places', old), slug);
    assert.equal(resolveEntitySlugAlias('places', slug), slug, 'one step, no chain');
  }
});

test('Rathcooney is two areas in 1955 and 1957, and the 1957 map keeps its row numbers (Phelim Birch, 28 Dec 2026)', () => {
  /** @type {Array<{ id: number, name: string, areaM2: number }>} */
  const items = readJson('render/metadata/feature-indexes/eds-munster-1957-vector.json').items;
  // The larger part keeps the one area's row; the smaller is the last row, so no other area's number moves.
  assert.deepEqual(items.filter((i) => i.name === 'RATHCOONEY').map((i) => [i.id, Math.round(i.areaM2 / 1e4)]), [[90, 3135], [1081, 180]]);
  assert.deepEqual(items.map((i) => i.id), items.map((_, i) => i));
  const { archives } = readJson('data/database/tile-extents.json');
  const count = (/** @type {string} */ id) => archives[String(layers.find((l) => l.id === id)?.tileUrl.split('/').pop())]?.count;
  assert.equal(count('eds-munster-1957-vector'), 1082);
  assert.equal(count('eds-munster-1955-vector'), 1082);
});

test('Pembróc: thirteen Leinster files of 1910 to 1963, and no map is left on the ones before (Phelim Birch, 28 Dec 2026; 1957 & 1963 Rathmichael cut 31 Dec 2026)', () => {
  // 1985 is not one of them: its file has Peambróg, as those of 1971 to 1997 have.
  const years = [1910, 1919, 1931, 1936, 1941, 1942, 1943, 1946, 1949, 1953, 1954, 1957, 1963];
  const drawn = layers.filter((l) => years.some((y) => l.tileUrl?.includes(`/eds-leinster-${y}-vector`)));
  assert.equal(drawn.length, 13 + 25);
  for (const layer of drawn) {
    assert.match(layer.tileUrl, /\/eds-leinster-19\d\d-vector(?:-2026-12-(?:28|31))?\.pmtiles$/, layer.id);
    assert.match(String(layer.labelPointsUrl), /\/eds-leinster-19\d\d-vector-2026-12-(28|31)\.labels\.geojson$/, layer.id);
  }
  const records = readFileSync(repoPath('data/database/maps.json'), 'utf8');
  assert.doesNotMatch(records, /Wards_DEDs_Leinster_\d{4}(?:_April_29)?_2026-11-23|Wards_DEDs_Munster_1957\.fgb/);
  for (const y of years) {
    const stamp = (y === 1957 || y === 1963) ? '2026-12-31' : '2026-12-28';
    assert.match(records, new RegExp(`Wards_DEDs_Leinster_${y}(?:_April_29)?_${stamp}\\.fgb`), String(y));
  }
});

test('Buncrana, Bundoran and Howth were divided in anticipation of their urban districts, in his new words, also in the older descriptions (28 Dec 2026)', () => {
  const about = JSON.parse(readFileSync('data/catalogue/descriptions.json', 'utf8')).maps;
  const records = new Map(JSON.parse(readFileSync('data/database/maps.json', 'utf8')).maps.map((/** @type {{ id: string }} */ m) => [m.id, m]));
  for (const [id, before, name] of [['eds-1914', 'eds-1912', 'Buncrana'], ['eds-1915', 'eds-1914', 'Bundoran'], ['eds-1919-04-01', 'eds-1919-01-01', 'Howth']]) {
    const [text] = about[id].text;
    assert.ok(text.endsWith(`was split into ${name} Rural and ${name} Urban in anticipation of the formation of ${name} Urban District.`), id);
    // Browse, the search boxes and the download have each map's own text in the document, and nothing before it.
    for (const map of [id, before]) assert.equal(/** @type {{ description: string }} */ (records.get(map)).description, about[map].text.join(' '), map);
  }
});

test('the scanned OSNI sheets are maps of their own under Scanned, not parts of the maps of wards and district electoral areas, and keep their addresses (Phelim Birch; approved by the owner, 28 Dec 2026)', () => {
  /** @type {Array<{ id: string, hidden?: boolean, provider?: string[], references?: { url?: string }[], variants?: { id: string }[] }>} */
  const records = readJson('data/database/maps.json').maps;
  const byId = new Map(records.map((m) => [m.id, m]));
  /** @type {Array<{ id: string, subject: string, kind: string, members: { id: string }[] }>} */
  const series = catalogue.series;
  for (const [row, parent, count] of /** @type {const} */ ([['historic-and-printed-maps-osni-wards-1992', 'wards-1993', 39], ['historic-and-printed-maps-osni-deas-1992', 'deas-1993', 4]])) {
    const sheets = series.find((s) => s.id === row);
    assert.equal(sheets?.kind, 'Historic', row);
    assert.equal(sheets.members.length, count, row);
    assert.deepEqual((byId.get(parent)?.variants || []).filter((v) => v.id.endsWith('-raster')), [], parent);
    for (const { id } of sheets.members) {
      const record = byId.get(id);
      // The old ids: a link to the sheet (#detail=<id>) or its picture (#layers=<id>-image) still opens it.
      assert.ok(id.startsWith(`${parent}-`) && record && !record.hidden, id);
      assert.ok(layers.some((l) => l.id === `${id}-image`), id);
      assert.deepEqual(record.provider, ['Land & Property Services (OSNI)'], id);
      assert.match(String(record.references?.[0]?.url), /^https:\/\/archive\.org\/details\/admin/, id);
    }
  }
});
