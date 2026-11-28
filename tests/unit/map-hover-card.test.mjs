// The election hover cards (packages/map/src/views/election-hover-card.mjs; map UI review 28 Nov 2026, item 6).
//   node --test map-hover-card.test.mjs (from the unit tests' folder)
import test from 'node:test';
import assert from 'node:assert/strict';

const { constituencyCardModel, constituencyCardHtml, seatCardModel, seatCardHtml, electedAtText, hoverCardPosition } = await import('@civgraph/map/views/election-hover-card.mjs');

const PARTIES = { 'Fianna Fáil': ['FF', '#66bb66'], 'Sinn Féin': ['SF', '#326760'], 'Fine Gael': ['FG', '#6699ff'], Labour: ['Lab', '#cc0000'], Independent: ['Ind', '#dddddd'], 'Alliance Party': ['APNI', '#f6cb2f'], 'Democratic Unionist Party': ['DUP', '#d46a4c'] };
/** @param {string} party */
const describe = (party) => {
  const [label, colour] = PARTIES[/** @type {keyof typeof PARTIES} */ (party)] || [party, '#999999'];
  return { label, name: party || 'No party label', colour };
};

const STV = {
  constituency: 'Longford Westmeath', seatsTotal: 5, quota: 12345, turnoutPct: 61.234, validPoll: 74000, majority: null,
  candidates: [
    { name: 'A Murphy', party: 'Fianna Fáil', elected: true, firstPrefs: 13875, finalVotes: 13875, electedAt: 1 },
    { name: 'B Kelly', party: 'Fine Gael', elected: true, firstPrefs: 11000, finalVotes: 12345, electedAt: 6 },
    { name: 'C Byrne', party: 'Fine Gael', elected: true, firstPrefs: 7461, finalVotes: 12001, electedAt: 9 },
    { name: 'D Walsh', party: 'Sinn Féin', elected: true, firstPrefs: 9000, finalVotes: 12100, electedAt: 9 },
    { name: 'E Ryan', party: 'Independent', elected: true, firstPrefs: 8000, finalVotes: 11800, electedAt: 9 },
    { name: 'F Doyle', party: 'Labour', elected: false, firstPrefs: 4000, finalVotes: 0, electedAt: null },
    { name: 'G Nolan', party: 'Independent', elected: false, firstPrefs: 3500, finalVotes: 0 }
  ]
};

const FPTP = {
  constituency: 'Belfast East', seatsTotal: 1, turnoutPct: 63, validPoll: 45000, majority: 2676, majorityPct: 5.9,
  winnerName: 'Gavin Robinson', winnerParty: 'Democratic Unionist Party',
  candidates: [
    { name: 'Gavin Robinson', party: 'Democratic Unionist Party', elected: true, votes: 19894 },
    { name: 'Naomi Long', party: 'Alliance Party', elected: false, votes: 17218 },
    { name: 'Other', party: 'Independent', elected: false, votes: 7888 }
  ]
};

test('an STV constituency: its winners in colour, the turnout, the quota (no majority), the largest first-preference shares', () => {
  const card = constituencyCardModel(STV, { describe, stv: true });
  assert.equal(card.title, 'Longford Westmeath');
  assert.equal(card.subtitle, '5 seats');
  assert.deepEqual(card.winners.map((w) => [w.name, w.party.label, w.party.colour]), [
    ['A Murphy', 'FF', '#66bb66'], ['B Kelly', 'FG', '#6699ff'], ['C Byrne', 'FG', '#6699ff'], ['D Walsh', 'SF', '#326760'], ['E Ryan', 'Ind', '#dddddd']
  ]);
  assert.equal(card.quota, 12345);
  assert.equal(card.majority, null);
  assert.equal(card.turnout, 61.234);
  // Fine Gael's two candidates together lead; four shares at most; over the valid poll.
  assert.deepEqual(card.shares.map((s) => s.party.label), ['FG', 'FF', 'Ind', 'SF']);
  assert.ok(Math.abs(/** @type {number} */ (card.shares[0]?.pct) - (18461 / 74000 * 100)) < 1e-9);
  const html = constituencyCardHtml(card);
  assert.match(html, /<p class="test2-hover-card__title">Longford Westmeath <span class="test2-hover-card__sub">5 seats<\/span><\/p>/);
  assert.match(html, /Elected \(5\)/);
  assert.match(html, /<dt>Turnout<\/dt><dd>61\.2%<\/dd>/);
  assert.match(html, /<dt>Quota<\/dt><dd>12,345<\/dd>/);
  assert.doesNotMatch(html, /Majority/);
  assert.match(html, /<abbr title="Fine Gael">FG<\/abbr>/);
  assert.match(html, /Click for full results/);
});

