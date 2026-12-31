/**
 * An election decided by repeated ballots (packages/core/src/repeated-ballots.mjs): fresh votes on
 * fewer names each time. The example is the Seanad by-election of 5 March 1925, test data only
 * (the repeated-ballot fixture); the harder shapes are those of 12 December 1923 (a ballot whose
 * figures were not given) and 23 March 1927 (a ballot for second place, tied, decided by a casting vote).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { summarizeResult } from '@civgraph/core/election-domain.mjs';
import { anyParty, BALLOT_TEXT, ballotsOf, ballotTable, REPEATED_BALLOT } from '@civgraph/core/repeated-ballots.mjs';
import { summaryPollStatus } from '@civgraph/core/unopposed.mjs';
import { electionBody } from '@civgraph/ui/templates/records/election.js';
import { countSheet, fptpMajority, quotaProgress, transferStages } from '../../site/apps/elections/lib/count.js';
import { contestLimits } from '../../site/apps/elections/lib/limits.js';
import { ballotsTableHtml } from '../../site/apps/elections/views/contest.js';
import { classifyElectionResult } from '../../scripts/build/election-manifest/classify.mjs';
import { contestFacts } from '../../scripts/build/elections-app/model.mjs';
import { countRows } from '../../scripts/build/elections-app/open-data-model.mjs';
import { checkContest } from '../../scripts/check/rules/contest-arithmetic.mjs';

const RAW = JSON.parse(readFileSync(new URL('../fixtures/repeated-ballot/seanad-1925-03-05.json', import.meta.url), 'utf8'));

/** A contest file of the same shape: each ballot's votes by name; null is a name on the ballot whose votes are not given. */
function rawOf(elected, ballots) {
  const names = [...new Set(ballots.flatMap((b) => Object.keys(b.votes)))];
  return {
    constituency: 'Irish Free State', partyLabels: 'none-recorded',
    Constituency: {
      countInfo: { Constituency_Name: 'Irish Free State', Number_Of_Seats: '1', Ballots: ballots.map(({ votes: _votes, ...b }, i) => ({ number: i + 1, ...b })) },
      countGroup: ballots.flatMap((b, i) => Object.entries(b.votes).map(([name, v]) => ({
        Candidate_Id: String(names.indexOf(name) + 1), Count_Number: String(i + 1), Firstname: '', Surname: name, candidateName: name, Party_Name: '',
        Candidate_First_Pref_Votes: '', Transfers: '', Total_Votes: v === null ? '' : String(v), Status: name === elected ? 'Elected' : 'Not Elected', Occurred_On_Count: '',
      }))),
    },
  };
}
const table = (result) => ballotTable(result.candidates, result.ballots, (c) => ({ elected: Boolean(c.elected), counts: c.counts || [] }));
const grid = (result) => Object.fromEntries(table(result).rows.map(({ row, votes }) => [row.name, votes]));
const factsOf = (result) => Object.fromEntries(table(result).facts.map((f) => [f.label, f.cells]));

test('5 March 1925: a name not on a ballot is absent, never 0, and the last ballot is the final figure', () => {
  const r = summarizeResult(RAW, 'Irish Free State');
  assert.deepEqual(grid(r), {
    'John O’Neill': [31, 30, 26], 'Patrick McCartan': [26, 29, 25], 'Sir Robert Woods': [20, 19, null],
    'Robert Donovan': [18, null, null], 'George O’Callaghan Westropp': [10, null, null],
  });
  assert.deepEqual(r.candidates.map((c) => [c.name, c.finalVotes, c.firstPrefs, c.elected]), [
    ['John O’Neill', 26, null, true], ['Patrick McCartan', 25, null, false], ['Sir Robert Woods', 19, null, false],
    ['Robert Donovan', 18, null, false], ['George O’Callaghan Westropp', 10, null, false],
  ]);
  assert.deepEqual(factsOf(r), { [BALLOT_TEXT.votesEach]: [3, 2, 1], [BALLOT_TEXT.papers]: [50, 51, null], [BALLOT_TEXT.votes]: [105, 78, 51] });
});

test('no transfer, quota, first preference, valid poll, majority, leader or order of election', () => {
  const r = summarizeResult(RAW, 'Irish Free State');
  for (const f of ['validPoll', 'totalVotes', 'majority', 'majorityPct', 'leadingPct', 'leadingName', 'leadingVotes', 'quota']) assert.equal(r[f], null, f);
  assert.equal(r.winnerName, 'John O’Neill');
  assert.equal(r.hasCountDetail, false);
  assert.equal(r.animationPayload, null);
  assert.ok(r.candidates.every((c) => c.electedOrder === undefined && c.excludedAt === null));
});

