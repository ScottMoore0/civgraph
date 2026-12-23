/**
 * The figures the map's election results pane prints, decided once and pure (review of
 * 28 Nov 2026, A10 to A13): a share is a share only of a known, positive whole; a total no
 * source records is unknown, not 0; party control is a gain or a hold only when both winners
 * are known; and seats whose winners the data does not name are stated as a shortfall, never
 * handed to the best-placed losers.
 *
 * Unknown is `null` here; the pane prints it as a dash with a "not recorded" title.
 */
import { topOfSeats } from '../../../core/src/seat-ties.mjs';
import { partyAbbreviation, partyFullName, printedLabelBeside } from '../../../core/src/party-names.mjs';

/**
 * A finite, positive number, else null: a total of 0 from sums over missing fields is unknown.
 * @param {unknown} value
 * @returns {number | null}
 */
export function knownTotal(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * value as a percentage of whole, or null when either is unknown (never 0 or 100 for unknown).
 * @param {unknown} value
 * @param {unknown} whole
 * @returns {number | null}
 */
export function shareOf(value, whole) {
  const w = knownTotal(whole);
  if (w === null || value === null || value === undefined || value === '') return null;
  const v = Number(value);
  return Number.isFinite(v) ? (v / w) * 100 : null;
}

/**
 * The turnout figures of an overall or constituency table, each null when not recorded.
 * "No vote" needs both the electorate and the poll; the electorate is 100% of itself only when
 * it is known. With `papersAreVotes` false (a paper carried several votes) the valid votes are
 * not set against the electorate, and a "total poll" as large as the votes is not a count of
 * papers. More than the whole electorate is no share of it (one figure is wrong).
 * @param {{ electorate?: unknown, totalPoll?: unknown, validPoll?: unknown, spoiled?: unknown, papersAreVotes?: boolean }} totals
 */
export function turnoutFigures({ electorate, totalPoll, validPoll, spoiled, papersAreVotes = true }) {
  const e = knownTotal(electorate);
  const valid = knownTotal(validPoll);
  const given = knownTotal(totalPoll);
  const poll = papersAreVotes || given === null || valid === null || given < valid ? given : null;
  /** @param {number | null} votes */
  const ofElectorate = (votes) => (votes !== null && e !== null && votes > e ? null : shareOf(votes, e));
  const spoilt = spoiled === null || spoiled === undefined || spoiled === '' || !Number.isFinite(Number(spoiled)) ? null : Number(spoiled);
  const didNotVote = e !== null && poll !== null && poll <= e ? e - poll : null;
  return {
    electorate: e,
    totalPoll: poll,
    validPoll: valid,
    spoiled: spoilt,
    didNotVote,
    turnoutPct: ofElectorate(poll),
    validPct: papersAreVotes ? ofElectorate(valid) : null,
    spoiledPct: spoilt === null ? null : shareOf(spoilt, e),
    didNotVotePct: shareOf(didNotVote, e),
    electoratePct: e === null ? null : 100
  };
}

/**
 * The change from previous to current, or null when either side is unknown.
 * @param {number | null | undefined} current
 * @param {number | null | undefined} previous
 * @returns {number | null}
 */
export function knownChange(current, previous) {
  if (current === null || current === undefined || previous === null || previous === undefined) return null;
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  return current - previous;
}

/**
 * The party-control line under a constituency's party table: a hold or a gain, only when the
 * winning party of both this and the previous result is known.
 * @param {{ key?: string, party?: string } | null | undefined} current  the party with most seats now
 * @param {{ key?: string, party?: string } | null | undefined} previous the same for the previous result
 * @returns {{ kind: 'hold', party: string } | { kind: 'gain', party: string, from: string } | null}
 */
export function partyControlChange(current, previous) {
  const now = String(current?.party ?? '').trim();
  const before = String(previous?.party ?? '').trim();
  if (!now || !before) return null;
  const nowKey = String(current?.key ?? '').trim() || now;
  const beforeKey = String(previous?.key ?? '').trim() || before;
  return nowKey === beforeKey ? { kind: 'hold', party: now } : { kind: 'gain', party: now, from: before };
}

/**
 * The party with the most seats in a contest's party rows, or null when none won a seat or two
 * parties share the most: the tie rule of every results map (core's seat-ties.mjs topOfSeats), so
 * a contest the map draws in stripes has no party "holding" or "gaining" it here either. Rows level
 * on seats are ranked by first preferences first, as the rule ranks them.
 * @template {{ seats?: number | null, firstPrefs?: number | null }} R
 * @param {readonly R[] | null | undefined} rows
 * @returns {R | null}
 */
export function seatLeader(rows) {
  const seats = (/** @type {R | undefined} */ row) => Number(row?.seats) || 0;
  const ranked = [...(rows || [])].filter((row) => seats(row) > 0)
    .sort((a, b) => seats(b) - seats(a) || (Number(b.firstPrefs) || 0) - (Number(a.firstPrefs) || 0));
  const top = topOfSeats(ranked.map((row, i) => ({ party: String(i), seats: seats(row), votes: Number(row.firstPrefs) || 0 })));
  return top.tie || !top.parties.length ? null : ranked[0] ?? null;
}

/**
 * Seats whose winners the data does not name: the contest's seats less the candidates marked
 * elected (0 when the seat count is unknown or met).
 * @param {unknown} seatsTotal
 * @param {number} electedCount
 * @returns {{ seats: number, named: number, missing: number }}
 */
export function seatShortfall(seatsTotal, electedCount) {
  const seats = knownTotal(seatsTotal);
  const named = Math.max(0, Number(electedCount) || 0);
  if (seats === null) return { seats: named, named, missing: 0 };
  return { seats, named, missing: Math.max(0, seats - named) };
}

/**
 * The key a candidate's party is grouped by in a table: the canonical party id the records give
 * each candidacy (partyId), else the label as the source gives it.
 * @param {{ partyId?: unknown, party?: unknown }} candidate
 * @returns {string}
 */
export function candidatePartyKey(candidate) {
  const id = String(candidate?.partyId ?? '').trim();
  return id || String(candidate?.party ?? '').trim();
}

/**
 * The name a candidate is shown under, and the name as the source printed it where that differs
 * (decision O5, 28 Nov 2026): the cleaned name where the records build made one (displayName, the
 * pre-1973 NI councils' returns), else the name, as Browse and the Elections app show it.
 * @param {{ displayName?: unknown, name?: unknown, candidate?: unknown, nameAsPrinted?: unknown }} candidate
 * @returns {{ name: string, asPrinted: string | null }}
 */
export function candidateNameDisplay(candidate) {
  const name = String(candidate?.displayName ?? '').trim() || String(candidate?.name ?? candidate?.candidate ?? '').trim();
  const printed = String(candidate?.nameAsPrinted ?? '').trim();
  return { name, asPrinted: printed && printed !== name ? printed : null };
}

/**
 * The party a candidate is shown under, and the label as printed when that differs from it
 * (owner, O3: the merged party, with the ballot's label beside it where it differs). A table shows
 * the party by its abbreviation, so a printed label that is the abbreviation or the full name of
 * the party shown says nothing more and is not given ("DUP (DUP)", owner 18 Dec 2026).
 * @param {{ partyName?: unknown, party?: unknown, partyAsPrinted?: unknown }} candidate
 * @returns {{ name: string, asPrinted: string | null }}
 */
export function candidatePartyDisplay(candidate) {
  const label = String(candidate?.party ?? '').trim();
  const name = String(candidate?.partyName ?? '').trim() || label;
  const printed = printedLabelBeside({ partyAsPrinted: candidate?.partyAsPrinted, party: label, partyName: name });
  return { name, asPrinted: printed && printedLabelAddsSomething(printed, name) ? printed : null };
}

/**
 * Whether a party label as printed says something the party shown does not: it is not the
 * party's name, the abbreviation a table shows for it or its full name (accents, case and
 * punctuation aside).
 * @param {unknown} printed
 * @param {unknown} shown the party the row is shown under
 * @returns {boolean}
 */
export function printedLabelAddsSomething(printed, shown) {
  const fold = (/** @type {unknown} */ s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();
  const text = fold(printed);
  if (!text) return false;
  return ![shown, partyAbbreviation(shown), partyFullName(shown)].some((same) => fold(same) === text);
}
