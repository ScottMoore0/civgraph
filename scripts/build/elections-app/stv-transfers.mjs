/**
 * The Elections app's transfer table (Elections fix plan step 1.1, owner-approved): how each
 * party's votes transferred under the single transferable vote, by body and by election, from the
 * count sheets the records hold, and the back-test of the seat model that uses them
 * (packages/core/src/stv-model.mjs). data.mjs --extracts writes it beside the pivot extracts
 * (transfers-<sha256:12>.json, listed in index.json `tables`); data.mjs --check rebuilds it in
 * memory to compare.
 *
 * What it holds, all worked out from figures the records API already serves (each candidacy's
 * party and its votes at each count):
 *   elections.<key>           each donor party's transfer weights for one election: from its own
 *                             counts, drawn towards the weights of all the body's counts (or the
 *                             body's alone where the election has no counts on record), kept to
 *                             the parties that stood at it;
 *   bodies.<slug>.backtest    the seats the model and quotas of first preferences each give to the
 *                             wrong party, summed over the body's contests that can be re-run
 *                             (every candidate's first preferences on record, more candidates than
 *                             seats, as many elected as seats), each election's contests re-run
 *                             with weights fitted on the body's OTHER elections only;
 *   bodies.<slug>.shown       whether the swingometer and the notional results show the model's
 *                             seat estimates for the body: when its back-test is better than
 *                             quotas of first preferences (the plan's condition) over at least
 *                             MIN_CONTESTS contests.
 * No name, address or other personal value is written: party keys, election keys and numbers.
 */
import { votingSystemsWithTransfers, pagesOnlyContest } from '@civgraph/registries/browser/election-type-names.mjs';
import {
  ANY_DONOR, NOT_TRANSFERRED, NO_PARTY_KEY, SAME, backtestContest, fitTransfers, transferEvents, weightLookup,
} from '@civgraph/core/stv-model.mjs';
import { num, parseMeta, partyOf } from './model.mjs';

/** The schema of the table (index.json `tables`); a change old pages cannot read is a 2. */
export const TRANSFERS_SCHEMA = 1;
/** The fewest contests a body's back-test needs before its seat estimates are shown. */
export const MIN_CONTESTS = 10;

/** @typedef {import('@civgraph/core/stv-model.mjs').TransferWeights} TransferWeights */
/** @typedef {import('@civgraph/core/stv-model.mjs').TransferEvent} TransferEvent */
/** @typedef {{ seats: number, candidates: Array<{ party: string, votes: number, elected: boolean }> }} TestContest */
/** @typedef {{ key: string, events: TransferEvent[], contests: TestContest[], parties: Set<string> }} ElectionCounts */
/** @typedef {{ elections: number, contests: number, seats: number, model: number, firstPreferences: number }} Backtest */

/**
 * Weights for the file: only the donors and recipients that can meet at the election (the parties
 * that stood, their own party, not transferred; and the pooled donor), rounded to 4 decimal places,
 * a weight that rounds to 0 left out (the lookup's floor stands in).
 * @param {TransferWeights} w @param {ReadonlySet<string>} parties
 */
export function electionWeights(w, parties) {
  /** @type {TransferWeights} */
  const out = {};
  const keys = new Set([...parties, SAME, NOT_TRANSFERRED]);
  for (const donor of Object.keys(w).sort()) {
    if (donor !== ANY_DONOR && !parties.has(donor)) continue;
    /** @type {Record<string, number>} */
    const keep = {};
    for (const key of Object.keys(/** @type {Record<string, number>} */ (w[donor])).sort()) {
      if (!keys.has(key)) continue;
      const v = Math.round((w[donor]?.[key] ?? 0) * 1e4) / 1e4;
      if (v > 0) keep[key] = v;
    }
    out[donor] = keep;
  }
  return out;
}

/**
 * The table from each body's elections' counts (pure: data from transfersTable's reads).
 * @param {Map<string, ElectionCounts[]>} byBody  body slug -> its STV elections in date order
 */
