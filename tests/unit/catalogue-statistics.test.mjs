// One card (a catalogue row) a subject, its places, years and area types inside (scripts/build/catalogue/statistics.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rowTopic, withStatistics } from '../../scripts/build/catalogue/statistics.mjs';

const stat = (id, topic, change = {}) => ({ id, topic, topicLabel: `Label of ${topic}`, theme: 'housing', year: 2021, areaType: 'Ward 2014', jurisdiction: 'ni', ...change });
const AREAS = [['County', 1], ['LGD 2014', 1, 'Council'], ['DEA 2014', 2], ['Ward 2014', 3, 'Ward'], ['Data Zone 2021', 5, 'Small area, about 200 homes'], ['Small Area 2011', 5]].map(([type, size, name = type]) => ({ type, name, official: type, size }));
const source = () => ({
  subjects: [{ id: 'water', series: ['rivers'] }, { id: 'census-statistics', areas: AREAS, series: ['census-statistics-people', 'census-statistics-homes'] }],
  series: [
    { id: 'rivers', name: 'Rivers', subject: 'water', arrangement: 'set', members: ['rivers-1'] },
    { id: 'census-statistics-homes', name: 'Homes', subject: 'census-statistics', arrangement: 'set', members: ['a'] },
    { id: 'census-statistics-people', name: 'People', subject: 'census-statistics', arrangement: 'set', members: ['p'] }
  ],
  hidden: [{ id: 'off' }]
});
const people = stat('p', 'people', { theme: 'population' });

test('a new statistic joins its topic\'s card: the newest first, larger areas first, areas in plain words', () => {
  const out = withStatistics(source(), [people, stat('a', 'homes'), stat('b', 'homes', { year: 2011, areaType: 'Small Area 2011' }), stat('c', 'homes', { areaType: 'LGD 2014' }), stat('d', 'homes', { areaType: 'Data Zone 2021', estimate: true })]);
  const homes = out.series.find((s) => s.id === 'census-statistics-homes');
  assert.deepEqual(homes.members, ['c', 'a', 'd', 'b']);
  assert.deepEqual(homes.members.map((id) => homes.labels[id]), ['2021, by council', '2021, by ward', '2021 (estimate), by small area, about 200 homes', '2011, by small Area 2011']);
  assert.deepEqual(homes.members.map((id) => homes.at[id]), [[0, '2021', 1, 0], [0, '2021', 3, 0], [0, '2021', 4, 0, 'Estimate'], [0, '2011', 5, 0]]);
  assert.equal(homes.scope, 'Northern Ireland');
  assert.equal(out.series.length, 3);
});

test('a topic in both jurisdictions is one card, each map saying which', () => {
  const out = withStatistics(source(), [people, stat('r', 'homes', { jurisdiction: 'roi', year: 2022, areaType: 'County' }), stat('a', 'homes')]);
  const homes = out.series.find((s) => s.id === 'census-statistics-homes');
  assert.equal(homes.scope, 'Ireland');
  assert.deepEqual(homes.members.map((id) => homes.labels[id]), ['NI 2021, by ward', 'ROI 2022, by county']);
});

test('a new topic gets a card under the heading of its theme, after the statistics the heading lists; hidden statistics get none', () => {
  const src = source();
  src.subjects[1].themes = [{ id: 'homes', name: 'Homes and travel', themes: ['housing', 'travel'], statistics: [{ name: 'Label of travel', rows: ['census-statistics-travel'] }] }, { id: 'people', name: 'People', themes: ['population'] }, { id: 'none', name: 'Nothing', themes: ['none'] }];
  const out = withStatistics(src, [people, stat('a', 'homes'), stat('t', 'travel', { theme: 'travel' }), stat('m', 'migrants', { theme: 'population', period: '2011–2021', year: undefined }), stat('z', 'zoo', { theme: 'animals' }), stat('off', 'x'), stat('h', 'y', { hidden: true })]);
  assert.deepEqual(out.subjects[1].themes, [
    { id: 'homes', name: 'Homes and travel', series: ['census-statistics-travel', 'census-statistics-homes'] },
    { id: 'people', name: 'People', series: ['census-statistics-people', 'census-statistics-migrants'] },
    { id: 'other', name: 'Other statistics', series: ['census-statistics-zoo'] }
  ]);
  assert.deepEqual(out.subjects[1].series, out.subjects[1].themes.flatMap((t) => t.series));
  const row = out.series.find((s) => s.id === 'census-statistics-migrants');
  assert.equal(row.name, 'Label of migrants');
  assert.deepEqual(row.labels, { m: '2011–2021, by ward' });
  assert.deepEqual(row.moreYears, { m: [2021] });
  assert.deepEqual(out.series[0], source().series[0]);
});

test('change maps, other ages and new questions share the card of their topic, and say so', () => {
  const topics = new Set(['work', 'work-16-74', 'work-16-74-change', 'roi-faith', 'roi-faith-2022', 'no-car', 'roi-no-car-change', 'roi-work', 'lost-change']);
  assert.deepEqual(['work-16-74', 'work-16-74-change', 'roi-faith-2022', 'roi-no-car-change', 'roi-work', 'lost-change'].map((t) => rowTopic(t, topics)), ['work', 'work', 'roi-faith', 'no-car', 'roi-work', 'lost-change']);
  const change = { year: undefined, areaType: 'DEA 2014' };
  const out = withStatistics(source(), [people, stat('a', 'homes'),
    stat('o', 'homes-16-74', { topicLabel: 'Homes', year: 2011, estimate: true }), stat('c', 'homes-change', { ...change, period: '2011–2021' }),
    stat('s', 'homes', { jurisdiction: 'roi', year: 2022 }), stat('n', 'homes-2022', { jurisdiction: 'roi', year: 2022, areaType: 'County' }), stat('d', 'roi-homes-change', { ...change, jurisdiction: 'roi', period: '2016–2022' })]);
  const homes = out.series.find((s) => s.id === 'census-statistics-homes');
  assert.deepEqual(homes.members, ['a', 'o', 'c', 'n', 's', 'd']);
  assert.deepEqual(homes.at.o, [0, '2011', 3, 0, 'Aged 16–74; estimate']);
  assert.deepEqual([homes.at.c[3], homes.at.d[3]], [1, 1]);
  assert.match(homes.at.n[4], /new question in 2022$/i);
  assert.deepEqual(homes.scopes, ['Northern Ireland', 'Republic of Ireland']);
});

