// A statistic's strip under the map and its facts on the Details page (packages/map/src/views/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv } from '@civgraph/core/csv.mjs';
import { statisticFactsHtml } from '@civgraph/map/views/statistic-details.mjs';
import { shortLimits, statisticFlag, statisticKeyHtml, statisticStripHtml } from '@civgraph/map/views/statistic-strip.mjs';

const stat = {
  id: 's', name: 'Homes with no car (Census 2021, by Ward)', title: 'Homes with no car, 2021', credit: 'NISRA', notes: ['Moved from wards by population.'], estimate: true, noFigure: true,
  classes: [{ colour: '#440154', from: '', label: '<10%', count: 1 }, { colour: '#FDE725', from: '10', label: '10%+', count: 12 }]
};

test('the strip prints each limit once, at its join, and keeps the exact ranges', () => {
  const html = statisticStripHtml([stat]);
  for (const part of ['title="&lt;10%: 1 area"', '<span class="visually-hidden">10%+: 12 areas</span>', '__limit" aria-hidden="true">10</span>', '>No figure<', '>NISRA<', '>Estimate</span>', 'data-statistic-key="s"', 'data-statistic-more="s"']) assert.ok(html.includes(part), part);
  assert.equal(html.match(/__limit"/g).length, 1, 'the first class starts nowhere');
  assert.ok(!html.includes('data-statistic-unfold') && !html.includes('data-behind'));
  const two = statisticStripHtml([{ ...stat, behind: true }, { ...stat, id: 't', estimate: false }], { folded: true });
  assert.equal(two.match(/data-behind/g).length, 1);
  assert.equal(two.match(/data-statistic-unfold/g).length, 2);
  assert.equal(two.match(/>Estimate</g).length, 1);
});

test('long limits are written in thousands on the bar, unless one would lose a digit', () => {
  const short = (...limits) => shortLimits(limits.map((from) => ({ colour: '#fff', from, label: from, count: 1 }))).map((cls) => cls.from);
  assert.deepEqual(short('', '7,500', '50,000', '1,250,000'), ['', '7.5k', '50k', '1.25m']);
  assert.deepEqual(short('', '−10,000', '0', '+10,000'), ['', '−10k', '0', '+10k']);
  assert.deepEqual(short('', '£140,000', '£200,000'), ['', '£140k', '£200k']);
  assert.deepEqual(short('', '12,345', '50,000'), ['', '12,345', '50,000']);
  assert.deepEqual(short('', '500', '2,500'), ['', '500', '2,500']);
});

test('a change marks its zero, and classes that are not limits are named in full', () => {
  const classes = ['', '−5', '0', '+5'].map((from) => ({ colour: '#fff', from, label: `${from} up`, count: 1 }));
  assert.match(statisticStripHtml([{ ...stat, classes }]), /__limit--zero" aria-hidden="true">0</);
  const named = statisticStripHtml([{ ...stat, classes: [{ colour: '#fff', label: 'Most deprived', count: 1 }] }]);
  assert.match(named, /__value" aria-hidden="true">Most deprived</);
  assert.ok(!named.includes('__limit"'));
});

test('an age limit, a new question or an estimate is a word on the strip, and the key says the rest', () => {
  const flag = (note, estimate = false) => statisticFlag({ ...stat, estimate, card: { name: 'x', choices: { note } } });
  assert.deepEqual([flag('Aged 16–74'), flag('With a disability; new question in 2022'), flag('Population of counties; estimate'), flag('Usual residents'), flag('')], ['Aged 16–74', 'New question', 'Estimate', 'Note', '']);
  assert.equal(flag('Aged 16–74', true), 'Aged 16–74, estimate');
  const key = statisticKeyHtml(stat);
  for (const part of ['Homes with no car, 2021', '&lt;10%', '10%+', 'No figure', 'Moved from wards by population.', 'NISRA']) assert.ok(key.includes(part), part);
});

test('printed figures that look wrong are fields and a small table, in the key and on the Details page', () => {
  const entry = { noteFields: [['boundaries', '1929'], ['notOnMap', 'Larne']], noteTable: { of: 'Electors', columns: ['asPrinted', 'calculated', '1965'], rows: [['Antrim', '554', '544', '']] } };
  const expected = ['<dt>Boundaries</dt><dd>1929</dd>', '<dt>Not on the map</dt><dd>Larne</dd>', '<caption>Electors</caption>', '<th scope="col">As printed</th><th scope="col">Calculated by Civgraph</th><th scope="col">1965</th>', '<th scope="row">Antrim</th><td>554</td><td>544</td><td>–</td>'];
  const details = statisticFactsHtml(entry, { boundaries: [], licence: null, notes: [], files: [] });
  const key = statisticKeyHtml({ ...stat, noteFacts: entry });
  for (const part of expected) { assert.ok(details.includes(part), part); assert.ok(key.includes(part), part); }
  assert.ok(!statisticKeyHtml(stat).includes('statistic-note'));
});

test('a map that leaves areas blank says how many, and why, as the owner approved (27 Dec 2026)', () => {
  const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
  const entry = (part, id) => JSON.parse(read(`data/database/data-entries/${part}.json`)).dataEntries.find((e) => e.id === id);
  const key = (part, id) => statisticKeyHtml({ ...stat, noteFacts: entry(part, id) });
  for (const [part, id, field, value] of [
    ['history-1821-1831', 'ireland-1821-population-density-parish', 'Blank', '181 of 2,422 parishes'],
    ['history-1821-1831', 'ireland-1831-population-density-parish', 'Blank', '97 of 2,422 parishes'],
    ['history-1659', 'ireland-1659-people-returned-parish', 'No return', 'Cavan, Galway, Mayo, Tyrone, Wicklow; parts of Cork and Meath'],
    ['history-1926', 'roi-1926-aged-65-returns-ded', 'Age not known', '120,531 people'],
    ['history-1926', 'roi-1926-under-15-returns-ded', 'Against the printed county figures', '0.27 points lower on average'],
  ]) assert.ok(key(part, id).includes(`<dt>${field}</dt><dd>${value}</dd>`), `${id}: ${field}`);
  // The count is the table's own: a parish with a figure has a row.
  for (const id of ['ireland-1821-population-density-parish', 'ireland-1831-population-density-parish']) {
    const { csv, noteFields } = entry('history-1821-1831', id);
    assert.equal(noteFields.find(([field]) => field === 'blank')[1], `${2422 - parseCsv(read(csv)).rows.length} of 2,422 parishes`);
  }
});

test('the 1961 rates beside the printed ones are worked out from the table', () => {
  const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
  const { noteTable } = JSON.parse(read('data/database/data-entries/census-seats.json')).dataEntries.find((e) => e.id === 'ni-1961-parliamentary-electors-stormont');
  const table = parseCsv(read('data/census/derived/ni-1961-stormont-constituency.csv')).rows;
  for (const [name, printed, calculated] of noteTable.rows) {
    const row = table.find((r) => r.Geography === name);
    assert.equal(row.Residence_per_1000, printed);
    assert.equal(String(Math.round(row.Electors_residence / row.Persons * 1000)), calculated);
  }
});

test('the Details page links every boundary map, the source table, the licence and the figures', () => {
  const html = statisticFactsHtml({ year: 2022, areaType: 'Electoral Division 2022', table: 'F1001', source: { title: 'CSO Census 2022', url: 'https://example.org/t' } }, {
    boundaries: [{ id: 'eds-a', name: 'Connacht' }, { id: 'eds-b', name: 'Ulster' }], licence: { name: 'CC BY', url: 'https://example.org/l' }, notes: ['A <note>'], files: [{ name: 'x.csv', url: 'https://example.org/x.csv' }]
  });
  for (const part of ['Boundary maps', 'data-statistic-boundary="eds-a"', 'data-statistic-boundary="eds-b"', '>CSO Census 2022, F1001</a>', 'https://example.org/l', 'A &lt;note&gt;', 'href="https://example.org/x.csv" download']) assert.ok(html.includes(part), part);
  assert.ok(!statisticFactsHtml({ period: '1971–1981' }, { boundaries: [], licence: null, notes: [], files: [] }).includes('Licence'));
});
