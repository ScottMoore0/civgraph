// The older notes on Irish council contests as tables (owner, 26 Dec 2026; 498, and the 38 of the councils filled on 24 December): every note read whole,
// every number the contest's own, and no prose left for readers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { summarizeResult } from '@civgraph/core/election-domain.mjs';
import { OFFICIAL_CHECK_TEXT, contestCheckTable, officialCheckHtml } from '@civgraph/core/official-check.mjs';
import { applySourceCheckedFixes, fillReplacedImport, noteTableOf } from '../../scripts/build/election-manifest/corrections.mjs';
import { contestNotes } from '../../scripts/build/election-manifest/classify.mjs';
import { enrichDailResultWithWikipediaCounts } from '../../scripts/build/election-manifest/dail.mjs';
import { builtNoteTables } from '../../scripts/build/build-note-tables.mjs';
import { OLDER_NOTE, contestOf, fingerprint, noteProblems, readNote } from '../../scripts/lib/note-tables.mjs';

const SOURCE = 'data/elections-source/data/elections/';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(file, 'utf8'));
const fixes = /** @type {any[]} */ (json('data/elections/corrections/source-checked-fixes.json').records);
const older = fixes.filter((r) => OLDER_NOTE.test(r.reason || ''));
const file = json('data/elections/corrections/note-tables.json');
const formatNumber = (/** @type {number} */ n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const esc = (/** @type {unknown} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The contest as the build reads it and its page shows it. @param {string} sourceFile below ireland-local/ */
function shown(sourceFile) {
  const full = path.resolve(SOURCE, sourceFile);
  const [bodySlug = '', date = '', name = ''] = sourceFile.split('/');
  const constituency = path.basename(name, '.json');
  const entry = /** @type {any} */ ({ bodySlug, date, key: `${bodySlug}__${date}` });
  const raw = /** @type {any} */ (applySourceCheckedFixes(full, enrichDailResultWithWikipediaCounts(entry, full, fillReplacedImport(full, json(full)), constituency)));
  const result = /** @type {any} */ (summarizeResult(raw, constituency));
  const candidates = result.candidates.map((/** @type {any} */ c) => ({ name: c.name, party: c.party, firstPrefs: c.firstPrefs, elected: c.elected === true || /^elected/i.test(String(c.status || '')) }));
  const figures = { electorate: result.electorate, seats: result.seatsTotal, quota: result.quota, spoiled: result.spoiled, totalPoll: result.totalPoll };
  return { raw, candidates, figures, table: contestCheckTable(raw.officialCheck, candidates, { formatNumber, figures }) };
}
const rows = (/** @type {any} */ table) => table.rows.map((/** @type {any} */ r) => [r.label, r.civgraph, r.official, r.differs]);

test('536 notes, 536 tables; the file is what the notes give, and every figure agrees', () => {
  const built = builtNoteTables();
  assert.deepEqual(built.problems, []);
  assert.deepEqual([older.length, built.count, built.tables, file.records.length], [536, 536, 536, 536]);
  assert.equal(readFileSync('data/elections/corrections/note-tables.json', 'utf8').replace(/\r\n/g, '\n'), built.text, 'run node scripts/build/build-note-tables.mjs');
  for (const name of ['Civgraph held', 'the IrelandElection.com page lists', 'agree.', 'which gives']) assert.equal(built.text.split('"byHand"')[1]?.includes(name), false, `no prose: ${name}`);
});

test('no page is left with a note; every table carries the contest\'s own figures, and only five differ from their official books', () => {
  /** @type {string[]} */
  const bad = [];
  /** @type {string[]} */
  const differs = [];
  for (const { sourceFile } of file.records) {
    const { raw, candidates, figures, table } = shown(sourceFile);
    if (raw.correctionNote || contestNotes(raw).some((n) => n.label === 'Corrected')) bad.push(`${sourceFile}: a note is left`);
    if (table.rows.some((r) => r.civgraph === '')) bad.push(`${sourceFile}: an empty figure`);
    for (const r of table.rows) if (r.differs) differs.push(`${sourceFile} ${r.label} ${r.civgraph} ${r.official}`);
    for (const fix of raw.officialCheck.corrected || []) {
      if ('figure' in fix) { if (/** @type {any} */ (figures)[fix.figure] !== undefined && fix.figure !== 'validPoll' && !sourceFile.endsWith('1974-06-18/buncrana.json') && /** @type {any} */ (figures)[fix.figure] !== fix.to) bad.push(`${sourceFile}: ${fix.figure} ${fix.to}, shown ${/** @type {any} */ (figures)[fix.figure]}`); continue; }
      for (const name of 'sourceElected' in fix ? fix.to : ['sourceName' in fix ? fix.to : fix.candidate]) if (candidates.filter((/** @type {any} */ c) => c.name === name).length !== 1) bad.push(`${sourceFile}: ${name} is not one candidate`);
    }
    const html = officialCheckHtml(table, esc);
    if (/held no candidates|page lists|Checked on|undefined|null|\{\w+\}/.test(html)) bad.push(`${sourceFile}: ${html}`);
  }
  assert.deepEqual(bad, []);
  // Four printed lists miss the official valid poll by a few votes: the table shows both figures (w65-council-gaps).
  assert.deepEqual(differs, ['ireland-local/2024-06-07/ballyfermot-drimnagh.json Seats 5 6', 'ireland-local/1967-06-28/cashel.json Valid poll 6,222 6,225', 'ireland-local/1967-06-28/carrickmacross.json Valid poll 5,792 5,784', 'ireland-local/1974-06-18/galway-borough.json Valid poll 11,129 11,131', 'ireland-local/1974-06-18/sligo-borough.json Valid poll 6,366 6,368']);
});

test('Ardee 1974, the sample the owner saw', () => {
  const { table } = shown('ireland-local/1974-06-18/ardee.json');
  assert.deepEqual(rows(table), [['Candidates', '10', 'Not compared', false], ['Valid poll', '5,476', 'Not compared', false], ['Members elected', '5', 'Not compared', false], ['Electorate', '7,381', '7,381', false]]);
  assert.deepEqual(table.corrections, [{ label: 'Electorate', source: '7,385', civgraph: '7,381' }]);
  assert.equal(table.candidatesFrom, 'IrelandElection.com');
  assert.equal(table.officialFrom, '');
  assert.deepEqual(table.more, [{ label: 'Electorate:', text: 'Department of Local Government, 1975, p. 39; Dáil Éireann, 14 May 1974' }]);
});

test('what only one note says is kept: a source that differs, a misprint, a member wrongly given, figures a paper left unread', () => {
  const at = (/** @type {string} */ name) => shown(`ireland-local/${name}.json`).table;
  assert.deepEqual(at('1974-06-18/sligo').more, [
    { label: 'First preferences:', text: 'Sligo Champion, 21 June 1974, p. 1 (21 of the 23, without John Mulrooney, Seamus Kennelly)' },
    { label: 'Electorate:', text: 'Department of Local Government, 1975, p. 54; Sligo Champion, 21 June 1974, p. 1 (15,371); Dáil Éireann, 14 May 1974 (6,251)' },
  ]);
  assert.deepEqual(rows(at('2024-06-07/ballyfermot-drimnagh')).slice(-2), [['Seats', '5', '6', true], ['Quota', '2,048', '2,048', false]]);
  assert.deepEqual(at('1979-06-07/ardee').corrections, [{ label: 'Members elected', source: 'Patrick Roddy', civgraph: 'James Malone' }]);
  assert.deepEqual(at('1974-06-18/ballyjamesduff').corrections, [{ label: 'Name', source: "Patrick O'Reilly (former T.D. for Cavan)", civgraph: 'Patrick Reilly (of Kilnaleck)' }]);
  assert.deepEqual(at('1974-06-18/buncrana').corrections, [{ label: 'Quota', source: '1,650', civgraph: 'Missing' }, { label: 'Patrick McLaughlin’s party', source: 'Fine Gael', civgraph: 'Fianna Fáil' }]);
  // Civgraph shows no quota there: the note's own 1,713 (from the valid poll and six seats) is in the file only.
  assert.equal(file.records.find((/** @type {any} */ r) => r.sourceFile.endsWith('1974-06-18/buncrana.json')).corrected[0].to, 1713);
  assert.deepEqual(at('1979-06-07/enniscorthy').more?.at(-1), { label: 'Patrick Codd:', text: 'Department of the Environment, 1979, p. 160; Irish Independent, 11 June 1979, p. 6; ElectionsIreland.org (Wexford)' });
  assert.equal(at('2024-06-07/limerick-city-north').corrections.length, 17);
});

test('a note that changes is refused until it is read again, and a sentence no pattern fits is said', () => {
  const ardee = older.find((r) => r.sourceFile.endsWith('1974-06-18/ardee.json'));
  assert.throws(() => noteTableOf({ ...ardee, reason: `${ardee.reason} More.` }), /read from an earlier note/);
  assert.equal(readNote({ ...ardee, reason: `${ardee.reason} More.` }).left, 'More.');
  const { table } = readNote({ ...ardee, reason: ardee.reason.replace('5476', '5477') });
  assert.match(noteProblems(table, contestOf(ardee), null).join(), /validPoll: the note has 5477, the contest 5476/);
  assert.equal(file.records.find((/** @type {any} */ r) => r.sourceFile.endsWith('1974-06-18/ardee.json')).note, fingerprint(ardee.reason));
  assert.equal(noteTableOf(fixes.find((r) => r.reason && !OLDER_NOTE.test(r.reason))), null);
});

test("the table's words are the keyed ones", () => {
  const strings = readFileSync('data/i18n/strings/elections.txt', 'utf8');
  for (const [name, text] of Object.entries(OFFICIAL_CHECK_TEXT)) {
    const key = name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
    assert.ok(strings.includes(`@elections.official_check.${key} ${text} ¦`), `${key}: ${text}`);
  }
});