test('a ballot whose figures were not given: on the ballot, not recorded, and not added up', () => {
  const r = summarizeResult(rawOf('Brown', [{ votesEach: 2, votes: { Brown: null, McCullough: null, MacSwiney: null } }, { votesEach: 1, votes: { Brown: 27, McCullough: 26 } }]), 'x');
  assert.deepEqual(grid(r), { Brown: [BALLOT_TEXT.notRecorded, 27], McCullough: [BALLOT_TEXT.notRecorded, 26], MacSwiney: [BALLOT_TEXT.notRecorded, null] });
  assert.deepEqual(factsOf(r)[BALLOT_TEXT.votes], [null, 53]);
  assert.equal(r.candidates.find((c) => c.name === 'MacSwiney').finalVotes, null);
});

test('a ballot for second place, tied, with a casting vote: the leader is not on it and is elected later', () => {
  const r = summarizeResult(rawOf('Hooper', [
    { votesEach: 2, votes: { Hooper: 35, Anderson: 21, Milroy: 21, 'de Loughry': 13 } },
    { votesEach: 1, purpose: 'place', castingVote: 'Milroy', votes: { Anderson: 30, Milroy: 30 } },
    { votesEach: 1, votes: { Hooper: 34, Milroy: 16 } },
  ]), 'x');
  assert.deepEqual(grid(r), { Hooper: [35, null, 34], Milroy: [21, 30, 16], Anderson: [21, 30, null], 'de Loughry': [13, null, null] });
  assert.deepEqual(factsOf(r)[BALLOT_TEXT.purpose], [BALLOT_TEXT.seat, BALLOT_TEXT.place, BALLOT_TEXT.seat]);
  assert.deepEqual(factsOf(r)[BALLOT_TEXT.castingVote], ['', 'Milroy', '']);
});

test('any other contest is untouched: no ballots, no change of system', () => {
  assert.equal(ballotsOf({ Number_Of_Seats: '1' }), null);
  assert.equal(ballotsOf(null), null);
  const plain = structuredClone(RAW);
  delete plain.Constituency.countInfo.Ballots;
  const r = summarizeResult(plain, 'x');
  assert.equal(r.ballots, undefined);
  const entry = { bodySlug: 'seanad-eireann', date: '1931-12-06', body: 'Seanad Éireann' };
  assert.notEqual(classifyElectionResult(entry, r, {}).votingSystem, REPEATED_BALLOT);
  assert.equal(classifyElectionResult(entry, summarizeResult(RAW, 'x'), {}).votingSystem, REPEATED_BALLOT);
});

test('the Elections app: one column a ballot, a dash for a name not on it, and nothing of a transferable vote', () => {
  const r = summarizeResult(RAW, 'x');
  const sheet = countSheet(r.candidates, { ballots: r.ballots, seatsTotal: 1, bodySlug: 'seanad-eireann', votingSystem: REPEATED_BALLOT });
  assert.equal(sheet.kind, 'ballots');
  assert.deepEqual([sheet.validPoll, fptpMajority(sheet), transferStages(sheet).length, quotaProgress(sheet).length], [null, null, 0, 0]);
  assert.deepEqual(contestLimits(sheet, {}), { notes: [], losersMissing: false, votesMissing: 0 });
  const html = ballotsTableHtml(sheet);
  assert.deepEqual([...html.matchAll(/<th scope="col"[^>]*>([^<]*)/g)].map((m) => m[1]), ['Candidate', 'Ballot 1', 'Ballot 2', 'Ballot 3', 'Outcome']);
  assert.equal(html.match(/aria-label="not on this ballot"/g).length, 5);
  assert.doesNotMatch(html, /<td class="num">0<|First pref|Quota|Share|Excluded/);
  assert.equal(anyParty(['No party recorded', '']), false);
  assert.equal(anyParty(['No party recorded', 'Labour']), true);
});

test('an election summary row: polled, not "votes not recorded"', () => {
  const row = { validPoll: 0, leadingVotes: 0, candidateCount: 5, seatsTotal: 1 };
  assert.equal(summaryPollStatus(row), 'not-recorded');
  assert.equal(summaryPollStatus({ ...row, ballots: 3 }), 'polled');
});

