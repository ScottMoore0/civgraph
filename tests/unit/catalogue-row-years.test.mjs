/**
 * The span a catalogue row shows and the words that set its maps apart
 * (scripts/build/catalogue/row-years.mjs), after Phelim Birch's review of Nov-Dec 2026
 * (owner-approved 20 Dec 2026).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentLabel, editionYears, fullNames, rowYears } from '../../scripts/build/catalogue/row-years.mjs';
import { mapTitle, rowCitation, shownCount, rowSpan } from '@civgraph/map/catalogue/row-model.mjs';
import { mapDate } from '@civgraph/map/catalogue/util.js';

test('a row has a span only when every one of its maps is dated', () => {
  assert.deepEqual(rowYears({ maps: [2019, 2014, 2009] }), { years: [2009, 2019] });
  assert.deepEqual(rowYears({ maps: [2016, null] }), {});
  assert.deepEqual(rowYears({ maps: [] }), {});
});

test('a version newer than its map is in the span; a version of the same year or of no date is not', () => {
  // The bus stops of April 2026 beside those of January 2018: the row reads 2018–2026, not 2018–2025.
  const bus = [{ id: 'stops-2018', year: 2018 }, { id: 'stops-2026', year: 2026 }, { id: 'routes', year: 2025 }];
  assert.deepEqual(rowYears({ maps: editionYears(bus, { 'stops-2026': 'stops-2018' }) }), { years: [2018, 2026] });
  // A large-scale drawing of the same year, and one whose map has no date, add nothing.
  assert.deepEqual(editionYears([{ id: 'pc-2008', year: 2008 }, { id: 'pc-50k', year: 2008 }], { 'pc-50k': 'pc-2008' }), [2008]);
  assert.deepEqual(editionYears([{ id: 'gsi', year: null }, { id: 'gsi-150k', year: 2021 }], { 'gsi-150k': 'gsi' }), [null]);
  assert.deepEqual(editionYears([{ id: 'ni', year: 1885 }, { id: 'ni-part', year: null }], { 'ni-part': 'ni' }), [1885]);
});

test('the Bus Routes & Stops row runs to its newest edition, 2026 (built catalogue)', async () => {
  const { readFileSync } = await import('node:fs');
  const catalogue = JSON.parse(readFileSync(new URL('../../data/catalogue/catalogue.json', import.meta.url), 'utf8'));
  const bus = catalogue.series.find((/** @type {{ id: string }} */ s) => s.id === 'rail-and-public-transport-bus');
  assert.deepEqual(bus.years, [2018, 2026]);
  // Phelim Birch, 4 Dec 2026: "NI only category". Its stops reach a few places over the border
  // (about 70 of 17,628 in 2026), so the row is Northern Ireland's, not all-island.
  assert.equal(bus.scope, 'Northern Ireland');
});

test('maps still to be added are not in the span, unless the row has no map yet', () => {
  assert.deepEqual(rowYears({ maps: [2019, 2009], todo: [1998] }), { years: [2009, 2019] });
  assert.deepEqual(rowYears({ maps: [], todo: [1936, 1956] }), { years: [1936, 1956] });
});

test('a map still in force ends the span at the present and is marked current', () => {
  assert.deepEqual(rowYears({ maps: [1977, 1915], current: true }), { years: [1915, 1977], present: true });
  assert.equal(rowSpan([1915, 1977], true), '1915–present');
  assert.equal(rowSpan([1915, 1977]), '1915–1977');
  assert.equal(rowSpan([1977, 1977]), '1977');
  assert.equal(rowSpan(undefined), '');
  assert.equal(currentLabel('1977', true), '1977 (current)');
  assert.equal(currentLabel('2023 (current)', true), '2023 (current)');
  assert.equal(currentLabel('1957', false), '1957');
});

test('a span the curator gives wins: the years a plan covers, or a first year before the first map', () => {
  assert.deepEqual(rowYears({ maps: [2022, 2014], range: [2014, 2028] }), { years: [2014, 2028] });
  assert.deepEqual(rowYears({ maps: [null, null], range: [2014, 2028] }), { years: [2014, 2028] });
  assert.deepEqual(rowYears({ maps: [2023], range: [1921, 'present'] }), { years: [1921, 2023], present: true });
});

test('a map drawn for more years than its own widens the span', () => {
  assert.deepEqual(rowYears({ maps: [2011, 2019], more: [2024] }), { years: [2011, 2024] });
});

