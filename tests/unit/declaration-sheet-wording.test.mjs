// The results sheets' own wording for the Northern Ireland council candidates of 1973 to 1997 (owner, 23 Dec 2026):
// every candidate of the seven general elections has it or a reason, it never decides the party, and one rule
// says when it is given beside the party (packages/core/src/party-names.mjs printedPartyWording).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applyDeclarationSheetWording, applyPartyLabelInterpretations, applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';
import { summarizeCandidateRows } from '@civgraph/core/election-domain.mjs';
import { printedLabelBeside, printedPartyWording } from '@civgraph/core/party-names.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (/** @type {string} */ f) => JSON.parse(readFileSync(path.join(ROOT, f), 'utf8'));
/** @type {{ sources: Record<string, { url: string }>, noWording: Record<string, string>, contests: Record<string, { sheet: string, page: number, candidates: Record<string, string>, nothingPrinted?: Record<string, string> }> }} */
const FILE = read('data/elections/ni-local/declaration-sheet-wording.json');
const nameOf = (/** @type {any} */ r) => String(r.candidateName || r.name || `${r.Firstname || ''} ${r.Surname || ''}`).trim();
/** A contest as the build reads it, with and without the sheets' wording. @param {string} file */
const contest = (file) => {
  const full = path.join(ROOT, file);
  const before = applyPartyLabelInterpretations(full, applySourceCheckedFixes(full, read(file)));
  return { before, after: applyDeclarationSheetWording(full, structuredClone(before)) };
};
const rowsOf = (/** @type {any} */ raw) => [...(raw.Constituency?.countGroup || []), ...(raw.candidates || [])];

test('every candidate of the seven council elections of 1973 to 1997 has the wording of the sheet, or a reason', () => {
  let candidates = 0, reasons = 0;
  for (const [file, c] of Object.entries(FILE.contests)) {
    assert.ok(FILE.sources[c.sheet]?.url && c.page > 0, `${file} names its sheet and page`);
    const { before, after } = contest(file);
    const named = new Set(Object.keys(c.candidates).map((n) => n.split(' #')[0]));
    for (const r of rowsOf(after)) {
      const text = r.Party_As_Printed || r.partyAsPrinted;
      if (c.nothingPrinted?.[nameOf(r)]) assert.ok(!text, `${file} ${nameOf(r)}: nothing printed`);
      else assert.ok(text && named.has(nameOf(r)), `${file} ${nameOf(r)}`);
    }
    // It is shown beside the party and never decides it.
    assert.deepEqual(rowsOf(after).map((r) => [r.Party_Name, r.party]), rowsOf(before).map((r) => [r.Party_Name, r.party]), file);
    candidates += Object.keys(c.candidates).length;
    reasons += Object.keys(c.nothingPrinted || {}).length;
  }
  for (const file of Object.keys(FILE.noWording)) assert.ok(read(file).source, `${file} is a contest on file`);
  assert.deepEqual([Object.keys(FILE.contests).length, candidates, reasons, Object.keys(FILE.noWording).length], [692, 7022, 5, 8]);
});

test("the sheet's wording is not a ballot description, and two men of one name keep their own", () => {
  const { after } = contest('data/elections-source/data/elections/local-government/1977-05-18/belfast-area-f.json');
  const stewarts = summarizeCandidateRows(/** @type {any} */ (after).Constituency.countGroup).filter((c) => c.name === 'James Stewart');
  assert.deepEqual(stewarts.map((c) => [c.party, c.partyAsPrinted, c.ballotDescription]).sort(), [['Communist Party of Ireland', 'Communist P. of I.', undefined], ['UUP', 'O. Un.', undefined]]);
  const ballots = read('data/elections/ballot-descriptions.json').contests;
  assert.deepEqual(Object.keys(ballots).filter((f) => FILE.contests[f]), [], 'one file for the ballot papers, one for the sheets');
});

test('one rule for the wording beside the party: given unless it is only the party written short', () => {
  for (const [printed, party] of /** @type {[string, string][]} */ ([['O. Un.', 'UUP'], ['Off. Un.', 'Ulster Unionist Party'], ['O.U.P', 'UUP'], ['ULSTER UNIONIST', 'UUP'], ['S.D.L.P.', 'SDLP'], ['A.', 'Alliance'], ['A.P.', 'Alliance Party'],
    ['Democratic Unionist - D.U.P.', 'DUP'], ['Indp.', 'Independent'], ['Indp. Un.', 'Independent Unionist'], ['Rep. Clubs', 'Republican Clubs'], ['Sinn Fein', 'Sinn Féin'], ['', 'UUP']])) assert.equal(printedPartyWording(printed, party), '', `${printed} beside ${party}`);
  for (const [printed, party] of /** @type {[string, string][]} */ ([['Un.', 'UUP'], ['Ulster Unionist', 'Independent Unionist'], ['O. Un.', 'UUUP'], ['DU UUUC', 'DUP'], ['Farmer Ulster Unionist', 'UUP'], ['Non-Party', 'Independent'],
    ['Rep. Clubs', "Workers' Party"], ['1990\'s', 'Independent'], ['Loy. Un. Col. (Van)', 'DUP']])) assert.equal(printedPartyWording(printed, party), printed, `${printed} beside ${party}`);
  // Where the record holds no wording, the label on file stays as it was shown.
  assert.equal(printedLabelBeside({ party: 'DUP', partyName: 'Democratic Unionist Party' }), 'DUP');
  assert.equal(printedLabelBeside({ party: 'UUP', partyName: 'Ulster Unionist Party', partyAsPrinted: 'O. Un.' }), '');
  assert.equal(printedLabelBeside({ party: 'Independent Unionist', partyName: 'Independent Unionist', partyAsPrinted: 'Ulster Unionist Party' }), 'Ulster Unionist Party');
});
