/**
 * Seats under the single transferable vote, estimated with transfers (Elections fix plan step
 * 1.1, owner-approved 28-29 Nov 2026). The method is the owner's transfer model's, re-implemented
 * here: a count is run candidate by candidate (Droop quota, surpluses, exclusions, the last
 * vacancies), and each transfer is shared out by party, from how each party's votes transferred
 * in the counts on record. No figure or file of that model is used: only the method.
 *
 *   transferEvents   one contest's count sheet as transfer events: a count that passes on one
 *                    party's votes (a surplus, or an exclusion), the parties it could reach, and
 *                    the share each received (the rest not transferable);
 *   fitTransfers     each donor party's transfer weights from such events: a choice model (each
 *                    party still in the count, and "not transferable", has a weight; a transfer
 *                    is shared in proportion to the weights of the parties it can reach), fitted
 *                    by minorise-maximise iterations, drawn towards a prior where events are few;
 *   simulateStv      a count of one contest from first preferences, with those weights;
 *   quotaSeats       the old estimate, for comparison: quotas of first preferences and the largest
 *                    remainders (no transfers);
 *   backtestContest  both estimates of a contest beside the seats actually won.
 *
 * A party's own candidates are one recipient, SAME, whatever the party: so "a party's votes stay
 * with its other candidates" is learnt once for each donor. Pure: unit test stv-model.test.mjs.
 */

/** The recipient key of a donor's own party. */
export const SAME = '@same';
/** The recipient key of the votes not transferred (no further preference, or rounding). */
export const NOT_TRANSFERRED = '@nt';
/** The party key of a candidacy with no party. */
export const NO_PARTY_KEY = '@none';
/** The donor key of the weights pooled over every donor party (the fallback). */
export const ANY_DONOR = '*';

/**
 * Weights of one donor: recipient key -> weight (the weights of a donor sum to 1).
 * @typedef {Record<string, number>} DonorWeights
 * @typedef {Record<string, DonorWeights>} TransferWeights  donor party key (or ANY_DONOR) -> weights
 * @typedef {{ donor: string, available: string[], shares: Record<string, number> }} TransferEvent
 *   one count's transfer: the donor's party, the recipient keys it could reach (SAME for its own
 *   party's candidates), and the share of the votes passed on that each received (NOT_TRANSFERRED
 *   for the rest); the shares sum to 1
 */

/** The Droop quota: the valid votes over seats + 1, plus one, fractions dropped. @param {number} valid @param {number} seats */
export const droopQuota = (valid, seats) => Math.floor(valid / (seats + 1)) + 1;

const finite = (/** @type {unknown} */ v) => (v === null || v === undefined || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : null));

/**
 * One contest's count sheet as transfer events. A count is used when exactly one candidate's
 * votes go out (a surplus or an exclusion), or several of one party's in one operation; a count
 * that passes on two parties' votes at once cannot say whose went where, and is left out, as is a
 * count whose received votes exceed what went out (a source slip). The votes that go out are the
 * donor's negative transfer where the sheet gives one; where it does not (sheets that leave a
 * candidate's column blank once they are elected or excluded), a candidate whose column stops is
 * the donor of the next count: their surplus over the quota if they had reached it, else all
 * their votes. A candidate's votes received are their transfer, else the change in their total.
 * @param {ReadonlyArray<{ party: string, counts?: ReadonlyArray<{ count?: unknown, total?: unknown, transfers?: unknown }> | null }>} candidates
 * @param {{ quota?: number | null }} [opts]
 * @returns {TransferEvent[]}
 */
