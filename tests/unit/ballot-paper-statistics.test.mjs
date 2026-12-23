/**
 * Rejected ballot papers by reason, postal and proxy votes (data/elections/ballot-paper-statistics.json,
 * packages/core/src/ballot-paper-statistics.mjs), and the figures corrected with them on 23 Dec
 * 2026: the 1998 referendum's electorate and the 2018 recall petition (w63-figures).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { POSTAL_COLUMNS, contestBallotPapers, statisticsByElection, statisticsErrors, statisticsOf } from '@civgraph/core/ballot-paper-statistics.mjs';
import { summarizeResult } from '@civgraph/core/election-domain.mjs';
import { BALLOT_PAPERS_BY_ELECTION, applySourceCheckedFixes, applyWalkerCorrections } from '../../scripts/build/election-manifest/corrections.mjs';
import { BALLOT_PAPER_COLUMNS, CONTEST_COLUMNS, ballotPaperColumns } from '../../scripts/build/elections-app/open-data-model.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = path.join(ROOT, 'data', 'elections-source', 'data', 'elections');
/** @param {string} file */
const json = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const doc = json('data/elections/ballot-paper-statistics.json');
const byKey = statisticsByElection(doc, (file) => json(file).rows);
const W = 'house-of-commons-of-the-united-kingdom';

