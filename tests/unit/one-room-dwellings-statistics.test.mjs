// One room dwellings by county, 1901 to 2016 (data/database/data-entries/one-room-dwellings.json), from the
// CSO's table CNA06 by scripts/ingest/census/one_room_dwellings.py: the table's totals, that every area of
// each map has its county's figure, and that dwellings are kept apart from the people of HCA13.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv, statisticUnit } from '@civgraph/map/census-overlay.mjs';
import { statisticRanks } from '@civgraph/map/statistic-ranks.mjs';
import { REPO_PATHS, REPO_ROOT } from '@civgraph/config/node';
import { topicsOf } from '../helpers/statistic-topics.mjs';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const entries = JSON.parse(read('data/database/data-entries/one-room-dwellings.json')).dataEntries;
const rowsOf = (entry) => parseCsv(read(entry.csv)).rows;

// CNA06, All private households, State.
const STATE = { 1901: 67846, 1911: 51451, 1926: 46902, 1936: 43258, 1946: 34365, 1961: 15393, 1966: 15206, 1971: 17074,
  1981: 18858, 1986: 17705, 1991: 14476, 2002: 18081, 2006: 20893, 2011: 23058, 2016: 23752 };

test('one statistic a census of the table, each the table\'s own count and wording', () => {
  assert.deepEqual(entries.map((e) => e.year), Object.keys(STATE).map(Number));
  for (const e of entries) {
    assert.equal(e.topicLabel, 'One room dwellings in permanent private households');
    assert.equal(e.unit, 'count');
    assert.equal(statisticUnit(e), 'dwellings');
    assert.equal(e.table, 'CNA06');
    assert.equal(e.description, '');
    assert.equal(e.source.licence.short, 'CC BY 4.0');
    assert.deepEqual(e.breaks, entries[0].breaks);
  }
});

test('the counties, each once, add up to the State at every census', () => {
  for (const e of entries) {
    const once = new Map(rowsOf(e).map((r) => [r.Geography, Number(r[e.valueColumn])]));
    assert.equal([...once.values()].reduce((a, b) => a + b, 0), STATE[e.year], e.id);
    assert.equal(once.size, e.year === 2016 ? 26 : 27, `${e.id}: Tipperary is two counties until 2014`);
    // The Details page's figure for the whole place, where a city and its county are one area.
    assert.equal(statisticRanks(e, new Map([[e.csv, rowsOf(e)]])).overall, STATE[e.year].toLocaleString('en-GB'), e.id);
  }
});

test('a city, and each council of Dublin, shows its county\'s figure, and the key says so', () => {
  const e = entries.find((x) => x.year === 2016);
  const of = (name) => rowsOf(e).find((r) => r.Authority === name)[e.valueColumn];
  for (const name of ['DUBLIN CITY COUNCIL', 'FINGAL COUNTY COUNCIL', 'SOUTH DUBLIN COUNTY COUNCIL', 'DUN LAOGHAIRE-RATHDOWN COUNTY COUNCIL']) assert.equal(of(name), '13816', name);
  assert.equal(of('CORK CITY COUNCIL'), of('CORK COUNTY COUNCIL'));
  for (const x of entries) assert.match(x.legendNote, /^Dwellings, not people\. The table counts a (city|county borough) with its county/);
});

test('every area of the 26 counties on each map has its figure', () => {
  const north = /^(ARMAGH|DOWN|BELFAST|ANTRIM|TYRONE|LONDONDERRY|FERMANAGH) /;
  const indexes = path.join(REPO_ROOT, path.dirname(REPO_PATHS.layerMetadata), 'feature-indexes');
  let checked = 0;
  for (const e of entries) {
    const file = path.join(indexes, `${e.geography}-vector.json`);
    if (!existsSync(file)) continue;
    checked += 1;
    const names = JSON.parse(readFileSync(file, 'utf8')).items.map((item) => item.name).filter((name) => !north.test(name));
    assert.deepEqual(rowsOf(e).map((r) => r.Authority).sort(), names.sort(), e.id);
  }
  // The editions without a feature index (1931, 1957, 1966, 1986, 2008) were checked against their tiles when the CSVs were made.
  assert.equal(checked, 8);
});

test('1911: the homes of CNA06 are the one-room tenements of HCA13, county by county; its people are another measure', () => {
  const homes = new Map();
  const rows = parseCsv(read('data/census/derived/ireland-1911-ded.csv')).rows;
  for (const r of rows) {
    const county = { "King's County": 'Offaly', "Queen's County": 'Laois' }[r.County] || r.County;
    homes.set(county, (homes.get(county) || 0) + Number(r.One_room_homes));
  }
  const e = entries.find((x) => x.year === 1911);
  const once = new Map(rowsOf(e).map((r) => [r.Geography, Number(r[e.valueColumn])]));
  once.set('Tipperary', once.get('North Tipperary') + once.get('South Tipperary'));
  once.delete('North Tipperary');
  once.delete('South Tipperary');
  assert.equal(once.size, 26);
  for (const [county, count] of once) assert.equal(homes.get(county), count, county);
  const catalogue = JSON.parse(read('data/catalogue/catalogue.json'));
  const row = topicsOf(catalogue).find((t) => t.id === 'census-statistics-one-room-homes');
  assert.deepEqual(row.measures, ['People living in one-room homes', 'One room dwellings in permanent private households']);
  assert.deepEqual(row.members.filter((m) => m.measure === 0).map((m) => m.id), ['ireland-1911-one-room-homes-ded']);
  assert.equal(row.members.filter((m) => m.measure === 1).length, entries.length);
});