test('a first-past-the-post constituency: one winner and the majority, no quota', () => {
  const card = constituencyCardModel(FPTP, { describe, stv: false });
  assert.deepEqual(card.winners.map((w) => w.name), ['Gavin Robinson']);
  assert.deepEqual(card.majority, { votes: 2676, pct: 5.9 });
  assert.equal(card.quota, null);
  assert.equal(card.subtitle, '');
  const html = constituencyCardHtml(card);
  assert.match(html, /<dt>Majority<\/dt><dd>2,676 \(5\.9%\)<\/dd>/);
  assert.match(html, /<p class="test2-hover-card__label">Elected<\/p>/);
  // The seats the map's dots show win over the candidate flags when given.
  assert.deepEqual(constituencyCardModel(FPTP, { describe, stv: false, winners: [{ name: 'Seat dot', party: 'Alliance Party' }] }).winners.map((w) => w.name), ['Seat dot']);
});

test('a contest with no candidate rows still names its winner', () => {
  const card = constituencyCardModel({ constituency: 'X', winnerName: 'Y', winnerParty: 'Labour' }, { describe, stv: false });
  assert.deepEqual(card.winners.map((w) => [w.name, w.party.label]), [['Y', 'Lab']]);
  assert.deepEqual(card.shares, []);
  assert.doesNotMatch(constituencyCardHtml(card), /First preferences/);
});

test('an STV seat: first preferences, final votes, and the count it was elected at as the count table numbers it', () => {
  const seat = STV.candidates[2];
  // The count table skips counts that moved no votes: source count 9 is shown as stage 7 of 8.
  const card = seatCardModel(/** @type {any} */ (seat), STV, { describe, stv: true, stageOf: (raw) => Number(raw) - 2, totalCounts: 8 });
  assert.equal(card.electedAt, 7);
  assert.equal(card.totalCounts, 8);
  assert.equal(card.share, null);
  const html = seatCardHtml(card);
  assert.match(html, /C Byrne<\/p><p class="test2-hover-card__sub">Fine Gael · Longford Westmeath<\/p>/);
  assert.match(html, /<dt>First preferences<\/dt><dd>7,461<\/dd>/);
  assert.match(html, /<dt>Final votes<\/dt><dd>12,001<\/dd>/);
  assert.match(html, /Elected at count 7 of 8/);
  assert.equal(electedAtText(1, null), 'Elected at count 1');
});

test('an FPTP seat: votes and share, no count; a placeholder seat finds its figures by name', () => {
  const card = seatCardModel({ name: 'Gavin Robinson', party: 'Democratic Unionist Party' }, FPTP, { describe, stv: false });
  assert.equal(card.firstPrefs, 19894);
  assert.equal(card.electedAt, null);
  assert.ok(Math.abs(/** @type {number} */ (card.share) - 19894 / 45000 * 100) < 1e-9);
  const html = seatCardHtml(card);
  assert.match(html, /<dt>Votes<\/dt><dd>19,894 \(44\.2%\)<\/dd>/);
  assert.doesNotMatch(html, /Elected at count|Final votes/);
  // Names are text, never markup.
  assert.doesNotMatch(seatCardHtml(seatCardModel({ name: '<img src=x>', party: '' }, FPTP, { describe, stv: false })), /<img/);
});

test('the card stays inside the map: beside the pointer, flipped at the right and bottom edges', () => {
  const box = { width: 800, height: 500 };
  const card = { width: 240, height: 180 };
  assert.deepEqual(hoverCardPosition({ x: 100, y: 100 }, card, box), { left: 114, top: 114 });
  assert.deepEqual(hoverCardPosition({ x: 700, y: 100 }, card, box), { left: 446, top: 114 });
  assert.deepEqual(hoverCardPosition({ x: 700, y: 450 }, card, box), { left: 446, top: 256 });
  // Too big to flip either way: pinned inside.
  const big = hoverCardPosition({ x: 10, y: 10 }, { width: 790, height: 490 }, box);
  assert.ok(big.left >= 4 && big.top >= 4);
});
