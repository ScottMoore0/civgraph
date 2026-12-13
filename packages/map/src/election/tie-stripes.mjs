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
import { TIE_WORDS, resultSeatLead, tiePatternId } from '../../../core/src/seat-ties.mjs';

/** @typedef {import('../../../core/src/seat-ties.mjs').SeatLead} SeatLead */
/**
 * A tied contest: its result, who tied, its pattern id and its stripes' colours.
 * @template R
 * @typedef {{ result: R, lead: SeatLead, id: string, colours: string[] }} TiedResult
 */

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
 * The key's notes for the ties (the party strip's swatches that are not a party): one generic
 * stripes swatch, "shared" or "tie" as the map's ties are, never an entry per tie (owner, 13 Dec
 * 2026: each party's colour is already in the key). The swatch's stripes are the first tie's.
 * @param {ReadonlyArray<{ lead: SeatLead, colours: string[] }>} tied
 * @returns {Array<{ kind: 'stripes', text: string, count: number, colours: string[] }>}
 */
export function tieKeyNotes(tied) {
  /** @type {Map<string, { kind: 'stripes', text: string, count: number, colours: string[] }>} */
  const byKind = new Map();
  for (const t of tied) {
    const kind = t.lead.kind === 'shared' ? 'shared' : 'tie';
    const note = byKind.get(kind) || { kind: /** @type {const} */ ('stripes'), text: kind === 'shared' ? TIE_WORDS.keyShared : TIE_WORDS.keyTies, count: 0, colours: t.colours };
    note.count += 1;
    byKind.set(kind, note);
  }
  return [...byKind.values()];
}
