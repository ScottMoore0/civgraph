// A statistic's strip under the map and its facts on the Details page (packages/map/src/views/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { statisticFactsHtml } from '@civgraph/map/views/statistic-details.mjs';
import { statisticFlag, statisticKeyHtml, statisticStripHtml } from '@civgraph/map/views/statistic-strip.mjs';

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

test('the Details page links every boundary map, the source table, the licence and the figures', () => {
  const html = statisticFactsHtml({ year: 2022, areaType: 'Electoral Division 2022', table: 'F1001', source: { title: 'CSO Census 2022', url: 'https://example.org/t' } }, {
    boundaries: [{ id: 'eds-a', name: 'Connacht' }, { id: 'eds-b', name: 'Ulster' }], licence: { name: 'CC BY', url: 'https://example.org/l' }, notes: ['A <note>'], files: [{ name: 'x.csv', url: 'https://example.org/x.csv' }]
  });
  for (const part of ['Boundary maps', 'data-statistic-boundary="eds-a"', 'data-statistic-boundary="eds-b"', '>CSO Census 2022, F1001</a>', 'https://example.org/l', 'A &lt;note&gt;', 'href="https://example.org/x.csv" download']) assert.ok(html.includes(part), part);
  assert.ok(!statisticFactsHtml({ period: '1971–1981' }, { boundaries: [], licence: null, notes: [], files: [] }).includes('Licence'));
});
