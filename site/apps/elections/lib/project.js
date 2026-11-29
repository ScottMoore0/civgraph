/**
 * Projections: uniform swing from a base election, and the seats it gives. Pure:
 * unit test elections-app-lib.test.mjs. This is the app's projections hook: the swingometer
 * feeds it share changes typed by the reader, and a later poll average could feed it target
 * shares the same way (`deltasFromTargets`). No polling data is used or bundled: LucidTalk
 * files must never reach the site.
 *
 * Seats are estimates: first past the post goes to the largest share. Under the single
 * transferable vote, where the transfer model is available for the election (stvModel: the
 * extracts' transfer table, and its body's back-test better than quotas of first preferences),
 * each contest is counted again candidate by candidate, transfers shared out by party
 * (packages/core/src/stv-model.mjs); without it, by Droop quotas of first preferences and the
 * largest remainders (allocate, core quotaSeats), which the views no longer show for STV.
 */
import { NO_PARTY_KEY, quotaSeats, seatsByParty, simulateStv, weightLookup } from '../../../pkg/core/src/stv-model.mjs';

/** The swingometer's words about its base (keys of data/i18n/strings/elections.txt, R10). */
export const SWING_WORDS = Object.freeze({
  won: 'Won',
  base: "The swing starts from the seats each party won at this election. A seat moves only where the swing changes the estimate of a contest's result.",
  baseStv: "The estimate counts each contest again, with each party's transfers shared out as that party's transfers went in the counts on record.",
  resultLink: 'The full result is on the election page.',
});

/**
 * @typedef {{ party: string, key: string, votes: number }} BaseCandidate
 *   a candidate of a contest: the party's name (the views' key) and its id (the transfer weights' key)
 * @typedef {{ area: string, seats: number, votes: Map<string, number>, won?: Map<string, number>, candidates?: BaseCandidate[] }} BaseContest
 *   won: the seats each party actually won (the extract rows' seats), when the rows carry them;
 *   candidates: one per candidacy, when the rows are of candidacies (the transfer model counts them)
 * @typedef {{ weightsOf: (donor: string) => (key: string) => number }} StvModel
 */

/**
 * Contests of the base election from the extract rows (area, party, votes, seats won). Rows of
 * candidacies (with `candidate`) also give each contest its candidates.
 * @param {Array<{ area: string, party: string, party_id?: string | null, candidate?: string | null, votes: number | null, seats?: number }>} rows
 * @param {Map<string, number>} [seatsOf] area -> seats (default: the seats won in the rows)
 * @returns {BaseContest[]}
 */
export function baseContests(rows, seatsOf) {
  /** @type {Map<string, BaseContest>} */
  const by = new Map();
  for (const r of rows) {
    /** @type {BaseContest} */
    const c = by.get(r.area) || { area: r.area, seats: 0, votes: new Map(), won: new Map() };
    c.votes.set(r.party, (c.votes.get(r.party) || 0) + (Number(r.votes) || 0));
    if (r.candidate !== undefined) {
      if (!c.candidates) c.candidates = [];
      c.candidates.push({ party: r.party, key: r.party_id || NO_PARTY_KEY, votes: Number(r.votes) || 0 });
    }
    const won = Number(r.seats) || 0;
    if (won > 0) /** @type {Map<string, number>} */ (c.won).set(r.party, (c.won?.get(r.party) || 0) + won);
    if (!seatsOf) c.seats += won;
    by.set(r.area, c);
  }
  const out = [...by.values()];
  if (seatsOf) for (const c of out) c.seats = seatsOf.get(c.area) || 1;
  // A contest with no votes is kept when the rows say who won it (returned unopposed, or only the
  // winners on record, whose votes are not recorded): its seats count in the actual result and
  // never move (projectFromResult).
  return out.filter((c) => [...c.votes.values()].some((v) => v > 0) || (!seatsOf && !!c.won?.size));
}

