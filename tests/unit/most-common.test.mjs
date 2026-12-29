// The "Most common" statistics maps (packages/map/src/most-common.mjs): which category is in front,
// ties and near ties, the shades, the key and what a click says; and the hues they are drawn in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { joinRows } from '@civgraph/map/census-overlay.mjs';
import { groupingOf, mostCommonFacts, mostCommonOverlay, paler, shadeOf, standingOf, stripesFilter } from '@civgraph/map/most-common.mjs';
import { CENSUS_HUES } from '@civgraph/map/views/colours.mjs';
import { statisticKeyHtml, statisticStripHtml } from '@civgraph/map/views/statistic-strip.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { checkStatisticGroupings } from '@civgraph/registries/statistic-groupings.mjs';
import partyPalettes from '@civgraph/registries/browser/party-palettes.mjs';

const REGISTRY = {
  nearTie: 5, shades: [30, 50, 70],
  groupings: {
    faith: { categories: [{ id: 'A', label: 'Church A', short: 'A', colour: 'green' }, { id: 'B', label: 'B', colour: 'indigo' }, { id: 'C', label: 'C' }, { id: 'None', label: 'Not stated', aside: true }] },
    age: { ordered: true, categories: [{ id: 'Young', label: '0–4' }, { id: 'Middle', label: '5–9' }, { id: 'Old', label: '10–14' }] },
  },
};
const entry = (change = {}) => ({ id: 'x', geography: 'g', joinKey: 'K', valueColumn: 'MostCommon_pct', mode: 'most-common', grouping: 'faith', tableColumns: ['A', 'B', 'C', 'None', 'Total'], denominator: { column: 'Total', label: 'residents' }, ...change });
const row = (A, B, C, None, Total, K = '1') => ({ K, A, B, C, None, Total });
const standing = (...figures) => { const s = standingOf(entry(), row(...figures), REGISTRY); return s && [s.leaders.map((c) => c.id), Number(s.share.toFixed(2)), s.near?.id || null]; };

test('the category most are in leads, by its share of the whole', () => {
  assert.deepEqual(standing('60', '30', '10', '0', '100'), [['A'], 60, null]);
  assert.deepEqual(standing('1,200', '3,000', '800', '0', '5,000'), [['B'], 60, null]);
});

test('"not stated" counts in the total and never leads', () => {
  assert.deepEqual(standing('20', '10', '10', '60', '100'), [['A'], 20, null]);
});

test('equal counts are a tie, however many; less than 5 points apart is near, 5 points is not', () => {
  assert.deepEqual(standing('40', '40', '20', '0', '100'), [['A', 'B'], 40, null]);
  assert.deepEqual(standing('30', '30', '30', '10', '100'), [['A', 'B', 'C'], 30, null]);
  assert.deepEqual(standing('404', '355', '241', '0', '1000'), [['A'], 40.4, 'B']);
  assert.deepEqual(standing('405', '355', '240', '0', '1000'), [['A'], 40.5, null]);
  // Nobody in second place is not near.
  assert.deepEqual(standing('1', '0', '0', '30', '31'), [['A'], 3.23, null]);
});

test('a blank is never nought: an area with one has no answer, nor has one with nobody in it', () => {
  assert.equal(standing('60', '', '10', '0', '100'), null);
  assert.equal(standing('60', '30', '10', '0', ''), null);
  assert.equal(standing('0', '0', '0', '0', '0'), null);
  assert.equal(standing('0', '0', '0', '9', '9'), null);
  assert.equal(standingOf(entry(), undefined, REGISTRY), null);
});

test('the shade strengthens at 30, 50 and 70%, and a hue is mixed with white', () => {
  assert.deepEqual([0, 29.99, 30, 49.9, 50, 69.9, 70, 100].map((share) => shadeOf(share, REGISTRY.shades)), [0, 0, 1, 1, 2, 2, 3, 3]);
  assert.deepEqual([paler('#000000', 0), paler('#000000', 0.5), paler('#117733', 1)], ['#000000', '#808080', '#ffffff']);
});

test('the map: a fill for each clear answer, equal stripes for a tie, thin ones for a near tie, nothing where there is no figure', () => {
  const rows = [row('80', '10', '10', '0', '100', '1'), row('40', '40', '20', '0', '100', '2'), row('42', '40', '18', '0', '100', '3'), row('', '40', '18', '0', '100', '4')];
  const joined = joinRows({ joinKey: 'K' }, rows);
  const { parts: [part], key, areaCount } = mostCommonOverlay(entry(), [joined], REGISTRY);
  const green = CENSUS_HUES.green;
  assert.deepEqual(part.fillColor.slice(0, 4), ['match', ['to-string', ['get', 'K']], ['1'], green]);
  assert.equal(areaCount, 3);
  const [tie, near] = [...part.stripes.images.values()];
  assert.equal(new Set(tie).size, 2);
  assert.equal(tie.length, 2);
  assert.deepEqual([near.length, near[0], near[1], new Set(near).size], [4, near[2], near[0], 2]);
  assert.deepEqual(stripesFilter(joined, part.stripes)[2], ['2', '3']);
  assert.deepEqual(key.categories.map((c) => [c.name, c.count, c.colour]), [['A', 3, green], ['B', 1, CENSUS_HUES.indigo]]);
  assert.deepEqual([key.ties, key.nearTies, key.shades.map((s) => s.label)], [1, 1, ['Under 30%', '30% to under 50%', '50% to under 70%', '70% or more']]);
});

