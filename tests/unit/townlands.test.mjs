// The Townlands page (site/pages/townlands.html) and the statistics of the printed townland and parish tables
// (data/database/data-entries/history-townlands.json). The fixture is three townlands of Kildare: Ardree, whose books of
// 1851 and 1891 cover part of its ground or stand under a total that does not add up, and the two Abbeylands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseCsv, withPieces } from '@civgraph/core/csv.mjs';
import { REPO_ROOT } from '@civgraph/config/node';
import {
  TABLES, YEARS, bookDifferences, censusLines, change, findTownlands, landLines, readState, readTownlandKey, sourcePages, stateSearch, townlandKey,
} from '../../site/assets/pages/js/townlands-model.js';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const fixture = (table) => readFileSync(new URL(`../fixtures/townlands/kildare-${table}.csv`, import.meta.url), 'utf8');
const [people, houses, land, about] = TABLES.map((table) => parseCsv(fixture(table)).rows);
const of = (rows, id) => rows.find((row) => row.Id === id);
const entries = JSON.parse(read('data/database/data-entries/history-townlands.json')).dataEntries;

test('a townland has one key, and the address keeps it', () => {
  assert.equal(townlandKey('kildare', '5201'), 'tl-kildare-5201');
  assert.deepEqual(readTownlandKey('tl-kildare-5201'), { county: 'kildare', id: '5201' });
  for (const bad of ['tl-kildare', 'tl-Kildare-1', 'pc-BT9', 'tl-kildare-5201.0', null]) assert.equal(readTownlandKey(bad), null);
  assert.deepEqual(readState('?t=tl-kildare-5201'), { county: 'kildare', id: '5201', q: '' });
  assert.deepEqual(readState('?county=Kildare&q=abb'), { county: 'kildare', id: '', q: 'abb' });
  assert.deepEqual(readState('?county=../x'), { county: '', id: '', q: '' });
  for (const state of [{ county: 'kildare', id: '5201', q: '' }, { county: 'kildare', id: '', q: 'abb' }, { county: '', id: '', q: '' }]) assert.deepEqual(readState(stateSearch(state)), state);
});

test('a name is found from its first letters, then from any of them', () => {
  assert.deepEqual(findTownlands(people, 'abbey').map((row) => row.Parish), ['Castledermot', 'Clane']);
  assert.deepEqual(findTownlands(people, 'dree').map((row) => row.Geography), ['Ardree']);
  assert.equal(findTownlands(people, '').length, 3);
  assert.deepEqual(findTownlands(people, 'zz'), []);
  const again = [...people, { ...people[0], Id: '99999', Same_ground_as: `tl-kildare-${people[0]?.Id}` }];
  assert.equal(findTownlands(again, '').length, 3, 'a place the map draws twice is listed once');
  const pieces = withPieces([...people, { ...Object.fromEntries(Object.keys(people[0] || {}).map((c) => [c, ''])), Id: '99998', Geography: 'Part of Ardree', Part_of: 'tl-kildare-5201', Shared_with: 'Ardree' }]);
  assert.equal(findTownlands(pieces, '').length, 3, 'so is one it draws in pieces');
  assert.deepEqual([of(pieces, '99998').Geography, of(pieces, '99998').Population_1891, of(pieces, '99998').Shared_with], ['Part of Ardree', of(people, '5201').Population_1891, 'Ardree']);
  const some = withPieces([...people, { ...Object.fromEntries(Object.keys(people[0] || {}).map((c) => [c, ''])), Id: '99998', Population_1851: '7', Part_of: 'tl-kildare-5201' }]);
  assert.deepEqual([of(some, '99998').Population_1851, of(some, '99998').Population_1891], ['7', ''], 'a piece with figures of its own keeps them, and only them');
});

test('figures no check confirms are marked, and no change is drawn from them', () => {
  const lines = censusLines(of(people, '5201'), { ...of(houses, '5201'), Unclear: '1851 1861 1871' }, of(about, '5201'));
  assert.deepEqual(lines.map((l) => l.year), YEARS.slice(1), 'the book of 1851 has only part of Ardree, so 1841 has no line');
  assert.deepEqual(lines.filter((l) => l.houses.unclear).map((l) => l.year), [1851, 1861, 1871]);
  const doubtful = censusLines({ ...of(people, '5201'), Unclear: '1861 1871' }, of(houses, '5201'), of(about, '5201'));
  assert.deepEqual(doubtful.filter((l) => l.persons.unclear).map((l) => l.year), [1861, 1871]);
  assert.equal(lines.at(-1).persons.value, 173);
  assert.equal(lines.at(-1).males.value + lines.at(-1).females.value, 173);
  assert.equal(lines[1].males.value, null, 'no sexes were printed by townland for 1861');
  assert.equal(change(of(people, '5201'), 1841, 1851), null);
  assert.equal(change(of(people, '31345'), 1841, 1851), 5.6);
  const area = landLines({ ...of(land, '5201'), Acres_1851: '476.82', Unclear: 'area 1851' });
  assert.ok(area.find((l) => l.year === 1851).acres.unclear, 'a book that has 477 of its 800 acres');
  assert.equal(area.find((l) => l.year === 1851).perAcre, null);
  assert.ok(!area.find((l) => l.year === 1901).acres.unclear);
});

