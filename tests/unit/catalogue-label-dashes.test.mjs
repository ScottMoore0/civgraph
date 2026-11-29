/**
 * The dashes of a map's name on its catalogue row (scripts/build/catalogue/label-dashes.mjs): parts
 * are set off by spaced em dashes, and a range keeps its en dash (owner, 29 Nov 2026: "Population
 * aged 10–19" had read "10 — 19").
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { labelDashes } from '../../scripts/build/catalogue/label-dashes.mjs';

test('a range keeps its en dash', () => {
  assert.equal(labelDashes('Population aged 10–19 (Census 2011, by Small Area)'), 'Population aged 10–19 (Census 2011, by Small Area)');
  assert.equal(labelDashes('NS-SeC 1–3 / ABC1 proxy (Census 2011, by Small Area)'), 'NS-SeC 1–3 / ABC1 proxy (Census 2011, by Small Area)');
  assert.equal(labelDashes('Roscommon 2014–2020'), 'Roscommon 2014–2020');
});

test('a dash between parts of a name becomes a spaced em dash', () => {
  assert.equal(labelDashes('Electoral Areas - Roscommon'), 'Electoral Areas — Roscommon');
  assert.equal(labelDashes('Habitat Network–Bog'), 'Habitat Network — Bog');
  assert.equal(labelDashes('Habitat Network—Bog'), 'Habitat Network — Bog');
  assert.equal(labelDashes('Ringfort – Rath'), 'Ringfort — Rath');
  // A spaced en dash between numbers is still a separator, not a range.
  assert.equal(labelDashes('Ward 1 – 2'), 'Ward 1 — 2');
});

test('a hyphen inside a word is left alone', () => {
  assert.equal(labelDashes('Sub-Districts of Dún Laoghaire-Rathdown'), 'Sub-Districts of Dún Laoghaire-Rathdown');
  assert.equal(labelDashes('Areas 10-19'), 'Areas 10-19');
});
