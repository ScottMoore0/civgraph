/**
 * The ties for most seats on the map app's election map (owner, 13 Dec 2026, w53-display-fixes):
 * which contests are tied, the stripe pattern each is drawn in and the key's entries. The rule,
 * the words and the stripes are core's (packages/core/src/seat-ties.mjs), the Elections app's
 * results map's too. Pure: unit test election-palette.test.mjs.
 *
 * A tied contest keeps its fill colour underneath (winnerParty: the tied party with the most first
 * preferences, which every label, aria name and popup names), drawn clear, and a layer over it
 * draws the stripes (packages/map/app/maplibre-main-adapter.js setElectionTieStripes).
 */
import { isRegionalListPool } from '../../../core/src/election-domain.mjs';
import { TIE_WORDS, resultSeatLead, tiePatternId } from '../../../core/src/seat-ties.mjs';
import { MAP_COLOURS } from '../views/colours.mjs';
import { voteLeadOf } from './palette.mjs';

/** @typedef {import('../../../core/src/seat-ties.mjs').SeatLead} SeatLead */
/** What a striped area is: a tie for seats (core's kinds), a tie for votes, or votes missing. @typedef {SeatLead['kind'] | 'votes' | 'no-votes'} StripeKind */
/**
 * A striped contest: its result, who tied, its pattern id and its stripes' colours.
 * @template R
 * @typedef {{ result: R, lead: { parties: string[], kind: StripeKind }, id: string, colours: string[] }} TiedResult
 */

/** The key's words for each kind of stripes (keys of data/i18n/strings/app.txt and elections.txt). @type {Readonly<Record<string, string>>} */
export const STRIPE_WORDS = Object.freeze({
  shared: TIE_WORDS.keyShared,
  tie: TIE_WORDS.keyTies,
  votes: "Tie for most votes: stripes of the tied parties' colours",
  'no-votes': 'Votes not recorded, or not for every candidate'
});

/** The key's line in the Most votes mode for areas that had no poll. */
export const UNOPPOSED_NOTE = 'Returned unopposed: no votes, so coloured by seats won';


/**
 * The tied contests among an election's results, each with its pattern id and the colours of its
 * stripes (the tied parties in name order, so a tie is one pattern however it was counted).
 * @template {{ elected?: ReadonlyArray<unknown> | null, seatsTotal?: unknown }} R
 * @param {ReadonlyArray<R>} results
 * @param {(result: R, party: string) => string} colourOf  a party's fill colour in a result
 * @returns {Array<TiedResult<R>>}
 */
export function tiedResults(results, colourOf) {
  /** @type {Array<TiedResult<R>>} */
  const out = [];
  for (const result of results || []) {
    const lead = resultSeatLead(/** @type {Parameters<typeof resultSeatLead>[0]} */ (result));
    if (!lead.tie) continue;
    const byName = [...lead.parties].sort((a, b) => a.localeCompare(b));
    out.push({ result, lead, id: tiePatternId(lead.parties), colours: byName.map((party) => colourOf(result, party)) });
  }
  return out;
}

/**
 * The areas drawn in stripes in the Most votes mode: parties level on votes, in their colours; and
 * areas whose votes are missing, in grey bars. Of the areas returned unopposed, coloured by seats,
 * those tied for seats (`seatTies`; a council's row has none, as in the Winner mode).
 * @template {import('../../../core/src/election-view-model.mjs').ElectionResult} R
 * @param {ReadonlyArray<R>} results
 * @param {(result: R, party: string) => string} colourOf  a party's fill colour in a result
 * @param {{ seatTies?: boolean }} [options]
 * @returns {Array<TiedResult<R>>}
 */
export function voteStripes(results, colourOf, { seatTies = true } = {}) {
  return results.flatMap((result) => {
    const { kind: found, parties } = voteLeadOf(result);
    /** @type {import('../../../core/src/vote-lead.mjs').VoteLeadKind} */
    const kind = found;
    // The 1996 forum's regional list is no area of the map.
    if (kind === 'one' || isRegionalListPool(result)) return [];
    if (kind === 'unopposed') return seatTies ? tiedResults([result], colourOf) : [];
    if (kind === 'tie') return [{ result, lead: { parties, kind: /** @type {const} */ ('votes') }, id: tiePatternId(parties), colours: parties.map((party) => colourOf(result, party)) }];
    return [{ result, lead: { parties: [], kind: /** @type {const} */ ('no-votes') }, id: 'no-votes', colours: [MAP_COLOURS.noFigure, 'transparent'] }];
  });
}

/**
 * The key's notes for the ties (the party strip's swatches that are not a party): one generic
 * stripes swatch, "shared" or "tie" as the map's ties are, never an entry per tie (owner, 13 Dec
 * 2026: each party's colour is already in the key). The swatch's stripes are the first tie's.
 * @param {ReadonlyArray<{ lead: { kind: string }, colours: string[] }>} tied
 * @returns {Array<{ kind: 'stripes', text: string, count: number, colours: string[] }>}
 */
export function tieKeyNotes(tied) {
  /** @type {Map<string, { kind: 'stripes', text: string, count: number, colours: string[] }>} */
  const byKind = new Map();
  for (const t of tied) {
    const kind = STRIPE_WORDS[t.lead.kind] ? t.lead.kind : 'tie';
    const note = byKind.get(kind) || { kind: /** @type {const} */ ('stripes'), text: /** @type {string} */ (STRIPE_WORDS[kind]), count: 0, colours: t.colours };
    note.count += 1;
    byKind.set(kind, note);
  }
  return [...byKind.values()];
}