/** Each party's share of all votes in the contests (%). */
export function nationalShares(/** @type {BaseContest[]} */ contests) {
  /** @type {Map<string, number>} */
  const t = new Map();
  let all = 0;
  for (const c of contests) for (const [p, v] of c.votes) { t.set(p, (t.get(p) || 0) + v); all += v; }
  return new Map([...t].map(([p, v]) => [p, all ? (100 * v) / all : 0]));
}

/** Deltas (points) that move the base national shares to target shares. */
export function deltasFromTargets(/** @type {Map<string, number>} */ base, /** @type {Map<string, number>} */ targets) {
  return new Map([...targets].map(([p, t]) => [p, t - (base.get(p) || 0)]));
}

/** Seats of one contest from party shares (%): FPTP, or Droop quotas and largest remainders (core quotaSeats). */
export const allocate = quotaSeats;

/**
 * The transfer model of an election, from the extracts' transfer table: its weights, when its
 * body's back-test is better than quotas of first preferences (`shown`); else null.
 * @param {import('./tables.js').TransfersTable | null} table
 * @param {{ key: string, bodySlug: string }} el
 * @returns {StvModel | null}
 */
export function stvModel(table, el) {
  const weights = table?.elections?.[el.key];
  if (!weights || !table?.bodies?.[el.bodySlug]?.shown) return null;
  return { weightsOf: weightLookup([weights]) };
}

/**
 * Seats of one STV contest by the transfer model, its candidates' votes moved to the given party
 * shares (%) in proportion (each of a party's candidates keeps their part of the party's vote).
 * @param {BaseContest & { candidates: BaseCandidate[] }} contest
 * @param {Map<string, number>} shares  the contest's party shares after any swing
 * @param {StvModel} model
 * @returns {Map<string, number>}
 */
export function stvSeats(contest, shares, model) {
  const all = [...contest.votes.values()].reduce((s, v) => s + v, 0);
  const counted = contest.candidates.map((c) => {
    const was = all ? (100 * (contest.votes.get(c.party) || 0)) / all : 0;
    return { party: c.key, votes: was > 0 ? (c.votes * (shares.get(c.party) || 0)) / was : 0 };
  });
  return seatsByParty(contest.candidates, simulateStv(counted, contest.seats, model.weightsOf));
}

/**
 * Uniform swing: add each party's delta (points) to its share in every contest, floor at zero,
 * renormalise, and estimate the seats: by the transfer model where one is given and the contest
 * has its candidates, else by allocate.
 * @param {BaseContest[]} contests
 * @param {Map<string, number>} deltas
 * @param {StvModel | null} [model]
 * @returns {{ seats: Map<string, number>, contests: Array<{ area: string, shares: Map<string, number>, seats: Map<string, number> }> }}
 */
export function project(contests, deltas, model = null) {
  /** @type {Map<string, number>} */
  const total = new Map();
  const per = contests.map((c) => {
    const all = [...c.votes.values()].reduce((s, v) => s + v, 0);
    const raw = new Map([...c.votes].map(([p, v]) => [p, Math.max(0, (all ? (100 * v) / all : 0) + (deltas.get(p) || 0))]));
    const sum = [...raw.values()].reduce((s, v) => s + v, 0) || 1;
    const shares = new Map([...raw].map(([p, v]) => [p, (100 * v) / sum]));
    const seats = model && c.candidates?.length ? stvSeats(/** @type {BaseContest & { candidates: BaseCandidate[] }} */ (c), shares, model) : allocate(shares, c.seats);
    for (const [p, n] of seats) total.set(p, (total.get(p) || 0) + n);
    return { area: c.area, shares, seats };
  });
  return { seats: total, contests: per };
}

