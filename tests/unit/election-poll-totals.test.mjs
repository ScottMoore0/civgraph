// An election's overall poll figures (w47-data-merge, 6 Dec 2026): a total is given only where every
// contest that went to a poll has the figure, and contests returned unopposed are left out, by the
// Elections app's own turnout rule (core electionPoll); and the raw
// rows the national totals start from carry the overlays (electorate, total and invalid votes) even
// where the contest's counts come from a sidecar.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { buildEntityIndex } from '@civgraph/core/election-domain.mjs';
import { papersAreVotes, pollCountedResults, pollOfResults, withCompletePoll } from '@civgraph/core/election-poll.mjs';
import { electionTurnout } from '@civgraph/core/turnout.mjs';
import { buildCouncilSummary } from '@civgraph/map/election/results-model.mjs';
import { overallPoll } from '@civgraph/map/election/party-tables-methods.js';
import { turnoutFigures } from '@civgraph/map/election/pane-figures.mjs';
import { rawForTotals } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const contest = (/** @type {Record<string, unknown>} */ o) => ({ validPoll: 100, totalPoll: 102, spoiled: 2, electorate: 200, seatsTotal: 3, votingSystem: 'stv-hare', ...o });
const raw = { validPoll: 300, totalPoll: 204, totalElectorate: 400, totalSpoiled: 4, totalSeats: 9 };

test('one polled contest without its electorate leaves the election without a turnout (the Dail of 1951)', () => {
  const results = [contest({}), contest({}), contest({ electorate: null })];
  const totals = withCompletePoll(raw, results);
  assert.equal(totals.totalElectorate, null);
  assert.equal(totals.totalPoll, 306);
  assert.equal(totals.totalSeats, 9);
  const shown = turnoutFigures({ ...overallPoll(totals, results), electorate: overallPoll(totals, results).totalElectorate, validPoll: totals.validPoll });
  assert.equal(shown.turnoutPct, null);
  assert.equal(shown.validPct, null);
});

test('the same for a total poll and for spoilt votes; spoilt votes of 0 are a figure', () => {
  assert.equal(pollOfResults([contest({}), contest({ totalPoll: null })]).totalPoll, null);
  assert.equal(pollOfResults([contest({}), contest({ totalPoll: 0 })]).totalPoll, null);
  assert.equal(pollOfResults([contest({}), contest({ spoiled: null })]).spoiled, null);
  assert.equal(pollOfResults([contest({}), contest({ spoiled: 0 })]).spoiled, 2);
});

const unopposed = { contestStatus: 'uncontested', validPoll: null, electorate: 500, seatsTotal: 1, candidates: [{ firstPrefs: null, elected: true }] };

test('a contest returned unopposed is left out, its electorate too; one whose votes are not on file is not', () => {
  assert.equal(pollOfResults([contest({}), unopposed]).electorate, 200);
  assert.equal(pollOfResults([contest({}), unopposed]).overall?.pct, 51);
  assert.equal(pollOfResults([contest({}), { validPoll: null, electorate: null, seatsTotal: 1, candidates: [{ firstPrefs: null }, { firstPrefs: null }] }]).electorate, null);
  assert.equal(pollOfResults([contest({}), { validPoll: null, electorate: null, candidates: [{ firstPrefs: 7 }] }]).electorate, null);
  assert.deepEqual(pollOfResults([unopposed]), { electorate: null, totalPoll: null, spoiled: null, overall: null, with: 0, of: 0 });
});

test('the app and the map share the rule: the same turnout from a summary row and from a full record', () => {
  const rows = [{ electorate: 200, totalPoll: 102, validPoll: 100, oneVote: true, status: /** @type {const} */ ('polled') }, { electorate: 500, oneVote: true, status: /** @type {const} */ ('unopposed') }];
  assert.deepEqual(electionTurnout(rows).overall, pollOfResults([contest({}), unopposed]).overall);
});

test('a total poll that cannot be a count of papers is no total: below the valid poll, above the electorate, or block votes', () => {
  assert.equal(pollOfResults([contest({ totalPoll: 90 })]).totalPoll, null);
  assert.equal(pollOfResults([contest({ totalPoll: 201 })]).totalPoll, null);
  assert.equal(pollOfResults([contest({ votingSystem: 'block-vote', validPoll: 150, totalPoll: 150 })]).totalPoll, null);
});

test('the raw totals stand where no contest has votes, or they give no valid poll (a petition)', () => {
  const petition = { ...raw, validPoll: 0 };
  assert.equal(withCompletePoll(petition, [contest({})]), petition);
  assert.equal(withCompletePoll(raw, [{ validPoll: null, totalPoll: 7090, electorate: 75428 }]), raw);
});

// The 1996 Forum (w55-carried): 18 five-seat constituencies and a 20-seat regional pool whose list
// votes are the same ballots again. Its raw files are party lists with no count rows, so the raw sums
// were all 0, and the map, the API and the bundle showed 0 seats and no votes.
const forumContest = (/** @type {Record<string, unknown>} */ o) => ({
  validPoll: 40000, totalPoll: 40100, spoiled: 100, electorate: 65000, seatsTotal: 5, votingSystem: 'party-list-dhondt',
  forum: { totals: { is_regional_listing: false } }, ...o,
});
const forumResults = () => [
  ...Array.from({ length: 18 }, () => forumContest({})),
  forumContest({ validPoll: 720000, totalPoll: 721800, spoiled: 1800, electorate: 1170000, seatsTotal: 20, forum: { totals: { is_regional_listing: true } } }),
];

