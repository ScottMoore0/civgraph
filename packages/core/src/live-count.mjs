/**
 * Election night (owner decision O-D, 29 Nov 2026: built, not public): an election's counts as
 * they are declared, kept as one document, changed only by events (the operator's entry form, the
 * importer of official result sheets, or the dry run's replay of an archived count), and read by
 * the live pages.
 *
 *   applyLiveEvent    the one way the document changes: set up the election, a count of a contest,
 *                     declare, reopen, freeze; refuses a move the state tables forbid
 *                     (live-count-machines.mjs) or figures that do not fit
 *   seatTotals        seats filled by party, and how many of how many
 *   seatChange        each party's seats in the declared contests against the same contests last time
 *   keyCounts         the closest last seats still being counted ("key counts to watch")
 *   contestsFromBundle / replayEvents   an archived election as a set-up and its counts as events,
 *                     in the order a night would bring them (the dry run)
 *
 * Pure: unit test live-count.test.mjs.
 */
import { LIVE_CONTEST, LIVE_ELECTION } from './live-count-machines.mjs';

/**
 * @typedef {'not-started' | 'counting' | 'declared'} ContestState
 * @typedef {{ name: string, party: string, colour: string | null }} LiveCandidate
 * @typedef {{ n: number, totals: Array<number | null>, nonTransferable: number | null, elected: number[], excluded: number[], at: string, source: string | null }} LiveCount
 *   one count (stage): each candidate's total after it (null once out of the count), the
 *   candidates elected and excluded at it (indexes), when it was entered and from where
 * @typedef {{ slug: string, name: string, featureName: string | null, seats: number, quota: number | null, valid: number | null,
 *   electorate: number | null, status: ContestState, candidates: LiveCandidate[], counts: LiveCount[], previous: Record<string, number> }} LiveContest
 *   previous: each party's seats in this contest at the previous election (or its notional result)
 * @typedef {{ key: string, title: string, body: string, previousTitle: string | null, layerId: string | null, state: 'open' | 'frozen',
 *   version: number, updated: string, contests: Record<string, LiveContest>, order: string[] }} LiveElection
 * @typedef {{ op: 'setup', election: Omit<LiveElection, 'state' | 'version' | 'updated' | 'contests' | 'order'> & { contests: Array<Omit<LiveContest, 'status' | 'counts'>> } }
 *   | { op: 'count', contest: string, n: number, totals: Array<number | null>, nonTransferable?: number | null, elected?: number[], excluded?: number[], source?: string | null }
 *   | { op: 'declare', contest: string } | { op: 'reopen', contest: string } | { op: 'freeze' }} LiveEvent
 */

/** A refused event: the message says why (the operator's form shows it). */
export class LiveEventError extends Error {}

const isCount = (/** @type {unknown} */ v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);

/**
 * The election after one event. Pure: the input is not changed.
 * @param {LiveElection | null} election  null before the set-up
 * @param {LiveEvent} event
 * @param {string} now  ISO time of the entry
 * @returns {LiveElection}
 */