test('every figure has the page of its book', () => {
  const county = { name: 'Kildare', map: 'kildare-townlands', books: { 1851: { title: 'Census of Ireland 1851, County Kildare', url: 'https://example.org/a.pdf' } } };
  const pages = sourcePages(of(about, '31345'), county);
  assert.deepEqual(pages.map((p) => p.book), ['1851', '1891', '1901', '1911']);
  assert.deepEqual(pages[0].pages, [{ page: '11', url: 'https://example.org/a.pdf#page=11' }]);
  assert.equal(pages[2].pages[0].url, '', 'a book with no copy online has no link');
});

test('a townland whose county boundary has moved cites the other county\'s book', () => {
  const book = (name, url) => ({ name, map: '', books: { 1891: { title: `Census of Ireland 1891, County ${name}`, url } } });
  const counties = { clare: book('Clare', 'https://example.org/clare.pdf'), galway: book('Galway', 'https://example.org/galway.pdf') };
  const [first, second] = sourcePages({ Pages: '1891:12 1891@galway:52+53' }, counties.clare, counties);
  assert.deepEqual([first.book, first.pages[0].url], ['1891', 'https://example.org/clare.pdf#page=12']);
  assert.deepEqual([second.book, second.pages.map((p) => p.url)], ['1891 (County Galway)', ['https://example.org/galway.pdf#page=52', 'https://example.org/galway.pdf#page=53']]);
});

test('a page read in a second copy of a book links to that copy', () => {
  const county = { name: 'Cork', map: '', books: { 1891: { title: 'Census of Ireland 1891, County Cork', url: 'https://example.org/a.pdf' }, '1891b': { title: 'Census of Ireland 1891, County Cork', url: 'https://example.org/b.pdf' } } };
  const [first, second] = sourcePages({ Pages: '1891:141 1891b:266' }, county);
  assert.deepEqual([first.book, first.pages[0].url], ['1891', 'https://example.org/a.pdf#page=141']);
  assert.deepEqual([second.book, second.title, second.pages], ['1891', 'Census of Ireland 1891, County Cork', [{ page: '266', url: 'https://example.org/b.pdf#page=266' }]]);
});

test('the years two census books print differently are named', () => {
  assert.deepEqual(bookDifferences({ Books_differ: '1861: 7 in the 1891 book, 8 in the 1881 book; 1871: 89 in the 1891 book, 99 in the 1881 book' }),
    [{ year: '1861', book: '1891', people: 7 }, { year: '1861', book: '1881', people: 8 }, { year: '1871', book: '1891', people: 89 }, { year: '1871', book: '1881', people: 99 }]);
  assert.deepEqual(bookDifferences({ Books_differ: '' }), []);
});

test('the statistics: 32 counties each, one table a county, and columns the tables have', () => {
  const townlands = entries.filter((e) => e.areaType === 'Townland');
  const parishes = entries.filter((e) => e.areaType === 'Civil parish');
  assert.equal(townlands.length, 19);
  assert.equal(parishes.length, 12);
  const header = Object.fromEntries(TABLES.map((table) => [table, Object.keys(parseCsv(fixture(table)).rows[0])]));
  for (const entry of townlands) {
    assert.equal(entry.parts.length, 32, entry.id);
    assert.equal(new Set(entry.parts.map((p) => p.csv)).size, 32, entry.id);
    for (const part of entry.parts) assert.equal(part.joinKey, /antrim|armagh|down|fermanagh|londonderry|tyrone/.test(part.geography) ? 'TOWNLAND_ID' : 'OBJECTID', part.geography);
    const table = /-(people|houses|land)\.csv$/.exec(entry.csv)[1];
    for (const column of [entry.valueColumn, ...entry.tableColumns]) assert.ok(header[table].includes(column), `${entry.id}: no column ${column}`);
    // The approved pattern's words (owner, 24 Dec 2026; packages/core/src/owner-notes.mjs).
    assert.match(entry.noFigureNote, /^Blank townlands have no confirmed figure[.,]/, entry.id);
  }
});

for (const [what, file] of [['which printed lines are a townland\'s, and when a figure stands', 'history_townlands_test.py'], ['the readings made to fill gaps', 'history_townland_gaps_test.py']]) {
  test(`${what} (${file})`, (t) => {
    const run = spawnSync(process.env.CIVGRAPH_PYTHON || 'python', [path.join(REPO_ROOT, 'scripts/ingest/census', file)], { encoding: 'utf8' });
    if (run.error) return t.skip(`no python (${run.error.message})`);
    assert.equal(run.status, 0, run.stderr);
  });
}