test('the downloads: a row for each ballot a name was on, no transfers', () => {
  const r = summarizeResult(RAW, 'x');
  const cands = r.candidates.map((c) => ({ name: c.name, person_id: null, party_label: c.party, first_prefs: c.firstPrefs, final_votes: c.finalVotes, status: c.status, meta: c }));
  const facts = contestFacts({ seats_total: 1 }, r, cands, {});
  assert.deepEqual([facts.votes, facts.stages, facts.transfers, facts.order, facts.unopposed], [true, 3, false, false, false]);
  const rows = countRows({ key: 'k' }, { seq: 0, name: 'x' }, cands);
  assert.equal(rows.length, 10);
  assert.ok(rows.every((x) => x.transfers === null && x.total > 0));
  assert.deepEqual(rows.filter((x) => x.candidate === 'Robert Donovan').map((x) => [x.count, x.total]), [[1, 18]]);
});

test('the arithmetic check: each ballot by itself', () => {
  const contest = (over = {}) => {
    const r = summarizeResult(RAW, 'x');
    return {
      electionKey: 'k', seq: 0, name: 'x', sourceFile: 'x', bodySlug: 'seanad-eireann', group: 'seanad', date: '1925-03-05', votingSystem: REPEATED_BALLOT, contestStatus: 'contested',
      seats: 1, electorate: null, quota: null, validPoll: null, totalPoll: null, spoiled: null, votesPerElector: null, info: r.countInfo, nonTransferable: [],
      candidates: r.candidates.map((c, ord) => ({ ...c, ord, unopposed: false, autoReturned: false, stages: new Map(c.counts.map((k) => [k.count, k])) })), ...over,
    };
  };
  const fails = (c) => checkContest(c).map((f) => `${f.kind}:${f.rule}`);
  assert.deepEqual(fails(contest()), []);
  assert.deepEqual(fails(contest({ info: { Ballots: [{ votesEach: 1, papers: 50 }, {}, {}] } })), ['fail:ballot-votes']);
  const wrong = contest();
  for (const c of wrong.candidates) c.elected = c.name === 'Patrick McCartan';
  assert.deepEqual(fails(wrong), ['fail:ballot-winner']);
});

test('the Browse page of the contest, whatever its election is filed as', () => {
  const r = summarizeResult(RAW, 'x');
  const page = {
    kind: 'contest', card: null, citations: [], literature: [], constituency: null,
    election: { key: 'seanad-eireann__1925-03-05', slug: 'seanad-eireann-1925-03-05', title: '1925 Seanad bye-election', body: 'Seanad Éireann', date: '1925-03-05', votingSystem: 'stv-hare', meta: { bodySlug: 'seanad-eireann' } },
    contest: { slug: 'x', name: 'Irish Free State', seatsTotal: 1, electorate: null, quota: null, turnoutPct: null, meta: JSON.stringify({ ballots: r.ballots, contestStatus: 'contested' }) },
    candidates: r.candidates.map((c, ord) => ({ ord, name: c.name, party: c.party, partyAsPrinted: '', nameAsPrinted: '', colour: c.colour, elected: c.elected ? 1 : 0, excluded: 0, status: c.status, firstPrefs: null, personId: null, personSlug: null })),
    counts: r.candidates.flatMap((c, ord) => c.counts.map((k) => ({ ord, countNumber: k.count, totalVotes: k.total, transfers: null }))),
  };
  const text = String(electionBody(page).body);
  assert.match(text, /Ballot 1<\/th>.*Ballot 2<\/th>.*Ballot 3<\/th>/s);
  assert.equal(text.match(/aria-label="not on this ballot"/g).length, 5);
  assert.doesNotMatch(text, /Valid poll|Count by count|Count 1|Quota|Transfer|<th[^>]*>%/);
  // the members of a House voted: no map to open, on the contest's page or the election's (whose
  // contest rows carry no meta: its voting system says it, given by the manifest)
  assert.doesNotMatch(text, /Open on the map/);
  const { meta: _meta, ...row } = page.contest;
  const whole = (votingSystem) => String(electionBody({ kind: 'election', card: null, election: { ...page.election, votingSystem }, contests: [row] }).body);
  assert.doesNotMatch(whole(REPEATED_BALLOT), /Open on the map/);
  assert.match(whole('stv-hare'), /Open on the map/);
  assert.match(String(electionBody({ ...page, contest: { ...page.contest, meta: JSON.stringify({ contestStatus: 'contested' }) } }).body), /Open on the map/);
  // any other election the map cannot show: its record gives no link, and the page makes none up
  const carded = (card) => String(electionBody({ kind: 'election', card, election: { ...page.election, votingSystem: 'stv-hare' }, contests: [row] }).body);
  assert.doesNotMatch(carded({ title: 'x' }), /Open on the map/);
  assert.match(carded({ title: 'x', interactiveUrl: '/maps/#layers=y' }), /href="\/maps\/#layers=y"[^>]*>Open on the map/);
});
