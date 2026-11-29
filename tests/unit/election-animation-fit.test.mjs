// How the transfers animation fits its pane (packages/map/src/election/animation-fit.mjs; map UI
// review 28 Nov 2026, item 4).
//   node --test election-animation-fit.test.mjs (from the unit tests' folder)
import test from 'node:test';
import assert from 'node:assert/strict';

const { ANIMATION_FIT, planAnimationFit } = await import('@civgraph/map/election/animation-fit.mjs');

const ENGINE = { scale: 1, compact: false, fitted: false };

test('the engine layout that fits well enough is transformed, in width and height', () => {
  assert.deepEqual(planAnimationFit({ available: { width: 1000, height: 900 }, natural: { width: 900, height: 600 }, current: ENGINE }), { mode: 'css', scale: 1 });
  // Height decides when it is the tighter: 0.8 of the natural height.
  assert.deepEqual(planAnimationFit({ available: { width: 1000, height: 480 }, natural: { width: 900, height: 600 }, current: ENGINE }), { mode: 'css', scale: 0.8 });
  // An unknown height (a folded pane): width alone.
  assert.deepEqual(planAnimationFit({ available: { width: 720, height: 0 }, natural: { width: 900, height: 600 }, current: ENGINE }), { mode: 'css', scale: 0.8 });
});

test('below 0.6 it is laid out again, never smaller than the readable minimum', () => {
  const plan = planAnimationFit({ available: { width: 1000, height: 200 }, natural: { width: 1400, height: 1020 }, current: ENGINE });
  assert.equal(plan.mode, 'layout');
  assert.deepEqual(plan.mode === 'layout' && plan.layout, { scale: ANIMATION_FIT.minLayoutScale, compact: false, fitted: true, width: 1000 });
  // Room for 0.59 (just under the transform's limit): laid out at 0.59.
  const roomy = planAnimationFit({ available: { width: 1000, height: 600 }, natural: { width: 1400, height: 1020 }, current: ENGINE });
  assert.equal(roomy.mode === 'layout' && roomy.layout.scale, 0.59);
});

test('a phone gets the compact layout even where a transform would do', () => {
  const plan = planAnimationFit({ available: { width: 360, height: 900 }, natural: { width: 380, height: 300 }, current: ENGINE });
  assert.equal(plan.mode, 'layout');
  assert.equal(plan.mode === 'layout' && plan.layout.compact, true);
});

test('a fitted layout: kept when it fits; larger when the pane grows taller; again when the width changes', () => {
  const current = { scale: 0.55, compact: false, fitted: true, width: 939 };
  // It fills its width by design; the height is what limits it.
  assert.deepEqual(planAnimationFit({ available: { width: 939, height: 160 }, natural: { width: 939, height: 594 }, current }), { mode: 'css', scale: 1 });
  const taller = planAnimationFit({ available: { width: 939, height: 684 }, natural: { width: 939, height: 594 }, current });
  assert.equal(taller.mode === 'layout' && taller.layout.scale, 0.63);
  // Never above the engine's own sizes, and never back to the engine's layout (no flip-flopping).
  const huge = planAnimationFit({ available: { width: 939, height: 5000 }, natural: { width: 939, height: 594 }, current });
  assert.deepEqual(huge.mode === 'layout' && huge.layout, { scale: 1, compact: false, fitted: true, width: 939 });
  // A turned phone: the same scale, a new width.
  const turned = planAnimationFit({ available: { width: 466, height: 67 }, natural: { width: 324, height: 422 }, current: { scale: 0.55, compact: true, fitted: true, width: 324 } });
  assert.equal(turned.mode, 'layout');
  // Something runs past the width: smaller.
  const wide = planAnimationFit({ available: { width: 400, height: 2000 }, natural: { width: 500, height: 400 }, current: { scale: 0.9, compact: true, fitted: true, width: 400 } });
  assert.equal(wide.mode === 'layout' && wide.layout.scale, 0.72);
});

test('nothing measured yet: nothing done', () => {
  assert.deepEqual(planAnimationFit({ available: { width: 0, height: 0 }, natural: { width: 900, height: 600 }, current: ENGINE }), { mode: 'none' });
  assert.deepEqual(planAnimationFit({ available: { width: 900, height: 300 }, natural: { width: 0, height: 0 }, current: ENGINE }), { mode: 'none' });
});