/** A contest as the build corrects it. @param {string} rel */
function contest(rel) {
  const file = path.join(SOURCE, rel);
  const raw = applySourceCheckedFixes(file, applyWalkerCorrections(file, JSON.parse(readFileSync(file, 'utf8'))));
  return { raw, result: summarizeResult(raw, raw.constituency) };
}
const slug = (/** @type {string} */ name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

test('every reason adds up to its total and every column to the printed total', () => {
  assert.deepEqual(statisticsErrors(doc), []);
  assert.equal(doc.rounds.length, 15);
});

test('nine Westminster elections have their rejected papers by reason, and every total is the contest\'s own', () => {
  const rounds = doc.rounds.filter((/** @type {any} */ r) => r.rejected && r.election.startsWith(W));
  assert.deepEqual(rounds.map((/** @type {any} */ r) => r.election.slice(W.length + 1)),
    ['1974-02-28', '1974-10-10', '1979-05-03', '1983-06-09', '1987-06-11', '1992-04-09', '1997-05-01', '2001-06-07', '2005-05-05']);
  let contests = 0;
  for (const round of rounds) for (const area of round.rejected.areas) {
    const { result } = contest(`${round.election}/${slug(area.name)}.json`);
    assert.equal(result.spoiled, area.total, `${round.election} ${area.name}`);
    contests += 1;
  }
  assert.equal(contests, 141);
});

test('postal votes are held for fourteen polls; each area is a contest of that poll, but at the counts of all Northern Ireland', () => {
  const rounds = doc.rounds.filter((/** @type {any} */ r) => r.postal);
  assert.equal(rounds.length, 14);
  assert.equal(rounds.reduce((/** @type {number} */ s, /** @type {any} */ r) => s + r.postal.areas.length, 0), 225);
  for (const round of rounds) {
    if (/referendum|european/.test(round.election)) { assert.equal(round.postal.areas.length, 18); continue; }
    for (const area of round.postal.areas) assert.ok(existsSync(path.join(SOURCE, round.election, `${slug(area.name)}.json`)), `${round.election} ${area.name}`);
  }
  assert.deepEqual(rounds.filter((/** @type {any} */ r) => r.proxy).map((/** @type {any} */ r) => r.election.split('/')[1]), ['1998-05-22-belfast-agreement', '2001-06-07', '2005-05-05']);
});

test('the 1998 referendum: 1,175,741 electors, which its 18 constituencies add up to, with the other figure in the note', () => {
  const { raw, result } = contest('northern-ireland-referendum/1998-05-22-belfast-agreement/northern-ireland.json');
  assert.equal(result.electorate, 1175741);
  assert.deepEqual([result.totalPoll, result.validPoll, result.spoiled, result.turnoutPct], [953583, 951845, 1738, 81.1]);
  const stats = byKey.get('northern-ireland-referendum__1998-05-22-belfast-agreement');
  assert.deepEqual(stats?.turnout?.total, { electorate: 1175741, votesCast: 953583, turnoutPct: 81.1 });
  assert.equal(stats?.turnout?.rows.length, 18);
  for (const r of stats?.turnout?.rows || []) assert.equal(r.turnoutPct.toFixed(2), (100 * r.votesCast / r.electorate).toFixed(2), r.name);
  assert.match(String(stats?.electorateNote), /1,175,403/);
  assert.ok(raw.correctionNote.startsWith(String(stats?.electorateNote)));
});

test('the 1973 border poll keeps 1,030,084 electors and says why its 5,973 papers were rejected', () => {
  const { raw, result } = contest('northern-ireland-referendum/1973-03-08-border-poll/northern-ireland.json');
  assert.deepEqual([result.electorate, result.spoiled], [1030084, 5973]);
  const stats = byKey.get('northern-ireland-referendum__1973-03-08-border-poll');
  assert.equal(raw.sourceNote, stats?.electorateNote);
  assert.deepEqual(contestBallotPapers(stats, 'Northern Ireland')?.rejected, { officialMark: 140, moreThanOne: 3333, identifiable: 568, uncertain: 1932, total: 5973, of: 'question', page: '1' });
  // The newspapers were read in a search extract only, and say so; Hansard was read itself.
  assert.deepEqual([stats?.source.searchExtract, ...(stats?.alsoIn || []).map((s) => s.searchExtract)], [true, true, false]);
  assert.equal(stats?.licence, null);
});

test('the 2018 recall petition: 7,099 signatures and 14 rejected signing sheets, never a total worked out from 9.4%', () => {
  const { result } = contest(`${W}/2018-09-19/north-antrim.json`);
  assert.deepEqual([result.electorate, result.validPoll, result.totalPoll, result.spoiled, result.turnoutPct], [75428, 7099, 7113, 14, 9.4]);
  const petition = /** @type {any} */ (result).recallPetition;
  assert.deepEqual([petition.signed, petition.threshold, petition.opened, petition.closed, petition.declared], [7099, 7543, '2018-08-08', '2018-09-19', '2018-09-20']);
  assert.deepEqual(petition.rejectedSheets, { officialMark: 0, uncertain: 14, total: 14 });
});

test('a contest has its own figures, a contest with none has none, and nil is 0, not missing', () => {
  const stats = BALLOT_PAPERS_BY_ELECTION.get(`${W}__2001-06-07`);
  const foyle = contestBallotPapers(stats, 'Foyle');
  assert.deepEqual([foyle?.rejected?.total, foyle?.postal?.issued, foyle?.postal?.replacements, foyle?.postal?.proxies, foyle?.postal?.regulation], [495, 1461, 0, 620, '76']);
  assert.equal(contestBallotPapers(stats, 'Dublin'), null);
  assert.equal(contestBallotPapers(undefined, 'Foyle'), null);
  const errors = statisticsErrors({ ...doc, rounds: [{ ...doc.rounds[1], rejected: { ...doc.rounds[1].rejected, areas: doc.rounds[1].rejected.areas.map((/** @type {any} */ a, /** @type {number} */ i) => (i ? a : { ...a, officialMark: a.officialMark + 1 })) } }] });
  assert.equal(errors.length, 2);
  assert.equal(statisticsOf({ election: 'x/y', source: { title: 't', publisher: 'p' } }, doc.licence).rejected, null);
});

test('the open data contests files gain the columns at the end, empty where a contest has none', () => {
  assert.equal(CONTEST_COLUMNS.indexOf('civgraph_url') + 1, CONTEST_COLUMNS.indexOf('rejected_official_mark'));
  assert.equal(BALLOT_PAPER_COLUMNS.length, 4 + 1 + POSTAL_COLUMNS.length + 1);
  const row = ballotPaperColumns(contestBallotPapers(BALLOT_PAPERS_BY_ELECTION.get(`${W}__2001-06-07`), 'Foyle'));
  assert.deepEqual([row['rejected_total'], row['postal_received_in_time'], row['proxy_votes']], [495, 1242, 620]);
  assert.match(String(row['ballot_papers_source']), /Electoral Office for Northern Ireland/);
  assert.ok(Object.values(ballotPaperColumns(null)).every((v) => v === null));
  for (const column of Object.keys(row)) assert.ok(CONTEST_COLUMNS.includes(column), column);
});
