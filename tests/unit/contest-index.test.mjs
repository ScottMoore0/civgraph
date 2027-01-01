/**
 * Which row of an election a contest is (packages/core/src/contest-match.mjs). An electoral area's names
 * include its county, and the first row that shared one was taken: in the map's results pane Tralee 2024 showed the votes of
 * Castleisland, and its changes were counted against another area of Kerry (found 26 Dec 2026).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareResults, contestIndex, contestKey, rowForKey } from '@civgraph/core/contest-match.mjs';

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

test('the address and the link of every area open that area, and an old address still opens one', () => {
  for (const row of now) assert.equal(rowForKey(now, contestKey(row)), row, row.constituency);
  // What a table's button says, which has only the name.
  for (const row of now) assert.equal(rowForKey(now, contestKey({ constituency: row.constituency })), row, row.constituency);
  assert.equal(rowForKey(now, 'athlone')?.constituency, 'Athlone (Roscommon)', 'an address from before the brackets were kept');
  // A town with its county's name: its own area, not the first of the county (Wexford opened Enniscorthy).
  const wexford = [area('Enniscorthy', 'WEXFORD', 1), area('Wexford', 'WEXFORD', 2)];
  assert.equal(rowForKey(wexford, 'wexford'), wexford[1]);
  assert.equal(rowForKey(now, 'kerry'), null, 'three areas have the county: none is guessed');
  assert.equal(rowForKey(now, 'westmeath'), now[1], 'one area has it');
  assert.equal(rowForKey(now, ''), null);
});

test('a change is counted from the same area last time, not from another with the same name but for its brackets', () => {
  const votes = (row, validPoll) => ({ ...row, validPoll, candidates: [] });
  const current = [votes(now[0], 100), votes(now[1], 200)];
  const previous = [votes(now[0], 60), votes(now[1], 150)];
  assert.deepEqual(compareResults(current, previous).map((row) => row.previous?.validPoll), [60, 150]);
});

test('a change is not counted from the other office of a ward, from half a county, or from one name two areas share', () => {
  const at = (name, before, peers = [name]) => {
    const rows = before.map((n) => (typeof n === 'string' ? { constituency: n } : n));
    const own = peers.map((n) => (typeof n === 'string' ? { constituency: n } : n));
    return rows[contestIndex(rows, { ...own[0] }, own)]?.constituency;
  };
  assert.equal(at('Harryville Ward (Alderman)', ['Harryville Ward']), undefined);
  assert.equal(at('Lurgan (aldermen)', ['Lurgan (councillors)']), undefined);
  assert.equal(at('Lurgan (councillors)', ['Lurgan', 'Lurgan (aldermen)'], ['Lurgan (councillors)', 'Lurgan (aldermen)']), 'Lurgan');
  assert.equal(at('Carrickfergus (6 seats)', ['Carrickfergus']), 'Carrickfergus');
  // 1974 has an Athlone in each county and 1967 only one, of a county it does not say.
  assert.equal(at('Athlone (Roscommon)', ['Athlone'], ['Athlone (Roscommon)', 'Athlone (Westmeath)']), undefined);
  // Leitrim in 1918 is drawn from two areas of the map, one of them named as its southern division was.
  const leitrim = { constituency: 'Leitrim', matchName: 'Leitrim', featureNames: ['Leitrim', 'Leitrim S'], featureAliases: ['Leitrim', 'Leitrim S'] };
  assert.equal(at(leitrim, ['Leitrim N', 'Leitrim S'], [leitrim]), undefined);
  // Multi-feature constituencies (1921/1922 on pc-1918-ireland) set matchName to featureNames[0]:
  // neither direction may match a combined constituency to its first component division alone.
  const carlowKilkenny = { constituency: 'Carlow Kilkenny', matchName: 'Carlow', featureNames: ['Carlow', 'Kilkenny N', 'Kilkenny S'], featureAliases: ['Carlow', 'Kilkenny N', 'Kilkenny S'] };
  assert.equal(at(carlowKilkenny, ['Carlow', 'Kilkenny N', 'Kilkenny S'], [carlowKilkenny]), undefined);
  const louthMeath = { constituency: 'Louth Meath', matchName: 'Louth', featureNames: ['Louth', 'Louth S', 'Meath N', 'Meath S'], featureAliases: ['Louth', 'Louth S', 'Meath N', 'Meath S'] };
  assert.equal(at('Louth', [louthMeath], ['Louth']), undefined);
});
