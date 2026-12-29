// A statistic's card: its choices (packages/map/src/views/statistic-choices.mjs), and its areas in
// order on its Details page (statistic-ranks.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nearestStatistic, startingStatistic, statisticChoices, statisticChoicesHtml, statisticsToRemove, statisticYears } from '@civgraph/map/views/statistic-choices.mjs';
import { canRank, censusExplorerUrl, statisticRanks } from '@civgraph/map/statistic-ranks.mjs';
import { topicsOf } from '../helpers/statistic-topics.mjs';

const AREAS = [['Council', 'Local Government Districts 2014', 1], ['Council before 2015', 'Local Government Districts 1993', 1], ['County', 'Counties', 1], ['Ward', 'Wards 2014', 3], ['Small area', 'Data Zones 2021', 5]];
const item = (id, ...at) => ({ id, at });
const ITEMS = [
  item('ni21-council', 0, '2021', 0, 0), item('ni21-ward', 0, '2021', 3, 0, 'Estimate'), item('ni21-small', 0, '2021', 4, 0), item('ni01-council', 0, '2001', 1, 0),
  item('ni-change', 0, '2011–2021', 0, 1), item('roi22-county', 1, '2022', 2, 0), item('roi16-ward', 1, '2016', 3, 0)
];

test('a card opens on the newest figures by council or county, in the place last chosen', () => {
  assert.equal(startingStatistic(ITEMS, AREAS).id, 'ni21-council');
  assert.equal(startingStatistic(ITEMS, AREAS, 1).id, 'roi22-county');
  // A place the card does not have falls back to the first.
  assert.equal(startingStatistic(ITEMS, AREAS, 2).id, 'ni21-council');
});

