/**
 * The polls page's words and its pure steps (owner decision O-C, 29 Nov 2026: published polls
 * with a citation, our own average with the method published, projections clearly labelled; not
 * public: the server's CIVGRAPH_ELECTIONS_POLLS switch). The average and the seats are worked out
 * by packages/core/src/poll-average.mjs and seat-projection.mjs; this file turns the API's polls
 * and the extracts' rows into their inputs, and holds the page's fixed text (keys of
 * data/i18n/strings/elections.txt, R10). Pure: unit test elections-app-polls.test.mjs.
 */
import { NO_PARTY_KEY } from '../../../pkg/core/src/stv-model.mjs';
import { OTHERS, POLL_AVERAGE_DEFAULTS } from '../../../pkg/core/src/poll-average.mjs';
import { SIMULATION_DEFAULTS } from '../../../pkg/core/src/seat-projection.mjs';

/**
 * @typedef {{ url: string, host: string | null }} PollCitation
 * @typedef {{ id: string, jurisdiction: string, pollster: string, client: string | null, fieldworkStart: string | null,
 *   fieldworkEnd: string, published: string | null, sample: number | null, method: string | null,
 *   figures: Record<string, number> | null, figuresFrom: string | null, citations: PollCitation[], foundVia: string | null, note: string | null }} PollRecord
 * @typedef {{ id: string, name: string, url: string, covers: string, termsUrl: string | null, termsClass: string, termsQuote: string | null }} PollSource
 * @typedef {{ body: string, baseElection: string, since: string, seats: number, parties: string[] }} Jurisdiction
 * @typedef {{ ok: boolean, checked: string, jurisdictions: Record<string, Jurisdiction>,
 *   datasets: Record<string, { name: string, url: string, accessed: string }>, sources: PollSource[], polls: PollRecord[] }} PollsAnswer
 */

/** The page's fixed words. */
export const POLL_WORDS = Object.freeze({
  title: 'Polls and projections',
  lead: 'Published opinion polls of first-preference vote intention, an average of them, and the seats that average would give if the next election were counted like the last one.',
  notPublic: 'Preview: this page is not public.',
  jurisdiction: 'Election',
  'ie-dail': 'Dáil Éireann',
  'ni-assembly': 'Northern Ireland Assembly',
  average: 'Polling average',
  averageOn: 'Average on {date} (polls: {polls}; pollsters: {pollsters})',
  noAverage: 'No poll with figures falls within the average’s window.',
  party: 'Party',
  share: 'Share',
  interval: '90% interval',
  polls: 'Polls',
  pollsCaption: 'Every poll since the last election, newest first',
  pollster: 'Pollster',
  client: 'For',
  fieldwork: 'Fieldwork',
  sample: 'Sample',
  figuresFrom: 'Figures read from',
  sources: 'Sources',
  citationOnly: 'citation only',
  others: 'Others',
  trend: 'The average over time',
  trendCaption: 'Lines: the average on the day each poll ended. Dots: the polls.',
  projection: 'Projected seats (estimate)',
  projectionLead: 'An estimate, not a forecast: each contest of the {election} is counted again by the transfer model, after its first preferences are moved to the polling average.',
  swing: 'Swing',
  uniform: 'uniform',
  proportional: 'proportional',
  median: 'Median',
  range: '90% range',
  mostSeats: 'Most seats',
  won: 'Won at the last election',
  central: 'At the average',
  running: 'Counting {done} of {runs} simulations…',
  majority: 'A majority is {n} seats.',
  backtest: 'How the transfer model did, counting each past election again',
  backtestLead: 'Each election is counted again from its first preferences, with transfer weights fitted on the body’s other elections only. A smaller number of seats to the wrong party is better.',
  election: 'Election',
  contests: 'Contests',
  seats: 'Seats',
  model: 'Seats to the wrong party: transfer model',
  quotas: 'Seats to the wrong party: quotas of first preferences',
  method: 'How the average and the projection are made',
  terms: 'Pollsters and their terms',
  termsLead: 'Figures are kept only where a pollster’s terms allow it. For the others only the poll’s dates, sample and links are kept.',
  termsClass: 'Terms',
  noModel: 'Seats are not projected: the transfer model is not available for this election here.',
  noExtracts: 'Seats are not projected: the election’s results are not available here.',
});

/** What each terms class means for a poll's figures (sources.json termsClass). */
export const TERMS_WORDS = Object.freeze({
  open: 'open: figures kept, with credit',
  silent: 'no reuse terms stated: figures kept as facts, with the citation',
  restricted: 'restricted: citation only',
  'citation-only': 'citation only',
});

/** Where a poll's figures were read (polls.json figuresFrom). */
export const FIGURES_FROM_WORDS = Object.freeze({
  'pollster-report': 'the pollster’s report',
  'ipi-dataset': 'the Irish Polling Indicator dataset',
  'publisher-article': 'the publisher’s article',
  'secondary-report': 'a news report of the poll',
});

/**
 * The method, step by step, with the values used (the page prints these).
 * @param {{ halfLifeDays: number, windowDays: number, defaultSample: number, sampleCap: number, pollError: number }} avg
 * @param {{ runs: number, localSd: number }} sim
 */
