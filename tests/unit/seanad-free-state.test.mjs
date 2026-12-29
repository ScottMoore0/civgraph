// The Seanad of the Irish Free State, 1922-1936 (stream seanad-3b): the contest files
// build_seanad.py writes from data/elections/seanad-free-state.json (scripts/ingest/seanad/free_state.py).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { summarizeResult } from '@civgraph/core/election-domain.mjs';
import { ballotsOf, REPEATED_BALLOT } from '@civgraph/core/repeated-ballots.mjs';
import { isUncontestedResult } from '@civgraph/core/unopposed.mjs';
import { electionBody, votingSystemOf } from '@civgraph/registries/election-bodies.mjs';
import { canonicalElectionTitle } from '../../scripts/lib/election-names.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const DIR = path.join(REPO, 'data/elections-source/data/elections/seanad-eireann');
const contests = readdirSync(DIR).filter((d) => d < '1937').flatMap((date) => readdirSync(path.join(DIR, date)).filter((f) => f !== '_index.json').map((file) => ({
  date, doc: JSON.parse(readFileSync(path.join(DIR, date, file), 'utf8')),
})));
/** @type {Array<{ date: string, seatOf: string, elected: string, ballots: Array<{ votes: Record<string, number | null> }> }>} */
const VACANCIES = JSON.parse(readFileSync(path.join(REPO, 'data/elections/seanad-vacancy-ballots.json'), 'utf8')).vacancies;
const GENERAL = ['1922-12-06', '1925-12-06', '1928-12-06', '1931-12-06', '1934-12-06'];
const title = (/** @type {string} */ date) => canonicalElectionTitle({ body: 'Seanad Éireann', bodySlug: 'seanad-eireann', date, constituencies: ['Irish Free State'] });

test('SFS-01 five general elections and twenty by-elections, each one contest in the Irish Free State', () => {
  assert.equal(contests.length, 25);
  assert.deepEqual(contests.filter((c) => GENERAL.includes(c.date)).map((c) => c.date), GENERAL);
  for (const { date, doc } of contests) {
    // The two seats filled on 20 June 1929 are named for the senators who had left them.
    assert.match(doc.constituency, date === '1929-06-20' ? /^Irish Free State \(seat of (Alice Stopford Green|the Marquess of Lansdowne)\)$/ : /^Irish Free State$/, date);
    assert.equal(Number(doc.Constituency.countInfo.Number_Of_Seats), new Set(doc.Constituency.countGroup.filter((/** @type {{ Status: string }} */ r) => r.Status === 'Elected').map((/** @type {{ Candidate_Id: string }} */ r) => r.Candidate_Id)).size, date);
  }
  for (const date of GENERAL) assert.equal(title(date), `${date.slice(0, 4)} Seanad election`);
  assert.equal(title('1929-06-20'), '1929 Seanad bye-election (Irish Free State)');
});

test('SFS-02 the 1925 popular election: 76 candidates, first preferences that add up to the valid poll, 19 elected', () => {
  const { doc } = /** @type {{ doc: any }} */ (contests.find((c) => c.date === '1925-12-06'));
  const rows = doc.Constituency.countGroup;
  const info = doc.Constituency.countInfo;
  assert.equal(rows.length, 76);
  assert.equal(rows.reduce((n, /** @type {{ Candidate_First_Pref_Votes: string }} */ r) => n + Number(r.Candidate_First_Pref_Votes), 0), Number(info.Valid_Poll));
  assert.equal(Number(info.Valid_Poll) + Number(info.Spoiled), Number(info.Total_Poll));
  assert.equal(Number(info.Quota), Math.floor(Number(info.Valid_Poll) / 20) + 1);
  assert.equal(info.Candidates_Recorded, undefined);
});

test('SFS-03 every other contest without its ballots records the winners only, and every winner carries an Oireachtas member code', () => {
  const official = JSON.parse(readFileSync(path.join(REPO, 'data/elections/persons/official-person-ids.json'), 'utf8'));
  const linked = new Set(official.links.filter((/** @type {{ system: string }} */ l) => l.system === 'oireachtas')
    .map((/** @type {{ election: string, constituency: string, candidateId: string }} */ l) => `${l.election}|${l.constituency}|${l.candidateId}`));
  for (const { date, doc } of contests) {
    if (date !== '1925-12-06' && !ballotsOf(doc.Constituency.countInfo)) assert.equal(doc.Constituency.countInfo.Candidates_Recorded, 'winners', date);
    for (const r of doc.Constituency.countGroup) {
      if (r.Status === 'Elected') assert.ok(linked.has(`seanad-eireann__${date}|${doc.constituency}|${r.Candidate_Id}`), `${date} ${r.candidateName}`);
    }
  }
});

test('SFS-04 the thirteen seats of 1923 to 1929: every ballot as the debate gives it, by repeated ballots, never unopposed', () => {
  const registry = JSON.parse(readFileSync(path.join(REPO, 'data/registries/election-bodies.json'), 'utf8'));
  const seanad = electionBody(registry, 'seanad-eireann');
  const held = contests.filter((c) => ballotsOf(c.doc.Constituency.countInfo));
  assert.equal(held.length, 13);
  assert.equal(VACANCIES.length, 13);
  for (const { date, doc } of held) {
    const vacancy = VACANCIES.find((v) => v.date === date && doc.cause.startsWith(`To fill the seat of ${v.seatOf} (Seanad Éireann debates, `));
    assert.ok(vacancy, date);
    assert.match(doc.source.title, /^Seanad Éireann debates, \d+ [A-Z][a-z]+ 192\d$/);
    assert.equal(votingSystemOf(seanad, doc.constituency, date), REPEATED_BALLOT);
    const result = summarizeResult(doc, doc.constituency);
    assert.equal(isUncontestedResult(result), false, date);
    assert.deepEqual(result.candidates.filter((/** @type {any} */ c) => c.elected).map((/** @type {any} */ c) => c.name), [vacancy.elected]);
    vacancy.ballots.forEach((ballot, i) => {
      const rows = doc.Constituency.countGroup.filter((/** @type {any} */ r) => r.Count_Number === String(i + 1));
      assert.deepEqual(Object.fromEntries(rows.map((/** @type {any} */ r) => [r.candidateName, r.Total_Votes === '' ? null : Number(r.Total_Votes)])), ballot.votes, `${date} ballot ${i + 1}`);
      // One name each: the winner has most votes at the last ballot, and each ballot is on no name the one before had dropped.
      if (i) assert.ok(Object.keys(ballot.votes).every((n) => n in /** @type {any} */ (vacancy.ballots[0]).votes));
    });
    const last = /** @type {{ votes: Record<string, number | null> }} */ (vacancy.ballots.at(-1)).votes;
    assert.ok(Object.values(last).every((n) => n === null || n <= Number(last[vacancy.elected])), date);
  }
  // Every other election of the Seanad keeps its system, and the by-elections of 1930 to 1936 name the winner only.
  assert.equal(votingSystemOf(seanad, 'Irish Free State', '1925-12-06'), 'stv-gregory');
});