test('a choice leads to the nearest statistic there is, and a place the card lacks is disabled', () => {
  assert.equal(nearestStatistic(ITEMS, AREAS, { place: 0, when: '2001', change: 0, area: 4 }).id, 'ni01-council');
  assert.equal(nearestStatistic(ITEMS, AREAS, { place: 1, when: '2016', change: 0, area: 2 }).id, 'roi16-ward');
  const choices = statisticChoices(ITEMS, AREAS, 'ni21-ward');
  assert.deepEqual(choices.places.map((p) => p.id), ['ni21-ward', 'roi22-county', '']);
  assert.deepEqual(choices.years.map((y) => [y.label, y.id]), [['2021', 'ni21-ward'], ['2001', 'ni01-council'], ['Change 2011–2021', 'ni-change']]);
  assert.deepEqual(choices.areas.map((a) => a.label), ['Council', 'Ward', 'Small area']);
  assert.deepEqual([choices.note, choices.official], ['Estimate', 'Wards 2014']);
  const html = statisticChoicesHtml(choices, 'Homes');
  assert.match(html, /<option value="" disabled>All Ireland/);
  assert.match(html, /<optgroup label="Change between years">/);
  assert.deepEqual([...html.matchAll(/stat-choices__text" aria-hidden="true">([^<]*)/g)].map((m) => m[1]), ['NI', '2021', 'Ward']);
  assert.equal(statisticChoices(ITEMS, AREAS, 'gone'), null);
  assert.deepEqual([choices.measures, choices.measure], [[], '']);
});

test('a card of several measures: a place keeps the measure where it has it, else leads to its first; a measure found only elsewhere changes the place', () => {
  const M = [
    { id: 'cath-ni', at: [0, '2021', 0, 0], measure: 0 }, { id: 'cath-roi', at: [1, '2022', 2, 0], measure: 0 },
    { id: 'pres-ni', at: [0, '2021', 0, 0], measure: 1 }, { id: 'pres-ni-ward', at: [0, '2021', 3, 0], measure: 1 }, { id: 'burg-roi', at: [1, '2022', 2, 0], measure: 2 },
  ];
  const measures = ['Catholic', 'Presbyterian', 'Burglary'];
  // It opens on its first measure, in the place last chosen.
  assert.deepEqual([startingStatistic(M, AREAS).id, startingStatistic(M, AREAS, 1).id], ['cath-ni', 'cath-roi']);
  const c = statisticChoices(M, AREAS, 'pres-ni-ward', measures);
  assert.equal(c.measure, 'Presbyterian');
  // The measures of the place shown, then those found only elsewhere, with their place; each keeps the area if it can.
  assert.deepEqual(c.measures.map((o) => [o.label, o.id]), [['Catholic', 'cath-ni'], ['Presbyterian', 'pres-ni-ward'], ['Burglary (ROI)', 'burg-roi']]);
  assert.deepEqual(c.places.map((p) => [p.label, p.id]), [['Northern Ireland', 'pres-ni-ward'], ['Republic of Ireland: Catholic', 'cath-roi'], ['All Ireland', '']]);
  assert.deepEqual(c.areas.map((a) => [a.label, a.id]), [['Council', 'pres-ni'], ['Ward', 'pres-ni-ward']]);
  assert.deepEqual(c.years.map((y) => y.id), ['pres-ni-ward']);
  // A change of measure keeps the place first: from ROI's Catholic, Presbyterian leads to NI (the only place with it).
  assert.equal(nearestStatistic(M, AREAS, { place: 1, when: '2022', change: 0, area: 2, measure: 1 }, 'measure').id, 'pres-ni');
  const html = statisticChoicesHtml(c, 'Religion');
  assert.match(html, /aria-label="Religion: measure, place, year and area"/);
  assert.match(html, /<optgroup label="In other places"><option value="burg-roi">Burglary \(ROI\)/);
  assert.deepEqual([...html.matchAll(/stat-choices__text" aria-hidden="true">([^<]*)/g)].map((m) => m[1]), ['Presbyterian', 'NI', '2021', 'Ward']);
});

test('every choice of every topic in the catalogue leads to a statistic of that topic', () => {
  const doc = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
  const { areas } = doc.subjects.find((s) => s.id === 'census-statistics');
  const cards = topicsOf(doc);
  assert.ok(cards.length > 50);
  for (const card of cards) {
    const ids = new Set(card.members.map((m) => m.id));
    const reached = new Set();
    for (const { id } of card.members) {
      const c = statisticChoices(card.members, areas, id, card.measures);
      for (const list of [c.places, c.years, c.areas, ...(card.measures?.length > 1 ? [c.measures] : [])]) {
        assert.equal(list.filter((o) => o.id === id).length, 1, `${id}: one option is the statistic itself`);
        for (const o of list) if (o.id) { assert.ok(ids.has(o.id)); if (o.id !== id) reached.add(o.id); }
      }
      assert.equal(new Set(c.areas.map((a) => a.label)).size, c.areas.length, `${id}: two areas with one name`);
    }
    // Every statistic can be reached from another of its card.
    if (ids.size > 1) assert.deepEqual([...ids].filter((id) => !reached.has(id)), [], card.id);
  }
});

test('the time slider: the years of the figures in their place, oldest first, each where the Year menu leads', () => {
  const years = statisticYears(statisticChoices(ITEMS, AREAS, 'ni21-ward'));
  assert.deepEqual(years, { id: 'ni21-ward', index: 1, years: [{ id: 'ni01-council', label: '2001', year: 2001 }, { id: 'ni21-ward', label: '2021', year: 2021 }] });
  // A change has no slider; nor has a place with one year.
  assert.equal(statisticYears(statisticChoices(ITEMS, AREAS, 'ni-change')), null);
  assert.equal(statisticYears(statisticChoices(ITEMS, AREAS, 'roi22-county')).years.length, 2);
  assert.equal(statisticYears(statisticChoices([ITEMS[0], ITEMS[1]], AREAS, 'ni21-council')), null);
  assert.equal(statisticYears(null), null);
});

test('Irish speakers by county: a slider of 7, 14 and 4 years, every stop a statistic of the card', () => {
  const doc = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
  const areas = doc.subjects.find((s) => s.id === 'census-statistics').areas.map((a) => [a.name, a.official, a.size]);
  // One of the two measures of Irish (Ability) (Phelim Birch's arrangement, 13 Dec 2026).
  const card = topicsOf(doc).find((t) => t.id === 'census-statistics-irish-ability');
  assert.equal(card.measures[1], 'Irish speakers by county');
  const items = card.members.map((m) => ({ id: m.id, at: m.at, measure: m.measure }));
  const slider = (id) => statisticYears(statisticChoices(items, areas, id, card.measures));
  assert.deepEqual(slider('ireland-1901-irish-speakers-by-county').years.map((y) => y.year), [1851, 1861, 1871, 1881, 1891, 1901, 1911]);
  const roi = slider('roi-1926-irish-speakers-by-county');
  assert.deepEqual([roi.years.length, roi.index, roi.years.at(-1).id], [14, 0, 'roi-2022-irish-speakers-by-county']);
  assert.deepEqual(slider('ni-2021-irish-speakers-by-county').years.map((y) => y.year), [1991, 2001, 2011, 2021]);
});

test('Show replaces every other statistic, a change replaces its own, Compare keeps the last', () => {
  assert.deepEqual(statisticsToRemove(['a', 'b'], 'c'), ['a', 'b']);
  assert.deepEqual(statisticsToRemove(['a', 'b'], 'c', { from: 'a' }), ['a']);
  assert.deepEqual(statisticsToRemove(['a', 'b'], 'c', { compare: true }), ['a']);
  assert.deepEqual(statisticsToRemove(['a'], 'c', { compare: true }), []);
});

const entry = (change = {}) => ({ id: 's', csv: 'f.csv', geography: 'g', joinKey: 'Code', csvKeyColumn: 'Code', valueColumn: 'Homes_pct', denominator: { column: 'Total', label: 'homes' }, unit: 'percent', areaType: 'County', tableColumns: [], ...change });
const row = (Code, Geography, Homes, Total) => ({ Code, Geography, Homes: String(Homes), Total: String(Total), Homes_pct: String((100 * Homes) / Total) });

test('areas counted together are one area, in the order and in the overall figure', () => {
  const ranks = statisticRanks(entry(), new Map([['f.csv', [row('ANTRIM', 'Antrim, Down and Belfast together', 50, 100), row('DOWN', 'Antrim, Down and Belfast together', 50, 100), row('CORK', 'Cork', 30, 300)]]]));
  assert.deepEqual(ranks.all.map((a) => a.name), ['Antrim, Down and Belfast together', 'Cork']);
  assert.equal(ranks.overall, '20.0%');
});

test('over twenty areas give the first and last ten; no overall figure where it cannot be added up', () => {
  const rows = Array.from({ length: 30 }, (_, i) => row(`c${i}`, `Area ${i}`, i, 100));
  const ranks = (change, list = rows) => statisticRanks(entry(change), new Map([['f.csv', list]]));
  assert.deepEqual([ranks().all.length, ranks().highest[0].name, ranks().lowest.at(-1).name, ranks().lowest.length], [0, 'Area 29', 'Area 0', 10]);
  assert.ok(ranks().overall);
  assert.equal(ranks({ estimate: true }).overall, '');
  assert.equal(ranks({ areaType: 'Settlement 2015' }).overall, '');
  assert.equal(ranks({ unit: 'rate' }).overall, '');
  assert.equal(ranks({}, [...rows, { ...row('x', 'X', 1, 2), Total: '' }]).overall, '');
});

test('the Census Explorer is linked from the census figures it has tables for', () => {
  const census = { theme: 'travel', jurisdiction: 'ni', provider: 'NISRA', year: 2021, source: { title: 'NISRA Census 2021' } };
  assert.equal(censusExplorerUrl(census), '/pages/census-explorer#tab=tables&top=transport&y=2021');
  assert.equal(censusExplorerUrl({ ...census, jurisdiction: 'roi', provider: 'CSO', year: 2016 }), '/pages/census-explorer#tab=roi&rt=transport&ry=2016');
  for (const other of [{ year: 2014 }, { theme: 'crime' }, { jurisdiction: 'ireland' }, { source: { title: 'Mid-year estimates' } }]) assert.equal(censusExplorerUrl({ ...census, ...other }), '');
});

// Religion: Catholic (0), its most common (1), an average (2); a card that answers the same question.
const SHOWN = [
  { id: 'cath-ni', at: [0, '2021', 0, 0], measure: 0 }, { id: 'most-ni', at: [0, '2021', 0, 0], measure: 1 }, { id: 'mean-ni', at: [0, '2021', 0, 0], measure: 2 },
  { id: 'cath-ni-ward', at: [0, '2021', 3, 0], measure: 0 }, { id: 'most-ni-01', at: [0, '2001', 1, 0], measure: 1 }, { id: 'cath-roi', at: [1, '2022', 2, 0], measure: 0 }, { id: 'most-roi', at: [1, '2022', 2, 0], measure: 1 },
];
const OTHER = { name: 'Background', items: [{ id: 'brought-up', at: [0, '2021', 0, 0], measure: 0 }, { id: 'most-brought-up', at: [0, '2021', 0, 0], measure: 1 }], shows: [0, 1] };
const NAMES = ['Catholic', 'Most common', 'Mean'];
const shown = (id, versions = []) => statisticChoices(SHOWN, AREAS, id, NAMES, { shows: [0, 1, 2], name: 'Religion', versions });

test('Show offers one category, the most common and an average, only where the place, year and area have them', () => {
  const show = (id) => shown(id).shows.map((o) => [o.label, o.id]);
  assert.deepEqual(show('cath-ni'), [['One category', 'cath-ni'], ['Most common', 'most-ni'], ['Average', 'mean-ni']]);
  assert.deepEqual(show('most-ni'), show('cath-ni'));
  // Only one category for wards: no menu. Only the most common for 2001: the menu says so.
  assert.deepEqual([show('cath-ni-ward'), show('most-ni-01')], [[], [['Most common', 'most-ni-01']]]);
  assert.deepEqual(show('cath-roi').map(([label]) => label), ['One category', 'Most common']);
});

test('two official groupings: Show names each one\'s "Most common", whichever is on the map', () => {
  const labels = shown('cath-ni', [OTHER]).shows.map((o) => [o.label, o.id]);
  assert.deepEqual(labels, [['One category', 'cath-ni'], ['Most common: Religion', 'most-ni'], ['Most common: Background', 'most-brought-up'], ['Average: Mean', 'mean-ni']]);
  // The other has none for the Republic.
  assert.deepEqual(shown('cath-roi', [OTHER]).shows.map((o) => o.id), ['cath-roi', 'most-roi']);
});

test('a card of nothing but the most common offers one category from the card it goes with', () => {
  const most = { id: 'heating', at: [0, '2021', 0, 0], measure: 0 };
  const oil = { name: 'Oil Heating', items: [{ id: 'oil', at: [0, '2021', 0, 0], measure: 0 }], shows: [0] };
  const { shows } = statisticChoices([most], AREAS, 'heating', ['Most common'], { shows: [1], name: 'Central Heating', versions: [oil] });
  assert.deepEqual(shows.map((o) => [o.id, o.label]), [['oil', 'One category'], ['heating', 'Most common: Central Heating']]);
});

test('a lone average is named where its card has other figures, and not where it has none', () => {
  const rooms = [{ id: 'crowded', at: [0, '2021', 0, 0], measure: 0 }, { id: 'rooms', at: [0, '2001', 1, 0], measure: 1 }];
  const shows = (items, kinds) => statisticChoices(items, AREAS, 'rooms', ['Crowded', 'Average rooms'], { shows: kinds, name: 'Persons Per Room' }).shows.map((o) => o.label);
  assert.deepEqual(shows(rooms, [0, 2]), ['Average']);
  assert.deepEqual(shows([{ ...rooms[1], measure: 0 }], [2]), []);
});

test('the kind shown holds when the place, year or area changes, and its menu of measures lists its kind only', () => {
  const c = shown('most-ni');
  assert.deepEqual([c.places[1].id, c.years.map((y) => y.id), c.measures], ['most-roi', ['most-ni', 'most-ni-01'], []]);
  assert.deepEqual(shown('cath-ni').measures, []);
  const html = statisticChoicesHtml(c, 'Religion');
  assert.match(html, /<select data-statistic-choice="show" data-from="most-ni" aria-label="Show">/);
  // A card opens on one category.
  assert.equal(startingStatistic(SHOWN, AREAS).id, 'cath-ni');
});

test('the shares of different categories are not put in order', () => {
  assert.equal(canRank({ unit: 'percent' }), true);
  assert.equal(canRank({ unit: 'percent', mode: 'most-common' }), false);
});

test('two official groupings, or two averages, in one card: Show gives each by its own name', () => {
  const at = [1, '2022', 2, 0];
  const items = [{ id: 'one', at, measure: 0 }, { id: 'group', at, measure: 1 }, { id: 'class', at, measure: 2 }, { id: 'median', at, measure: 3 }, { id: 'mean', at, measure: 4 }];
  const { shows } = statisticChoices(items, AREAS, 'class', ['ABC1', 'Most common socio-economic group', 'Most common social class', 'Median', 'Mean'], { shows: [0, 1, 1, 2, 2], name: 'Class' });
  assert.deepEqual(shows.map((o) => [o.id, o.label]), [['one', 'One category'], ['group', 'Most common socio-economic group'], ['class', 'Most common social class'], ['median', 'Average: Median'], ['mean', 'Average: Mean']]);
});