export function transferEvents(candidates, { quota = null } = {}) {
  /** @type {Map<number, Array<{ total: number | null, transfers: number | null }>>} */
  const byCount = new Map();
  candidates.forEach((c, i) => {
    for (const k of c.counts || []) {
      const n = finite(k?.count);
      if (n === null) continue;
      if (!byCount.has(n)) byCount.set(n, candidates.map(() => ({ total: null, transfers: null })));
      /** @type {Array<{ total: number | null, transfers: number | null }>} */ (byCount.get(n))[i] = { total: finite(k?.total), transfers: finite(k?.transfers) };
    }
  });
  const numbers = [...byCount.keys()].sort((a, b) => a - b);
  /** @type {TransferEvent[]} */
  const out = [];
  for (let j = 1; j < numbers.length; j += 1) {
    const now = /** @type {Array<{ total: number | null, transfers: number | null }>} */ (byCount.get(/** @type {number} */ (numbers[j])));
    const before = /** @type {Array<{ total: number | null, transfers: number | null }>} */ (byCount.get(/** @type {number} */ (numbers[j - 1])));
    /** The votes each donor passed on at this count (null: it passed none). */
    const gave = candidates.map((_, i) => {
      const t = now[i]?.transfers ?? null;
      if (t !== null && t < 0) return -t;
      const prev = before[i]?.total ?? null;
      if (prev === null || !(prev > 0) || (now[i]?.total ?? null) !== null) return null;
      if (quota !== null && prev >= quota) return prev - quota > 0 ? prev - quota : null;
      return prev;
    });
    const donors = candidates.map((_, i) => i).filter((i) => gave[i] !== null);
    if (!donors.length) continue;
    const parties = new Set(donors.map((i) => candidates[i]?.party));
    if (parties.size !== 1) continue;
    const donor = /** @type {string} */ ([...parties][0]);
    const outVotes = donors.reduce((s, i) => s + (gave[i] ?? 0), 0);
    if (!(outVotes > 0)) continue;
    /** @type {Record<string, number>} */
    const got = {};
    const available = new Set();
    let received = 0;
    candidates.forEach((c, i) => {
      if (donors.includes(i)) return;
      const prev = before[i]?.total ?? null;
      const cur = now[i]?.total ?? null;
      const t = now[i]?.transfers ?? (prev !== null && cur !== null ? cur - prev : 0);
      const open = cur !== null && (t > 0 || (prev !== null && prev > 0 && (quota === null || prev < quota)));
      if (!open) return;
      const key = c.party === donor ? SAME : c.party;
      available.add(key);
      if (t > 0) { got[key] = (got[key] || 0) + t; received += t; }
    });
    if (!available.size || received > outVotes * 1.02) continue;
    /** @type {Record<string, number>} */
    const shares = {};
    for (const [k, v] of Object.entries(got)) shares[k] = v / outVotes;
    shares[NOT_TRANSFERRED] = Math.max(0, 1 - received / outVotes);
    out.push({ donor, available: [...available].sort(), shares });
  }
  return out;
}

/**
 * One donor's weights from its events (a Luce choice model fitted by minorise-maximise; Hunter
 * 2004): each event counts once, whatever its size. `prior` (weights over recipient keys) enters as
 * `strength` events that could reach every key it names; `floor` keeps a key never seen receiving
 * above zero.
 * @param {ReadonlyArray<TransferEvent>} events
 * @param {{ prior?: DonorWeights | null, strength?: number, floor?: number, iterations?: number }} [opts]
 * @returns {DonorWeights}
 */
export function fitDonor(events, { prior = null, strength = 2, floor = 0.002, iterations = 60 } = {}) {
  const keys = new Set([NOT_TRANSFERRED]);
  for (const e of events) for (const k of e.available) keys.add(k);
  const priorKeys = prior ? Object.keys(prior).filter((k) => (prior[k] ?? 0) > 0) : [];
  for (const k of priorKeys) keys.add(k);
  const list = [...keys].sort();
  /** @type {Record<string, number>} */
  let w = Object.fromEntries(list.map((k) => [k, 1 / list.length]));
  const priorSum = priorKeys.reduce((s, k) => s + (prior?.[k] ?? 0), 0) || 1;
  /** @type {Record<string, number>} */
  const seen = Object.fromEntries(list.map((k) => [k, floor]));
  for (const e of events) for (const [k, v] of Object.entries(e.shares)) seen[k] = (seen[k] ?? floor) + v;
  if (prior) for (const k of priorKeys) seen[k] = (seen[k] ?? floor) + strength * ((prior[k] ?? 0) / priorSum);
  for (let it = 0; it < iterations; it += 1) {
    /** @type {Record<string, number>} */
    const den = Object.fromEntries(list.map((k) => [k, floor * list.length]));
    for (const e of events) {
      const s = e.available.reduce((a, k) => a + (w[k] ?? 0), 0) + (w[NOT_TRANSFERRED] ?? 0);
      if (!(s > 0)) continue;
      for (const k of e.available) den[k] = (den[k] ?? 0) + 1 / s;
      den[NOT_TRANSFERRED] = (den[NOT_TRANSFERRED] ?? 0) + 1 / s;
    }
    if (prior && priorKeys.length) {
      const s = priorKeys.reduce((a, k) => a + (w[k] ?? 0), 0) + (priorKeys.includes(NOT_TRANSFERRED) ? 0 : (w[NOT_TRANSFERRED] ?? 0));
      if (s > 0) {
        for (const k of priorKeys) den[k] = (den[k] ?? 0) + strength / s;
        if (!priorKeys.includes(NOT_TRANSFERRED)) den[NOT_TRANSFERRED] = (den[NOT_TRANSFERRED] ?? 0) + strength / s;
      }
    }
    /** @type {Record<string, number>} */
    const next = {};
    let total = 0;
    for (const k of list) { next[k] = (seen[k] ?? 0) / (den[k] || 1); total += next[k]; }
    for (const k of list) next[k] = (next[k] ?? 0) / (total || 1);
    w = next;
  }
  return w;
}

