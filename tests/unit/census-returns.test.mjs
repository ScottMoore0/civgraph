// The 1901 and 1911 census returns by place: the statistics by electoral division
// (data/database/data-entries/history-returns.json), and the box a townland or division shows
// (packages/core/src/census-returns.mjs). Totals only: no name, no return, no figure of one person.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { countiesOf, countyReturns, findPlace, peopleOf, returnsGroups, returnsNotes, returnsTarget } from '@civgraph/core/census-returns.mjs';
import { censusReturnsHtml } from '@civgraph/map/views/census-returns.mjs';
import { REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const CSV = 'data/census/derived/ireland-1901-1911-returns-ded.csv';
const entries = JSON.parse(read('data/database/data-entries/history-returns.json')).dataEntries;
const { header, rows } = parseCsv(read(CSV));
const num = (row, column) => (row[column] === '' ? null : Number(row[column]));

test('every statistic names columns the CSV has, and says where a division is blank', () => {
  assert.equal(entries.length, 21);
  for (const entry of entries) {
    assert.equal(entry.csv, CSV);
    for (const column of [entry.valueColumn, ...entry.tableColumns, ...entry.parts.map((p) => p.csvKeyColumn)]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    assert.match(entry.legendNote, /blank/, entry.id);
    assert.equal(entry.source.licence.short, 'CC BY 4.0');
    if (entry.year !== 1911) assert.match(entry.legendNote, /The boundaries are those of 1911\./, entry.id);
  }
});

test('a row for each division of the 1911 map, once', () => {
  assert.equal(rows.length, 3673);
  for (const [province, count] of Object.entries({ connacht: 646, leinster: 1016, munster: 1072, ulster: 939 })) {
    const own = rows.map((r) => r[`fid_${province}`]).filter((fid) => fid !== '').map(Number).sort((a, b) => a - b);
    assert.deepEqual(own, Array.from({ length: count }, (_, i) => i), province);
  }
});

test('the returns match print: a division with figures is within 10% of its printed population, and Ireland within 4%', () => {
  for (const year of [1901, 1911]) {
    // A figure several divisions share is counted once.
    const once = new Map(rows.filter((r) => r[`People_${year}`] !== '').map((r) => [r[`Shown_with_${year}`] || r.DED, r]));
    const alone = [...once.values()].filter((r) => !r[`Shown_with_${year}`]);
    for (const r of alone) assert.ok(Math.abs(num(r, `People_${year}`) / num(r, `Population_${year}`) - 1) <= 0.1, `${year} ${r.DED}`);
    const close = alone.filter((r) => Math.abs(num(r, `People_${year}`) - num(r, `Population_${year}`)) <= Math.max(12, 0.03 * num(r, `Population_${year}`)));
    assert.ok(close.length / alone.length > 0.97, `${year}: ${close.length} of ${alone.length} within 3% or 12 people`);
    const people = [...once.values()].reduce((n, r) => n + num(r, `People_${year}`), 0);
    const printed = { 1901: 4458775, 1911: 4390219 }[year];
    assert.ok(people / printed > 0.955 && people <= printed * 1.01, `${year}: ${people}`);
  }
});

test('what is left out stays out: marriage in 1901, and nothing about illness or disability', () => {
  assert.ok(!header.some((column) => /Married.*1901|Single|Widow|Blind|Deaf|Infirm|Lunatic/i.test(column)), header.join());
  // The site has religion and reading of 1911 by division from print.
  assert.ok(!header.some((column) => /^(Catholic|Presbyterian|Cannot_read).*_1911$/.test(column)));
});

const FIELDS = ['people', 'homes', 'people_in_homes', 'roman_catholic', 'church_of_ireland', 'cannot_read', 'irish_and_english'];
const table = (...lines) => parseCsv([['Id', 'Kind', 'Name', 'Divisions', 'Shown_with', ...FIELDS].join(), ...lines].join('\n'));
const LEITRIM = countyReturns([
  table('37,townland,TULLY,LM1,,48,8,48,48,0,3,1', ',place,High Street,LM1,,238,50,238,182,33,38,4', ',place,Elsewhere,LM3,,1,1,1,1,0,0,0', ',division,Ballinamore,LM1,,1369,300,1369,1210,132,93,41'),
  table('37,townland,TULLY,LM1,,42,2,42,42,0,,0', '40,townland,Shared,LM1+LM2,,9,2,9,9,0,,0', ',division,Ballinamore,LM1,Ballinamore and Oughteragh,1389,270,1389,,,,41'),
]);
const DONEGAL = countyReturns([table('50547,townland,BALLYNACARRICK,DL1,,114,26,114,62,46,13,0'), table()]);
const INDEX = { counties: ['donegal', 'leitrim'], ni: { 5: 0 }, roi: { 37: 1, 50547: 0 }, divisions: { connacht: ['LM1:1', 'LM2:1'] } };
const find = (target) => findPlace(target, INDEX, countiesOf(target, INDEX).map((name) => ({ name, returns: name === 'leitrim' ? LEITRIM : DONEGAL })));

test('a feature is its place: by id and name, on a county map or a countrywide one', () => {
  const tully = find(returnsTarget('leitrim-townlands', { OBJECTID: 37, ENG_NAME_VALUE: 'TULLY' }));
  assert.equal(tully.place.name, 'TULLY');
  assert.equal(tully.key, 'tl-leitrim-37');
  assert.equal(find(returnsTarget('roi-townlands', { OBJECTID: 37, ENG_NAME_VALUE: 'Tully' })).key, 'tl-leitrim-37');
  // The id of Rathgar, Dublin is also a Donegal townland's: it must not show that townland's figures.
  assert.equal(find(returnsTarget('roi-townlands', { OBJECTID: 50547, ENG_NAME_VALUE: 'Rathgar' })), null);
  // In the north the id is OSNI's, not the map's own row number.
  assert.deepEqual(returnsTarget('ni-townlands', { OBJECTID: 1, TOWNLAND_I: 3231, TownlandNa: 'White House' }), { kind: 'townland', id: '3231', name: 'White House', side: 'ni' });
  for (const map of ['ni-townlands-1844', 'baronies', 'eds-connacht-1926', undefined]) assert.equal(returnsTarget(map, { OBJECTID: 37, civ_fid: 0 }), null);
});

test('a division lists its townlands and streets, and those it is filed with', () => {
  const { place, within, fields } = find(returnsTarget('eds-connacht-1911', { civ_fid: 0 }));
  assert.equal(place.name, 'Ballinamore');
  assert.deepEqual(within.map((p) => p.name), ['High Street', 'Shared', 'TULLY']);
  assert.deepEqual(returnsNotes(place), ['1911: one figure for Ballinamore and Oughteragh.']);
  // A division's figures say where each is from (owner, 24 Dec 2026, the structured-labels table, 38): 1911's religion and reading are the printed census's.
  const groups = returnsGroups(place, fields, (value) => String(value), 'division');
  for (const group of groups) for (const row of group.rows) assert.equal(row.source, ['Religion', 'Reading, aged 9 and over'].includes(group.title) ? '1901 returns, 1911 printed census' : 'Census returns', `${group.title}: ${row.label}`);
});

test('figures: "No figure" in the cell for none, no row where nobody is counted, no subject without figures', () => {
  const tully = LEITRIM.townlands.get('37');
  const groups = returnsGroups(tully, FIELDS, (value, decimals = 0) => value.toFixed(decimals));
  const of = (title) => groups.find((g) => g.title === title)?.rows;
  assert.deepEqual(of('People'), [{ label: 'People', texts: ['48', '42'] }, { label: 'Homes', texts: ['8', '2'] }, { label: 'People per home', texts: ['6.0', '21.0'] }]);
  assert.deepEqual(of('Religion'), [{ label: 'Roman Catholic', texts: ['48', '42'] }]);
  assert.deepEqual(of('Reading, aged 9 and over'), [{ label: 'Cannot read', texts: ['3', 'No figure'] }]);
  assert.equal(of('Birthplace'), undefined);
  // A small place's homes are its Homes row, not a note; a place with no figures has its people's row, with none.
  assert.deepEqual(returnsNotes(tully), []);
  assert.deepEqual(returnsGroups({ name: 'Empty', divisions: [], shownWith: {} }, FIELDS, String), [{ title: 'People', rows: [{ label: 'People', texts: ['No figure', 'No figure'] }] }]);
  assert.deepEqual(peopleOf(LEITRIM.places.get('LM1|High Street'), FIELDS), [238, null]);
});

test('the box escapes what it is given, and credits the archive', () => {
  const html = censusReturnsHtml({ groups: [{ title: 'People', rows: [{ label: 'People', texts: ['1', '2'] }] }], name: '<b>', notes: ['a & b'], within: [{ name: "O'Brien's <Row>", people: ['3', '–'] }], page: '/pages/townlands?t=tl-leitrim-37' });
  assert.ok(html.includes('&lt;b&gt;') && html.includes('a &amp; b') && html.includes('&lt;Row&gt;') && !html.includes('<Row>'));
  assert.ok(html.includes('<a href="/pages/townlands?t=tl-leitrim-37">'));
  assert.match(html, /The National Archives, Ireland, 1901 and 1911 censuses<\/a>, <a [^>]*>CC BY 4\.0<\/a>\. Totals calculated by Civgraph\./);
});
