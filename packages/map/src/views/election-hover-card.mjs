/**
 * The election hover cards (owner-approved 28 Nov 2026, map UI review item 6): the summary a pointer
 * gets over a constituency while an election is shown, and over one seat dot. A click (a tap on a
 * touch screen) still opens the results pane; the card is a glance, not a second results view.
 *
 *   constituency  its name, the winner or winners in their party colours, the turnout, the majority
 *                 (first past the post) or the quota (STV), and the largest party shares
 *   seat dot      the candidate, the party, first preferences, final votes and the count they were
 *                 elected at (STV) or their votes and share (first past the post)
 *
 * Pure: the models are built from what the election manager already holds for the area
 * (findResultForFeature, seatCandidatesForResult), with its party names and colours passed in, and
 * the markup is a string. The manager positions the card (packages/map/app/election-manager.js).
 */
import { escapeHtml } from '../../../core/src/html.js';
import { siteNumber } from '../../../core/src/format.js';
import { NO_VOTE_LEAD_TEXT } from '../../../core/src/vote-lead.mjs';

/** A party as a card shows it: short label, full name, map colour. @typedef {{ label: string, name: string, colour: string }} CardParty */
/** @typedef {(party: string) => CardParty} DescribeParty */
/** A person on a card. @typedef {{ name: string, party: CardParty }} CardPerson */
/**
 * The constituency card.
 * @typedef {object} ConstituencyCard
 * @property {string} title
 * @property {string} [subtitle] what was elected: "3 seats", "Returned unopposed"
 * @property {CardPerson[]} winners
 * @property {number | null} turnout per cent
 * @property {{ votes: number, pct: number | null } | null} majority first past the post
 * @property {number | null} quota STV
 * @property {Array<{ party: CardParty, pct: number }>} shares the largest first-preference shares
 * @property {{ parties: CardParty[], text: string } | null} [mostVotes] the party with the most votes (parties, on a tie), or why there is none: on a map coloured by it
 */
/**
 * The seat-dot card.
 * @typedef {object} SeatCard
 * @property {string} name
 * @property {CardParty} party
 * @property {string} constituency
 * @property {number | null} firstPrefs
 * @property {number | null} finalVotes STV: the votes at the count they were elected at, or the last
 * @property {number | null} electedAt STV: the count (as the count table numbers it)
 * @property {number | null} totalCounts STV
 * @property {number | null} share first past the post: their share of the valid poll, per cent
 * @property {boolean} stv
 */
/** A candidate's fields the cards read. @typedef {{ name?: unknown, party?: unknown, elected?: unknown, firstPrefs?: unknown, votes?: unknown, finalVotes?: unknown, electedAt?: unknown }} CardCandidate */
/**
 * The result fields the cards read (a bundle result: packages/core/src/election-domain.mjs ContestResult).
 * @typedef {{
 *   constituency?: unknown, matchName?: unknown, featureName?: unknown, seatsTotal?: unknown, quota?: unknown,
 *   turnoutPct?: unknown, majority?: unknown, majorityPct?: unknown, validPoll?: unknown, winnerName?: unknown,
 *   winnerParty?: unknown, candidates?: ReadonlyArray<CardCandidate> | undefined
 * }} CardResult
 */
/** A seat (seatCandidatesForResult): the elected candidate, or a placeholder with a party only. @typedef {CardCandidate} CardSeat */

