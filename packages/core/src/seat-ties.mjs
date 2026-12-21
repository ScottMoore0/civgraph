/**
 * Ties for most seats, on every results map (owner, 13 Dec 2026, w53-display-fixes): the rule, the
 * kinds, the words and the stripes. The Elections app's results map drew a tie in stripes of the
 * tied parties' colours from 14 Nov 2026 (site/apps/elections/lib/map-modes.js); the map app's
 * Maps tab now does too, from this one module instead of a copy (R2). Pure, no DOM: unit test
 * seat-ties.test.mjs; served to the Elections app at /pkg/ (packages/served.json).
 *
 * The rule: the parties with the largest number of seats won the most; more than one is a tie. In
 * a contest of several seats that is "shared" (five parties one seat each in a five-seat STV
 * contest: no party won more than another); in a contest of one seat it is a "tie" (a double
 * return). The order is the summaries' (core's seatCountsByParty): most seats, then most first
 * preferences of the party's elected, then name, so where one party has to be named (a label, an
 * aria name, a popup's first line) it is the tied party with the most first preferences.
 */
import { NO_LABEL, extractElected, seatCountsByParty } from './election-domain.mjs';
import { partyAbbreviation, partyLabelHtml } from './party-names.mjs';

/** Every fixed wording (keys of data/i18n/strings/elections.txt: elections.map.key_*, elections.map_pattern.*). */
export const TIE_WORDS = Object.freeze({
  keyTies: "Tie for most seats: stripes of the tied parties' colours",
  // A multi-member contest where no party won more seats than another (a 5-seat STV contest won
  // one seat each by five parties) is shared, not a tie (A9; benchmark of 29 Nov 2026, fix 8).
  keyShared: 'Shared: no party won more seats than the others (stripes of their colours)',
});

/** The tie patterns, {parties} and {seats} filled in (data/i18n/strings/elections.txt, as patterns). */
export const TIE_PATTERNS = Object.freeze({
  tieOne: 'Tie: {parties}, 1 seat each',
  tieMany: 'Tie: {parties}, {seats} seats each',
  sharedOne: 'Shared: {parties}, 1 seat each',
  sharedMany: 'Shared: {parties}, {seats} seats each',
  keyTie: 'Tie: {parties}',
  // A tie where one party's name would stand (a table's party cell, the map's "Winning party"
  // field): the tied parties, short labels (owner, 13 Dec 2026).
  tieList: 'Tie ({parties})',
});

/** How many ties a key lists one by one; more share one entry. */
export const TIES_LISTED = 4;

/**
 * @typedef {{ party: string, seats: number, votes: number }} SeatRow
 * @typedef {'none' | 'one' | 'tie' | 'shared'} SeatLeadKind
 *   none  no seat on record;  one  one party has the most seats;  tie  a one-seat contest's double
 *   return;  shared  a contest of several seats where the top parties are level
 * @typedef {{ parties: string[], seats: number, tie: boolean, kind: SeatLeadKind }} SeatLead
 */

/**
 * The tie rule itself, over seats already counted and ranked (most seats first): the parties with
 * the largest count, a tie when more than one. The Elections app's overview and Compare apply it to
 * the election summary's seatsByParty, which the summaries count in the same order.
 * @param {Array<SeatRow>} all
 * @returns {{ parties: string[], seats: number, tie: boolean, all: Array<SeatRow> }}
 */
export function topOfSeats(all) {
  const top = all[0]?.seats || 0;
  const parties = top ? all.filter((r) => r.seats === top).map((r) => r.party) : [];
  return { parties, seats: top, tie: parties.length > 1, all };
}

/**
 * Whether a tie is "shared" (a contest of several seats) or a "tie" (a contest of one).
 * @param {boolean} tie @param {unknown} contestSeats
 * @returns {SeatLeadKind}
 */
export function tieKind(tie, contestSeats) {
  if (!tie) return 'one';
  return (Number(contestSeats) || 1) > 1 ? 'shared' : 'tie';
}

