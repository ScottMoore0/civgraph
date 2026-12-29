// The electors of Irish cities and boroughs at the general election of 1831, from the boundary commissioners' count
// (H.C. 1831-2 (519), pp. vii-x), read on the printed page; and the seven contests where that count and the History of
// Parliament differ and the owner chose the figure (29 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const REPO = new URL('../../', import.meta.url);
/** @param {string} p */
const read = (p) => JSON.parse(readFileSync(new URL(p, REPO), 'utf8'));
const DIR = 'data/elections-source/data/elections/house-of-commons-of-the-united-kingdom/1831-04-28/';
/** @type {Record<string, [number, string]>} */
const ELECTORS = {
  armagh: [13, 'ix'], athlone: [71, 'ix'], bandon: [13, 'ix'], belfast: [13, 'ix'], carlow: [13, 'ix'], cashel: [26, 'ix'], ennis: [13, 'ix'],
  'londonderry-city': [450, 'ix'], sligo: [13, 'ix'], tralee: [13, 'ix'], carrickfergus: [851, 'vii'], dublin: [5700, 'vii'], 'galway-borough': [2094, 'vii'], dungarvan: [871, 'x'],
};
/** Where the History of Parliament gives another number: the count is used. @type {Record<string, [number, string]>} */
const COUNTED = { clonmel: [94, 'ix'], downpatrick: [493, 'x'], dungannon: [12, 'ix'], enniskillen: [14, 'ix'], 'limerick-city': [2413, 'vii'], lisburn: [141, 'x'], 'waterford-city': [980, 'vii'] };
const fixes = new Map(read('data/elections/corrections/source-checked-fixes.json').records.map((/** @type {any} */ r) => [r.sourceFile, r]));
/** @param {string} name @param {string} path */
const set = (name, path) => (fixes.get(`${DIR}${name}.json`)?.operations || []).find((/** @type {any} */ o) => o.op === 'set' && o.path === path)?.value;

test('fourteen boroughs of 1831 take the electors the commissioners counted, with the page', () => {
  for (const [name, [electors, page]] of Object.entries(ELECTORS)) {
    assert.equal(set(name, 'Constituency.countInfo.Total_Electorate'), String(electors), name);
    assert.ok(set(name, 'electorateSource').endsWith(`(House of Commons paper, H.C. 1831-2 (519), p. ${page})`), name);
    // The file itself held none, or (Athlone) the number who voted.
    const held = read(`${DIR}${name}.json`).Constituency.countInfo.Total_Electorate;
    assert.ok(!held || name === 'athlone', name);
  }
  // Those who voted, where that is known, are no more than the electors.
  assert.equal(set('athlone', 'Constituency.countInfo.Total_Poll'), '36');
  assert.equal(set('londonderry-city', 'Constituency.countInfo.Total_Poll'), '265');
});

test('seven more take the count, though the History of Parliament gives another number', () => {
  for (const [name, [electors, page]] of Object.entries(COUNTED)) {
    assert.equal(set(name, 'Constituency.countInfo.Total_Electorate'), String(electors), name);
    assert.ok(set(name, 'electorateSource').endsWith(`H.C. 1831-2 (519), p. ${page})`), name);
  }
  assert.equal(set('downpatrick', 'Constituency.countInfo.Total_Poll'), '378');
});

test('Kinsale, New Ross and Newry take the History of Parliament\'s number; Wexford has none', () => {
  assert.equal(set('kinsale', 'Constituency.countInfo.Total_Electorate'), '64');
  assert.equal(set('new-ross', 'Constituency.countInfo.Total_Electorate'), '24');
  // 554 voted, and 70 more were on the list.
  assert.equal(set('newry', 'Constituency.countInfo.Total_Electorate'), '624');
  assert.equal(set('newry', 'Constituency.countInfo.Total_Poll'), '554');
  assert.equal(fixes.has(`${DIR}wexford.json`), false);
});
