/**
 * Election map palette: the party colour tables, the map style labels and the colour helpers
 * the election pane and map fill use.
 *
 * Moved out of packages/map/app/election-manager.js (frontend plan section 5.1, seam E2) without
 * changing behaviour. The class methods that read the active election (colourForMode,
 * usesMainRoiPartyPalette, mainPanePartyColour, knownPartyColour, partyColourForResult) became
 * functions that take what they used to read from `this` as arguments: the active bundle and
 * catalogue entry, or the `roi` flag usesMainRoiPartyPalette derives from them.
 * Test2ElectionManager keeps one-line methods that delegate here.
 *
 * Pure: no DOM, no network, no module state.
 */
import {
  isPlaceholderPartyColour,
  isRegistryColourParty,
  mapFillColour,
  normalizeName,
  partyColour as electionPartyColour
} from '../../../core/src/election-domain.mjs';
import partyPalettes from '../../../registries/src/browser/party-palettes.mjs';
import { voteLead } from '../../../core/src/vote-lead.mjs';
import { MAP_COLOURS, NUMERIC_SCALE } from '../views/colours.mjs';

/** @typedef {import('../../../core/src/election-view-model.mjs').ElectionRecord} ElectionRecord */
/** @typedef {import('../../../core/src/election-view-model.mjs').ElectionResult} ElectionResult */

/** Labels for the map style selector, keyed by mode. */
/** @type {Record<string, string>} */
export const MODE_LABELS = {
  winner: 'Winner',
  topVotes: 'Most votes',
  leadingParty: 'Leading party',
  voteShare: 'Vote share',
  turnout: 'Turnout',
  majority: 'Majority',
  seats: 'Seats',
  quota: 'Quota'
};

/** What a party mode is based on, for its label's hover (views/mode-hints.mjs). */
export { MODE_HINTS } from '../views/mode-hints.mjs';

/**
 * The local palette (Northern Ireland and general), keyed by normalised party name: the parties
 * registry's (data/registries/parties/palettes.json `mapLocal`, through registries/browser/party-palettes.json).
 */
export const PARTY_COLOURS = new Map(/** @type {Array<[string, string]>} */ (partyPalettes.mapLocal));

/**
 * The palette for Republic of Ireland elections (Dail, presidential, referendums, locals): the
 * parties registry's `mapRoi` (data/registries/parties/palettes.json).
 */
export const ROI_MAIN_PARTY_COLOURS = new Map(/** @type {Array<[string, string]>} */ (partyPalettes.mapRoi));

/**
 * The local palette's colour for a party, or grey.
 * @param {unknown} value
 */
export function partyColour(value) {
  return PARTY_COLOURS.get(normalizeName(value)) || MAP_COLOURS.partyGrey;
}

/**
 * A colour safe to put in a style attribute (hex or rgb/rgba), otherwise the fallback.
 * @param {unknown} value
 * @param {string} [fallback]
 */
