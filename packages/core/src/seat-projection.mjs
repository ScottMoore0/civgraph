/**
 * Seats from a national vote share (owner decision O-C, 29 Nov 2026: projections clearly
 * labelled), by the tested STV model (stv-model.mjs): each contest of a base election is counted
 * again, candidate by candidate, after its first preferences are moved to the target shares.
 *
 *   movedContest     one contest's candidates' votes moved from the base national shares to the
 *                    target ones, by uniform swing (each party's change in points, the same in
 *                    every contest) or proportional swing (each party's vote multiplied by its
 *                    national ratio); parties not named by the polls move together as OTHERS;
 *   anchoredSeats    a contest's actual seats moved by the model's change (from the swingometer,
 *                    site/apps/elections/lib/project.js, which re-exports it): with no change the
 *                    answer is the seats actually won, not the model's estimate of them;
 *   projectSeats     every contest at one set of target shares;
 *   simulateSeats    the same many times, each run drawing the national shares from the average's
 *                    margins and adding a local variation in each contest, giving each party's
 *                    median seats, a 90% interval and the share of runs in which it wins the most.
 *
 * Every random draw comes from a seeded generator, so the same inputs give the same answer.
 * Pure: unit test seat-projection.test.mjs.
 */
import { seatsByParty, simulateStv } from './stv-model.mjs';
import { OTHERS, Z90 } from './poll-average.mjs';

/** The simulation's options and their defaults (the page prints them). */
export const SIMULATION_DEFAULTS = Object.freeze({
  runs: 400,
  seed: 20261129,
  /** The standard deviation of the local variation: a party's share in a contest is multiplied by e^N(0, localSd). */
  localSd: 0.15,
});

/**
 * One contest of the base election: its seats, its candidates (party: the model's party key) and,
 * when known, the seats each party won.
 * @typedef {{ area: string, seats: number, candidates: Array<{ party: string, votes: number }>, won?: Map<string, number> | null }} ProjectionContest
 * @typedef {'uniform' | 'proportional'} SwingMode
 * @typedef {(donor: string) => (key: string) => number} WeightsOf  stv-model weightLookup(...)
 */

/**
 * The group a party's votes move with: itself when the polls name it, else OTHERS.
 * @param {ReadonlySet<string>} named @param {string} party
 */
export const groupOf = (named, party) => (named.has(party) ? party : OTHERS);

/**
 * Each group's share (%) of all the contests' votes.
 * @param {ReadonlyArray<ProjectionContest>} contests @param {ReadonlySet<string>} named
 * @returns {Map<string, number>}
 */
export function groupShares(contests, named) {
  /** @type {Map<string, number>} */
  const votes = new Map();
  let all = 0;
  for (const c of contests) {
    for (const k of c.candidates) {
      const g = groupOf(named, k.party);
      votes.set(g, (votes.get(g) || 0) + Math.max(0, k.votes));
      all += Math.max(0, k.votes);
    }
  }
  return new Map([...votes].map(([g, v]) => [g, all ? (100 * v) / all : 0]));
}

/**
 * One contest's candidates with their votes moved from the base group shares to the target ones.
 * Uniform: a party's share in the contest changes by its group's change in points, shared within
 * the group in proportion to the contest's shares; proportional: by its group's national ratio.
 * Shares are floored at zero and scaled back to the contest's valid poll; each candidate keeps
 * their part of their party's vote. `noise`, if given, multiplies each party's moved share.
 * @param {ProjectionContest} contest
 * @param {ReadonlySet<string>} named
 * @param {ReadonlyMap<string, number>} base    group -> national share (%), groupShares()
 * @param {ReadonlyMap<string, number>} target  group -> target share (%)
 * @param {SwingMode} mode
 * @param {(party: string) => number} [noise]
 * @returns {Array<{ party: string, votes: number }>}
 */
export function movedContest(contest, named, base, target, mode, noise) {
  const total = contest.candidates.reduce((s, k) => s + Math.max(0, k.votes), 0);
  if (!(total > 0)) return contest.candidates.map((k) => ({ party: k.party, votes: 0 }));
  /** @type {Map<string, number>} */
  const party = new Map();
  /** @type {Map<string, number>} */
  const group = new Map();
  for (const k of contest.candidates) {
    const s = (100 * Math.max(0, k.votes)) / total;
    party.set(k.party, (party.get(k.party) || 0) + s);
    const g = groupOf(named, k.party);
    group.set(g, (group.get(g) || 0) + s);
  }
  /** @type {Map<string, number>} */
  const moved = new Map();
  for (const [p, s] of party) {
    const g = groupOf(named, p);
    const b = base.get(g) || 0;
    const t = target.has(g) ? /** @type {number} */ (target.get(g)) : b;
    let v;
    if (mode === 'proportional') v = b > 0 ? s * (t / b) : s;
    else v = s + (t - b) * ((group.get(g) || 0) > 0 ? s / /** @type {number} */ (group.get(g)) : 0);
    v = Math.max(0, v) * (noise ? noise(p) : 1);
    moved.set(p, v);
  }
  const sum = [...moved.values()].reduce((s, v) => s + v, 0) || 1;
  return contest.candidates.map((k) => {
    const was = party.get(k.party) || 0;
    const now = (100 * (moved.get(k.party) || 0)) / sum;
    return { party: k.party, votes: was > 0 ? (Math.max(0, k.votes) * now) / was : 0 };
  });
}

