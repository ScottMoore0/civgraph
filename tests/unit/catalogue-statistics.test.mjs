// One catalogue row a topic, its years and area types inside (scripts/build/catalogue/statistics.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rowTopic, withStatistics } from '../../scripts/build/catalogue/statistics.mjs';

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

test('a new topic gets a row under the heading of its theme; hidden statistics get none', () => {
  const src = source();
  src.subjects[1].themes = [{ id: 'homes', name: 'Homes and travel', themes: ['housing', 'travel'], topics: ['travel'] }, { id: 'people', name: 'People', themes: ['population'] }, { id: 'none', name: 'Nothing', themes: ['none'] }];
  const out = withStatistics(src, [people, stat('a', 'homes'), stat('t', 'travel', { theme: 'travel' }), stat('m', 'migrants', { theme: 'population', period: '2011–2021', year: undefined }), stat('z', 'zoo', { theme: 'animals' }), stat('off', 'x'), stat('h', 'y', { hidden: true })]);
  assert.deepEqual(out.subjects[1].themes, [
    { id: 'homes', name: 'Homes and travel', series: ['census-statistics-travel', 'census-statistics-homes'] },
    { id: 'people', name: 'People', series: ['census-statistics-people', 'census-statistics-migrants'] },
    { id: 'other', name: 'Other statistics', series: ['census-statistics-zoo'] }
  ]);
  assert.deepEqual(out.subjects[1].series, out.subjects[1].themes.flatMap((t) => t.series));
  const row = out.series.find((s) => s.id === 'census-statistics-migrants');
  assert.equal(row.name, 'Label of migrants');
  assert.deepEqual(row.labels, { m: '2011–2021, by Ward 2014' });
  assert.deepEqual(row.moreYears, { m: [2021] });
  assert.deepEqual(out.series[0], source().series[0]);
});

test('change maps, other ages and new questions share the row of their topic, and say so', () => {
  const topics = new Set(['work', 'work-16-74', 'work-16-74-change', 'roi-faith', 'roi-faith-2022', 'no-car', 'roi-no-car-change', 'roi-work', 'lost-change']);
  assert.deepEqual(['work-16-74', 'work-16-74-change', 'roi-faith-2022', 'roi-no-car-change', 'roi-work', 'lost-change'].map((t) => rowTopic(t, topics)), ['work', 'work', 'roi-faith', 'no-car', 'roi-work', 'lost-change']);
  const change = { year: undefined, areaType: 'DEA 2014' };
  const out = withStatistics(source(), [people, stat('a', 'homes'),
    stat('o', 'homes-16-74', { year: 2011, estimate: true }), stat('c', 'homes-change', { ...change, period: '2011–2021' }),
    stat('s', 'homes', { jurisdiction: 'roi', year: 2022 }), stat('n', 'homes-2022', { jurisdiction: 'roi', year: 2022, areaType: 'County' }), stat('d', 'roi-homes-change', { ...change, jurisdiction: 'roi', period: '2016–2022' })]);
  const homes = out.series.find((s) => s.id === 'census-statistics-homes');
  // The newest of each country leads, then each one's newest change: a closed row shows only the first few.
  assert.deepEqual(homes.members.map((id) => homes.labels[id]), ['NI 2021 (provisional), by Ward 2014', 'ROI 2022 (new question), by County', 'NI change 2011–2021, by DEA 2014', 'ROI change 2016–2022, by DEA 2014',
    'NI 2011 (aged 16–74, estimate), by Ward 2014', 'ROI 2022, by Ward 2014']);
  assert.deepEqual(homes.scopes, ['Northern Ireland', 'Republic of Ireland']);
});
