/**
 * Election night's words and its pure renderers (owner decision O-D, 29 Nov 2026: built, not
 * public; the server's CIVGRAPH_ELECTIONS_LIVE switch). The document they draw is
 * packages/core/src/live-count.mjs's LiveElection, read from the live store or built in the page by
 * the dry run's replay of an archived count. Strings of HTML, no DOM: unit test
 * elections-app-live.test.mjs. Fixed text is keyed in data/i18n/strings/elections.txt (R10).
 */
import { electedIn, excludedIn } from '../../../pkg/core/src/live-count.mjs';
import { esc, fmtInt } from './format.js';
import { partyChip, partyColour } from './party.js';

/** @typedef {import('../../../pkg/core/src/live-count.mjs').LiveElection} LiveElection */
/** @typedef {import('../../../pkg/core/src/live-count.mjs').LiveContest} LiveContest */

export const LIVE_WORDS = Object.freeze({
  title: 'Election night',
  notPublic: 'Preview: this page is not public.',
  lead: 'Counts as they are declared, from the official count sheets.',
  none: 'No election is being counted.',
  dryRun: 'Dry run: replay an archived count',
  dryRunNote: 'A dry run: an archived count replayed declaration by declaration. Nothing is stored.',
  play: 'Play',
  pause: 'Pause',
  restart: 'Start again',
  step: 'Next count',
  speed: 'Speed',
  filled: 'Seats filled: {filled} of {total}',
  declared: 'Contests declared: {declared} of {contests}',
  seats: 'Seats by party',
  party: 'Party',
  seatsNow: 'Seats',
  change: 'Seat change in the declared contests, against {previous}',
  changeShort: 'Change',
  noChange: 'No declared contest yet.',
  keyCounts: 'Key counts to watch',
  keyCountsNone: 'No close last seat in the contests still counting.',
  keyCount: '{name}, count {count}: {inName} leads {outName} by {gap} (seats still to fill: {seatsLeft})',
  contests: 'Contests',
  contest: 'Contest',
  status: 'Status',
  latestCount: 'Latest count',
  'not-started': 'not started',
  counting: 'counting',
  'declared-status': 'declared',
  frozen: 'Frozen: the count is over and the archive holds this election.',
  updated: 'Updated {time}',
  candidate: 'Candidate',
  firstPrefs: 'First preferences',
  count: 'Count {n}',
  quota: 'Quota {quota}',
  nonTransferable: 'Non-transferable',
  excludedMark: 'excluded',
  electedMark: 'elected',
  map: 'Declared contests, by the party with the most seats',
  operator: 'Enter counts',
  operatorLead: 'For the election-night operators only: each entry is checked, logged with who made it, and shown at once.',
  setUp: 'Set up the election',
  setUpLead: 'Paste the set-up (contests, seats and candidates in ballot order) or the importer’s counts, or rehearse with an archived election.',
  rehearse: 'Rehearse with an archived election',
  countN: 'Count number',
  total: 'Total',
  source: 'Source (URL of the official sheet)',
  submit: 'Enter the count',
  declare: 'Declare',
  reopen: 'Reopen',
  freeze: 'Freeze the election',
  freezeConfirm: 'Freeze the election? No more counts can be entered.',
  saved: 'Saved: version {version}.',
  refused: 'Refused: {error}',
});

/** Every fixed sentence of this module, for the key test. */
export const LIVE_STRINGS = Object.freeze(Object.values(LIVE_WORDS));

/** Fill {name} holes. @param {string} pattern @param {Record<string, string | number>} values */
export const fillLive = (pattern, values) => pattern.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(values, k) ? String(values[k]) : m));

/** A party's colour in the document (its candidates'), or the neutral one. @param {LiveElection} election */
export function partyColours(election) {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const c of Object.values(election.contests)) for (const k of c.candidates) if (k.colour && !out.has(k.party)) out.set(k.party, partyColour(k.colour));
  return out;
}

/** The status word of a contest. @param {LiveContest} c */
export const statusWord = (c) => (c.status === 'declared' ? LIVE_WORDS['declared-status'] : LIVE_WORDS[c.status]);

/**
 * The party with the most seats elected in each declared contest (ties: the earlier elected), as
 * the map's colours by feature label (upper case) and its hover text.
 * @param {LiveElection} election
 */
export function mapColours(election) {
  const colours = partyColours(election);
  /** @type {Map<string, string>} */
  const fill = new Map();
  /** @type {Map<string, string>} */
  const labels = new Map();
  for (const c of Object.values(election.contests)) {
    const label = String(c.featureName || c.name).toUpperCase();
    const won = electedIn(c).map((i) => /** @type {{ party: string }} */ (c.candidates[i]).party);
    labels.set(label, `${c.name}: ${statusWord(c)}${won.length ? ` (${won.join(', ')})` : ''}`);
    if (c.status !== 'declared' || !won.length) continue;
    /** @type {Map<string, number>} */
    const n = new Map();
    for (const p of won) n.set(p, (n.get(p) || 0) + 1);
    const top = [...n].sort((a, b) => b[1] - a[1] || won.indexOf(a[0]) - won.indexOf(b[0]))[0];
    if (top) fill.set(label, colours.get(top[0]) || partyColour(null));
  }
  return { fill, labels };
}

/**
 * A contest's count sheet so far: a row per candidate, a column per count, the elected and
 * excluded marked.
 * @param {LiveContest} c
 */
export function countSheetHtml(c) {
  const colours = new Map(c.candidates.map((k) => [k.party, k.colour ? partyColour(k.colour) : undefined]));
  const elected = new Set(electedIn(c));
  const excluded = new Set(excludedIn(c));
  const head = c.counts.map((k) => `<th scope="col" class="num">${esc(fillLive(LIVE_WORDS.count, { n: k.n }))}</th>`).join('');
  const rows = c.candidates.map((k, i) => {
    const mark = elected.has(i) ? ` <strong>${esc(LIVE_WORDS.electedMark)}</strong>` : excluded.has(i) ? ` <span class="el-muted">${esc(LIVE_WORDS.excludedMark)}</span>` : '';
    const cells = c.counts.map((n) => `<td class="num">${typeof n.totals[i] === 'number' ? esc(fmtInt(Math.round(/** @type {number} */ (n.totals[i]) * 100) / 100)) : ''}</td>`).join('');
    return `<tr><th scope="row">${esc(k.name)}${mark}<br>${partyChip(k.party, colours.get(k.party))}</th>${cells}</tr>`;
  }).join('');
  const nt = c.counts.some((k) => typeof k.nonTransferable === 'number')
    ? `<tr><th scope="row">${esc(LIVE_WORDS.nonTransferable)}</th>${c.counts.map((k) => `<td class="num">${typeof k.nonTransferable === 'number' ? esc(fmtInt(Math.round(k.nonTransferable))) : ''}</td>`).join('')}</tr>` : '';
  return `<div class="cg-table-wrap"><table class="cg-table cg-table--compact"><caption>${esc(c.name)}: ${esc(statusWord(c))}${c.quota ? `. ${esc(fillLive(LIVE_WORDS.quota, { quota: fmtInt(c.quota) }))}` : ''}</caption>
    <thead><tr><th scope="col">${esc(LIVE_WORDS.candidate)}</th>${head}</tr></thead><tbody>${rows}${nt}</tbody></table></div>`;
}