export function applyLiveEvent(election, event, now) {
  if (event.op === 'setup') {
    if (election && Object.values(election.contests).some((c) => c.counts.length)) throw new LiveEventError('the election already has counts: set-up is only before the first count');
    const e = event.election;
    if (!e?.key || !Array.isArray(e.contests) || !e.contests.length) throw new LiveEventError('a set-up needs the election key and its contests');
    /** @type {Record<string, LiveContest>} */
    const contests = {};
    for (const c of e.contests) {
      if (!c.slug || !(c.seats > 0) || !Array.isArray(c.candidates) || c.candidates.length < 1) throw new LiveEventError(`contest ${c.slug || '?'}: slug, seats and candidates are needed`);
      if (contests[c.slug]) throw new LiveEventError(`contest ${c.slug} is listed twice`);
      contests[c.slug] = { ...c, status: LIVE_CONTEST.initial, counts: [], previous: c.previous || {} };
    }
    return {
      key: e.key, title: e.title, body: e.body, previousTitle: e.previousTitle ?? null, layerId: e.layerId ?? null,
      state: LIVE_ELECTION.initial, version: (election?.version || 0) + 1, updated: now, contests, order: e.contests.map((c) => c.slug),
    };
  }
  if (!election) throw new LiveEventError('the election is not set up');
  if (event.op === 'freeze') {
    LIVE_ELECTION.assertTransition(election.state, 'frozen');
    return { ...election, state: 'frozen', version: election.version + 1, updated: now };
  }
  if (election.state === 'frozen') throw new LiveEventError('the election is frozen: the archive holds it now');
  const contest = election.contests[event.contest];
  if (!contest) throw new LiveEventError(`no contest ${event.contest}`);
  /** @type {LiveContest} */
  let next;
  if (event.op === 'count') {
    const k = contest.candidates.length;
    if (!(Number.isInteger(event.n) && event.n >= 1)) throw new LiveEventError('a count is numbered from 1');
    if (!Array.isArray(event.totals) || event.totals.length !== k || !event.totals.every(isCount)) throw new LiveEventError(`a count needs ${k} totals (a number, or empty for a candidate out of the count)`);
    const last = contest.counts.at(-1);
    if (event.n > (last?.n || 0) + 1) throw new LiveEventError(`count ${event.n} cannot come before count ${(last?.n || 0) + 1}`);
    const elected = [...new Set(event.elected || [])];
    const excluded = [...new Set(event.excluded || [])];
    if ([...elected, ...excluded].some((i) => !(Number.isInteger(i) && i >= 0 && i < k))) throw new LiveEventError('elected and excluded name candidates by their number in the list');
    /** @type {LiveCount} */
    // arch-ok R6: elected and excluded are a count's own field names (core live-count.mjs LiveCount), not status values
    const count = { n: event.n, totals: event.totals, nonTransferable: event.nonTransferable ?? null, elected, excluded, at: now, source: event.source ?? null };
    // A count already entered is replaced (a correction), and the counts after it dropped.
    const counts = [...contest.counts.filter((c) => c.n < event.n), count];
    const filled = new Set(counts.flatMap((c) => c.elected)).size;
    if (filled > contest.seats) throw new LiveEventError(`${filled} elected for ${contest.seats} seats`);
    const status = filled === contest.seats ? 'declared' : 'counting';
    LIVE_CONTEST.assertTransition(contest.status, status);
    next = { ...contest, counts, status };
  } else if (event.op === 'declare') {
    LIVE_CONTEST.assertTransition(contest.status, 'declared');
    next = { ...contest, status: 'declared' };
  } else if (event.op === 'reopen') {
    if (contest.status !== 'declared') throw new LiveEventError('only a declared contest can be reopened');
    LIVE_CONTEST.assertTransition(contest.status, 'counting');
    next = { ...contest, status: 'counting' };
  } else {
    throw new LiveEventError(`unknown event ${/** @type {{ op?: unknown }} */ (event).op}`);
  }
  return { ...election, contests: { ...election.contests, [contest.slug]: next }, version: election.version + 1, updated: now };
}

/** The indexes of a contest's candidates elected so far, in order of election. @param {LiveContest} c */
export const electedIn = (c) => [...new Set(c.counts.flatMap((k) => k.elected))];
/** The indexes of a contest's candidates excluded so far. @param {LiveContest} c */
export const excludedIn = (c) => [...new Set(c.counts.flatMap((k) => k.excluded))];

/**
 * Seats filled so far by party, with the number filled, the seats in all and the contests declared.
 * @param {LiveElection} election
 */
export function seatTotals(election) {
  /** @type {Map<string, number>} */
  const seats = new Map();
  let filled = 0;
  let total = 0;
  let declared = 0;
  for (const c of Object.values(election.contests)) {
    total += c.seats;
    if (c.status === 'declared') declared += 1;
    for (const i of electedIn(c)) {
      const p = /** @type {LiveCandidate} */ (c.candidates[i]).party;
      seats.set(p, (seats.get(p) || 0) + 1);
      filled += 1;
    }
  }
  return { seats, filled, total, declared, contests: Object.keys(election.contests).length };
}

