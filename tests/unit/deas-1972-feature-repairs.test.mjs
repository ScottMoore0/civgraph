// The deas-1972 label repairs (packages/map/src/renderer/feature-property-repairs.js) name the
// source's two unnamed features and its second "DUNGANNON AREA D" as the Schedule to the Local
// Government (District Electoral Areas) Regulations (Northern Ireland) 1973 (S.R. & O. 1973
// No. 94) requires: Area C is Killyman, Moy, Benburb, Aughnacloy and Caledon (the rural feature,
// OBJECTID 209); Area D is the Dungannon town wards (OBJECTID 1624). Until 15 Dec 2026 the repair
// renamed the town feature, which put Area C's results on Area D's ground and the reverse.
//
//   node --test deas-1972-feature-repairs.test.mjs (in the unit tests folder)
import assert from 'node:assert/strict';
import test from 'node:test';
import { repairFeatureProperties } from '@civgraph/map/renderer/feature-property-repairs.js';

const LAYER = { id: 'deas-1972-vector', sourceMapId: 'deas-1972' };

test('Dungannon: the rural feature (OBJECTID 209) becomes Area C; the town feature (1624) stays Area D', () => {
  const rural = repairFeatureProperties(LAYER, { OBJECTID: 209, NAME: 'DUNGANNON AREA D', Area_SqKM: 257.125728458667 });
  const town = repairFeatureProperties(LAYER, { OBJECTID: 1624, NAME: 'DUNGANNON AREA D', Area_SqKM: 23.0514792388891 });
  assert.equal(rural['NAME'], 'DUNGANNON AREA C');
  assert.equal(town['NAME'], 'DUNGANNON AREA D');
});

test('the two unnamed features become Armagh Area D and Limavady Area C', () => {
  assert.equal(repairFeatureProperties(LAYER, { NAME: null, Area_SqKM: 13.1719213882566 })['NAME'], 'ARMAGH AREA D');
  assert.equal(repairFeatureProperties(LAYER, { NAME: '', Area_SqKM: 8.44105398081151 })['NAME'], 'LIMAVADY AREA C');
});

test('other layers and other features are left alone', () => {
  const props = { OBJECTID: 209, NAME: 'DUNGANNON AREA D' };
  assert.equal(repairFeatureProperties({ id: 'deas-1985-vector' }, props), props);
  assert.equal(repairFeatureProperties(LAYER, { OBJECTID: 115, NAME: 'DUNGANNON AREA B' })['NAME'], 'DUNGANNON AREA B');
});
