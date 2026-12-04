/**
 * A polling average with its method in the open (owner decision O-C, 29 Nov 2026: published polls
 * with a citation, our own average with the method published, projections clearly labelled).
 *
 * The method, in the order it is applied (the Elections app's polls page prints the same steps,
 * POLL_METHOD below, with the values of the options used):
 *
 *   1. The polls counted are those with figures whose fieldwork ended on or before the day of the
 *      average and no more than `windowDays` before it.
 *   2. Each poll's weight is its age weight times its size weight: the age weight halves every
 *      `halfLifeDays` days since the end of fieldwork; the size weight is the square root of its
 *      sample over 1,000 (a sample not stated counts as `defaultSample`; samples are capped at
 *      `sampleCap`).
 *   3. Each pollster's polls are averaged with those weights (a pollster's own average), so that a
 *      pollster that polls often does not outvote one that polls rarely.
 *   4. The pollsters' averages are averaged, each weighted by the weight of its latest poll.
 *   5. A party a poll does not name is left out of that poll's figures for the party (its voters
 *      are in the poll's "others"); OTHERS, everyone not named, is 100 minus the parties' average.
 *   6. The margin of each figure (a 90% interval) joins, in quadrature, the sampling error (the
 *      interviews of each pollster's heaviest poll, added up), the spread between the pollsters'
 *      averages, and an allowance for the error of the polls as a whole: `pollError` points at a
 *      10% share, scaled by the square root of the share over 10.
 *
 * Pure: unit test poll-average.test.mjs.
 */

/** The key of everyone a poll does not name (independents and the parties not listed). */
export const OTHERS = '@others';

/** The z value of a two-sided 90% interval. */
export const Z90 = 1.6449;

/** The average's options and their defaults (the page prints them). */
export const POLL_AVERAGE_DEFAULTS = Object.freeze({
  halfLifeDays: 30,
  windowDays: 120,
  defaultSample: 1000,
  sampleCap: 3000,
  /** The allowance (points, at a 10% share) for the error of the polls as a whole. */
  pollError: 1.5,
});

/**
 * One published poll, as the private polls.json (CIVGRAPH_POLLS_DIR) holds it. `figures` is null for a poll
 * whose figures are not kept (its terms: a citation only).
 * @typedef {{ id: string, pollster: string, fieldworkEnd: string, sample?: number | null, figures: Record<string, number> | null }} Poll
 * @typedef {{ halfLifeDays: number, windowDays: number, defaultSample: number, sampleCap: number, pollError: number }} AverageOptions
 * @typedef {{ share: number, low: number, high: number, margin: number, polls: number }} PartyAverage
 *   share and the 90% interval (low, high) in %, margin the half-width, polls the polls naming it
 * @typedef {{ asOf: string, polls: number, pollsters: number, parties: Record<string, PartyAverage>, weights: Array<{ id: string, weight: number }> }} Average
 */

const DAY = 86400000;

/** Days from `from` to `to` (ISO dates), whole. @param {string} from @param {string} to */
export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

/**
 * A poll's weight on a day: its age weight times its size weight (step 2), or 0 outside the window.
 * @param {Poll} poll @param {string} asOf @param {AverageOptions} opt
 */
export function pollWeight(poll, asOf, opt) {
  const age = daysBetween(poll.fieldworkEnd, asOf);
  if (!(age >= 0) || age > opt.windowDays) return 0;
  const n = Math.min(opt.sampleCap, Number(poll.sample) > 0 ? Number(poll.sample) : opt.defaultSample);
  return 0.5 ** (age / opt.halfLifeDays) * Math.sqrt(n / 1000);
}

/**
 * The average on one day (steps 1 to 6).
 * @param {ReadonlyArray<Poll>} polls
 * @param {ReadonlyArray<string>} parties  the parties to average, in the order to report (OTHERS last, if wanted)
 * @param {{ asOf: string } & Partial<AverageOptions>} options
 * @returns {Average | null}  null when no poll with figures is in the window
 */
