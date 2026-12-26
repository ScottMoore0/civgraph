// The whole island by district electoral division, 1926 to 1971 (data/database/data-entries/island-deds.json): the Republic's
// statistic with Northern Ireland's divisions as one map more, the same figures as each side's own table, both books named.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { overlayParts, parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/config/node';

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
      for (const column of [e.valueColumn, csvKeyColumn, ...e.tableColumns]) assert.ok(header.includes(column), `${e.id}: ${csv} has no ${column}`);
    }
  }
});

test('Northern Ireland’s divisions add to the people printed for it, each area of its map has one line, and the note says who is left out', () => {
  for (const [year, [people, divisions, areas]] of Object.entries(NORTH)) {
    const rows = rowsOf(`data/census/derived/island/ni-${year}-ded.csv`);
    assert.equal(rows.length, divisions, year);
    assert.deepEqual(rows.filter((r) => r.civ_fid !== '').map((r) => Number(r.civ_fid)).sort((a, b) => a - b), Array.from({ length: areas }, (_, i) => i), year);
    const once = [...new Map(rows.map((r, i) => [r.Geography.endsWith(' together') ? r.Geography : i, r])).values()];
    const total = (list) => list.reduce((n, r) => n + Number(r[`Population_${year}`]), 0);
    assert.equal(total(once), people, year);
    if (year === '1926') continue;
    const said = `In Northern Ireland, ${divisions - areas} divisions, where ${Math.round(100 * total(rows.filter((r) => r.civ_fid === '')) / people)}% of people lived, are not on the map`;
    for (const e of entries.filter((x) => String(yearOf(x)) === year)) assert.ok(e.legendNote.includes(said), `${e.id}: ${said}`);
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

test('the Republic’s own maps keep their addresses and names', () => {
  const held = new Map([...entriesOf('history'), ...entriesOf('history-1926'), ...entriesOf('history-deds')].map((e) => [e.id, e.name]));
  for (const id of ['roi-1926-population-density-ded', 'roi-1951-population-density-ded', 'roi-1961-population-density-ded', 'roi-1966-population-density-ded', 'roi-1971-population-density-ded',
    'roi-1926-female-share-ded', 'roi-1911-1926-population-change-ded', 'roi-1961-1966-population-change-ded', 'roi-1966-1971-population-change-ded']) {
    assert.match(held.get(id) || '', /^[A-Z][a-z ]+ [\d a-z]+ \(by District Electoral Division\)$/, id);
  }
});