/**
 * The seats of one contest moved from its actual result by a change in the model's estimate: a
 * party loses as many of its real seats as the model takes from it, and those seats go to the
 * parties the model gives seats to, the largest gain first (then the larger moved share). With no
 * change the answer is the actual result.
 * @param {Map<string, number>} won    seats actually won, by party
 * @param {Map<string, number>} before the model's seats at the base shares
 * @param {Map<string, number>} after  the model's seats at the moved shares
 * @param {Map<string, number>} shares the moved shares (%), to order equal gains
 * @returns {Map<string, number>}
 */
export function anchoredSeats(won, before, after, shares) {
  const out = new Map(won);
  /** @type {string[]} */
  const losers = [];
  let freed = 0;
  for (const [p, n] of before) {
    const take = Math.min(Math.max(0, n - (after.get(p) || 0)), out.get(p) || 0);
    if (!take) continue;
    out.set(p, (out.get(p) || 0) - take);
    freed += take;
    losers.push(p);
  }
  const gains = [...after].map(([p, n]) => /** @type {[string, number]} */ ([p, n - (before.get(p) || 0)])).filter(([, g]) => g > 0)
    .sort((a, b) => b[1] - a[1] || (shares.get(b[0]) || 0) - (shares.get(a[0]) || 0) || a[0].localeCompare(b[0]));
  for (const [p, g] of gains) {
    const give = Math.min(g, freed);
    if (!give) break;
    out.set(p, (out.get(p) || 0) + give);
    freed -= give;
  }
  // Seats taken that no gain claimed (the model gave a party a seat it did not hold) go back.
  for (let i = 0; freed > 0 && losers.length; i = (i + 1) % losers.length, freed -= 1) out.set(/** @type {string} */ (losers[i]), (out.get(/** @type {string} */ (losers[i])) || 0) + 1);
  for (const [p, n] of out) if (n <= 0) out.delete(p);
  return out;
}

/** A party's share (%) of a list of candidates' votes. @param {ReadonlyArray<{ party: string, votes: number }>} cands */
const sharesOf = (cands) => {
  const all = cands.reduce((s, k) => s + k.votes, 0) || 1;
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const k of cands) out.set(k.party, (out.get(k.party) || 0) + (100 * k.votes) / all);
  return out;
};

/**
 * The model's seats of each contest at the base shares (anchoring needs them once).
 * @param {ReadonlyArray<ProjectionContest>} contests @param {WeightsOf} weightsOf
 */
export const baseModelSeats = (contests, weightsOf) => contests.map((c) => seatsByParty(c.candidates, simulateStv(c.candidates, c.seats, weightsOf)));

/**
 * Every contest at one set of target shares. With `anchor`, a contest whose seats won are known
 * starts from them (anchoredSeats); `before` is baseModelSeats(), computed once by the caller.
 * @param {ReadonlyArray<ProjectionContest>} contests
 * @param {ReadonlyMap<string, number>} target  group -> share (%)
 * @param {{ named: ReadonlySet<string>, base: ReadonlyMap<string, number>, mode: SwingMode, weightsOf: WeightsOf, anchor?: boolean,
 *   before?: ReadonlyArray<Map<string, number>>, noise?: (contest: number, party: string) => number }} opt
 * @returns {{ seats: Map<string, number>, contests: Array<{ area: string, seats: Map<string, number> }> }}
 */
export function projectSeats(contests, target, opt) {
  /** @type {Map<string, number>} */
  const total = new Map();
  const per = contests.map((c, i) => {
    const noise = opt.noise;
    const moved = movedContest(c, opt.named, opt.base, target, opt.mode, noise ? (p) => noise(i, p) : undefined);
    const model = seatsByParty(moved, simulateStv(moved, c.seats, opt.weightsOf));
    const before = opt.before?.[i];
    const seats = opt.anchor && c.won && c.won.size && before ? anchoredSeats(c.won, before, model, sharesOf(moved)) : model;
    for (const [p, n] of seats) total.set(p, (total.get(p) || 0) + n);
    return { area: c.area, seats };
  });
  return { seats: total, contests: per };
}

/** A seeded generator of numbers in [0, 1) (mulberry32). @param {number} seed */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A standard normal draw (Box-Muller) from a [0, 1) generator. @param {() => number} rand */
export function normalDraw(rand) {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/** The q-th quantile (0..1) of sorted numbers. @param {number[]} sorted @param {number} q */
export function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return (sorted[lo] ?? 0) + ((sorted[hi] ?? 0) - (sorted[lo] ?? 0)) * (at - lo);
}

