// The seat-sum gate (packages/core/src/election-seat-sums.mjs) and the party table it checks
// (election-domain buildPartySummary): seats are the candidates marked elected, grouped by party id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seatSumIssues, seatsWonBy } from '@civgraph/core/election-seat-sums.mjs';
import { PARTY_LIST_CANDIDACY, buildPartySummary, electedSeatCount, seatCountsByParty } from '@civgraph/core/election-domain.mjs';

const cand = (/** @type {string} */ party, /** @type {string} */ partyId, /** @type {boolean} */ elected, votes = 100) => ({ name: `${party} ${votes}`, party, partyId, partyName: partyId === 'irish-labour' ? 'Irish Labour' : party, elected, firstPrefs: votes });

test('the party table counts only the candidates marked elected, by party id, with the labels as printed', () => {
  const results = /** @type {any[]} */ ([
    { constituency: 'A', seatsTotal: 3, candidates: [cand('Irish Labour', 'irish-labour', true, 500), cand('Labour Party (Ireland)', 'irish-labour', true, 400), cand('Farmers', 'farmers', false, 300), cand('Independent', 'independent', false, 200)] },
  ]);
  const rows = buildPartySummary(results);
  const labour = rows.find((r) => r.partyId === 'irish-labour');
  assert.equal(rows.filter((r) => r.partyId === 'irish-labour').length, 1, 'one row for one party');
  assert.equal(labour?.party, 'Irish Labour');
  assert.deepEqual(labour?.labels, ['Irish Labour', 'Labour Party (Ireland)']);
  assert.equal(labour?.seats, 2);
  // Three seats, two winners named: the third seat is not handed to the best-placed loser.
  assert.equal(rows.reduce((s, r) => s + r.seats, 0), 2);
});

test('the gate: party seats = elected = seats, no party twice, every candidacy with a party id', () => {
  const good = seatSumIssues({ key: 'g', partySummary: [{ party: 'X', partyId: 'x', seats: 2 }, { party: 'Y', partyId: 'y', seats: 1 }],
    contests: [{ name: 'A', seats: 3, candidates: [{ elected: true, partyId: 'x' }, { elected: true, partyId: 'x' }, { elected: 1, partyId: 'y' }, { elected: false, partyId: 'y' }] }] });
  assert.equal(good.ok, true);
  assert.deepEqual([good.seats, good.elected, good.partySeats, good.missingPartyIds], [3, 3, 3, 0]);
  assert.deepEqual(good.short, []);
});

test('the gate catches a party table summed from other rows (Dáil 1927-09: 161 for 153)', () => {
  const bad = seatSumIssues({ key: 'dail-eireann__1927-09-15', partySummary: [{ party: 'CnaG', seats: 63 }, { party: 'FF', seats: 59 }],
    contests: [{ name: 'A', seats: 120, candidates: Array.from({ length: 120 }, () => ({ elected: true, partyId: 'p' })) }] });
  assert.equal(bad.ok, false);
  assert.equal(bad.partySeats, 122);
});

test('the gate catches a party listed twice, by id or by name', () => {
  const twice = seatSumIssues({ key: 't', partySummary: [{ party: 'Irish Labour', partyId: 'irish-labour', seats: 1 }, { party: 'Labour Party (Ireland)', partyId: 'irish-labour', seats: 0 }],
    contests: [{ name: 'A', seats: 1, candidates: [{ elected: true, partyId: 'irish-labour' }] }] });
  assert.deepEqual(twice.duplicateParties, ['irish-labour']);
  assert.equal(twice.ok, false);
});

test('a contest naming fewer winners than seats is reported short, not failed; missing ids are counted', () => {
  const short = seatSumIssues({ key: 'f', partySummary: [{ party: 'X', partyId: 'x', seats: 3 }],
    contests: [{ name: 'A', seats: 5, candidates: [{ elected: true, partyId: 'x' }, { elected: true, partyId: 'x' }, { elected: true }] }] });
  assert.equal(short.ok, true);
  assert.deepEqual(short.short, [{ name: 'A', seats: 5, elected: 3 }]);
  assert.equal(short.missingPartyIds, 1);
});

test('a party list (1996 Forum) counts the members it returned; the regional pool adds seats, not votes', () => {
  assert.equal(seatsWonBy({ elected: true, seats: 2 }), 2);
  assert.equal(seatsWonBy({ elected: true }), 1);
  assert.equal(seatsWonBy({ elected: false, seats: 2 }), 0);
  const list = (/** @type {string} */ party, /** @type {number} */ seats, /** @type {number} */ votes) => ({ name: `${party} list`, party, partyId: party.toLowerCase(), partyName: party, elected: seats > 0, seats, firstPrefs: votes });
  const results = /** @type {any[]} */ ([
    { constituency: 'Belfast East', seatsTotal: 5, candidates: [list('DUP', 2, 11270), list('UUP', 2, 8608), list('Alliance', 1, 7130), list('PUP', 0, 3802)] },
    { constituency: 'Northern Ireland', seatsTotal: 2, forum: { totals: { is_regional_listing: true } }, candidates: [list('DUP', 1, 11270), list('UUP', 1, 8608), list('Alliance', 0, 7130), list('PUP', 0, 3802)] },
  ]);
  const rows = buildPartySummary(results);
  const dup = rows.find((r) => r.partyId === 'dup');
  assert.deepEqual([dup?.seats, dup?.votes, dup?.stood], [3, 11270, 1]);
  assert.equal(rows.reduce((s, r) => s + r.seats, 0), 7);
  const report = seatSumIssues({ key: 'forum', partySummary: rows,
    contests: results.map((r) => ({ name: r.constituency, seats: r.seatsTotal, candidates: r.candidates })) });
  assert.equal(report.ok, true);
  assert.deepEqual([report.seats, report.elected, report.partySeats, report.short.length], [7, 7, 7, 0]);
});

// The summaries' electedCount and seatsByParty (w46-elections-ready, review A2): a Forum
// constituency's three elected lists filled its five seats, so it reads 5 elected, DUP 2, UUP 2,
// Alliance 1, not 3 elected one each. A candidate is one seat, whatever else it carries.
test('the elected rows of a contest fill its seats: a party list counts its members, a candidate one', () => {
  const list = (/** @type {string} */ party, /** @type {number} */ seats, /** @type {number} */ votes) => ({ candidacyKind: PARTY_LIST_CANDIDACY, name: `${party} list`, party, elected: true, seats, firstPrefs: votes });
  const elected = [list('DUP', 2, 11270), list('UUP', 2, 8608), list('Alliance', 1, 7130)];
  assert.equal(electedSeatCount(elected), 5);
  assert.deepEqual(seatCountsByParty(elected), { DUP: 2, UUP: 2, Alliance: 1 });
  const people = [{ name: 'A', party: 'SF', elected: true, seats: 4, firstPrefs: 900 }, { name: 'B', party: 'SF', elected: true, firstPrefs: 800 }];
  assert.equal(electedSeatCount(people), 2, 'a candidate is one seat even with a seats field');
  assert.deepEqual(seatCountsByParty(people), { SF: 2 });
  assert.equal(electedSeatCount([]), 0);
});