/**
 * The party or parties with most seats in one contest's result (summarizeResult's: its `elected`,
 * or where a result carries only its candidates, as the map app's results do, those
 * extractElected finds elected, as summarizeResult finds them; a blank party counted as "No
 * label", as the result's winnerParty is), tied parties in the summaries' order (most first
 * preferences first).
 * @param {{ elected?: ReadonlyArray<{ party?: unknown, firstPrefs?: unknown, seats?: unknown, elected?: unknown }> | null, candidates?: ReadonlyArray<object> | null, seatsTotal?: unknown } | null | undefined} result
 * @returns {SeatLead}
 */
export function resultSeatLead(result) {
  const given = Array.isArray(result?.elected) ? result.elected
    : extractElected(/** @type {Parameters<typeof extractElected>[0]} */ (/** @type {unknown} */ ({ candidates: result?.candidates || [], seatsTotal: result?.seatsTotal })));
  const elected = given.map((c) => ({ ...c, party: String(c?.party || '').trim() || NO_LABEL }));
  const ranked = Object.entries(seatCountsByParty(elected)).map(([party, seats]) => ({ party, seats, votes: 0 }));
  const top = topOfSeats(ranked);
  if (!top.parties.length) return { parties: [], seats: 0, tie: false, kind: 'none' };
  return { parties: top.parties, seats: top.seats, tie: top.tie, kind: tieKind(top.tie, result?.seatsTotal) };
}

/**
 * The one name of a stripe pattern for a set of tied parties: their names in name order, so the
 * same tie is one pattern and one key entry wherever it is found ("tie:Alliance|DUP").
 * @param {ReadonlyArray<string>} parties
 */
export function tiePatternId(parties) {
  return `tie:${[...parties].sort((a, b) => a.localeCompare(b)).join('|')}`;
}

/**
 * A tie's words: "Tie: DUP, Alliance, 1 seat each" or "Shared: ...", the parties as given.
 * @param {SeatLead} lead @param {(party: string) => string} [name]  how a party is written
 */
export function tieText(lead, name = (party) => party) {
  const shared = lead.kind === 'shared';
  const pattern = lead.seats === 1 ? (shared ? TIE_PATTERNS.sharedOne : TIE_PATTERNS.tieOne) : (shared ? TIE_PATTERNS.sharedMany : TIE_PATTERNS.tieMany);
  return pattern.replace('{parties}', lead.parties.map(name).join(', ')).replace('{seats}', String(lead.seats));
}

/**
 * The key entries of a map's ties: every shared contest under one entry, then each tie under its
 * own up to TIES_LISTED (more share one entry), with how many areas each covers.
 * @param {ReadonlyArray<{ kind: SeatLeadKind, parties: string[], colours: string[] }>} ties
 * @param {(party: string) => string} [name]  how a party is written in a key
 * @returns {Array<{ kind: 'shared' | 'tie', text: string, colours: string[], count: number }>}
 */
export function tieKeyEntries(ties, name = (party) => party) {
  /** @type {Map<string, { kind: 'shared' | 'tie', parties: string[], colours: string[], count: number }>} */
  const byId = new Map();
  let shared = null;
  for (const t of ties) {
    if (t.kind === 'shared') {
      shared = shared || { kind: /** @type {const} */ ('shared'), text: TIE_WORDS.keyShared, colours: t.colours, count: 0 };
      shared.count += 1;
      continue;
    }
    if (t.kind !== 'tie') continue;
    const id = tiePatternId(t.parties);
    const row = byId.get(id) || { kind: /** @type {const} */ ('tie'), parties: [...t.parties].sort((a, b) => a.localeCompare(b)), colours: t.colours, count: 0 };
    row.count += 1;
    byId.set(id, row);
  }
  const listed = [...byId.values()];
  const ties2 = listed.length > TIES_LISTED
    ? [{ kind: /** @type {const} */ ('tie'), text: TIE_WORDS.keyTies, colours: /** @type {(typeof listed)[number]} */ (listed[0]).colours, count: listed.reduce((n, r) => n + r.count, 0) }]
    : listed.map((r) => ({ kind: r.kind, text: TIE_PATTERNS.keyTie.replace('{parties}', r.parties.map(name).join(', ')), colours: r.colours, count: r.count }));
  return [...(shared ? [shared] : []), ...ties2];
}