/**
 * Every donor's weights from events: ANY_DONOR pooled over all of them (drawn towards `prior`'s
 * ANY_DONOR), and each donor party drawn towards its own weights in `prior`, else towards the
 * pooled ones.
 * @param {ReadonlyArray<TransferEvent>} events
 * @param {{ prior?: TransferWeights | null, strength?: number }} [opts]
 * @returns {TransferWeights}
 */
export function fitTransfers(events, { prior = null, strength = 2 } = {}) {
  /** @type {Map<string, TransferEvent[]>} */
  const byDonor = new Map();
  for (const e of events) {
    if (!byDonor.has(e.donor)) byDonor.set(e.donor, []);
    /** @type {TransferEvent[]} */ (byDonor.get(e.donor)).push(e);
  }
  /** @type {TransferWeights} */
  const out = {};
  out[ANY_DONOR] = fitDonor(events, { prior: prior?.[ANY_DONOR] ?? null, strength });
  for (const donor of [...byDonor.keys()].sort()) {
    out[donor] = fitDonor(/** @type {TransferEvent[]} */ (byDonor.get(donor)), { prior: prior?.[donor] ?? out[ANY_DONOR], strength });
  }
  return out;
}

/**
 * The weights a donor party's transfer uses: the first of `models` (most specific first) that has
 * that donor, else the first that has ANY_DONOR. A recipient key the chosen weights lack takes
 * the pooled weight, else a small floor.
 * @param {ReadonlyArray<TransferWeights | null | undefined>} models
 * @returns {(donor: string) => (key: string) => number}
 */
export function weightLookup(models) {
  const have = models.filter((m) => !!m);
  return (donor) => {
    const own = have.find((m) => m?.[donor])?.[donor] ?? null;
    const any = have.find((m) => m?.[ANY_DONOR])?.[ANY_DONOR] ?? null;
    return (key) => own?.[key] ?? any?.[key] ?? 0.002;
  };
}

/**
 * One contest's count from first preferences, with transfers shared by party. Droop quota; a
 * candidate at or over it is elected and their surplus passed on, largest first; with no surplus
 * left the lowest candidate is excluded and all their votes passed on; when the candidates still
 * in the count are no more than the seats left, they are all elected. A transfer reaches each
 * party with candidates still in the count in proportion to the donor's weights (SAME for its own
 * party), the rest not transferred, and within a party its candidates in proportion to their votes.
 * @param {ReadonlyArray<{ party: string, votes: number }>} candidates
 * @param {number} seats
 * @param {(donor: string) => (key: string) => number} weightsOf  weightLookup(...)
 * @returns {number[]}  the indexes of the candidates elected, in order of election
 */
export function simulateStv(candidates, seats, weightsOf) {
  const t = candidates.map((c) => Math.max(0, Number(c.votes) || 0));
  const valid = t.reduce((s, v) => s + v, 0);
  /** @type {number[]} */
  const elected = [];
  if (!(valid > 0) || seats <= 0) return elected;
  const quota = droopQuota(valid, seats);
  /** 0 in the count, 1 elected, 2 excluded. @type {number[]} */
  const state = candidates.map(() => 0);
  /** @type {Array<[number, number]>} */
  const surpluses = [];
  const first = t.slice();
  const pass = (/** @type {number} */ from, /** @type {number} */ amount) => {
    if (!(amount > 0)) return;
    const donor = /** @type {{ party: string }} */ (candidates[from]).party;
    const w = weightsOf(donor);
    /** @type {Map<string, number[]>} */
    const byParty = new Map();
    state.forEach((s, i) => {
      if (s !== 0) return;
      const p = /** @type {{ party: string }} */ (candidates[i]).party;
      if (!byParty.has(p)) byParty.set(p, []);
      /** @type {number[]} */ (byParty.get(p)).push(i);
    });
    if (!byParty.size) return;
    const score = new Map([...byParty.keys()].map((p) => [p, w(p === donor ? SAME : p)]));
    const all = [...score.values()].reduce((s, v) => s + v, 0) + w(NOT_TRANSFERRED);
    if (!(all > 0)) return;
    for (const [p, idx] of byParty) {
      const share = (amount * (score.get(p) || 0)) / all;
      const held = idx.reduce((s, i) => s + (t[i] ?? 0), 0);
      for (const i of idx) t[i] = (t[i] ?? 0) + (held > 0 ? (share * (t[i] ?? 0)) / held : share / idx.length);
    }
  };
  for (let guard = 0; elected.length < seats && guard < 4 * candidates.length + 10; guard += 1) {
    const open = state.flatMap((s, i) => (s === 0 ? [i] : []));
    if (open.length <= seats - elected.length) {
      open.sort((a, b) => (t[b] ?? 0) - (t[a] ?? 0));
      for (const i of open) { state[i] = 1; elected.push(i); }
      break;
    }
    const reached = open.filter((i) => (t[i] ?? 0) >= quota).sort((a, b) => (t[b] ?? 0) - (t[a] ?? 0));
    for (const i of reached) {
      if (elected.length >= seats) break;
      state[i] = 1;
      elected.push(i);
      surpluses.push([i, (t[i] ?? 0) - quota]);
      t[i] = quota;
    }
    if (elected.length >= seats) break;
    if (reached.length) continue;
    surpluses.sort((a, b) => b[1] - a[1]);
    const next = surpluses.shift();
    if (next && next[1] > 0) { pass(next[0], next[1]); continue; }
    if (next) continue;
    const lowest = open.sort((a, b) => (t[a] ?? 0) - (t[b] ?? 0) || (first[a] ?? 0) - (first[b] ?? 0) || b - a)[0];
    if (lowest === undefined) break;
    state[lowest] = 2;
    const gone = t[lowest] ?? 0;
    t[lowest] = 0;
    pass(lowest, gone);
  }
  return elected;
}