/**
 * The seats of one contest moved from its actual result by a swing (the swingometer, 14 Nov 2026).
 * The model (`allocate`) is run on the base shares and on the moved ones, and only its change is
 * applied to the seats actually won: a party loses as many of its real seats as the model takes
 * from it, and those seats go to the parties the model gives seats to, the largest gain first
 * (then the larger moved share). With no change the answer is the actual result, so the
 * swingometer starts from the seats won, not from the model's estimate of them (under STV a
 * quota count of first preferences gave Sinn Féin 30 seats in 2022 against the 27 it won).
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

/**
 * Uniform swing from the actual result: each contest's seats are its real seats moved by the
 * model's change (anchoredSeats). A contest without its seats won falls back to the model.
 * @param {BaseContest[]} contests
 * @param {Map<string, number>} deltas
 * @param {StvModel | null} [model]  the transfer model (stvModel), for an STV election
 * @returns {{ seats: Map<string, number>, contests: Array<{ area: string, shares: Map<string, number>, seats: Map<string, number> }> }}
 */
export function projectFromResult(contests, deltas, model = null) {
  const base = project(contests, new Map(), model).contests;
  const moved = project(contests, deltas, model).contests;
  /** @type {Map<string, number>} */
  const total = new Map();
  const per = contests.map((c, i) => {
    const seats = c.won && c.won.size ? anchoredSeats(c.won, /** @type {(typeof base)[number]} */ (base[i]).seats, /** @type {(typeof moved)[number]} */ (moved[i]).seats, /** @type {(typeof moved)[number]} */ (moved[i]).shares) : /** @type {(typeof moved)[number]} */ (moved[i]).seats;
    for (const [p, n] of seats) total.set(p, (total.get(p) || 0) + n);
    return { area: c.area, shares: /** @type {(typeof moved)[number]} */ (moved[i]).shares, seats };
  });
  return { seats: total, contests: per };
}

/**
 * The candidates of a notional contest (notional results under STV): each party's notional votes
 * in a new area are shared among candidates as its candidates shared its votes in the old area
 * that gave it the most of them there (same number of candidates, same proportions).
 * @param {Array<{ area: string, party: string, party_id?: string | null, votes: number | null }>} rows  the base election's candidacies
 * @param {Array<[string, string, number]>} weights  [old area, new area, share of old in new]
 * @param {(name: string) => string} fold  how old area names are matched (the notional view's fold)
 * @returns {Map<string, BaseCandidate[]>}  new area -> its candidates
 */
export function notionalCandidates(rows, weights, fold) {
  /** @type {Map<string, Map<string, { key: string, votes: number[] }>>} old area -> party -> its candidates' votes */
  const old = new Map();
  for (const r of rows) {
    const o = fold(r.area);
    if (!old.has(o)) old.set(o, new Map());
    const parties = /** @type {Map<string, { key: string, votes: number[] }>} */ (old.get(o));
    if (!parties.has(r.party)) parties.set(r.party, { key: r.party_id || NO_PARTY_KEY, votes: [] });
    /** @type {{ key: string, votes: number[] }} */ (parties.get(r.party)).votes.push(Number(r.votes) || 0);
  }
  /** @type {Map<string, Map<string, { total: number, best: number, from: { key: string, votes: number[] } | null }>>} */
  const acc = new Map();
  for (const [o, n, w] of weights) {
    const parties = old.get(fold(o));
    if (!parties) continue;
    if (!acc.has(n)) acc.set(n, new Map());
    const into = /** @type {Map<string, { total: number, best: number, from: { key: string, votes: number[] } | null }>} */ (acc.get(n));
    for (const [p, c] of parties) {
      const part = w * c.votes.reduce((s, v) => s + v, 0);
      const a = into.get(p) || { total: 0, best: -1, from: null };
      a.total += part;
      if (part > a.best) { a.best = part; a.from = c; }
      into.set(p, a);
    }
  }
  /** @type {Map<string, BaseCandidate[]>} */
  const out = new Map();
  for (const [n, parties] of acc) {
    /** @type {BaseCandidate[]} */
    const list = [];
    for (const [p, a] of parties) {
      if (!a.from || !(a.total > 0)) continue;
      const sum = a.from.votes.reduce((s, v) => s + v, 0);
      for (const v of a.from.votes) list.push({ party: p, key: a.from.key, votes: sum > 0 ? (a.total * v) / sum : a.total / a.from.votes.length });
    }
    out.set(n, list);
  }
  return out;
}
