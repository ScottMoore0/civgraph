// The whole island by district electoral division, 1926 to 1971 (data/database/data-entries/island-deds.json): the Republic's
// statistic with Northern Ireland's divisions as one map more, the same figures as each side's own table, both books named.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { overlayParts, parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/config/node';
import { ISLAND_STATISTIC_IDS } from '@civgraph/core/layer-renames.mjs';
import { isPublicStatistic } from '@civgraph/map/public-map.mjs';
import { resolveLegacyLayerId } from '@civgraph/map/src/app/url-compat.mjs';
import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const entriesOf = (name) => JSON.parse(read(`data/database/data-entries/${name}.json`)).dataEntries;
const entries = entriesOf('island-deds');
const rowsOf = (csv) => parseCsv(read(csv)).rows;
const yearOf = (entry) => entry.year || Number(entry.period.slice(-4));
/** The people printed for Northern Ireland, the divisions printed, and the areas of its map. */
const NORTH = { 1926: [1256561, 701, 701], 1951: [1370921, 703, 626], 1961: [1425042, 703, 609], 1966: [1484775, 708, 585], 1971: [1536065, 708, 585] };

test('density, women and change, each named for the whole island and for the books of both sides', () => {
  assert.deepEqual(entries.map((e) => e.id).sort(), [
    ...[1926, 1951, 1961, 1966, 1971].map((y) => `ireland-${y}-population-density-ded`), ...[1926, 1951, 1961, 1971].map((y) => `ireland-${y}-female-share-ded`),
    'ireland-1911-1926-population-change-ded', 'ireland-1961-1966-population-change-ded', 'ireland-1966-1971-population-change-ded'].sort());
  for (const e of entries) {
    assert.ok(e.name.includes('(all Ireland, by District Electoral Division)'), e.name);
    assert.equal(e.jurisdiction, 'ireland');
    assert.deepEqual(e.provider, ['CSO', 'Registrar General for Northern Ireland']);
    assert.match(e.source.title, /^CSO, .*; Registrar General for Northern Ireland, Census of Population of Northern Ireland \d{4}, .*Table \d/);
  }
});

test('each draws the four provinces’ maps and Northern Ireland’s, and every table has the columns shown', () => {
  for (const e of entries) {
    const parts = overlayParts(e);
    assert.equal(parts.length, 5, e.id);
    assert.deepEqual(parts.map((p) => p.csvKeyColumn), ['fid_connacht', 'fid_leinster', 'fid_munster', 'fid_ulster', 'civ_fid']);
    assert.equal(parts[4].csv, `data/census/derived/island/ni-${yearOf(e)}-ded.csv`);
    for (const { csv, csvKeyColumn } of [parts[0], parts[4]]) {
      const { header } = parseCsv(read(csv));
      // Shared_with is only in a table where two divisions share a figure.
      for (const column of [e.valueColumn, csvKeyColumn, ...e.tableColumns.filter((c) => c !== 'Shared_with')]) assert.ok(header.includes(column), `${e.id}: ${csv} has no ${column}`);
    }
  }
});

test('Northern Ireland’s divisions add to the people printed for it, each area of its map has one line, and a field says who is left out', () => {
  for (const [year, [people, divisions, areas]] of Object.entries(NORTH)) {
    const rows = rowsOf(`data/census/derived/island/ni-${year}-ded.csv`);
    assert.equal(rows.length, divisions, year);
    assert.deepEqual(rows.filter((r) => r.civ_fid !== '').map((r) => Number(r.civ_fid)).sort((a, b) => a - b), Array.from({ length: areas }, (_, i) => i), year);
    const once = [...new Map(rows.map((r, i) => [r.Geography.endsWith(' together') ? r.Geography : i, r])).values()];
    const total = (list) => list.reduce((n, r) => n + Number(r[`Population_${year}`]), 0);
    assert.equal(total(once), people, year);
    if (year === '1926') continue;
    const said = `Northern Ireland: ${divisions - areas} of ${divisions} divisions, ${Math.round(100 * total(rows.filter((r) => r.civ_fid === '')) / people)}% of people`;
    for (const e of entries.filter((x) => String(yearOf(x)) === year)) assert.ok(e.noteFields.some(([field, value]) => field === 'notOnMap' && value === said), `${e.id}: ${said}`);
  }
});

