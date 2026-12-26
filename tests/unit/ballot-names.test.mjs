// Names as the Statements of Persons Nominated print them (data/elections/ballot-names.json; stream w67-ballot-names,
// 25 Dec 2026): each stands beside the name shown, never in its place, and no person's id moves. The four people whose
// names Civgraph had wrong are corrected in source-checked-fixes.json.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { summarizeCandidateRows } from '@civgraph/core/election-domain.mjs';
import { applyBallotDescriptions, applyBallotNames, applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = 'data/elections-source/data/elections/';
const read = (/** @type {string} */ f) => JSON.parse(readFileSync(path.join(ROOT, f), 'utf8'));
/** @typedef {string | { id: string, page: string }} Cited */
/** @type {{ sources: Record<string, { title: string, publisher: string, url?: string, kind?: string }>, contests: Record<string, { source: Cited[], confirmedBy: Cited[], candidates: Record<string, string> }> }} */
const FILE = read('data/elections/ballot-names.json');

/** A contest before and after the names are laid over it, as the build reads it. @param {string} file */
function contest(file) {
  const full = path.join(ROOT, file);
  const before = applyBallotDescriptions(full, applySourceCheckedFixes(full, read(file)));
  return { before, after: applyBallotNames(full, structuredClone(before)) };
}
const candidate = (/** @type {string} */ file, /** @type {string} */ name) => {
  const found = summarizeCandidateRows(contest(`${DIR}${file}.json`).after.Constituency.countGroup).find((c) => c.name === name);
  assert.ok(found, `${file}: ${name}`);
  return found;
};

test('every name has the notice or sheet that prints it and another source that agrees', () => {
  const cited = new Set();
  for (const [file, c] of Object.entries(FILE.contests)) {
    assert.ok(c.source.length && c.confirmedBy.length, file);
    const ids = [...c.source, ...c.confirmedBy].map((s) => (typeof s === 'string' ? s : s.id));
    assert.equal(new Set(ids).size, ids.length, `${file}: a source named twice`);
    for (const id of ids) { assert.ok(FILE.sources[id]?.title, `${file}: ${id}`); cited.add(id); }
    for (const printed of Object.values(c.candidates)) assert.match(printed, /^\S.*, \S.*\S$/, `${file}: ${printed}`);
  }
  assert.deepEqual(Object.keys(FILE.sources).filter((id) => !cited.has(id)), []);
});

test('the ballot name is added to every count row, and nothing else of the candidate changes', () => {
  let names = 0;
  for (const [file, c] of Object.entries(FILE.contests)) {
    const { before, after } = contest(file);
    const rows = after.Constituency.countGroup;
    rows.forEach((/** @type {Record<string, unknown>} */ row, /** @type {number} */ i) => {
      const was = before.Constituency.countGroup[i];
      const printed = c.candidates[String(row['candidateName'])];
      if (printed) assert.deepEqual(row, { ...was, Name_Display: was.Name_Display || was.candidateName, Name_As_Printed: printed });
      else assert.deepEqual(row, was);
    });
    for (const [name, printed] of Object.entries(c.candidates)) {
      const found = summarizeCandidateRows(rows).find((r) => r.name === name);
      assert.equal(found?.nameAsPrinted, printed, `${file}: ${name}`);
      names += 1;
    }
  }
  assert.equal(names, 64);
});

test('a name with no row in its contest stops the build', () => {
  const [file = '', c] = Object.entries(FILE.contests)[0] ?? [];
  assert.ok(c);
  assert.throws(() => applyBallotNames(path.join(ROOT, file), { Constituency: { countGroup: [{ candidateName: 'Nobody' }] } }), /has no candidate/);
});

test('Gerry Fitt keeps his name beside the ballot paper\'s; "Peter Barry" of January 1986 is Wesley Williamson in all four contests', () => {
  const fitt = candidate('house-of-commons-of-the-united-kingdom/1974-10-10/belfast-west', 'Gerry Fitt');
  assert.deepEqual([fitt.displayName, fitt.nameAsPrinted], [undefined, 'Fitt, Gerard']);
  for (const area of ['strangford', 'east-londonderry', 'north-antrim', 'south-antrim']) {
    const barry = candidate(`house-of-commons-of-the-united-kingdom/1986-01-23/${area}`, 'Wesley Williamson');
    assert.equal(barry.nameAsPrinted, 'Barry, Peter', area);
    assert.match(String(barry.ballotDescription), /^For the Anglo.Irish Agreement$/, area);
  }
});

test('the four people whose names were wrong are shown by the right one, with their candidate ids unmoved', () => {
  for (const [file, name, shown, printed] of /** @type {[string, string, string, string][]} */ ([
    ['local-government/1985-05-15/laganbank', 'Gerard McKettrick', 'Gerard McGettrick', 'McGettrick, Gerard Joseph'],
    ['local-government/1989-05-17/laganbank', 'Gerard McKettrick', 'Gerard McGettrick', 'McGettrick, Gerard'],
    ['local-government/1985-05-15/limavady-town', 'Samuel Millar', 'Samuel Miller', 'Miller, Samuel James'],
    ['northern-ireland-assembly/1982-10-20/armagh', "Jim O'Hagan", "Joseph O'Hagan", "O'Hagan, Joseph Benignus"],
    ['northern-ireland-assembly/1982-10-20/armagh', 'Allister Black', 'Alister Black', 'Black, Alister'],
  ])) {
    const c = candidate(file, name);
    assert.deepEqual([c.displayName, c.nameAsPrinted], [shown, printed], file);
  }
});

// The provenance build (ballotPaperLayer) lists a source with a kind among the contest's sources; the result
// sheets have none, their contests citing them already.
test('every notice that prints a name is credited: it has a registered kind, and gives its paper, date and page', () => {
  const notices = [FILE, read('data/elections/ballot-descriptions.json')].flatMap((f) => Object.entries(/** @type {typeof FILE.sources} */ (f.sources)))
    .filter(([, s]) => /page supplied by/.test(s.publisher));
  assert.equal(notices.length, 33);
  for (const [id, s] of notices) {
    assert.equal(s.kind, 'official', id);
    assert.match(s.publisher, /^[A-Z][\w ]+, \d{1,2} [A-Z][a-z]+ \d{4}, p\. \d+ \(/, id);
  }
  for (const [file, c] of Object.entries(FILE.contests)) {
    for (const cited of c.source) {
      const s = FILE.sources[typeof cited === 'string' ? cited : cited.id];
      assert.ok(s?.kind || /result sheet|results/i.test(String(s?.title)), `${file}: ${JSON.stringify(cited)}`);
    }
  }
});

test('Erne East, May 1986: the three candidates have the forenames the notice prints', () => {
  const file = `${DIR}local-government/1986-05-21/erne-east.json`;
  const names = summarizeCandidateRows(contest(file).after.Constituency.countGroup).map((c) => c.name).filter((n) => n !== 'Non-transferable');
  assert.deepEqual(names.sort(), ['Brian McCaffrey', 'Sheila Reihill', 'Thomas Johnston']);
});
