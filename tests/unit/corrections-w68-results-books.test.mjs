// The council elections of June 1967 and June 1974 against the Department's results books and the minutes of Wicklow
// County Council (stream w68-gaps; owner, 26 Dec 2026): what was corrected, and the comparisons on file.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { NO_LABEL, summarizeResult } from '@civgraph/core/election-domain.mjs';
import { statementErrors } from '@civgraph/core/figure-sources.mjs';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BODY = 'data/elections-source/data/elections/ireland-local/';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
/** The contest as the build reads it. @param {string} at @returns {any} */
const contestOf = (at) => applySourceCheckedFixes(path.join(ROOT, BODY, `${at}.json`), json(`${BODY}${at}.json`));
const FIXES = json('data/elections/corrections/source-checked-fixes.json');
const BATCHES = ['w68-results-book-1974-2026-12-26', 'w68-wicklow-minutes-1967-2026-12-26', 'w68-results-tables-1967-2026-12-26'];
/** @type {any[]} */
const MINE = FIXES.records.filter((/** @type {any} */ r) => (r.alsoBatches ?? []).some((/** @type {string} */ b) => BATCHES.includes(b)));
const elected = (/** @type {any} */ doc) => doc.candidates.filter((/** @type {any} */ c) => c.status === 'Elected').map((/** @type {any} */ c) => c.name);

test('each corrected contest says which source gave the new figure, and its page has a table, not a note', () => {
  assert.equal(MINE.length, 14);
  const tables = json('data/elections/corrections/note-tables.json').records.map((/** @type {any} */ t) => t.sourceFile);
  for (const r of MINE) {
    assert.deepEqual(statementErrors(r.figureSources, { citations: 1 + r.additionalSources.length, held: [] }), [], r.sourceFile);
    assert.ok(r.officialResults || tables.includes(r.sourceFile.replace('data/elections-source/data/elections/', '')), r.sourceFile);
  }
  for (const b of BATCHES) assert.ok(FIXES.batches[b], b);
});

test('1974: an electorate is the book\'s where a second source has it; where the book stands alone, ours stays and the difference is listed', () => {
  // County Carlow: with these three the four areas add up to the 22,796 that both the book and the Minister's answer print.
  const electorates = { borris: 4091, carlow: 8715, muinebhheag: 4891, castleconnell: 13827, 'athlone-roscommon': 5486, boyle: 7163, castlerea: 11241, enniscorthy: 14225 };
  assert.equal(['borris', 'carlow', 'muinebhheag', 'tullow'].reduce((n, area) => n + contestOf(`1974-06-18/${area}`).meta.electorate, 0), 22796);
  for (const [area, n] of Object.entries(electorates)) assert.equal(contestOf(`1974-06-18/${area}`).meta.electorate, n, area);
  for (const [area, n] of Object.entries({ tinnahinch: 675, lismore: 768 })) {
    const doc = contestOf(`1974-06-18/${area}`);
    assert.equal(doc.meta.quota, n, area);
    assert.equal(n, Math.floor(doc.meta.valid_poll / (doc.seats + 1)) + 1, area);
  }
});

const candidate = (/** @type {string} */ at, /** @type {string} */ name) => contestOf(at).candidates.find((/** @type {any} */ c) => c.name === name);

test('a party changes only where the book and a paper that names the person agree', () => {
  assert.equal(candidate('1974-06-18/cork-south-west', 'John Kelleher').party, 'Fianna Fáil');
  assert.equal(candidate('1974-06-18/buncrana', 'Patrick McLaughlin').party, 'Fianna Fáil');
  assert.equal(candidate('1974-06-18/drogheda', 'Clarke').party, 'Sinn Féin (Official)');
  // The book alone, by its party totals: ours stay.
  assert.equal(candidate('1974-06-18/monaghan', 'John Mills').party, 'Independent');
  assert.equal(candidate('1974-06-18/bray', 'Garret Nolan').party, 'Fine Gael');
  // Two sources count him among the others and neither names his party.
  const flynn = summarizeResult(contestOf('1967-06-28/dundalk'), 'Dundalk').candidates.find((/** @type {any} */ c) => c.name === 'M. Flynn');
  assert.deepEqual([flynn?.party, flynn?.partyAsPrinted], [NO_LABEL, 'Others']);
});

test('Buncrana 1974: the book alone names Sean McLaughlin, so the member stays Tony Gill and the difference is listed', () => {
  assert.deepEqual(elected(contestOf('1974-06-18/buncrana')).sort(), ['Alex Diver', 'Bertie Boggs', 'Conal Doogan', 'Hugh Conaghan', 'Michael Deery', 'Tony Gill']);
});

test('what no source prints is marked in the data: two first preferences, and the area of nine members of Wicklow', () => {
  const marked = (/** @type {string} */ at) => summarizeResult(contestOf(at), 'x').candidates.filter((/** @type {any} */ c) => c.workedOut).map((/** @type {any} */ c) => `${c.name}: ${c.workedOut}`).sort();
  assert.deepEqual(marked('1967-06-28/cork-south-west'), ['Harry Reid: votes']);
  assert.deepEqual(marked('1974-06-18/wicklow'), ['Frank Hynes: votes']);
  assert.deepEqual(['arklow', 'baltinglass', 'bray', 'wicklow'].map((area) => marked(`1967-06-28/${area}`).length), [1, 1, 6, 1]);
});

test('Wicklow 1967: the 21 members of the first meeting, by party as in the Department\'s table', () => {
  /** @type {Record<string, number>} */
  const seats = {};
  for (const area of ['arklow', 'baltinglass', 'bray', 'wicklow']) for (const c of contestOf(`1967-06-28/${area}`).candidates) if (c.status === 'Elected') seats[c.party] = (seats[c.party] ?? 0) + 1;
  assert.deepEqual(seats, { 'Fianna Fáil': 9, 'Fine Gael': 5, 'Irish Labour': 5, Independent: 2 });
  assert.ok(elected(contestOf('1967-06-28/baltinglass')).includes("M. J. O'Neill"));
});

test('the comparisons: a contest is marked checked only where nothing differs', () => {
  /** @type {any[]} */
  const rows = json('data/elections/web-checked-sources.json').records.filter((/** @type {any} */ r) => r.batch === 'w68-results-books-2026-12-26');
  const of = (/** @type {string} */ date, /** @type {string} */ title) => rows.filter((r) => r.file.includes(date) && r.title.startsWith(title));
  const [y1974, y1967, minutes] = [of('1974-06-18', 'Local Elections'), of('1967-06-28', 'Local Elections'), of('1974-06-18', 'Minutes')];
  assert.deepEqual([y1974, y1967, minutes].map((l) => [l.length, l.filter((r) => r.checked).length]), [[112, 87], [106, 98], [4, 4]]);
  for (const r of rows) assert.equal(r.checked, r.disagreements.length === 0, r.file);
});
