// The corrections to the 1972 wards map and to the electoral areas and districts drawn from it
// (owner, 23 Dec 2026; scripts/ingest/ni-local/correct_wards_1972.py): the ground the ward
// descriptions of 1972 give to each ward, in OSNI's own townland shapes. The list the script wrote
// (scripts/ingest/ni-local/wards-1972-corrections.json) must hold what was approved, and nothing
// may move between wards that the list does not say: ground given to one ward is ground taken from
// another, or was on no ward before.
//
//   node --test wards-1972-corrections.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { repoPath } from '@civgraph/config/node';

/** @typedef {{ civ_fid: number, name: string, district?: string, area?: string, area_km2_before: number, area_km2_after: number, why: string[] }} Change */
/** @type {Record<'wards' | 'areas' | 'districts', { changed: Change[], repaired: string[] }>} */
const LIST = JSON.parse(readFileSync(repoPath('scripts/ingest/ni-local/wards-1972-corrections.json'), 'utf8'));
/** @param {'wards' | 'areas' | 'districts'} layer @param {string} name */
const moved = (layer, name) => {
  const row = LIST[layer].changed.find((r) => r.name === name);
  assert.ok(row, `${layer}: ${name}`);
  return row.area_km2_after - row.area_km2_before;
};
/** @param {number} a @param {number} b */
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.002, `${a} is not ${b}`);

test('Guns Island is Strangford\'s and Derrymakeen is Lisbellaw\'s: what one ward gains the other loses', () => {
  near(moved('wards', 'STRANGFORD'), 0.264);
  near(moved('wards', 'ARDGLASS'), -0.264);
  near(moved('wards', 'LISBELLAW'), 0.140);
  near(moved('wards', 'CASTLECOOLE'), -0.140);
  near(moved('areas', 'FERMANAGH AREA B'), 0.140);
  near(moved('areas', 'FERMANAGH AREA E'), -0.140);
});

test('the islands and the intake that were on no ward are on the map, in the wards the report lists them in', () => {
  for (const [ward, words] of /** @type {[string, RegExp][]} */ ([
    ['DONAGHADEE NORTH', /Light House Island[^|]*\|.*Mew Island/], ['ISLAND MAGEE', /Muck Island/],
    ['KNOCKANTERN', /Loughan Island/], ['CASTLEDAWSON', /intake east of Ballydermot/]
  ])) {
    const row = LIST.wards.changed.find((r) => r.name === ward);
    assert.ok(row && row.area_km2_after > row.area_km2_before, ward);
    assert.match(row.why.join(' | '), words);
  }
});

test('only the shapes with a reason changed, and by no more than a third of a square kilometre', () => {
  assert.equal(LIST.wards.changed.length, 37);
  assert.equal(LIST.areas.changed.length, 18);
  assert.equal(LIST.districts.changed.length, 8);
  for (const row of [...LIST.wards.changed, ...LIST.areas.changed]) {
    assert.ok(row.why.length, row.name);
    assert.ok(Math.abs(row.area_km2_after - row.area_km2_before) < 0.34, row.name);
  }
});

test('Coalisland is not changed by these: its line is one of the 31 drawn after them', () => {
  assert.ok(!LIST.wards.changed.some((r) => r.name.startsWith('COALISLAND')));
});
