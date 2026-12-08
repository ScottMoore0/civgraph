// One catalogue row a topic, its years and area types inside (scripts/build/catalogue/statistics.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { withStatistics } from '../../scripts/build/catalogue/statistics.mjs';

const stat = (id, topic, change = {}) => ({ id, topic, topicLabel: `Label of ${topic}`, theme: 'housing', year: 2021, areaType: 'Ward 2014', jurisdiction: 'ni', ...change });
const source = () => ({
  subjects: [{ id: 'water', series: ['rivers'] }, { id: 'census-statistics', series: ['census-statistics-people', 'census-statistics-homes'] }],
  series: [
    { id: 'rivers', name: 'Rivers', subject: 'water', arrangement: 'set', members: ['rivers-1'] },
    { id: 'census-statistics-homes', name: 'Homes', subject: 'census-statistics', arrangement: 'set', members: ['a'], labels: { a: '2021 (provisional), by Ward 2014' } },
    { id: 'census-statistics-people', name: 'People', subject: 'census-statistics', arrangement: 'set', members: ['p'] }
  ],
  hidden: [{ id: 'off' }]
});
const people = stat('p', 'people', { theme: 'population' });

test('a new statistic joins its topic\'s row: latest first, larger areas first', () => {
  const out = withStatistics(source(), [people, stat('a', 'homes'), stat('b', 'homes', { year: 2011, areaType: 'Small Area 2011' }), stat('c', 'homes', { areaType: 'LGD 2014' }), stat('d', 'homes', { areaType: 'Data Zone 2021' })]);
  const homes = out.series.find((s) => s.id === 'census-statistics-homes');
  assert.deepEqual(homes.members, ['c', 'a', 'd', 'b']);
  assert.deepEqual(homes.members.map((id) => homes.labels[id]), ['2021, by LGD 2014', '2021 (provisional), by Ward 2014', '2021, by Data Zone 2021', '2011, by Small Area 2011']);
  assert.equal(homes.scope, 'Northern Ireland');
  assert.equal(out.series.length, 3);
});

test('a topic in both jurisdictions is one row, each map saying which', () => {
  const out = withStatistics(source(), [people, stat('r', 'homes', { jurisdiction: 'roi', year: 2022, areaType: 'Small Area 2022' }), stat('a', 'homes')]);
  const homes = out.series.find((s) => s.id === 'census-statistics-homes');
  assert.equal(homes.scope, 'Ireland');
  assert.deepEqual(homes.members.map((id) => homes.labels[id]), ['NI 2021 (provisional), by Ward 2014', 'ROI 2022, by Small Area 2022']);
});

test('a new topic gets a row after its theme\'s rows; hidden statistics get none', () => {
  const out = withStatistics(source(), [people, stat('a', 'homes'), stat('t', 'travel', { theme: 'travel' }), stat('m', 'migrants', { theme: 'population', period: '2011–2021', year: undefined }), stat('off', 'x'), stat('h', 'y', { hidden: true })]);
  assert.deepEqual(out.subjects[1].series, ['census-statistics-people', 'census-statistics-migrants', 'census-statistics-homes', 'census-statistics-travel']);
  const row = out.series.find((s) => s.id === 'census-statistics-migrants');
  assert.equal(row.name, 'Label of migrants');
  assert.deepEqual(row.labels, { m: '2011–2021, by Ward 2014' });
  assert.deepEqual(row.moreYears, { m: [2021] });
  assert.deepEqual(out.series[0], source().series[0]);
});
