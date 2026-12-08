// The classes a statistic is drawn in, and their labels (packages/map/src/statistic-classes.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { roundTo, statisticClasses } from '@civgraph/map/statistic-classes.mjs';

const labels = (figures, options) => statisticClasses(figures, options).map((c) => c.label);
const spread = (lo, hi, n = 200) => Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));
/** The class a figure falls in, as the map works it out. */
const labelOf = (classes, value) => classes.find((c) => roundTo(value, c.decimals) < c.max)?.label;

/** The numbers a label covers: [first, last] at the precision shown. */
function covered(label, decimals) {
  const numbers = label.replace(/−/g, '-').replace(/(\d),(?=\d{3})/g, '$1').replace(/[%£€]/g, '').replace(/\+(?=\d)/g, '');
  const step = 10 ** -decimals;
  if (numbers.startsWith('<')) return [-Infinity, roundTo(Number(numbers.slice(1)) - step, decimals)];
  if (numbers.endsWith('+')) return [Number(numbers.slice(0, -1)), Infinity];
  const [a, b = a] = numbers.split(/ to |–/).map(Number);
  return [a, b];
}

test('ranges are written as the owner asked', () => {
  assert.deepEqual(labels([120000, 150000, 190000], { breaks: [140000, 185000], whole: true }), ['<140,000', '140,000–184,999', '185,000+']);
  assert.deepEqual(labels([5, 15, 25], { breaks: [10, 20], form: 'percent' }), ['<10%', '10–19.9%', '20%+']);
});

test('a figure at a limit is in the class whose label covers it once rounded', () => {
  const classes = statisticClasses([5, 15, 25], { breaks: [10, 20], form: 'percent' });
  assert.equal(labelOf(classes, 19.94), '10–19.9%');
  assert.equal(labelOf(classes, 19.95), '20%+');
  assert.equal(labelOf(classes, 20), '20%+');
  assert.equal(labelOf(classes, 9.949), '<10%');
});

test('labels leave no gap and no overlap, and cover every figure in their class', () => {
  const sets = [
    [spread(0, 100), { form: 'percent' }],
    [spread(49.1, 53.4, 90), { form: 'percent' }],
    [spread(0, 90000, 400).map(Math.round), { whole: true }],
    [spread(1, 200).map((x) => x ** 2 / 100), { skewed: true }],
    [spread(2.01, 3.4, 300), {}],
    [spread(-38.7, 61.2), { form: 'percent', signed: true }],
    [spread(21000, 78000).map(Math.round), { form: 'pounds', whole: true }]
  ];
  for (const [figures, options] of sets) {
    const classes = statisticClasses(figures, options);
    const { decimals } = classes[0];
    const ranges = classes.map((c) => covered(c.label, decimals));
    ranges.slice(1).forEach(([from], i) => assert.equal(roundTo(ranges[i][1] + 10 ** -decimals, decimals), from, `${classes[i].label} | ${classes[i + 1].label}`));
    for (const value of figures) {
      const i = classes.findIndex((c) => roundTo(value, decimals) < c.max);
      const shown = roundTo(value, decimals);
      assert.ok(shown >= ranges[i][0] && shown <= ranges[i][1], `${value} in ${classes[i].label}`);
    }
    for (const c of classes) assert.ok(figures.some((v) => labelOf(classes, v) === c.label), `${c.label} is empty`);
  }
});

test('figures either side of zero: limits mirrored about zero, signs written out', () => {
  const classes = statisticClasses(spread(-38.7, 61.2), { form: 'percent', signed: true });
  const limits = classes.slice(1).map((c) => c.min);
  assert.ok(limits.includes(0));
  // A limit has its mirror image unless no figure is that far from zero.
  for (const x of limits) assert.ok(x === 0 || limits.includes(-x) || -x < -38.7, String(x));
  assert.deepEqual(labels([-25, -15, -5, 5, 15, 25], { breaks: [-20, -10, 0, 10, 20], form: 'percent', signed: true }),
    ['<−20%', '−20 to −10.1%', '−10 to −0.1%', '0 to +9.9%', '+10 to +19.9%', '+20%+']);
  assert.deepEqual(classes.map((c) => Math.sign(c.side)), classes.map((c) => (c.max <= 0 ? -1 : 1)));
  assert.equal(statisticClasses([1, 2, 3, 4], {})[0].side, null);
});

test("an entry's breaks are kept, even where a class is empty", () => {
  assert.equal(statisticClasses([1, 2, 3], { breaks: [10, 20], whole: true }).length, 3);
});

test('few, equal or no figures still give classes', () => {
  assert.equal(statisticClasses([7, 7, 7], { whole: true }).length, 1);
  assert.ok(statisticClasses([], {}).length >= 1);
  assert.ok(statisticClasses([0, 1], { whole: true }).length >= 1);
});