/** @param {unknown} value @returns {number | null} */
const num = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
/** @param {unknown} value */
const esc = (value) => escapeHtml(String(value ?? ''));
/** @param {number} value */
const pct = (value) => `${siteNumber(value, { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;

/**
 * The constituency card's model.
 * @param {CardResult} result
 * @param {{ describe: DescribeParty, stv: boolean, winners?: ReadonlyArray<CardCandidate>, maxShares?: number, lead?: import('../../../core/src/vote-lead.mjs').VoteLead | null }} options
 *   `winners`: the seats as the map's seat dots show them (seatCandidatesForResult), else the elected candidates
 *   `lead`: the vote lead (core vote-lead.mjs) where the map is coloured by it
 * @returns {ConstituencyCard}
 */
export function constituencyCardModel(result, { describe, stv, winners, maxShares = 4, lead = null }) {
  const candidates = result.candidates || [];
  const elected = (winners && winners.length ? winners : candidates.filter((c) => c.elected))
    .filter((c) => c.name || c.party);
  const seatList = elected.length ? elected : (result.winnerName || result.winnerParty ? [{ name: result.winnerName || '', party: result.winnerParty || '' }] : []);
  /** @type {Map<string, number>} */
  const votes = new Map();
  let total = 0;
  for (const candidate of candidates) {
    const v = num(candidate.firstPrefs ?? candidate.votes);
    if (v === null || v <= 0) continue;
    const party = String(candidate.party || '');
    votes.set(party, (votes.get(party) || 0) + v);
    total += v;
  }
  const valid = num(result.validPoll);
  const denominator = valid && valid >= total ? valid : total;
  const shares = denominator > 0
    ? [...votes.entries()].sort((a, b) => b[1] - a[1]).slice(0, maxShares).map(([party, v]) => ({ party: describe(party), pct: v / denominator * 100 }))
    : [];
  const seats = num(result.seatsTotal);
  return {
    title: String(result.constituency || result.matchName || result.featureName || ''),
    subtitle: seats && seats > 1 ? `${siteNumber(seats)} seats` : '',
    winners: seatList.map((c) => ({ name: String(c.name || ''), party: describe(String(c.party || '')) })),
    turnout: num(result.turnoutPct),
    majority: !stv && num(result.majority) !== null ? { votes: /** @type {number} */ (num(result.majority)), pct: num(result.majorityPct) } : null,
    quota: stv ? num(result.quota) : null,
    shares,
    mostVotes: lead ? { parties: lead.parties.map(describe), text: lead.kind === 'one' || lead.kind === 'tie' ? '' : NO_VOTE_LEAD_TEXT[lead.kind] } : null
  };
}

/**
 * The seat-dot card's model.
 * @param {CardSeat} seat
 * @param {CardResult} result
 * @param {{ describe: DescribeParty, stv: boolean, stageOf?: ((rawCount: unknown) => number) | undefined, totalCounts?: number | null }} options
 *   `stageOf`: the count table's numbering of a source count (ElectionManager.countStages)
 * @returns {SeatCard}
 */
export function seatCardModel(seat, result, { describe, stv, stageOf, totalCounts = null }) {
  // A placeholder seat (no elected candidates in the source) has a party and maybe a name only;
  // the candidate's own row, when it has one, has the figures.
  const row = (result.candidates || []).find((c) => c.name && seat.name && String(c.name) === String(seat.name)) || null;
  const firstPrefs = num(seat.firstPrefs ?? row?.firstPrefs ?? seat.votes ?? row?.votes);
  const finalVotes = num(seat.finalVotes ?? row?.finalVotes);
  const rawElectedAt = num(seat.electedAt ?? row?.electedAt);
  const valid = num(result.validPoll);
  return {
    name: String(seat.name || ''),
    party: describe(String(seat.party || row?.party || '')),
    constituency: String(result.constituency || result.matchName || ''),
    firstPrefs,
    finalVotes: stv ? finalVotes : null,
    electedAt: stv && rawElectedAt !== null ? (stageOf ? stageOf(rawElectedAt) : rawElectedAt) : null,
    totalCounts: stv ? totalCounts : null,
    share: !stv && firstPrefs !== null && valid ? firstPrefs / valid * 100 : null,
    stv
  };
}

/** @param {CardParty} party */
function swatch(party) {
  return `<span class="test2-hover-card__swatch" style="background:${esc(party.colour)}" aria-hidden="true"></span>`;
}

/** @param {CardParty} party */
function partyName(party) {
  return party.label && party.label !== party.name
    ? `<abbr title="${esc(party.name)}">${esc(party.label)}</abbr>`
    : esc(party.name || party.label);
}

/**
 * The constituency card's markup.
 * @param {ConstituencyCard} card
 * @returns {string}
 */
export function constituencyCardHtml(card) {
  /** @type {string[]} */
  const facts = [];
  if (card.mostVotes) facts.push(`<div><dt>Most votes</dt><dd>${card.mostVotes.parties.map(partyName).join(', ') || esc(card.mostVotes.text)}</dd></div>`);
  if (card.turnout !== null) facts.push(`<div><dt>Turnout</dt><dd>${pct(card.turnout)}</dd></div>`);
  if (card.majority) facts.push(`<div><dt>Majority</dt><dd>${siteNumber(card.majority.votes)}${card.majority.pct !== null ? ` (${pct(card.majority.pct)})` : ''}</dd></div>`);
  if (card.quota !== null) facts.push(`<div><dt>Quota</dt><dd>${siteNumber(card.quota)}</dd></div>`);
  const max = Math.max(1, ...card.shares.map((s) => s.pct));
  return `<p class="test2-hover-card__title">${esc(card.title)}${card.subtitle ? ` <span class="test2-hover-card__sub">${esc(card.subtitle)}</span>` : ''}</p>`
    + (card.winners.length
      ? `<p class="test2-hover-card__label">${card.winners.length === 1 ? 'Elected' : `Elected (${siteNumber(card.winners.length)})`}</p><ul class="test2-hover-card__winners">${card.winners.map((w) => `<li>${swatch(w.party)}<span class="test2-hover-card__name">${esc(w.name || w.party.name)}</span> <span class="test2-hover-card__party">${partyName(w.party)}</span></li>`).join('')}</ul>`
      : '')
    + (facts.length ? `<dl class="test2-hover-card__facts">${facts.join('')}</dl>` : '')
    + (card.shares.length
      ? `<p class="test2-hover-card__label">First preferences</p><ul class="test2-hover-card__shares">${card.shares.map((s) => `<li><span class="test2-hover-card__share-name">${partyName(s.party)}</span><span class="test2-hover-card__bar" aria-hidden="true"><i style="width:${(s.pct / max * 100).toFixed(1)}%;background:${esc(s.party.colour)}"></i></span><span class="test2-hover-card__share">${pct(s.pct)}</span></li>`).join('')}</ul>`
      : '')
    + '<p class="test2-hover-card__hint">Click for full results</p>';
}

/**
 * The seat-dot card's markup.
 * @param {SeatCard} card
 * @returns {string}
 */
export function seatCardHtml(card) {
  /** @type {string[]} */
  const facts = [];
  if (card.firstPrefs !== null) facts.push(`<div><dt>${card.stv ? 'First preferences' : 'Votes'}</dt><dd>${siteNumber(card.firstPrefs)}${card.share !== null ? ` (${pct(card.share)})` : ''}</dd></div>`);
  if (card.finalVotes !== null && card.finalVotes !== card.firstPrefs) facts.push(`<div><dt>Final votes</dt><dd>${siteNumber(Math.round(card.finalVotes * 100) / 100)}</dd></div>`);
  const elected = card.electedAt !== null
    ? `<p class="test2-hover-card__elected">${esc(electedAtText(card.electedAt, card.totalCounts))}</p>`
    : '';
  return `<p class="test2-hover-card__title">${swatch(card.party)}${esc(card.name || 'Elected candidate')}</p>`
    + `<p class="test2-hover-card__sub">${esc(card.party.name || 'No party label')}${card.constituency ? ` · ${esc(card.constituency)}` : ''}</p>`
    + (facts.length ? `<dl class="test2-hover-card__facts">${facts.join('')}</dl>` : '')
    + elected;
}

/**
 * "Elected at count 3 of 7", in the count table's numbering.
 * @param {number} count
 * @param {number | null} total
 */
export function electedAtText(count, total) {
  return total && total > 1 ? `Elected at count ${siteNumber(count)} of ${siteNumber(total)}` : `Elected at count ${siteNumber(count)}`;
}

/**
 * Where a card goes: beside the point, inside the box, flipped to the other side of the point when it
 * would run off the right or the bottom.
 * @param {{ x: number, y: number }} point the pointer or the dot, in the box's coordinates
 * @param {{ width: number, height: number }} card
 * @param {{ width: number, height: number }} box
 * @param {number} [gap]
 * @returns {{ left: number, top: number }}
 */
export function hoverCardPosition(point, card, box, gap = 14) {
  let left = point.x + gap;
  if (left + card.width > box.width - 4) left = point.x - gap - card.width;
  let top = point.y + gap;
  if (top + card.height > box.height - 4) top = point.y - gap - card.height;
  return {
    left: Math.round(Math.max(4, Math.min(left, box.width - card.width - 4))),
    top: Math.round(Math.max(4, Math.min(top, box.height - card.height - 4)))
  };
}