export function pollAverage(polls, parties, options) {
  const opt = { ...POLL_AVERAGE_DEFAULTS, ...options };
  const counted = polls.flatMap((p) => {
    const w = p.figures ? pollWeight(p, opt.asOf, opt) : 0;
    return w > 0 ? [{ poll: p, w }] : [];
  });
  if (!counted.length) return null;
  /** @type {Map<string, Array<{ poll: Poll, w: number }>>} */
  const byPollster = new Map();
  for (const c of counted) {
    const list = byPollster.get(c.poll.pollster) || [];
    list.push(c);
    byPollster.set(c.poll.pollster, list);
  }
  const named = parties.filter((p) => p !== OTHERS);
  /** @type {Record<string, PartyAverage>} */
  const out = {};
  let namedSum = 0;
  /** @type {Array<{ house: number, values: Map<string, number>, n: number }>} */
  const houses = [];
  for (const list of byPollster.values()) {
    const latest = Math.max(...list.map((c) => c.w));
    /** @type {Map<string, number>} */
    const values = new Map();
    for (const party of named) {
      const have = list.filter((c) => typeof c.poll.figures?.[party] === 'number');
      const sw = have.reduce((s, c) => s + c.w, 0);
      if (sw > 0) values.set(party, have.reduce((s, c) => s + c.w * /** @type {number} */ (c.poll.figures?.[party]), 0) / sw);
    }
    // The pollster's interviews: the sample of its heaviest poll (its older polls add no independent sample).
    const top = list.reduce((a, c) => (c.w > a.w ? c : a));
    const n = Math.min(opt.sampleCap, Number(top.poll.sample) > 0 ? Number(top.poll.sample) : opt.defaultSample);
    houses.push({ house: latest, values, n });
  }
  for (const party of named) {
    const have = houses.filter((h) => h.values.has(party));
    const hw = have.reduce((s, h) => s + h.house, 0);
    if (!(hw > 0)) continue;
    const share = have.reduce((s, h) => s + h.house * /** @type {number} */ (h.values.get(party)), 0) / hw;
    out[party] = { share, low: 0, high: 0, margin: 0, polls: counted.filter((c) => typeof c.poll.figures?.[party] === 'number').length };
    namedSum += share;
  }
  if (parties.includes(OTHERS)) out[OTHERS] = { share: Math.max(0, 100 - namedSum), low: 0, high: 0, margin: 0, polls: counted.length };
  const interviews = houses.reduce((s, h) => s + h.n, 0);
  for (const [party, a] of Object.entries(out)) {
    const p = a.share / 100;
    const sampling = Math.sqrt(Math.max(p * (1 - p), 0.0001) / Math.max(interviews, 1)) * 100;
    const values = party === OTHERS
      ? houses.map((h) => 100 - named.reduce((s, q) => s + (h.values.get(q) ?? out[q]?.share ?? 0), 0))
      : houses.flatMap((h) => (h.values.has(party) ? [/** @type {number} */ (h.values.get(party))] : []));
    const spread = values.length > 1 ? Math.sqrt(values.reduce((s, v) => s + (v - a.share) ** 2, 0) / (values.length - 1)) : 0;
    const allowance = opt.pollError * Math.sqrt(a.share / 10);
    a.margin = Z90 * Math.sqrt(sampling ** 2 + spread ** 2 + allowance ** 2);
    a.low = Math.max(0, a.share - a.margin);
    a.high = Math.min(100, a.share + a.margin);
  }
  return {
    asOf: opt.asOf,
    polls: counted.length,
    pollsters: byPollster.size,
    parties: out,
    weights: counted.map((c) => ({ id: c.poll.id, weight: c.w })).sort((a, b) => b.weight - a.weight),
  };
}

/**
 * The average on the day of each poll's end of fieldwork (the trend line), oldest first.
 * @param {ReadonlyArray<Poll>} polls
 * @param {ReadonlyArray<string>} parties
 * @param {Partial<AverageOptions>} [options]
 * @returns {Average[]}
 */
export function averageSeries(polls, parties, options = {}) {
  const days = [...new Set(polls.filter((p) => p.figures).map((p) => p.fieldworkEnd))].sort();
  return days.flatMap((asOf) => {
    const a = pollAverage(polls, parties, { ...options, asOf });
    return a ? [a] : [];
  });
}