test('the 1996 Forum: 110 seats, and its poll counted once, the regional pool left out', () => {
  const zero = { validPoll: 0, totalPoll: 0, totalElectorate: 0, totalSpoiled: 0, totalSeats: 0 };
  const totals = withCompletePoll(zero, forumResults());
  assert.equal(totals.totalSeats, 110);
  assert.equal(totals.validPoll, 720000);
  assert.equal(totals.totalPoll, 721800);
  assert.equal(totals.totalElectorate, 1170000);
  assert.equal(totals.totalSpoiled, 1800);
  // The table's turnout is the constituencies' poll over their electorate, once.
  assert.equal(pollOfResults(forumResults()).overall?.pct, (100 * 721800) / 1170000);
  assert.equal(pollCountedResults(forumResults()).length, 18);
});

test("the Forum's seats on file stand; an election without a regional pool is as before", () => {
  assert.equal(withCompletePoll({ validPoll: 0, totalPoll: 0, totalElectorate: 0, totalSpoiled: 0, totalSeats: 110 }, forumResults()).totalSeats, 110);
  const plain = [contest({}), contest({})];
  assert.deepEqual(withCompletePoll(raw, plain), { ...raw, validPoll: 200, totalPoll: 204, totalElectorate: 400, totalSpoiled: 4 });
  assert.equal(pollCountedResults(plain).length, 2);
});

test("the Forum's entity index adds up its valid votes once", () => {
  const index = buildEntityIndex(/** @type {any} */ (forumResults().map((r) => ({ ...r, candidates: [] }))));
  assert.equal(index.totalValid, 720000);
});

test('a table: a null total is unknown, a missing one is added up from its contests', () => {
  assert.deepEqual(overallPoll({ totalPoll: null, totalElectorate: null, totalSpoiled: null }, [contest({})]), { totalPoll: null, totalElectorate: null, totalSpoiled: null });
  assert.deepEqual(overallPoll(null, [contest({}), contest({})]), { totalPoll: 204, totalElectorate: 400, totalSpoiled: 4 });
  assert.equal(overallPoll(null, [contest({ electorate: null })]).totalElectorate, null);
});

test('a council with an area whose electorate is missing has no turnout', () => {
  const area = (/** @type {string} */ localBody, /** @type {Record<string, unknown>} */ o = {}) => /** @type {any} */ ({ ...contest(o), localBody, candidates: [] });
  const rows = buildCouncilSummary([area('A'), area('A'), area('B'), area('B', { electorate: null })]);
  assert.deepEqual(rows.map((r) => r.turnoutPct), [50, null]);
});

test('the national totals take the electorate, total and invalid vote overlays where a sidecar gives the counts', () => {
  const file = path.join(ROOT, 'data', 'elections-source', 'data', 'elections', 'dail-eireann', '1989-06-15', 'dublin-central.json');
  const flat = /** @type {any} */ ({ candidates: [], meta: { electorate: 65071 } });
  const out = /** @type {any} */ (rawForTotals(file, flat, /** @type {any} */ ({ Constituency: {} })));
  assert.equal(Number(out.meta.Total_Electorate ?? out.meta.electorate), 65971);
  assert.ok(Number(out.meta.Total_Poll) > 0);
  assert.ok(Number(out.meta.Spoiled) > 0);
  assert.equal(flat.meta.electorate, 65071, 'on a copy: the imported file is left alone');
  // With no meta at all the overlay still lands.
  const bare = /** @type {any} */ (rawForTotals(file, /** @type {any} */ ({ candidates: [] }), /** @type {any} */ ({ Constituency: {} })));
  assert.equal(Number(bare.meta.Total_Electorate ?? bare.meta.electorate), 65971);
  // No sidecar: the same object, already corrected in place.
  assert.equal(rawForTotals(file, flat, flat), flat);
});

test('votes are not set against the electorate where a paper carried several (w48-site)', () => {
  const block = { constituency: 'Cookstown', seatsTotal: 12, votingSystem: 'block-vote', electorate: 3000, validPoll: 25000, candidates: [{ firstPrefs: 25000, elected: true }] };
  const stv = { ...block, votingSystem: 'stv-hare', seatsTotal: 5, electorate: 40000 };
  assert.equal(papersAreVotes([block]), false);
  assert.equal(papersAreVotes([stv]), true);
  assert.equal(papersAreVotes([stv, { seatsTotal: 2, votingSystem: 'fptp', electorate: 100, validPoll: 150 }]), false);
  assert.equal(turnoutFigures({ ...block, papersAreVotes: false }).validPct, null);
  // A total poll as large as the votes does not count papers; a smaller one does.
  assert.equal(turnoutFigures({ electorate: 3000, validPoll: 2500, totalPoll: 2500, papersAreVotes: false }).turnoutPct, null);
  assert.equal(turnoutFigures({ electorate: 3000, validPoll: 2500, totalPoll: 600, papersAreVotes: false }).turnoutPct, 20);
  // Dublin University, January 1875: 2,507 votes for one seat, 2,438 electors on file.
  assert.equal(turnoutFigures({ electorate: 2438, validPoll: 2507 }).validPct, null);
  assert.equal(buildCouncilSummary([block])[0].turnoutPct, null);
  assert.equal(buildCouncilSummary([stv])[0].turnoutPct, 62.5);
});