export function buildTransfers(byBody) {
  /** @type {Record<string, { backtest: Backtest, shown: boolean }>} */
  const bodies = {};
  /** @type {Record<string, TransferWeights>} */
  const elections = {};
  /** @type {Array<{ key: string, body: string } & Omit<Backtest, 'elections'>>} */
  const tested = [];
  for (const body of [...byBody.keys()].sort()) {
    const list = /** @type {ElectionCounts[]} */ (byBody.get(body));
    const all = list.flatMap((e) => e.events);
    if (!all.length) continue;
    const weights = fitTransfers(all);
    for (const e of list) elections[e.key] = electionWeights(e.events.length ? fitTransfers(e.events, { prior: weights }) : weights, e.parties);
    /** @type {Backtest} */
    const sum = { elections: 0, contests: 0, seats: 0, model: 0, firstPreferences: 0 };
    for (const e of list) {
      if (!e.contests.length) continue;
      const others = list.filter((x) => x !== e).flatMap((x) => x.events);
      if (!others.length) continue;
      const lookup = weightLookup([fitTransfers(others)]);
      const row = { key: e.key, body, contests: 0, seats: 0, model: 0, firstPreferences: 0 };
      for (const c of e.contests) {
        const r = backtestContest(c.candidates, c.seats, lookup);
        row.contests += 1;
        row.seats += r.seats;
        row.model += r.model;
        row.firstPreferences += r.firstPreferences;
      }
      tested.push(row);
      sum.elections += 1;
      sum.contests += row.contests;
      sum.seats += row.seats;
      sum.model += row.model;
      sum.firstPreferences += row.firstPreferences;
    }
    bodies[body] = { backtest: sum, shown: sum.contests >= MIN_CONTESTS && sum.model < sum.firstPreferences };
  }
  return { schemaVersion: TRANSFERS_SCHEMA, anyDonor: ANY_DONOR, noParty: NO_PARTY_KEY, bodies, elections, backtest: tested };
}

/**
 * The table from the records build.
 * @param {import('@civgraph/storage/node').SqliteHandle} db
 */
export function transfersTable(db) {
  const labelMap = new Map(/** @type {Array<{ label: string, party_slug: string }>} */ (/** @type {unknown} */ (db.prepare('SELECT label, party_slug FROM party_label_map').all())).map((r) => [r.label, r.party_slug]));
  const elections = /** @type {Array<{ key: string, body_slug: string, voting_system: string | null }>} */ (/** @type {unknown} */ (db.prepare(
    "SELECT key, body_slug, voting_system FROM r_elections WHERE coalesce(contest_type, 'election') = 'election' AND coalesce(placeholder, 0) = 0 ORDER BY body_slug, date, key",
  ).all()));
  const contestsOf = db.prepare('SELECT seq, name, seats_total, quota, meta FROM contests WHERE election_key = ? ORDER BY seq');
  const candsOf = db.prepare('SELECT contest_seq, party_label, party_id, first_prefs, elected, status, meta FROM candidacies WHERE election_key = ? ORDER BY contest_seq, ord');
  /** @type {Map<string, ElectionCounts[]>} */
  const byBody = new Map();
  for (const el of elections) {
    /** @type {Map<number, any[]>} */
    const bySeq = new Map();
    let rows = null;
    /** @type {ElectionCounts} */
    const out = { key: el.key, events: [], contests: [], parties: new Set() };
    for (const row of /** @type {any[]} */ (contestsOf.all(el.key))) {
      const meta = parseMeta(row.meta);
      const system = String(meta.votingSystem || el.voting_system || '');
      if (!votingSystemsWithTransfers.includes(system) || pagesOnlyContest(el.body_slug, row.name)) continue;
      if (!rows) {
        rows = /** @type {any[]} */ (candsOf.all(el.key));
        for (const c of rows) {
          c.meta = parseMeta(c.meta);
          if (!bySeq.has(c.contest_seq)) bySeq.set(c.contest_seq, []);
          /** @type {any[]} */ (bySeq.get(c.contest_seq)).push(c);
        }
      }
      const cands = (bySeq.get(row.seq) || []).map((c) => ({
        party: partyOf(c, labelMap).key || NO_PARTY_KEY,
        votes: num(c.first_prefs),
        elected: c.elected === 1,
        counts: Array.isArray(c.meta?.counts) ? c.meta.counts : [],
      }));
      for (const c of cands) out.parties.add(c.party);
      out.events.push(...transferEvents(cands, { quota: num(row.quota) }));
      const seats = num(row.seats_total) || 0;
      const elected = cands.filter((c) => c.elected).length;
      if (seats >= 1 && cands.length > seats && elected === seats && cands.every((c) => c.votes !== null && c.votes >= 0) && cands.some((c) => (c.votes || 0) > 0)) {
        out.contests.push({ seats, candidates: cands.map((c) => ({ party: c.party, votes: /** @type {number} */ (c.votes), elected: c.elected })) });
      }
    }
    if (!rows) continue;
    if (!byBody.has(el.body_slug)) byBody.set(el.body_slug, []);
    /** @type {ElectionCounts[]} */ (byBody.get(el.body_slug)).push(out);
  }
  return buildTransfers(byBody);
}
