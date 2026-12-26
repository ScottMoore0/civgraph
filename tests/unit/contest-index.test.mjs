/**
 * Which row of an election a contest is (packages/map/src/election/result-match.mjs contestIndex). An electoral area's names
 * include its county, and the first row that shared one was taken: in the map's results pane Tralee 2024 showed the votes of
 * Castleisland, and its changes were counted against another area of Kerry (found 26 Dec 2026).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contestIndex } from '../../packages/map/src/election/result-match.mjs';

const area = (constituency, county, number, more = {}) => ({
  constituency, localBody: null, matchName: `${constituency.toUpperCase()} LEA-${number}`, featureAliases: [county], ...more
});
const now = [area('Athlone (Roscommon)', 'ROSCOMMON', 6), area('Athlone (Westmeath)', 'WESTMEATH', 5), area('Castleisland', 'KERRY', 6),
  area('Kenmare', 'KERRY', 1), area('Tralee', 'KERRY', 7)];

test('a copy of a contest is its own row, not the first of its county', () => {
  assert.deepEqual(now.map((row) => contestIndex(now, { ...row })), [0, 1, 2, 3, 4]);
  assert.equal(contestIndex(now, now[3]), 3, 'the row itself');
});

test('the same contest last time has its name; an area that is new has none, not a neighbour', () => {
  const before = [area('Castleisland', 'KERRY', 2), area('Tralee', 'KERRY', 5), area('Athlone', 'WESTMEATH', 1)];
  assert.equal(contestIndex(before, now[4], now), 1);
  assert.equal(contestIndex(before, now[3], now), -1, 'Kenmare is new');
  const oneInKerry = [area('Tralee', 'KERRY', 5)];
  assert.equal(contestIndex(oneInKerry, now[3], now), -1, 'the county, which three areas have, says nothing');
});

test('a contest renamed since is found by a name only the two share, and two rows alike are not guessed between', () => {
  const renamed = { ...area('Adare', 'LIMERICK', 1), featureAliases: ['Adare Rathkeale', 'LIMERICK'] };
  assert.equal(contestIndex([area('Croom', 'LIMERICK', 2), area('Adare Rathkeale', 'LIMERICK', 3)], renamed, [renamed, area('Newcastle West', 'LIMERICK', 4)]), 1);
  const ward = (localBody) => ({ constituency: 'Town', localBody });
  assert.equal(contestIndex([ward('Newry'), ward('Omagh')], ward('Omagh')), 1);
  assert.equal(contestIndex([ward('Newry'), ward('Omagh')], ward('Armagh')), -1);
  assert.equal(contestIndex([], ward('Armagh')), -1);
});
