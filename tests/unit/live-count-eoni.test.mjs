/**
 * Election night's importer of EONI result sheets (scripts/ingest/live-count/eoni-sheet.mjs): a
 * sheet in the AE 113 layout (two blocks of stages, built here as the held 2022 sheets are laid
 * out), its stages as count events, names matched to the set-up, and the last seat filled without
 * the quota. Checked by hand against the 12 held 2022 Assembly sheets on 29 Nov 2026: every
 * candidate elected matches the records.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import XLSX from 'xlsx';
import { displayName, parseResultSheet, sameCandidate, sheetEvents, sheetRows } from '../../scripts/ingest/live-count/eoni-sheet.mjs';
import { applyLiveEvent, electedIn } from '@civgraph/core/live-count.mjs';

const pad = (/** @type {unknown[]} */ row, n = 14) => [...row, ...Array(Math.max(0, n - row.length)).fill(null)];
/** Two blocks: stages 1-3, then the candidates again with stages 3-4 (stage 4 not yet counted in the first test). */
const rows = (/** @type {boolean} */ stage4) => [
  pad(['NI Assembly Election', null, null, null, null, 'Stage 4']),
  pad(['Constituency of', null, null, 'Sample Down']),
  pad([null, null, 'Eligible Electorate', 2000, 'Number to be Elected', null, 2, 'Invalid Votes', null, 10, 'Electoral Quota of', 334]),
  pad([null, null, 'Votes Polled', 1010, 'Total Valid Votes', null, 1000]),
  pad([null, null, null, null, 'Stage 1', 'Stage 2', null, 'Stage 3']),
  pad(['Elected', 'No', 'Candidate', 'Description', '1st Preference', null, 'Total', null, 'Total']),
  pad(['Elected', 0, 'ADAMS, Ann Mary', 'Party P', 400, -66, 334, 0, 334]),
  pad([stage4 ? 'Elected' : 0, 0, 'BROWN, Bob', 'Party Q', 300, 30, 330, 0, 330]),
  pad(['Excluded', 0, "O'NEILL, Cara", 'Party R', 200, 36, 236, -236, 0]),
  pad([0, 0, 'DUNNE, Dan', 'Party Q', 100, 0, 100, 200, 300]),
  pad([null, null, null, 'Non transferable', null, 0, 0, 36, 36]),
  pad([null, null, null, 'Totals', 1000]),
  pad([]),
  pad([null, null, null, null, 'Stage 1', 'Stage 3', null, 'Stage 4']),
  pad(['Elected', 'No', 'Candidate', 'Description', '1st Preference', null, 'Total', null, 'Total']),
  pad(['Elected', 0, 'ADAMS, Ann Mary', 'Party P', 400, 0, 334, 0, stage4 ? 334 : 0]),
  pad([stage4 ? 'Elected' : 0, 0, 'BROWN, Bob', 'Party Q', 300, 0, 330, 0, stage4 ? 330 : 0]),
  pad(['Excluded', 0, "O'NEILL, Cara", 'Party R', 200, 0, 0, 0, 0]),
  pad([0, 0, 'DUNNE, Dan', 'Party Q', 100, 0, 300, 0, stage4 ? 300 : 0]),
  pad([0, 0, 0, 0, 0]),
];
const contest = { slug: 'sample-down', candidates: [{ name: 'Ann Adams' }, { name: 'Bob Brown' }, { name: "Cara O'Neill" }, { name: 'Dan Dunne' }] };

test('names: "SURNAME, Forenames" matches the set-up by surname and first forename', () => {
  assert.equal(displayName("O'NEILL, Cara"), "Cara O'Neill");
  assert.equal(displayName('MCREYNOLDS, Peter'), 'Peter McReynolds');
  assert.ok(sameCandidate('ADAMS, Ann Mary', 'Ann Adams'));
  assert.ok(sameCandidate('BEGGS, Roy', 'Roy Beggs Jr'));
  assert.ok(sameCandidate('NÍ CHUILÍN, Carál', 'Carál Ní Chuilín'));
  assert.ok(!sameCandidate('ADAMS, Ann', 'Ann Brown'));
});

test('the sheet: its header figures, its candidates, and only the stages counted so far', () => {
  const s = parseResultSheet(rows(false));
  assert.deepEqual([s.constituency, s.electorate, s.seats, s.valid, s.quota], ['Sample Down', 2000, 2, 1000, 334]);
  assert.deepEqual(s.candidates.map((c) => c.name), ['ADAMS, Ann Mary', 'BROWN, Bob', "O'NEILL, Cara", 'DUNNE, Dan']);
  assert.deepEqual(s.stages.map((x) => x.n), [1, 2, 3], 'stage 4 reads 0 for all: not counted yet');
  assert.deepEqual(s.stages[2]?.totals, [334, 330, 0, 300]);
  assert.equal(s.stages[2]?.nonTransferable, 36);
});

test('the stages as events: elected at the quota, excluded where their total ends; the final sheet fills the last seat', () => {
  const during = sheetEvents(parseResultSheet(rows(false)), contest);
  assert.deepEqual(during.map((e) => [e.n, e.elected, e.excluded]), [[1, [0], []], [2, [], [2]], [3, [], []]]);
  const final = sheetEvents(parseResultSheet(rows(true)), contest, { final: true, source: 'https://www.eoni.org.uk/media/x/sample.xlsx' });
  assert.deepEqual(final.map((e) => [e.n, e.elected, e.excluded]), [[1, [0], []], [2, [], [2]], [3, [], []], [4, [1], []]]);
  let doc = applyLiveEvent(null, { op: 'setup', election: { key: 'sample', title: 'Sample', body: 's', previousTitle: null, layerId: null,
    contests: [{ slug: 'sample-down', name: 'Sample Down', featureName: null, seats: 2, quota: 334, valid: 1000, electorate: 2000, previous: {}, candidates: contest.candidates.map((c) => ({ ...c, party: 'P', colour: null })) }] } }, 't');
  for (const e of final) doc = applyLiveEvent(doc, e, 't');
  assert.equal(doc.contests['sample-down']?.status, 'declared');
  assert.deepEqual(electedIn(/** @type {any} */ (doc.contests['sample-down'])), [0, 1]);
  assert.throws(() => sheetEvents(parseResultSheet(rows(false)), { slug: 'x', candidates: [{ name: 'Zed Nobody' }] }), /not on the sheet: Zed Nobody/);
});

test('a sheet is read from XLSX bytes', () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows(true)), 'Stage 4');
  const back = sheetRows(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  assert.equal(parseResultSheet(back).stages.length, 4);
});
