// The statistics' arrangement (scripts/build/catalogue/statistics.mjs): one card a topic, its places,
// years and area types inside (withTopics), and one row a series, its topics inside (withStatistics).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rowTopic, withSeriesRows, withStatistics, withTopics } from '../../scripts/build/catalogue/statistics.mjs';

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
  const out = withTopics(source(), [people, stat('a', 'homes'), stat('b', 'homes', { year: 2011, areaType: 'Small Area 2011' }), stat('c', 'homes', { areaType: 'LGD 2014' }), stat('d', 'homes', { areaType: 'Data Zone 2021', estimate: true })]);
  const homes = out.series.find((s) => s.id === 'census-statistics-homes');
  assert.deepEqual(homes.members, ['c', 'a', 'd', 'b']);
  assert.deepEqual(homes.members.map((id) => homes.labels[id]), ['2021, by council', '2021, by ward', '2021 (estimate), by small area, about 200 homes', '2011, by small Area 2011']);
  assert.deepEqual(homes.members.map((id) => homes.at[id]), [[0, '2021', 1, 0], [0, '2021', 3, 0], [0, '2021', 4, 0, 'Estimate'], [0, '2011', 5, 0]]);
  assert.equal(homes.scope, 'Northern Ireland');
  assert.equal(out.series.length, 3);
});

test('a proper name at the start of an area keeps its capital', () => {
  const out = withTopics(source(), [people, stat('a', 'homes', { year: 1937, areaType: 'Stormont constituency' }), stat('b', 'homes', { year: 1951, areaType: 'Westminster constituency' }), stat('c', 'homes', { areaType: 'Garda division' })]);
  const homes = out.series.find((s) => s.id === 'census-statistics-homes');
  assert.deepEqual(Object.values(homes.labels).sort(), ['1937, by Stormont constituency', '1951, by Westminster constituency', '2021, by Garda division']);
});

test('a topic in both jurisdictions is one card, each map saying which', () => {
  const out = withTopics(source(), [people, stat('r', 'homes', { jurisdiction: 'roi', year: 2022, areaType: 'County' }), stat('a', 'homes')]);
  const homes = out.series.find((s) => s.id === 'census-statistics-homes');
  assert.equal(homes.scope, 'Ireland');
  assert.deepEqual(homes.members.map((id) => homes.labels[id]), ['NI 2021, by ward', 'ROI 2022, by county']);
});

