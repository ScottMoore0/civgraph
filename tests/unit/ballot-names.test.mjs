// Names as the Statements of Persons Nominated print them (data/elections/ballot-names.json; stream w67-ballot-names,
// 25 Dec 2026): each stands beside the name shown, never in its place, and no person's id moves. The five people whose
// names Civgraph had wrong are corrected in source-checked-fixes.json.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { summarizeCandidateRows } from '@civgraph/core/election-domain.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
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

test('the five people whose names were wrong are shown by the right one, with their candidate ids unmoved', () => {
  for (const [file, name, shown, printed] of /** @type {[string, string, string, string][]} */ ([
    ['local-government/1985-05-15/laganbank', 'Gerard McKettrick', 'Gerard McGettrick', 'McGettrick, Gerard Joseph'],
    ['local-government/1989-05-17/laganbank', 'Gerard McKettrick', 'Gerard McGettrick', 'McGettrick, Gerard'],
    ['local-government/1985-05-15/limavady-town', 'Samuel Millar', 'Samuel Miller', 'Miller, Samuel James'],
    ['northern-ireland-assembly/1982-10-20/armagh', "Jim O'Hagan", "Joseph O'Hagan", "O'Hagan, Joseph Benignus"],
    ['northern-ireland-assembly/1982-10-20/armagh', 'Allister Black', 'Alister Black', 'Black, Alister'],
    ['northern-ireland-assembly/1973-06-28/londonderry', 'Sheena Conn', 'Shena Conn', 'Sheena Conn'],
    ['northern-ireland-constitutional-convention/1975-05-01/londonderry', 'Sheena Conn', 'Shena Conn', 'Conn, Shena Elizabeth'],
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

// Owner, 26 Dec 2026: Currie 1979 and Seawright 1987 under the labels of the notice, the sheet and Walker. Neither
// label is the party whose name it carries, so neither is counted in that party's history.
test('Austin Currie 1979 is Independent SDLP and George Seawright 1987 Protestant Unionist, each apart from the party of that name', () => {
  const resolver = createPartyResolver(/** @type {Parameters<typeof createPartyResolver>[0]} */ (/** @type {unknown} */ (loadRegistry('parties'))));
  const commons = 'house-of-commons-of-the-united-kingdom';
  const id = (/** @type {string} */ label, /** @type {string} */ date, body = commons) => resolver.resolve(label, { body, date }).id;
  const currie = candidate(`${commons}/1979-05-03/fermanagh-and-south-tyrone`, 'Austin Currie');
  const seawright = candidate(`${commons}/1987-06-11/belfast-north`, 'George Seawright');
  assert.deepEqual([currie.party, id(String(currie.party), '1979-05-03')], ['Independent SDLP', 'independent-sdlp']);
  assert.deepEqual([seawright.party, id(String(seawright.party), '1987-06-11')], ['Protestant Unionist', 'protestant-unionist-1985']);
  // His council label of 1985 goes with it; the party of 1966 to 1971 keeps its own.
  assert.equal(id('Protestant Unionist', '1985-05-15', 'local-government'), 'protestant-unionist-1985');
  assert.equal(id('Protestant Unionist', '1971-04-07', 'belfast-county-borough-council'), 'protestant-unionist');
  assert.equal(id('Protestant Unionist', '1970-04-16', 'parliament-of-northern-ireland'), 'protestant-unionist');
  assert.equal(id('Protestant Unionist Party', '1970-06-18'), 'protestant-unionist');
  assert.deepEqual([resolver.nameOf('protestant-unionist'), resolver.nameOf('protestant-unionist-1985')], ['Protestant Unionist Party', 'Protestant Unionist']);
});