/**
 * The tied parties of a contest's result, most first preferences first, or null where no tie: the
 * result's own `tiedParties` (summarizeResult writes it on a tie), else worked out from its elected.
 * @param {Parameters<typeof resultSeatLead>[0] & { tiedParties?: unknown }} result
 * @returns {string[] | null}
 */
export function resultTiedParties(result) {
  if (Array.isArray(result?.tiedParties)) return result.tiedParties.length > 1 ? result.tiedParties.map(String) : null;
  const lead = resultSeatLead(result);
  return lead.tie ? lead.parties : null;
}

/**
 * A tie where one party would be named, in words: "Tie (UUP, SF)", each party's short label.
 * @param {ReadonlyArray<string>} parties @param {(party: string) => string} [name]
 */
export function tieLabel(parties, name = partyAbbreviation) {
  return TIE_PATTERNS.tieList.replace('{parties}', parties.map(name).join(', '));
}

/**
 * The same as HTML: each party's short label with its full name on hover (partyLabelHtml).
 * @param {ReadonlyArray<string>} parties @param {(text: string) => string} escape  the caller's HTML escaper
 */
export function tieLabelHtml(parties, escape) {
  const [before, after] = TIE_PATTERNS.tieList.split('{parties}');
  return `${escape(before || '')}${parties.map((party) => partyLabelHtml(party, escape)).join(escape(', '))}${escape(after || '')}`;
}

/**
 * A stripe pattern for an SVG (the map image export): `<pattern>` of the colours in diagonal bands,
 * as stripeImage draws them for the map.
 * @param {string} id  the pattern's element id
 * @param {ReadonlyArray<string>} colours
 * @param {number} [stripe]  each band's width
 */
export function stripePatternSvg(id, colours, stripe = 4) {
  const width = stripe * colours.length;
  // A clear band is left out: SVG readers differ on a fill with an alpha.
  const bands = colours.map((c, i) => (rgbaOf(c)[3] === 0 ? '' : `<rect x="${i * stripe}" y="0" width="${stripe}" height="${width}" style="fill:${c};stroke:none;"/>`)).join('');
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${width}" height="${width}" patternTransform="rotate(45)">${bands}</pattern>`;
}

// ------------------------------------------------------------------ stripes

/** The bytes of a hex colour ("#abc", "#aabbcc", "#aabbccdd"), or of 'transparent'. @param {string} hex @returns {[number, number, number, number]} */
export function rgbaOf(hex) {
  if (hex === 'transparent') return [0, 0, 0, 0];
  let h = String(hex).replace('#', '');
  if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join('');
  const n = (/** @type {number} */ i) => parseInt(h.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), h.length >= 8 ? n(6) : 255];
}

/**
 * A square image of diagonal stripes, for MapLibre's fill-pattern: equal stripes of the colours in
 * turn (a tie), or of one colour on nothing (`gap`: the "no figure" hatch). RGBA bytes, row by row.
 * @param {string[]} colours @param {{ size?: number, stripe?: number, gap?: boolean }} [opt]
 * @returns {{ width: number, height: number, data: Uint8Array }}
 */
export function stripeImage(colours, opt = {}) {
  const stripe = opt.stripe || 4;
  const bands = opt.gap ? [...colours.map(rgbaOf), null] : colours.map(rgbaOf);
  // The tile repeats seamlessly when its size is a whole number of the bands' period.
  const period = stripe * bands.length;
  const size = opt.size || period * Math.max(1, Math.round(16 / period));
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const band = bands[Math.floor(((x + y) % period) / stripe)];
      if (!band) continue;
      data.set(band, (y * size + x) * 4);
    }
  }
  return { width: size, height: size, data };
}

/**
 * The same stripes as a CSS background, for a key's swatch: hard-edged diagonal bands of the colours.
 * @param {ReadonlyArray<string>} colours
 */
export function stripeGradient(colours) {
  const step = 4;
  const stops = colours.map((c, i) => `${c} ${i * step}px ${(i + 1) * step}px`).join(', ');
  return `repeating-linear-gradient(45deg, ${stops})`;
}