export function methodSentences(avg = POLL_AVERAGE_DEFAULTS, sim = { runs: SIMULATION_DEFAULTS.runs, localSd: SIMULATION_DEFAULTS.localSd }) {
  return [
    `The average counts the polls with figures whose fieldwork ended in the ${avg.windowDays} days before its date.`,
    `A poll’s weight halves every ${avg.halfLifeDays} days after its fieldwork ended, and grows with the square root of its sample (a sample not stated counts as ${avg.defaultSample}; samples above ${avg.sampleCap} count as ${avg.sampleCap}).`,
    'Each pollster’s polls are averaged first, then the pollsters, each weighted by its latest poll, so that a pollster that polls often does not outvote one that polls rarely.',
    'A party a poll does not name is averaged over the polls that do. Others is 100 less the parties.',
    `The 90% interval joins the sampling error of each pollster’s latest poll, the spread between pollsters, and an allowance for the error of polls as a whole (${avg.pollError} points at a 10% share, more for a larger share).`,
    'The projection moves every candidate’s first preferences at the last election to the average: by the same points everywhere (uniform swing) or by the same ratio (proportional swing). Parties the polls do not name move together as others.',
    'Each contest is then counted again by the transfer model, and the change is applied to the seats actually won.',
    `The range comes from ${sim.runs} simulations: each draws the national shares from their intervals and adds a local variation in every contest (a party’s share multiplied by a factor with a spread of about ${Math.round(sim.localSd * 100)}%).`,
    'The polls page’s figures are estimates from published polls, not forecasts.',
  ];
}

/** Every fixed sentence of this module, for the key test. */
export const POLL_STRINGS = Object.freeze([
  ...Object.values(POLL_WORDS), ...Object.values(TERMS_WORDS), ...Object.values(FIGURES_FROM_WORDS), ...methodSentences(),
]);

/** Fill {name} holes. @param {string} pattern @param {Record<string, string | number>} values */
export const fillWords = (pattern, values) => pattern.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(values, k) ? String(values[k]) : m));

/**
 * The polls as the average reads them (core Poll).
 * @param {ReadonlyArray<PollRecord>} polls
 * @returns {Array<import('../../../pkg/core/src/poll-average.mjs').Poll>}
 */
export const averageInput = (polls) => polls.map((p) => ({ id: p.id, pollster: p.pollster, fieldworkEnd: p.fieldworkEnd, sample: p.sample, figures: p.figures }));

/** The day of the newest poll with figures (the average's date), or null. @param {ReadonlyArray<PollRecord>} polls */
export const latestDay = (polls) => polls.filter((p) => p.figures).map((p) => p.fieldworkEnd).sort().at(-1) ?? null;

/**
 * The contests of the base election from the extracts' candidacy rows: each candidate's party is
 * its id (the transfer weights' key), the seats each party won from the rows' seats.
 * @param {ReadonlyArray<{ area: string, party_id: string | null, votes: number | null, seats: number | null }>} rows
 * @returns {import('../../../pkg/core/src/seat-projection.mjs').ProjectionContest[]}
 */
export function projectionContests(rows) {
  /** @type {Map<string, { area: string, seats: number, candidates: Array<{ party: string, votes: number }>, won: Map<string, number> }>} */
  const by = new Map();
  for (const r of rows) {
    /** @type {{ area: string, seats: number, candidates: Array<{ party: string, votes: number }>, won: Map<string, number> }} */
    const c = by.get(r.area) || { area: r.area, seats: 0, candidates: [], won: new Map() };
    const party = r.party_id || NO_PARTY_KEY;
    c.candidates.push({ party, votes: Math.max(0, Number(r.votes) || 0) });
    const won = Number(r.seats) || 0;
    if (won > 0) { c.won.set(party, (c.won.get(party) || 0) + won); c.seats += won; }
    by.set(r.area, c);
  }
  return [...by.values()].filter((c) => c.seats > 0 && c.candidates.some((k) => k.votes > 0));
}

/**
 * Each party's seats won at the base election (the projection's starting point).
 * @param {ReadonlyArray<{ won?: Map<string, number> | null }>} contests
 */
export function seatsWon(contests) {
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const c of contests) for (const [p, n] of c.won || []) out.set(p, (out.get(p) || 0) + n);
  return out;
}

/**
 * Fold the parties the polls do not name into OTHERS (a seat table by poll group).
 * @param {ReadonlyMap<string, number> | Record<string, number>} seats @param {ReadonlyArray<string>} parties
 */
export function byGroup(seats, parties) {
  const named = new Set(parties.filter((p) => p !== OTHERS));
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const [p, n] of seats instanceof Map ? seats : Object.entries(seats)) {
    const g = named.has(p) ? p : OTHERS;
    out.set(g, (out.get(g) || 0) + n);
  }
  return out;
}

/**
 * The trend chart's series: one line per party (the average on each day) and its polls' dots.
 * @param {ReadonlyArray<import('../../../pkg/core/src/poll-average.mjs').Average>} series
 * @param {ReadonlyArray<PollRecord>} polls
 * @param {ReadonlyArray<string>} parties
 * @returns {Array<{ key: string, line: Array<[string, number]>, dots: Array<[string, number]> }>}
 */
export function trendSeries(series, polls, parties) {
  return parties.map((key) => ({
    key,
    line: series.flatMap((a) => (a.parties[key] ? [/** @type {[string, number]} */ ([a.asOf, /** @type {{ share: number }} */ (a.parties[key]).share])] : [])),
    dots: polls.flatMap((p) => (key !== OTHERS && typeof p.figures?.[key] === 'number' ? [/** @type {[string, number]} */ ([p.fieldworkEnd, /** @type {number} */ (p.figures[key])])] : [])),
  }));
}
