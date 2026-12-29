/**
 * Formatting and small shared helpers of the Elections app. Pure (no DOM): unit test elections-app-lib.test.mjs.
 *
 * Escaping, dates and slugs are the packages' own (packages/core, served at /pkg/ through
 * packages/served.json; the imports resolve to site/pkg/ in Node and tsc): the app keeps no copy.
 */
import { escapeHtml } from '../../../pkg/core/src/html.js';
import { byeElectionWord } from '../../../pkg/core/src/bye-election.mjs';
import { formatDisplayDate } from '../../../pkg/core/src/date-format.mjs';
import { personRecordPath, siteNumber, slugify } from '../../../pkg/core/src/format.js';
import { POLL_STATUS_TEXT, contestPollStatus, summaryPollStatus } from '../../../pkg/core/src/unopposed.mjs';
import { votingSystemWords, votingSystemsWithTransfers } from '../../../pkg/registries/src/browser/election-type-names.mjs';
import { ballotIsOneVote, contestTurnout } from '../../../pkg/core/src/turnout.mjs';
import { electionsAppColours } from '../../../pkg/registries/src/browser/colour-palettes.mjs';

/** HTML-escape a value for text or an attribute (packages/core/src/html.js). */
export const esc = escapeHtml;
/** A date the one way Civgraph writes one: "05 May 2022" from "2022-05-05" (packages/core/src/date-format.mjs). */
export const fmtDate = (/** @type {unknown} */ iso) => formatDisplayDate(/** @type {string | null | undefined} */ (iso ?? ''));
/** URL slug of a name, the same rule as Browse's (packages/core/src/format.js). */
export { slugify };

/**
 * An election's kind in words, a by-election by its body's own spelling (packages/core/src/bye-election.mjs):
 * "bye-election" for the Dáil, the Seanad and the Irish House of Commons. Of several bodies with different
 * spellings, the site's word, "bye-election". @param {unknown} kind @param {...unknown} bodies  names, slugs or keys
 */
export const kindName = (kind, ...bodies) => (kind !== 'by-election' ? String(kind || '')
  : bodies.length && bodies.every((b) => byeElectionWord(b) === 'by-election') ? 'by-election' : 'bye-election');

/** A finite number or null. @param {unknown} value @returns {number | null} */
export function num(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** A whole or fractional count with thousands separators; "—" when missing. */
/** @param {unknown} value */
export function fmtInt(value) {
  const n = num(value);
  if (n === null) return '—';
  const whole = Math.abs(n - Math.round(n)) < 1e-9;
  return siteNumber(n, whole ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** A percentage to one decimal place; "—" when missing. */
/** @param {unknown} value @param {number} [digits] */
export function fmtPct(value, digits = 1) {
  const n = num(value);
  return n === null ? '—' : `${n.toFixed(digits)}%`;
}

/** A signed change ("+3", "−1.2", "+1,869", "0"), with the Unicode minus and thousands separators. */
/** @param {unknown} value @param {number} [digits] */
export function fmtDelta(value, digits = 0) {
  const n = num(value);
  if (n === null) return '';
  const r = Number(n.toFixed(digits));
  if (r === 0) return digits ? (0).toFixed(digits) : '0';
  return `${r > 0 ? '+' : '−'}${siteNumber(Math.abs(r), { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/**
 * The Browse URL of a person record from a candidacy: the person's own slug where the API gives it
 * (personSlug), else the slug its name and id make (packages/core/src/format.js personRecordPath).
 * @param {unknown} name @param {string | number | null | undefined} personId @param {string | null} [personSlug]
 */
export function personUrl(name, personId, personSlug) {
  return personId ? personRecordPath({ personSlug, personId, name }) : null;
}

/** An election's URL slug from its key ("body__2022-05-05" -> "body-2022-05-05"). */
export const electionSlug = (/** @type {unknown} */ key) => String(key || '').replace(/__/g, '-');

/** The key an election's URL slug most likely has ("body-2022-05-05" -> "body__2022-05-05"): a first guess, checked against the record. */
export const keyOfSlug = (/** @type {string} */ slug) => slug.replace(/-(\d{4}-\d\d-\d\d|\d{4}$)/, '__$1');

/** The app's URL of an election, a contest, or a view. */
export const appUrl = {
  home: () => '/elections/',
  body: (/** @type {string} */ bodySlug) => `/elections/body/${encodeURIComponent(bodySlug)}/`,
  election: (/** @type {string} */ key) => `/elections/${encodeURIComponent(electionSlug(key))}/`,
  contest: (/** @type {string} */ key, /** @type {string} */ contestSlug) => `/elections/${encodeURIComponent(electionSlug(key))}/${encodeURIComponent(contestSlug)}/`,
};

/**
 * The voting system in words: its name in the election-types registry (REG-2). A system the
 * registry does not name is left out (blank), never shown by its id.
 * @param {string | null | undefined} system
 */
export const systemName = (system) => (system ? votingSystemWords(system) : 'unknown system');

export const isStv = (/** @type {unknown} */ system) => /^stv/.test(String(system || ''));

/**
 * A contest's turnout and its basis (packages/core/src/turnout.mjs): the source's, else worked out
 * from the total poll, else from the valid poll where a ballot is one vote (a single seat, or a
 * system that transfers votes).
 * @param {{ turnoutPct?: unknown, electorate?: unknown, totalPoll?: unknown, validPoll?: unknown, seatsTotal?: unknown }} contest
 * @param {unknown} votingSystem
 */
export function turnoutOf(contest, votingSystem) {
  return contestTurnout(contest, { oneVote: ballotIsOneVote({ seats: contest.seatsTotal, votingSystem }, votingSystemsWithTransfers) });
}

/** A readable text colour (black or white) on a background hex colour. */
/** @param {unknown} hex */
export function inkOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return electionsAppColours.inkDark;
  const v = parseInt(/** @type {string} */ (m[1]), 16);
  const [r, g, b] = /** @type {[number, number, number]} */ ([(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? electionsAppColours.inkDark : electionsAppColours.inkLight;
}

/** Median of numbers (null for none). */
/** @param {unknown[]} values */
export function median(values) {
  const xs = values.filter((v) => num(v) !== null).map(Number).sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (/** @type {number} */ (xs[mid - 1]) + /** @type {number} */ (xs[mid])) / 2;
}

/**
 * Whether a contest went to a poll: one rule, packages/core/src/unopposed.mjs (served at /pkg/),
 * for the whole app. A contest without votes is "unopposed" only when the records say so; a
 * contest whose votes are missing is "votes not recorded" (POLL_STATUS_TEXT), never unopposed.
 *   contestPollStatus(result)   from a contest's candidates (the count sheet)
 *   summaryPollStatus(row)      from a row of an election summary (the overview, the maps)
 */
export { POLL_STATUS_TEXT, contestPollStatus, summaryPollStatus };

/** A positive figure or null (the summaries' 0 for "not recorded": turnout, quota, majority). */
export const positive = (/** @type {unknown} */ v) => ((num(v) || 0) > 0 ? Number(v) : null);