/**
 * Each party's seats in the declared contests against its seats in the same contests at the
 * previous election (gains positive), the largest change first.
 * @param {LiveElection} election
 * @returns {Array<{ party: string, now: number, before: number, change: number }>}
 */
export function seatChange(election) {
  /** @type {Map<string, { now: number, before: number }>} */
  const by = new Map();
  const at = (/** @type {string} */ p) => by.get(p) || (by.set(p, { now: 0, before: 0 }), /** @type {{ now: number, before: number }} */ (by.get(p)));
  for (const c of Object.values(election.contests)) {
    if (c.status !== 'declared') continue;
    for (const i of electedIn(c)) at(/** @type {LiveCandidate} */ (c.candidates[i]).party).now += 1;
    for (const [p, n] of Object.entries(c.previous || {})) at(p).before += n;
  }
  return [...by].map(([party, v]) => ({ party, now: v.now, before: v.before, change: v.now - v.before }))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || b.now - a.now || a.party.localeCompare(b.party));
}

/**
 * The closest last seats of the contests still counting: at each one's latest count, the gap
 * between the candidate holding the last seat still to fill and the next one below, among the
 * candidates still in the count; the smallest gaps first.
 * @param {LiveElection} election
 * @param {number} [limit]
 * @returns {Array<{ contest: string, name: string, count: number, inName: string, outName: string, gap: number, seatsLeft: number }>}
 */
export function keyCounts(election, limit = 5) {
  const out = [];
  for (const c of Object.values(election.contests)) {
    const last = c.counts.at(-1);
    if (c.status !== 'counting' || !last) continue;
    const gone = new Set([...electedIn(c), ...excludedIn(c)]);
    const open = c.candidates.map((_, i) => i).filter((i) => !gone.has(i) && typeof last.totals[i] === 'number')
      .sort((a, b) => /** @type {number} */ (last.totals[b]) - /** @type {number} */ (last.totals[a]));
    const left = c.seats - electedIn(c).length;
    if (left < 1 || open.length <= left) continue;
    const inside = /** @type {number} */ (open[left - 1]);
    const outside = /** @type {number} */ (open[left]);
    out.push({
      contest: c.slug, name: c.name, count: last.n, seatsLeft: left,
      inName: /** @type {LiveCandidate} */ (c.candidates[inside]).name, outName: /** @type {LiveCandidate} */ (c.candidates[outside]).name,
      gap: /** @type {number} */ (last.totals[inside]) - /** @type {number} */ (last.totals[outside]),
    });
  }
  return out.sort((a, b) => a.gap - b.gap || a.name.localeCompare(b.name)).slice(0, limit);
}

/**
 * One archived contest of an election bundle (the records API's format=bundle) as the bundle holds it.
 * @typedef {{ constituency: string, featureName?: string | null, seatsTotal?: number | null, quota?: number | null, validPoll?: number | null, electorate?: number | null,
 *   candidates?: Array<{ name: string, party?: string | null, colour?: string | null, elected?: boolean, excluded?: boolean, counts?: Array<{ count?: number | null, total?: number | null }> | null }> | null,
 *   nonTransferable?: unknown }} BundleContest
 */

/** A contest's slug from its name (the app's contest slugs). @param {string} name */
export const contestSlug = (name) => String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/**
 * An archived election's contests as a set-up (the dry run): candidates and seats from its
 * bundle, each contest's previous seats by party from the previous election's bundle (matched by
 * contest name).
 * @param {{ key: string, displayTitle?: string | null, bodySlug?: string | null, layerId?: string | null, results?: BundleContest[] | null }} bundle
 * @param {{ displayTitle?: string | null, results?: BundleContest[] | null } | null} previous
 * @param {string} key  the live election's key (the dry run's own, never an archived one's)
 * @returns {LiveEvent & { op: 'setup' }}
 */