export function safeCssColour(value, fallback = MAP_COLOURS.partyGrey) {
  const text = String(value || '').trim();
  if (/^#[0-9a-f]{3,8}$/i.test(text)) return text;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(text)) return text;
  return fallback;
}

/**
 * The five-step amber ramp for numeric modes (turnout, share, majority, seats, quota); grey for
 * a value that is not a number. Same ramp as numericColour in packages/map/src/views/election-renderer.mjs.
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 */
export function numericColour(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return MAP_COLOURS.noFigure;
  const t = Math.max(0, Math.min(1, (number - min) / (max - min || 1)));
  if (t < 0.2) return /** @type {string} */ (NUMERIC_SCALE[0]);
  if (t < 0.4) return /** @type {string} */ (NUMERIC_SCALE[1]);
  if (t < 0.6) return /** @type {string} */ (NUMERIC_SCALE[2]);
  if (t < 0.8) return /** @type {string} */ (NUMERIC_SCALE[3]);
  return /** @type {string} */ (NUMERIC_SCALE[4]);
}

/**
 * Whether an election takes the Republic of Ireland palette, judged from the active bundle and
 * its catalogue entry (body, body group, jurisdiction, region, id, key).
 * @param {ElectionRecord | null} [bundle]
 * @param {ElectionRecord | null} [entry]
 */
export function usesMainRoiPartyPalette(bundle = null, entry = null) {
  const values = [
    bundle?.body,
    entry?.body,
    bundle?.bodyGroup,
    entry?.bodyGroup,
    bundle?.jurisdiction,
    entry?.jurisdiction,
    bundle?.region,
    entry?.region,
    bundle?.id,
    entry?.id,
    entry?.key
  ].map((value) => normalizeName(value));
  const joined = values.join(' ');
  if (joined.includes('dail')) return true;
  if (joined.includes('president of ireland')) return true;
  if (joined.includes('referendum ireland')) return true;
  if (joined.includes('european parliament ireland')) return true;
  if (joined.includes('republic of ireland') && joined.includes('european parliament')) return true;
  if (joined.includes('irish local')) return true;
  return false;
}

/**
 * The colour a party has in the route palette (ROI or local), the registry or the local palette; '' if none.
 * @param {unknown} party
 * @param {boolean} [roi]
 */
export function knownPartyColour(party, roi = false) {
  const normalizedParty = normalizeName(party);
  if (!normalizedParty) return '';
  const routePalette = roi ? ROI_MAIN_PARTY_COLOURS : PARTY_COLOURS;
  return routePalette.get(normalizedParty) || electionPartyColour(party, '') || PARTY_COLOURS.get(normalizedParty) || '';
}

/** @type {WeakMap<object, Map<string, string>>} an election's results -> its parties' colours, by label and by name */
const STAMPED = new WeakMap();

/**
 * The colour the build gave a party's candidates in this election (by party id, body and date); ''
 * for a label none of them has.
 * @param {ElectionRecord | null | undefined} bundle
 * @param {unknown} party
 * @returns {string}
 */
export function stampedPartyColour(bundle, party) {
  const key = normalizeName(party);
  const results = /** @type {Array<{ candidates?: Array<{ party?: string, partyName?: string, colour?: string }> }> | undefined} */ (bundle?.['results']);
  if (!results || !key) return '';
  let colours = STAMPED.get(results);
  if (!colours) {
    colours = new Map();
    for (const result of results) {
      for (const { party: label, partyName, colour } of result.candidates || []) {
        for (const name of [label, partyName]) {
          const known = normalizeName(name || '');
          if (known && colour && !colours.has(known)) colours.set(known, colour);
        }
      }
    }
    STAMPED.set(results, colours);
  }
  return colours.get(key) || '';
}

/**
 * The colour the election pane shows for a party: the registry's by its name, else the colour the
 * candidacy carries unless it is a placeholder grey hiding a known colour, then the route palette,
 * the shared registry and the local palette. `roi` is usesMainRoiPartyPalette() for the active election.
 * @param {unknown} party
 * @param {unknown} [explicit]  the file's own colour
 * @param {boolean} [roi]
 */
export function mainPanePartyColour(party, explicit = '', roi = false) {
  const explicitColour = String(explicit || '').trim();
  const normalizedParty = normalizeName(party);
  // The registry's colour for the party, whatever the file says (one authority, owner 20 Dec 2026);
  // the candidacy's own for a party it has none for, or a name that does not settle it
  // (packages/core/src/election-domain.mjs). A file's placeholder grey never hides a colour the party has.
  if (normalizedParty && isRegistryColourParty(party)) return electionPartyColour(party);
  if (explicitColour && !(isPlaceholderPartyColour(explicitColour) && knownPartyColour(party, roi))) return explicitColour;
  if (!normalizedParty) return explicitColour || MAP_COLOURS.partyGrey;
  const routePalette = roi ? ROI_MAIN_PARTY_COLOURS : PARTY_COLOURS;
  const routeColour = routePalette.get(normalizedParty);
  const sharedColour = electionPartyColour(party, '');
  const localColour = PARTY_COLOURS.get(normalizedParty);
  // One of the three is set (tested): the first that is, a string.
  if (routeColour || sharedColour || localColour) return /** @type {string} */ (routeColour || sharedColour || localColour);
  if (roi) {
    return ROI_MAIN_PARTY_COLOURS.get(normalizedParty) || electionPartyColour(party) || partyColour(party) || MAP_COLOURS.noResult;
  }
  return electionPartyColour(party) || partyColour(party) || MAP_COLOURS.partyGrey;
}

/**
 * A party's colour within one result: the colour a candidate of that party carries (an elected
 * one first when options.preferElected, then the leader, the winner, any), through
 * mainPanePartyColour. options.roi is usesMainRoiPartyPalette() for the active election.
 * @param {ElectionResult} [result]
 * @param {unknown} [party]
 * @param {unknown} [explicit]
 * @param {{ preferElected?: boolean, roi?: boolean }} [options]
 */
export function partyColourForResult(result = {}, party = '', explicit = '', options = {}) {
  const normalizedParty = normalizeName(party);
  const candidates = Array.isArray(result?.candidates) ? /** @type {NonNullable<ElectionResult['candidates']>} */ (result.candidates) : [];
  const byParty = candidates.filter((candidate) => normalizeName(candidate.party) === normalizedParty);
  const preferredCandidate = options.preferElected
    ? byParty.find((candidate) => candidate.elected && candidate.colour)
    : null;
  const colourCandidate = preferredCandidate
    || byParty.find((candidate) => candidate.name === result.leadingName && candidate.colour)
    || byParty.find((candidate) => candidate.name === result.winnerName && candidate.colour)
    || byParty.find((candidate) => candidate.colour);
  return mainPanePartyColour(party, colourCandidate?.colour || explicit, Boolean(options.roi));
}

/** The modes that colour an area as a party. */
export const PARTY_MODES = Object.freeze(['winner', 'topVotes', 'leadingParty']);

/**
 * The contests a council's row or aggregate stands for (`memberResults`), else null.
 * @param {ElectionResult} result
 * @returns {ElectionResult[] | null}
 */
const membersOf = (result) => (Array.isArray(result['memberResults']) ? result['memberResults'] : null);

/**
 * Who has the most votes in a result: a contest, or a council over all its contests.
 * @param {ElectionResult} result
 */
export function voteLeadOf(result) {
  return voteLead(/** @type {import('../../../core/src/vote-lead.mjs').LeadResult[]} */ (membersOf(result) || [result]));
}

/**
 * The party an area is coloured as in a party mode, '' for none. Most votes: the one party with
 * them; an area returned unopposed has no votes, so it is coloured by its seats, as in the Winner
 * mode, and the key says so; a tie and an area with votes missing are drawn over in stripes
 * (tie-stripes.mjs), so they are no party's.
 * @param {string} mode
 * @param {ElectionResult} result
 * @returns {string}
 */
export function modeParty(mode, result) {
  if (mode === 'topVotes') {
    const lead = voteLeadOf(result);
    if (lead.kind === 'one') return lead.parties[0] || '';
    return lead.kind === 'unopposed' ? modeParty('winner', result) : '';
  }
  return String((mode === 'winner' ? result.winnerParty || result.leadingParty : result.leadingParty) || '');
}

/**
 * The map fill colour for a result in a style mode.
 * @param {string} mode
 * @param {ElectionResult} result
 * @param {boolean} [roi]
 */
export function colourForMode(mode, result, roi = false) {
  // A party's area fill: its map colour where the registry gives one (mapFillColour), so the
  // legend, drawn from this too, matches the map.
  if (mode === 'winner') return mapFillColour(result.winnerParty, partyColourForResult(result, result.winnerParty, result.colour, { preferElected: true, roi }) || MAP_COLOURS.partyGrey);
  if (mode === 'topVotes') {
    const lead = voteLeadOf(result);
    if (lead.kind === 'unopposed') return colourForMode('winner', result, roi);
    const party = lead.parties[0];
    const members = membersOf(result);
    const from = members ? { ...result, candidates: members.flatMap((member) => member.candidates || []) } : result;
    return party ? mapFillColour(party, partyColourForResult(from, party, '', { preferElected: true, roi })) : MAP_COLOURS.noFigure;
  }
  if (mode === 'leadingParty') return mapFillColour(result.leadingParty, partyColourForResult(result, result.leadingParty, result.leadingColour, { roi }) || MAP_COLOURS.partyGrey);
  if (mode === 'turnout') return numericColour(result.turnoutPct, 35, 80);
  if (mode === 'voteShare') return numericColour(result.leadingPct, 10, 70);
  if (mode === 'majority') return numericColour(result.majorityPct, 0, 45);
  if (mode === 'seats') return numericColour(result.seatsWon ?? result.seatsTotal, 1, 6);
  if (mode === 'quota') return numericColour(result.quota, 1_000, 120_000);
  return MAP_COLOURS.partyGrey;
}