test('each map gives the day of the census on both sides, the book where it is a later one, and every area without a figure', () => {
  const field = (e, name) => e.noteFields.find(([key]) => key === name)?.[1] || '';
  const days = Object.fromEntries(entries.filter((e) => e.year).map((e) => [e.year, field(e, 'censusDate')]));
  assert.deepEqual(days, { 1926: '18 April 1926', 1951: '8 April 1951', 1961: 'Republic: 9 April 1961; Northern Ireland: 23 April 1961',
    1966: 'Republic: 17 April 1966; Northern Ireland: 9 October 1966', 1971: 'Republic: 18 April 1971; Northern Ireland: 25 April 1971' });
  for (const e of entries.filter((x) => yearOf(x) === 1966)) assert.equal(field(e, 'figuresFrom'), 'Republic: 1966 census; Northern Ireland: 1971 census', e.id);
  for (const e of entries) {
    const blank = [e.csv, e.parts[4].csv].flatMap((csv) => rowsOf(csv).filter((r) => r[e.valueColumn] === '' && Object.keys(r).some((c) => /^(?:fid_|civ_fid)/.test(c) && r[c] !== '')));
    const said = e.noteFields.filter(([key]) => key === 'blank').map(([, value]) => value).join(' ');
    if (blank.length > 10) assert.ok(said.includes(` ${blank.length} of `), e.id);
    else assert.deepEqual(blank.filter((r) => !said.includes(r.Geography)).map((r) => r.Geography), [], e.id);
    if (!blank.length) assert.equal(said, '', e.id);
  }
});

test('divisions that share one figure name each other, so that each figure can be counted once', () => {
  for (const year of [1951, 1961, 1966, 1971]) {
    const rows = rowsOf(`data/census/derived/island/roi-${year}-ded.csv`);
    const own = rowsOf(entriesOf('history-deds').find((e) => e.id === `roi-${year}-population-density-ded`).csv);
    assert.deepEqual(rows.map(({ Shared_with: _, ...r }) => r), own, `${year}: the Republic's own table and one column more`);
    const shape = (r) => ['connacht', 'leinster', 'munster', 'ulster'].map((p) => r[`fid_${p}`]).join('|');
    const together = Map.groupBy(rows.filter((r) => shape(r) !== '|||'), (r) => `${r.Geography}|${r.District}`);
    for (const members of together.values()) for (const r of members) assert.equal(r.Shared_with ? r.Shared_with.split(', ').length : 0, members.length - 1, `${year} ${r.Geography}`);
  }
});

test('the figures are those of Northern Ireland’s own tables', () => {
  for (const [year, book] of Object.entries({ 1926: 1926, 1951: 1951, 1961: 1961, 1966: 1971, 1971: 1971 })) {
    const [island, own] = [rowsOf(`data/census/derived/island/ni-${year}-ded.csv`), rowsOf(`data/census/derived/ni-${book}-ded.csv`)];
    const density = Number(year) === book ? 'People_per_km2' : `People_per_km2_${year}`;
    assert.deepEqual(island.map((r) => [r.civ_fid, r.Geography, r[`Population_${year}`], r.People_per_km2]), own.map((r) => [r.civ_fid, r.District, r[`Population_${year}`], r[density]]));
    if (Number(year) === book) assert.deepEqual(island.map((r) => r[`Females_pct_${year}`]), own.map((r) => r.Female_pct));
  }
});

// The Republic's nine maps of the same figures gave way to these (owner, 26 December 2026: keep the fuller map, send the old address to it).
test('an old link to a map of the Republic alone opens the island’s: on the map, its details page, the catalogue and its Browse page', async () => {
  const joined = new Map(JSON.parse(read('data/database/data-entries.json')).dataEntries.map((e) => [e.id, e]));
  const placed = new Map(JSON.parse(read('data/catalogue/catalogue.source.json')).hidden.map((h) => [h.id, h.to]));
  assert.equal(ISLAND_STATISTIC_IDS.length, 9);
  for (const [from, to] of ISLAND_STATISTIC_IDS) {
    assert.equal(to, from.replace(/^roi-/, 'ireland-'));
    const [own, island] = [joined.get(from), joined.get(to)];
    assert.ok(own && island, from);
    assert.deepEqual([isPublicStatistic(own, () => true), isPublicStatistic(island, () => true)], [false, true], from);
    // Nothing the old map had is lost: the same figures on the same boundary maps, and one more.
    assert.deepEqual([island.valueColumn, island.parts.slice(0, 4)], [own.valueColumn, own.parts], from);
    assert.deepEqual(rowsOf(island.csv).map(({ Shared_with: _, ...r }) => r), rowsOf(own.csv), from);
    assert.equal(resolveLegacyLayerId(from), to, 'layers=, detail= and source= in a map link');
    assert.equal(placed.get(from), to, 'the catalogue’s row');
    const page = await browsePageHandler('maps')(/** @type {any} */ ({ request: new Request(`https://civgraph.net/browse/maps/${from}`), env: {} }));
    assert.deepEqual([page.status, page.headers.get('Location')], [301, `https://civgraph.net/browse/maps/${to}`]);
  }
  // No other statistic's address begins with one of these.
  for (const id of joined.keys()) if (!ISLAND_STATISTIC_IDS.some(([from]) => from === id)) assert.equal(resolveLegacyLayerId(id), id);
  // The map asks for a link's statistic, and opens its details page, by the id it has now.
  const link = read('packages/map/src/app/url-state.js');
  assert.match(link, /detailId = resolveLegacyLayerId\(params\.get\('detail'\)\)/);
  assert.match(link, /ensureStatistics\(\.\.\.layers, featureMapId, detailId, sourceId\)/);
});
