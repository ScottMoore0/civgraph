// A statistic's key in the map legend and its facts on the Details page (packages/map/src/views/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { legendBodyHtml, legendSummaryText } from '@civgraph/map/views/legend-view.mjs';
import { statisticFactsHtml } from '@civgraph/map/views/statistic-details.mjs';

const stat = {
  id: 's', name: 'Homes with no car (Census 2021, by Ward)', title: 'Homes with no car, 2021', credit: 'NISRA', notes: ['Moved from wards by population.'], estimate: true, noFigure: true,
  classes: [{ colour: '#440154', label: '<10%', count: 1 }, { colour: '#FDE725', label: '10%+', count: 12 }]
};
const body = (statistics) => legendBodyHtml({ election: null, statistics, layers: [], showLayers: false, approximate: [], electionMapId: null });

test('the legend gives the ranges, the credit, the note and the way to the Details page', () => {
  const html = body([stat]);
  for (const part of ['&lt;10%', '10%+', '>NISRA<', '>No figure<', '<summary>Estimate</summary>', 'Moved from wards by population.', 'data-legend-details="s"', 'title="1 area"', 'title="12 areas"']) assert.ok(html.includes(part), part);
  assert.ok(!html.includes('test2-map-legend__heading'), 'a lone statistic is named by the summary');
  assert.equal(legendSummaryText(null, [stat]), 'Homes with no car, 2021');
  assert.equal(body([stat, { ...stat, id: 't', notes: [], estimate: false, noFigure: false }]).match(/__heading/g).length, 2);
  assert.ok(!body([{ ...stat, notes: [] }]).includes('<details'));
});

test('the Details page links every boundary map, the source table, the licence and the figures', () => {
  const html = statisticFactsHtml({ year: 2022, areaType: 'Electoral Division 2022', table: 'F1001', source: { title: 'CSO Census 2022', url: 'https://example.org/t' } }, {
    boundaries: [{ id: 'eds-a', name: 'Connacht' }, { id: 'eds-b', name: 'Ulster' }], licence: { name: 'CC BY', url: 'https://example.org/l' }, notes: ['A <note>'], files: [{ name: 'x.csv', url: 'https://example.org/x.csv' }]
  });
  for (const part of ['Boundary maps', 'data-statistic-boundary="eds-a"', 'data-statistic-boundary="eds-b"', '>CSO Census 2022, F1001</a>', 'https://example.org/l', 'A &lt;note&gt;', 'href="https://example.org/x.csv" download']) assert.ok(html.includes(part), part);
  assert.ok(!statisticFactsHtml({ period: '1971–1981' }, { boundaries: [], licence: null, notes: [], files: [] }).includes('Licence'));
});