test('an ordered set is one ramp, the same colour at any share, with no shades in its key', () => {
  const ages = entry({ grouping: 'age', tableColumns: ['Young', 'Middle', 'Old', 'Total'] });
  const joined = joinRows({ joinKey: 'K' }, [{ K: '1', Young: 90, Middle: 5, Old: 5, Total: 100 }, { K: '2', Young: 40, Middle: 31, Old: 29, Total: 100 }, { K: '3', Young: 0, Middle: 1, Old: 99, Total: 100 }]);
  const { parts: [part], key } = mostCommonOverlay(ages, [joined], REGISTRY);
  assert.deepEqual(part.fillColor[2], ['1', '2']);
  assert.deepEqual([key.shades, key.categories.map((c) => c.label)], [[], ['0–4', '10–14']]);
});

test('a click gives every category with its count and share, the largest first', () => {
  const facts = mostCommonFacts(entry(), row('404', '355', '141', '100', '1000'), REGISTRY);
  assert.deepEqual([facts.valueLabel, facts.valueText, facts.near.label, facts.near.text], ['Most common', 'A 40.4%', 'Within 5 points', 'B 35.5%']);
  assert.deepEqual(facts.breakdown.map((c) => [c.label, c.count, c.share]), [['Church A', '404', '40.4%'], ['B', '355', '35.5%'], ['C', '141', '14.1%'], ['Not stated', '100', '10.0%']]);
  // The Republic's shares leave "not stated" out: it is given without one.
  const republic = mostCommonFacts(entry({ tableColumns: ['A', 'B', 'C', 'Total'] }), { ...row('50', '50', '0', '', '100'), NotStated: '7' }, REGISTRY);
  assert.deepEqual([republic.valueLabel, republic.valueText, republic.near], ['Tie', 'A, B 50.0%', null]);
  assert.deepEqual(republic.breakdown.at(-1), { label: 'Not stated', count: '7', share: '', colour: '' });
  assert.equal(mostCommonFacts(entry(), row('', '1', '1', '0', '2'), REGISTRY), null);
});

test('the strip names the categories, the marks and the shades; its key gives the areas of each', () => {
  const joined = joinRows({ joinKey: 'K' }, [row('80', '10', '10', '0', '100', '1'), row('40', '40', '20', '0', '100', '2')]);
  const { key } = mostCommonOverlay(entry(), [joined], REGISTRY);
  const stat = { id: 'x', name: 'Most common faith', title: 'Most common faith, 2021', classes: [], unit: '%', mostCommon: key };
  const strip = statisticStripHtml([stat]);
  assert.deepEqual([...strip.matchAll(/<\/i>([^<]+)/g)].map((m) => m[1]), ['A', 'B', 'Tie']);
  assert.deepEqual([...strip.matchAll(/strip__limit" aria-hidden="true">([^<]*)/g)].map((m) => m[1]), ['30', '50', '70']);
  assert.match(statisticKeyHtml(stat), /Church A<\/span><span class="test2-map-legend__count">2</);
});

test('a grouping the registry lacks is an error, not an empty map', () => {
  assert.throws(() => groupingOf(entry({ grouping: 'gone' }), REGISTRY), /no grouping gone/);
});

test('statistic-groupings: an id given twice, shades that fall and a hue in an ordered set are refused', () => {
  const registry = loadRegistry('statistic-groupings');
  assert.deepEqual(checkStatisticGroupings(registry), []);
  const broken = structuredClone(registry);
  broken.shades = [50, 30];
  broken.groupings.push(broken.groupings[0]);
  broken.groupings.find((g) => g.ordered).categories[0].colour = 'green';
  assert.equal(checkStatisticGroupings(broken).length, 3);
});

test('statistic-groupings: every hue is in the palette, none is a party\'s colour', () => {
  const { groupings } = loadRegistry('statistic-groupings');
  const hues = Object.keys(CENSUS_HUES);
  assert.deepEqual(groupings.flatMap((g) => g.categories.filter((c) => c.colour && !hues.includes(c.colour)).map((c) => `${g.id} ${c.id}`)), []);
  const parties = new Set(JSON.stringify(partyPalettes).toLowerCase().match(/#[0-9a-f]{6}/g));
  assert.deepEqual(Object.entries(CENSUS_HUES).filter(([, hex]) => parties.has(hex)), []);
});
