// The freeholders on the county registers of April 1825 (H.C. 1825 (312) and (434)) as the electorate of the counties at
// the general election of June 1826 and at two by-elections (owner, 29 Dec 2026). Classes are as printed, read on the
// page image; a county whose return prints only a total has the total alone.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const DIR = 'data/elections-source/data/elections/house-of-commons-of-the-united-kingdom/';
/** @type {Map<string, any>} */
const fixes = new Map(JSON.parse(readFileSync(new URL('../../data/elections/corrections/source-checked-fixes.json', import.meta.url), 'utf8')).records
  .map((/** @type {{ sourceFile: string }} */ r) => [r.sourceFile, r]));
/** @param {string} contest @param {string} path @returns {string | undefined} */
const set = (contest, path) => fixes.get(`${DIR}${contest}.json`)?.operations.filter((/** @type {any} */ o) => o.op === 'set' && o.path === path).at(-1)?.value;
const ELECTORATE = 'Constituency.countInfo.Total_Electorate';

/** Contest: page, the figure, the classes printed. @type {Record<string, [number, number, number[]]>} */
const RETURN = {
  antrim: [3, 6572, [6056, 127, 389]], 'county-armagh': [3, 7076, [6802, 145, 129]], 'county-carlow': [3, 3546, [313, 160, 3073]],
  cavan: [4, 7814, [486, 218, 7110]], clare: [4, 13967, [12968, 67, 327, 605]], down: [5, 14115, [13324, 147, 644]],
  'county-dublin': [5, 4338, [2947, 591, 800]], kerry: [6, 6716, [5537, 438, 741]], kildare: [6, 1234, [370, 103, 761]],
  'county-kilkenny': [7, 1172, [589, 63, 520]], 'king-s-county': [7, 1244, [819, 48, 377]], leitrim: [7, 6108, [5950, 113, 45]],
  'county-limerick': [8, 12786, [10793, 774, 1032, 187]], 'county-londonderry': [8, 4657, [1, 353, 1, 81, 1, 4213, 7]], 'county-longford': [8, 3523, [3106, 125, 292]],
  'county-louth': [9, 2872, [659, 728, 332, 666, 487]], mayo: [9, 20462, [19987, 157, 318]], meath: [10, 1805, [1080, 62, 663]],
  monaghan: [10, 7124, [6754, 109, 261]], 'queen-s-county': [10, 5470, [4483, 225, 762]], roscommon: [11, 9325, [441, 199, 8685]],
  tyrone: [11, 9042, [8779, 155, 108]], 'county-waterford': [12, 2566, [333, 114, 2119]], westmeath: [12, 2847, [2275, 131, 441]],
  'county-wexford': [12, 9227, [8194, 452, 580, 1]], wicklow: [13, 1402, [1086, 59, 257]],
  'county-galway': [1, 16406, [15586, 127, 693]], 'county-sligo': [1, 6582, [5936, 288, 358]],
};

test('28 counties of June 1826 have the freeholders of April 1825, and the classes add up', () => {
  assert.equal(Object.keys(RETURN).length, 28);
  for (const [county, [page, figure, classes]] of Object.entries(RETURN)) {
    assert.equal(classes.reduce((a, b) => a + b, 0), figure, county);
    assert.equal(set(`1826-06-07/${county}`, ELECTORATE), String(figure), county);
    const paper = ['county-galway', 'county-sligo'].includes(county) ? '(434), xxii, 105' : '(312), xxii, 91';
    assert.equal(set(`1826-06-07/${county}`, 'electorateSource'), `Freeholders on the registers of April 1825 (House of Commons return, H.C. 1825 ${paper}, p. ${page})`, county);
  }
});

test('Fermanagh, Cork, Tipperary and Donegal stay without one; two by-elections take their county\'s', () => {
  for (const c of ['fermanagh', 'county-cork', 'tipperary', 'donegal']) assert.ok(!set(`1826-06-07/${c}`, ELECTORATE), c);
  assert.equal(set('1825-06-27/county-tyrone', ELECTORATE), '9042');
  assert.equal(set('1826-04-06/county-carlow', ELECTORATE), '3546');
});

test('the voters stay as the total poll where the electorate had been the voters; Galway\'s is only a lower bound', () => {
  const POLL = 'Constituency.countInfo.Total_Poll';
  for (const [c, voters] of Object.entries({ cavan: '4706', 'county-dublin': '2676', kerry: '2437', westmeath: '2507' })) assert.equal(set(`1826-06-07/${c}`, POLL), voters, c);
  assert.equal(set('1826-06-07/county-galway', POLL), undefined);
});