export function setupFromBundle(bundle, previous, key) {
  /** @type {Map<string, Record<string, number>>} */
  const before = new Map();
  for (const c of previous?.results || []) {
    /** @type {Record<string, number>} */
    const seats = {};
    for (const k of c.candidates || []) if (k.elected) seats[k.party || ''] = (seats[k.party || ''] || 0) + 1;
    before.set(contestSlug(c.constituency), seats);
  }
  return {
    op: 'setup',
    election: {
      key, title: String(bundle.displayTitle || bundle.key), body: String(bundle.bodySlug || ''), previousTitle: previous?.displayTitle ?? null, layerId: bundle.layerId ?? null,
      contests: (bundle.results || []).filter((c) => (c.candidates || []).length).map((c) => ({
        slug: contestSlug(c.constituency), name: c.constituency, featureName: c.featureName ?? null,
        seats: Number(c.seatsTotal) || (c.candidates || []).filter((k) => k.elected).length || 1,
        quota: c.quota ?? null, valid: c.validPoll ?? null, electorate: c.electorate ?? null,
        candidates: (c.candidates || []).map((k) => ({ name: k.name, party: k.party || '', colour: k.colour || null })),
        previous: before.get(contestSlug(c.constituency)) || {},
      })),
    },
  };
}

/**
 * An archived contest's counts as count events: each count's totals (null for a candidate with no
 * total at it), the candidates elected at it (who reached the quota, or were elected at the last
 * count) and excluded at it (whose total ended there without election).
 * @param {BundleContest} c
 * @returns {Array<LiveEvent & { op: 'count' }>}
 */
export function countEventsOf(c) {
  const cands = c.candidates || [];
  const numbers = [...new Set(cands.flatMap((k) => (k.counts || []).map((x) => Number(x.count)).filter((n) => n >= 1)))].sort((a, b) => a - b);
  const totalAt = (/** @type {number} */ i, /** @type {number} */ n) => {
    const v = (cands[i]?.counts || []).find((x) => Number(x.count) === n)?.total;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const quota = Number(c.quota) || null;
  const seats = Number(c.seatsTotal) || cands.filter((k) => k.elected).length;
  const done = new Set();
  return numbers.map((n, j) => {
    const lastCount = j === numbers.length - 1;
    const totals = cands.map((_, i) => totalAt(i, n));
    const elected = cands.flatMap((k, i) => (!done.has(i) && k.elected && ((quota && (totals[i] ?? 0) >= quota) || lastCount) ? [i] : []))
      .sort((a, b) => (totals[b] ?? 0) - (totals[a] ?? 0)).slice(0, Math.max(0, seats - [...done].filter((i) => cands[i]?.elected).length));
    for (const i of elected) done.add(i);
    const next = numbers[j + 1];
    const excluded = cands.flatMap((k, i) => (!done.has(i) && !k.elected && (totals[i] ?? 0) > 0 && next !== undefined && !((totalAt(i, next) ?? 0) > 0) ? [i] : []));
    for (const i of excluded) done.add(i);
    // arch-ok R6: elected and excluded are a count's own field names (core live-count.mjs LiveCount), not status values
    return { op: /** @type {const} */ ('count'), contest: contestSlug(c.constituency), n, totals, elected, excluded };
  });
}

/**
 * The dry run's events in the order a night brings them: every contest's first count, then every
 * second count, and so on (a contest with fewer counts drops out once declared).
 * @param {ReadonlyArray<BundleContest>} contests
 * @returns {Array<LiveEvent & { op: 'count' }>}
 */
export function replayEvents(contests) {
  const lists = contests.filter((c) => (c.candidates || []).length).map(countEventsOf);
  /** @type {Array<LiveEvent & { op: 'count' }>} */
  const out = [];
  for (let n = 0; lists.some((l) => l.length > n); n += 1) {
    for (const l of lists) {
      const e = l[n];
      if (e) out.push(e);
    }
  }
  return out;
}