/**
 * @typedef {{ median: number, low: number, high: number, mean: number, most: number }} SeatRange
 *   median seats, the 90% interval (low, high: the 5th and 95th percentiles), the mean, and the
 *   share of runs (0..1) in which the party has the most seats (ties shared)
 */

/**
 * The set-up every run shares: the named groups, their base shares, the model's base seats (when
 * anchoring) and the projection at the central shares.
 * @param {ReadonlyArray<ProjectionContest>} contests
 * @param {Record<string, { share: number, margin: number }>} average
 * @param {{ mode: SwingMode, weightsOf: WeightsOf, anchor?: boolean }} opt
 */
export function simulationSetup(contests, average, opt) {
  const named = new Set(Object.keys(average).filter((k) => k !== OTHERS));
  const base = groupShares(contests, named);
  const before = opt.anchor ? baseModelSeats(contests, opt.weightsOf) : undefined;
  const common = { named, base, mode: opt.mode, weightsOf: opt.weightsOf, ...(opt.anchor ? { anchor: true } : {}), ...(before ? { before } : {}) };
  const central = projectSeats(contests, new Map(Object.entries(average).map(([g, a]) => [g, a.share])), common);
  return { common, central };
}

/**
 * The runs, one at a time (a page can draw between them): each run draws every group's national
 * share from N(share, margin / Z90) (the average's 90% margin as a standard error), floored at 0.1
 * and scaled to 100, multiplies each party's share in each contest by e^N(0, localSd), and yields
 * the seats by party.
 * @param {ReadonlyArray<ProjectionContest>} contests
 * @param {Record<string, { share: number, margin: number }>} average  group -> the poll average (OTHERS included)
 * @param {ReturnType<typeof simulationSetup>['common']} common
 * @param {{ runs: number, seed: number, localSd: number }} opt
 * @returns {Generator<Map<string, number>, void, void>}
 */
export function* seatRuns(contests, average, common, opt) {
  const rand = seededRandom(opt.seed);
  for (let r = 0; r < opt.runs; r += 1) {
    /** @type {Map<string, number>} */
    const t = new Map();
    for (const [g, a] of Object.entries(average)) t.set(g, Math.max(0.1, a.share + normalDraw(rand) * (a.margin / Z90)));
    const sum = [...t.values()].reduce((s, v) => s + v, 0) || 1;
    for (const [g, v] of t) t.set(g, (100 * v) / sum);
    /** @type {Map<string, number>} */
    const local = new Map();
    const noise = (/** @type {number} */ i, /** @type {string} */ p) => {
      const k = `${i}|${p}`;
      if (!local.has(k)) local.set(k, Math.exp(normalDraw(rand) * opt.localSd));
      return /** @type {number} */ (local.get(k));
    };
    yield projectSeats(contests, t, { ...common, noise }).seats;
  }
}

/**
 * Each party's seat range over the runs.
 * @param {ReadonlyArray<Map<string, number>>} runs
 * @returns {Record<string, SeatRange>}
 */
export function summariseRuns(runs) {
  const parties = new Set(runs.flatMap((r) => [...r.keys()]));
  /** @type {Map<string, number>} */
  const most = new Map();
  for (const seats of runs) {
    const top = Math.max(0, ...seats.values());
    const leaders = [...seats].filter(([, n]) => n === top && top > 0).map(([p]) => p);
    for (const p of leaders) most.set(p, (most.get(p) || 0) + 1 / leaders.length);
  }
  /** @type {Record<string, SeatRange>} */
  const out = {};
  for (const p of [...parties].sort()) {
    const list = runs.map((r) => r.get(p) || 0);
    const sorted = [...list].sort((a, b) => a - b);
    out[p] = {
      median: quantile(sorted, 0.5),
      low: quantile(sorted, 0.05),
      high: quantile(sorted, 0.95),
      mean: list.reduce((s, v) => s + v, 0) / (list.length || 1),
      most: (most.get(p) || 0) / (runs.length || 1),
    };
  }
  return out;
}

/**
 * Many runs of projectSeats at once (simulationSetup, seatRuns, summariseRuns).
 * @param {ReadonlyArray<ProjectionContest>} contests
 * @param {Record<string, { share: number, margin: number }>} average  group -> the poll average (OTHERS included)
 * @param {{ mode: SwingMode, weightsOf: WeightsOf, anchor?: boolean } & Partial<typeof SIMULATION_DEFAULTS>} options
 * @returns {{ runs: number, central: Map<string, number>, parties: Record<string, SeatRange>, seatsTotal: number }}
 */
export function simulateSeats(contests, average, options) {
  const opt = { ...SIMULATION_DEFAULTS, ...options };
  const { common, central } = simulationSetup(contests, average, opt);
  const runs = [...seatRuns(contests, average, common, opt)];
  return { runs: opt.runs, central: central.seats, parties: summariseRuns(runs), seatsTotal: contests.reduce((s, c) => s + c.seats, 0) };
}