test('a new topic gets a card under the heading of its theme, after the statistics the heading lists; hidden statistics get none', () => {
  const src = source();
  src.subjects[1].themes = [{ id: 'homes', name: 'Homes and travel', themes: ['housing', 'travel'], statistics: [{ name: 'Label of travel', rows: ['census-statistics-travel'] }] }, { id: 'people', name: 'People', themes: ['population'] }, { id: 'none', name: 'Nothing', themes: ['none'] }];
  const out = withTopics(src, [people, stat('a', 'homes'), stat('t', 'travel', { theme: 'travel' }), stat('m', 'migrants', { theme: 'population', period: '2011–2021', year: undefined }), stat('z', 'zoo', { theme: 'animals' }), stat('off', 'x'), stat('h', 'y', { hidden: true })]);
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
  const out = withTopics(source(), [people, stat('a', 'homes'),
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
  src.subjects[1].cards = [{ topic: 'people', name: 'Population', with: ['homes'], words: ['inhabitants'] }];
  const out = withTopics(src, [people, stat('a', 'homes', { year: 1911 })]);
  const card = out.series.find((s) => s.id === 'census-statistics-people');
  assert.deepEqual([card.name, card.members, card.aliases], ['Population', ['p', 'a'], ['inhabitants']]);
  assert.equal(card.at.a[4], 'Label of homes');
  assert.deepEqual(out.seriesRedirects, { 'census-statistics-homes': 'census-statistics-people' });
});

test('a statistic of several rows joins them as measures: an id of its own, each old row redirects to it', () => {
  const src = source();
  src.series.push({ id: 'census-statistics-flats', name: 'Homes: flats', subject: 'census-statistics', arrangement: 'set', members: ['f'] });
  src.subjects[1].series.push('census-statistics-flats');
  src.subjects[1].categories = [{ id: 'census', name: 'Census' }];
  src.subjects[1].themes = [{ id: 'census-housing', category: 'census', name: 'Housing', themes: ['housing'], statistics: [
    { id: 'census-statistics-homes-all', name: 'Homes', rows: ['census-statistics-homes', 'census-statistics-flats'] },
    { name: 'Residents', rows: ['census-statistics-people'] }] }];
  const out = withTopics(src, [people, stat('a', 'homes'), stat('f', 'flats', { jurisdiction: 'roi', year: 2022, areaType: 'County' })]);
  const row = out.series.find((s) => s.id === 'census-statistics-homes-all');
  assert.deepEqual([row.name, row.members, row.measures, row.measure], ['Homes', ['a', 'f'], ['Homes', 'Flats'], { a: 0, f: 1 }]);
  assert.deepEqual(row.labels, { a: 'NI 2021, by ward', f: 'ROI 2022, by county' });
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
    return withTopics(src, [people, stat('a', 'homes')]);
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

/** Two series of a category: Housing of two topics (one of two measures), and People of one. */
const planned = () => {
  const src = source();
  src.series.push({ id: 'census-statistics-flats', name: 'Homes: flats', subject: 'census-statistics', arrangement: 'set', members: ['f'] });
  src.subjects[1].categories = [{ id: 'census', name: 'Census' }, { id: 'other', name: 'Other' }];
  src.subjects[1].cards = [{ topic: 'travel', name: 'Travel', words: ['bus'] }];
  src.subjects[1].themes = [
    { id: 'census-housing', category: 'census', name: 'Housing', themes: ['housing', 'travel'], statistics: [{ name: 'Travel', rows: ['census-statistics-travel'] }, { id: 'census-statistics-homes-all', name: 'Homes', rows: ['census-statistics-homes', 'census-statistics-flats'] }] },
    { id: 'census-people', category: 'census', name: 'Residents of a place', themes: ['population'], statistics: [{ name: 'Residents', rows: ['census-statistics-people'] }] },
  ];
  return src;
};
const PLANNED = [stat('p', 'people', { theme: 'population', table: 'MS-A01' }), stat('t', 'travel', { theme: 'travel', table: 'MS-I01' }), stat('a', 'homes', { table: 'MS-E01' }), stat('f', 'flats', { jurisdiction: 'roi', year: 2022, areaType: 'County', table: 'MS-E01' })];

test('a series of several topics is one row, and each topic and old row leads to it (Phelim Birch, 21 Dec 2026)', () => {
  const out = withStatistics(planned(), PLANNED);
  const row = out.series.find((s) => s.id === 'statistics-census-housing');
  assert.deepEqual([row.name, row.members, row.scope, row.scopes], ['Housing', ['t', 'a', 'f'], 'Ireland', ['Northern Ireland', 'Republic of Ireland']]);
  assert.deepEqual(row.topics.map((t) => [t.id, t.name, t.from]), [['census-statistics-travel', 'Travel', 0], ['census-statistics-homes-all', 'Homes', 1]]);
  assert.deepEqual(row.topics[0].aliases, ['bus']);
  // The measures run on from one topic to the next; an old measure row's links open on its measure.
  assert.deepEqual([row.measures, row.measure], [['Travel', 'Homes', 'Flats'], { t: 0, a: 1, f: 2 }]);
  assert.deepEqual(row.formerly, { 'census-statistics-homes': 1, 'census-statistics-flats': 2 });
  assert.deepEqual(row.at.f, [1, '2022', 0, 0]);
  assert.equal(out.seriesRedirects['census-statistics-homes-all'], 'statistics-census-housing');
  assert.equal(out.seriesRedirects['census-statistics-travel'], 'statistics-census-housing');
  assert.equal(out.seriesRedirects['census-statistics-flats'], 'census-statistics-homes-all');
  // A series of one topic keeps the topic's id, under the series' name.
  const one = out.series.find((s) => s.id === 'census-statistics-people');
  assert.deepEqual([one.name, one.topics.map((t) => t.name)], ['Residents of a place', ['Residents']]);
  assert.equal('census-statistics-people' in out.seriesRedirects, false);
  // The category lists its rows; one with none is left out. No row is left for a topic.
  assert.deepEqual(out.subjects[1].categories, [{ id: 'census', name: 'Census', series: ['statistics-census-housing', 'census-statistics-people'] }]);
  assert.deepEqual(out.subjects[1].series, ['statistics-census-housing', 'census-statistics-people']);
  assert.equal(out.subjects[1].themes, undefined);
  assert.deepEqual(out.series.map((s) => s.id).sort(), ['census-statistics-people', 'rivers', 'statistics-census-housing']);
  // Three statistics from three tables, one of them used twice.
  assert.equal(out.subjects[1].tables, 3);
  assert.equal(out.statisticProblems, undefined);
});

test('a row of maps in the arrangement stays the row it is, and an arrangement with no series is left alone', () => {
  const src = planned();
  src.subjects[1].themes.push({ id: 'other-rivers', category: 'other', name: 'Rivers', themes: [], statistics: [{ name: 'Rivers', rows: ['census-statistics-rivers'] }] });
  src.series.push({ id: 'census-statistics-rivers', name: 'Rivers', subject: 'census-statistics', arrangement: 'set', members: ['river-map'] });
  const out = withStatistics(src, PLANNED);
  assert.deepEqual(out.subjects[1].categories[1], { id: 'other', name: 'Other', series: ['census-statistics-rivers'] });
  assert.equal(out.series.find((s) => s.id === 'census-statistics-rivers').topics, undefined);
  const bare = source();
  assert.equal(withSeriesRows(bare), bare);
});

test('a statistic whose source tables cannot be told is reported, not guessed', () => {
  const out = withStatistics(planned(), [...PLANNED.slice(1), stat('p', 'people', { theme: 'population', table: 'somewhere' })]);
  assert.match(String(out.statisticProblems), /p\b.*somewhere/);
});

test('a shown statistic whose area type has no plain name is reported, as its Area box would be empty', () => {
  const out = withStatistics(planned(), [...PLANNED.slice(1), stat('p', 'people', { theme: 'population', areaType: 'Townland' })]);
  assert.match(String(out.statisticProblems), /area type "Townland" has no plain name.*\(p\)/);
  assert.equal(withStatistics(planned(), PLANNED).statisticProblems, undefined);
});

test('a "Most common" row and a card of averages are marked as such through their topic to the series row; a version must be a statistic of its series', () => {
  const src = source();
  src.subjects[1].cards = [{ topic: 'size', show: 'average' }];
  src.subjects[1].themes = [{ id: 'homes', name: 'Homes', themes: [], statistics: [
    { id: 'census-statistics-homes', name: 'Homes', rows: ['census-statistics-homes', 'census-statistics-size', 'census-statistics-most'], versions: ['census-statistics-people'] },
    { name: 'People', rows: ['census-statistics-people'], versions: ['census-statistics-homes', 'gone'] },
  ] }];
  const out = withStatistics(src, [people, stat('a', 'homes'), stat('s', 'size'), stat('m', 'most', { mode: 'most-common' })]);
  const row = out.series.find((s) => s.topics);
  assert.deepEqual(row.shows, { 1: 2, 2: 1 });
  assert.deepEqual(row.topics.map((t) => t.versions), [['census-statistics-people'], ['census-statistics-homes', 'gone']]);
  assert.deepEqual(out.statisticProblems.filter((p) => /version/.test(p)), ['statistic "People" (homes) names the version gone, which is not a statistic of its series']);
});