test('a curated card names its subject and takes in the topics of other censuses; a row it took in redirects', () => {
  const src = source();
  src.subjects[1].cards = [{ topic: 'people', name: 'Population', with: ['homes'], words: ['inhabitants'], pick: 'People' }];
  const out = withStatistics(src, [people, stat('a', 'homes', { year: 1911 })]);
  const card = out.series.find((s) => s.id === 'census-statistics-people');
  assert.deepEqual([card.name, card.members, card.aliases, card.pick], ['Population', ['p', 'a'], ['inhabitants'], 'People']);
  assert.equal(card.at.a[4], 'Label of homes');
  assert.deepEqual(out.seriesRedirects, { 'census-statistics-homes': 'census-statistics-people' });
});

test('a statistic of several rows joins them as measures: an id of its own, each old row redirects to it, each label names its measure', () => {
  const src = source();
  src.series.push({ id: 'census-statistics-flats', name: 'Homes: flats', subject: 'census-statistics', arrangement: 'set', members: ['f'] });
  src.subjects[1].series.push('census-statistics-flats');
  src.subjects[1].categories = [{ id: 'census', name: 'Census' }];
  src.subjects[1].themes = [{ id: 'census-housing', category: 'census', name: 'Housing', themes: ['housing'], statistics: [
    { id: 'census-statistics-homes-all', name: 'Homes', rows: ['census-statistics-homes', 'census-statistics-flats'] },
    { name: 'Residents', rows: ['census-statistics-people'] }] }];
  const out = withStatistics(src, [people, stat('a', 'homes'), stat('f', 'flats', { jurisdiction: 'roi', year: 2022, areaType: 'County' })]);
  const row = out.series.find((s) => s.id === 'census-statistics-homes-all');
  assert.deepEqual([row.name, row.members, row.measures, row.measure], ['Homes', ['a', 'f'], ['Homes', 'Flats'], { a: 0, f: 1 }]);
  assert.deepEqual(row.labels, { a: 'Homes, NI 2021, by ward', f: 'Flats, ROI 2022, by county' });
  assert.deepEqual(row.at, { a: [0, '2021', 3, 0], f: [1, '2022', 0, 0] });
  assert.deepEqual([row.scope, row.scopes], ['Ireland', ['Northern Ireland', 'Republic of Ireland']]);
  assert.deepEqual(row.formerly, { 'census-statistics-homes': 0, 'census-statistics-flats': 1 });
  assert.deepEqual(out.seriesRedirects, { 'census-statistics-homes': 'census-statistics-homes-all', 'census-statistics-flats': 'census-statistics-homes-all' });
  assert.ok(row.aliases.includes('Homes: flats'));
  assert.equal(out.series.some((s) => s.id === 'census-statistics-homes' || s.id === 'census-statistics-flats'), false);
  // A statistic of one row keeps the row and its id, under the statistic's name; the old name still finds it.
  const residents = out.series.find((s) => s.id === 'census-statistics-people');
  assert.deepEqual([residents.name, residents.aliases], ['Residents', ['People']]);
  assert.deepEqual(out.subjects[1].themes, [{ id: 'census-housing', name: 'Housing', category: 'census', series: ['census-statistics-homes-all', 'census-statistics-people'] }]);
  assert.deepEqual(out.subjects[1].categories, [{ id: 'census', name: 'Census' }]);
  assert.equal(out.statisticProblems, undefined);
  assert.equal(out.statisticsUnplanned, undefined);
});

test('the arrangement\'s mistakes are reported: a row that is none, a row in two statistics, two rows with no id, an id in use, a category that is none', () => {
  const run = (statistics, category = 'census') => {
    const src = source();
    src.subjects[1].categories = [{ id: 'census', name: 'Census' }];
    src.subjects[1].themes = [{ id: 'all', category, name: 'All', themes: ['housing', 'population'], statistics }];
    return withStatistics(src, [people, stat('a', 'homes')]);
  };
  const [homes, peopleRow] = ['census-statistics-homes', 'census-statistics-people'];
  assert.match(String(run([{ name: 'A', rows: ['census-statistics-nope'] }]).statisticProblems), /names census-statistics-nope, which is not a row/);
  assert.match(String(run([{ name: 'B', rows: [homes, peopleRow] }]).statisticProblems), /holds 2 rows but has no id/);
  assert.match(String(run([{ id: 'rivers', name: 'C', rows: [homes, peopleRow] }]).statisticProblems), /has the id rivers, which another row has/);
  const twice = run([{ name: 'D', rows: [homes] }, { name: 'E', rows: [homes] }]);
  assert.match(String(twice.statisticProblems), /census-statistics-homes is in two statistics/);
  // A row no statistic names is listed, under the series whose themes hold its entry's.
  assert.deepEqual(twice.statisticsUnplanned, [peopleRow]);
  assert.match(String(run([{ name: 'F', rows: [homes] }], 'nothing').statisticProblems), /category nothing/);
});