/**
 * Seats of one contest from party shares (%) without transfers: first past the post for one
 * seat; else a seat for each whole Droop quota of 100 / (seats + 1) and the rest to the largest
 * remainders. The Elections app's swingometer and notional results used this alone before the
 * transfer model (site/apps/elections/lib/project.js allocate is this function).
 * @param {Map<string, number>} shares
 * @param {number} seats
 * @returns {Map<string, number>}
 */
export function quotaSeats(shares, seats) {
  const out = new Map();
  const ranked = [...shares].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return out;
  if (seats <= 1) { out.set(/** @type {[string, number]} */ (ranked[0])[0], 1); return out; }
  const quota = 100 / (seats + 1);
  let left = seats;
  /** @type {Array<[string, number]>} */
  const rem = [];
  for (const [p, s] of ranked) {
    const n = Math.min(left, Math.floor(s / quota));
    if (n) out.set(p, n);
    left -= n;
    rem.push([p, s - n * quota]);
  }
  rem.sort((a, b) => b[1] - a[1]);
  for (let i = 0; left > 0 && i < rem.length; i += 1, left -= 1) {
    const p = /** @type {[string, number]} */ (rem[i])[0];
    out.set(p, (out.get(p) || 0) + 1);
  }
  return out;
}

/** Seats by party of the candidates elected. @param {ReadonlyArray<{ party: string }>} candidates @param {readonly number[]} elected */
export function seatsByParty(candidates, elected) {
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const i of elected) {
    const p = /** @type {{ party: string }} */ (candidates[i]).party;
    out.set(p, (out.get(p) || 0) + 1);
  }
  return out;
}

/** Seats one estimate gives to the wrong party, against another: half the summed differences. @param {Map<string, number>} a @param {Map<string, number>} b */
export function seatsMisallocated(a, b) {
  let d = 0;
  for (const p of new Set([...a.keys(), ...b.keys()])) d += Math.abs((a.get(p) || 0) - (b.get(p) || 0));
  return d / 2;
}

/**
 * Both estimates of a contest beside the seats it actually returned.
 * @param {ReadonlyArray<{ party: string, votes: number, elected: boolean }>} candidates
 * @param {number} seats
 * @param {(donor: string) => (key: string) => number} weightsOf
 * @returns {{ seats: number, model: number, firstPreferences: number }}  the seats each estimate gave to the wrong party
 */
export function backtestContest(candidates, seats, weightsOf) {
  const actual = seatsByParty(candidates, candidates.flatMap((c, i) => (c.elected ? [i] : [])));
  const model = seatsByParty(candidates, simulateStv(candidates, seats, weightsOf));
  /** @type {Map<string, number>} */
  const votes = new Map();
  for (const c of candidates) votes.set(c.party, (votes.get(c.party) || 0) + (Number(c.votes) || 0));
  const all = [...votes.values()].reduce((s, v) => s + v, 0) || 1;
  const fp = quotaSeats(new Map([...votes].map(([p, v]) => [p, (100 * v) / all])), seats);
  return { seats, model: seatsMisallocated(model, actual), firstPreferences: seatsMisallocated(fp, actual) };
}