test('rows of one name are told apart by place, by pre-partition, and by section when the place is the same', () => {
  const row = (/** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ scope, section = 'Boundaries', /** @type {number | undefined} */ until = undefined) => ({ id, name, scope, section, until });
  const names = fullNames([
    row('a', 'Administrative Counties', 'Northern Ireland'), row('b', 'Administrative Counties', 'Ireland', 'Boundaries', 1920),
    row('c', 'Administrative Counties', 'Republic of Ireland'), row('d', 'Geology', 'Ireland'), row('e', 'Geology', 'Ireland', 'Places'),
    row('f', 'Wards', 'Northern Ireland'),
  ]);
  assert.equal(names.get('a'), 'Administrative Counties (Northern Ireland)');
  assert.equal(names.get('b'), 'Administrative Counties (pre-partition)');
  assert.equal(names.get('d'), 'Geology (Boundaries)');
  assert.equal(names.get('e'), 'Geology (Places)');
  assert.equal(names.has('f'), false);
});

test("a map's title: the row's full name, the map's own row name, or its own name alone", () => {
  const row = (/** @type {any} */ extra) => ({ id: 'r', name: 'Electoral Divisions', kind: 'Boundary', members: [{ id: 'x', label: '2019' }, { id: 'y', label: '1994', rowName: 'District Electoral Divisions/Wards' }], ...extra });
  assert.equal(mapTitle(row({}), 'x'), 'Electoral Divisions, 2019');
  assert.equal(mapTitle(row({}), 'y'), 'District Electoral Divisions/Wards, 1994');
  assert.equal(mapTitle(row({ fullName: 'Electoral Divisions (Republic of Ireland)' }), 'x'), 'Electoral Divisions (Republic of Ireland), 2019');
  assert.equal(mapTitle(row({ ownNames: true, members: [{ id: 'x', label: 'Garda Regions' }, { id: 'y', label: 'Garda Divisions' }] }), 'x'), 'Garda Regions');
});

test('a map goes by the name Phelim Birch\'s document gives it, where its row and label do not make it (27 Dec 2026)', () => {
  const row = /** @type {any} */ ({ id: 'r', name: 'Dáil Éireann Constituencies', kind: 'Boundary', members: [{ id: 'x', label: '2023 (current)', title: 'Dáil Constituencies, 2023 (current)' }, { id: 'y', label: '1959' }] });
  assert.equal(mapTitle(row, 'x'), 'Dáil Constituencies, 2023 (current)');
  assert.equal(mapTitle(row, 'y'), 'Dáil Éireann Constituencies, 1959');
});

test("the Republic's Administrative Counties go by the names Phelim Birch's lists give each period (owner, 23 Dec 2026, item 1h)", async () => {
  const { readFileSync } = await import('node:fs');
  const catalogue = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
  const row = catalogue.series.find((/** @type {any} */ s) => s.id === 'local-government-local-authorities');
  const title = (/** @type {string} */ id) => mapTitle(row, id);
  assert.equal(title('local-authorities-1921'), 'Administrative Counties (Southern Ireland/Irish Free State), 1921');
  assert.equal(title('local-authorities-1927'), 'Administrative Counties (Irish Free State), 1927');
  assert.equal(title('local-authorities-1930'), 'Administrative Counties (Irish Free State), 1930');
  assert.equal(title('local-authorities-1931'), 'Administrative Counties (Irish Free State/\u00c9ire), 1931');
  assert.equal(title('local-authorities-1941'), 'Administrative Counties (\u00c9ire), 1941');
  assert.equal(title('local-authorities-1942'), 'Administrative Counties (\u00c9ire), 1942');
  assert.equal(title('local-authorities-1944'), 'Administrative Counties (\u00c9ire/Republic of Ireland), 1944');
  assert.equal(title('local-authorities-1950'), 'Administrative Counties (Republic of Ireland), 1950', 'later maps keep the row name');
  // The addresses stay: the maps keep their ids, and so their slugs.
  assert.ok(['local-authorities-1921', 'local-authorities-1942'].every((id) => catalogue.maps[id]));
});

test('one feature is not counted, nor the features of a row that says so', () => {
  assert.equal(shownCount(1, {}), null);
  assert.equal(shownCount(32, {}), 32);
  assert.equal(shownCount(32, { noCount: true }), null);
  assert.equal(shownCount(null, {}), null);
});

test('a date of 1 January is the year alone, unless the map was in force from that day', () => {
  assert.equal(mapDate({ date: '1977-01-01' }), '1977');
  assert.equal(mapDate({ date: '1977-01-01', dateEffective: '1977-01-01' }), '01 Jan 1977');
});

test("a row's citation gives its span to the present", () => {
  assert.match(rowCitation(/** @type {any} */ ({ name: 'Counties', years: [1915, 1977], present: true, members: [] }), 'https://civgraph.net/maps', '20 Dec 2026'), /Counties \(1915–present\) \[map series\]/);
});

test('a map of a span of years reads as the span', () => {
  assert.equal(mapDate({ date: '2022', dateEnd: '2028' }), '2022–2028');
  assert.equal(mapDate({ date: '2004', dateEnd: '2006', dateAsAt: true }), '2004–2006');
  assert.equal(mapDate({ date: '2022' }), '2022');
});
