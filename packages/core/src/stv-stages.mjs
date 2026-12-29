/**
 * The stages of an STV count, by the owner's conventions of 28 Nov 2026 (the legislation review
 * of that day, decision O4 and the corrections that followed it). Pure; every surface that badges
 * a candidate or heads a count reads these, so the records, the map pane, the Elections app and
 * Browse say the same thing:
 *
 *   - Excluded at stage N: N is the stage at whose END the candidate (or, in a bulk exclusion, the
 *     candidates together, with any untransferred surplus) had fewer votes than the next candidate.
 *     Their votes are passed on at the NEXT stage, N + 1, whose header names them all:
 *     "Stage N+1 Exclusion of A, B" ("Count" for the Irish bodies).
 *   - Elected at stage N: N is the stage at which the candidate reached (or passed) the quota, or
 *     at which a last-vacancies rule deemed them elected; never the later stage that transfers
 *     their surplus ("Stage M Transfer of A's surplus").
 *   - A candidate still continuing when the seats are filled is "Not elected", never "Excluded":
 *     no later stage passes their votes on.
 *
 * A stage list is the candidate's own counts, each `{ count, total, transfers? }` (total and
 * transfers null when the source gives none), in any order.
 */

/** Below this a fractional vote is rounding, not a vote (the NI sheets carry two decimals). */
export const STAGE_EPS = 0.005;

/** @typedef {{ count: number, total?: number | null, transfers?: number | null }} StageFigure */

/** @param {readonly StageFigure[] | null | undefined} counts */
const ordered = (counts) => [...(counts || [])]
  .filter((c) => c && Number.isFinite(Number(c.count)))
  .sort((a, b) => Number(a.count) - Number(b.count));

/** @param {unknown} v @returns {number | null} */
const numeric = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * The first stage at whose end the candidate's total reached the quota, or null (no quota, no
 * totals, or never reached).
 * @param {readonly StageFigure[] | null | undefined} counts
 * @param {unknown} quota
 * @returns {number | null}
 */
export function quotaReachedAt(counts, quota) {
  const q = numeric(quota);
  if (q === null || q <= 0) return null;
  for (const c of ordered(counts)) {
    const total = numeric(c.total);
    if (total !== null && total >= q - STAGE_EPS) return Number(c.count);
  }
  return null;
}

/**
 * The stage an elected candidate was elected at: the stage at which they reached the quota where
 * that comes before the stage the source records (the NI feed records the stage before their
 * surplus moves: Bunting, Belfast East 2022, reached the quota at stage 1 and is recorded at 3),
 * else the recorded stage (a candidate deemed elected under a last-vacancies rule never reaches
 * the quota). Null when neither is known.
 * @param {unknown} recorded  the stage the source gives
 * @param {readonly StageFigure[] | null | undefined} counts
 * @param {unknown} quota
 * @returns {number | null}
 */
export function electedStage(recorded, counts, quota) {
  const given = numeric(recorded);
  const reached = quotaReachedAt(counts, quota);
  if (reached !== null && (given === null || given <= 0 || reached < given)) return reached;
  return given !== null && given > 0 ? given : null;
}

/**
 * The stage at which a candidate's votes went out and left them nothing: the first stage whose
 * total is zero after a stage with votes, by its negative transfer, or by the totals where the
 * source gives no transfer. Null when no stage shows it (the Dáil sheets leave the column blank
 * instead).
 * @param {readonly StageFigure[] | null | undefined} counts
 * @returns {number | null}
 */
export function votesOutAt(counts) {
  let before = null;
  for (const c of ordered(counts)) {
    const total = numeric(c.total);
    const transfers = numeric(c.transfers);
    const fell = transfers !== null ? transfers < 0 : before !== null && before > STAGE_EPS;
    if (fell && total !== null && total <= STAGE_EPS) return Number(c.count);
    if (total !== null) before = total;
  }
  return null;
}

/**
 * The stage a candidate was excluded at, by the owner's convention: the stage at whose end they
 * were lowest, which is the stage BEFORE the one that passes their votes on. Read from the
 * figures first (the last of the candidate's stages before their votes went out, or the last stage
 * they held votes at where the source records a later one), then the stage the source records. A stage at or after the contest's last stage is no exclusion (nothing
 * passes their votes on): null, so the candidate reads "Not elected".
 * @param {{ recorded?: unknown, counts?: readonly StageFigure[] | null, lastStage?: unknown }} input
 * @returns {number | null}
 */
export function exclusionStage({ recorded = null, counts = [], lastStage = null }) {
  const out = votesOutAt(counts);
  let stage = numeric(recorded);
  if (out !== null) {
    const before = ordered(counts).map((c) => Number(c.count)).filter((n) => n < out);
    stage = before.length ? Math.max(...before) : null;
  } else if (stage !== null) {
    // A column that stops (the Dáil sheets, the presidential areas): a recorded stage after the
    // last one with votes is the stage that passed them on, so they were lowest at that last one.
    const held = ordered(counts).filter((c) => (numeric(c.total) ?? 0) > STAGE_EPS).map((c) => Number(c.count));
    if (held.length && stage > Math.max(...held)) stage = Math.max(...held);
  }
  if (stage === null || stage <= 0) return null;
  const last = numeric(lastStage);
  if (last !== null && out === null && stage >= last) return null;
  return stage;
}

/**
 * Whether a candidate the source marks excluded was in fact still continuing when the count
 * ended: their votes never went out, and they hold a total at the contest's last stage. EONI's
 * sheets label every unelected candidate "Excluded" (Brian Smyth, Belfast East 2022); the law
 * never excludes a candidate left over when the seats are filled (SI 2001/2599 Sch 1 r.44J(3);
 * Electoral Act 1992 s.124).
 * @param {readonly StageFigure[] | null | undefined} counts
 * @param {unknown} lastStage  the contest's last stage
 */
export function continuingAtEnd(counts, lastStage) {
  const last = numeric(lastStage);
  if (last === null || votesOutAt(counts) !== null) return false;
  const final = ordered(counts).find((c) => Number(c.count) === last);
  const total = numeric(final?.total);
  return total !== null && total > STAGE_EPS;
}

/**
 * Whether a contest's stage figures are real: some candidate's total differs between two of
 * their stages. Imports that repeat each candidate's first preferences at every count (padded
 * counts) give no evidence of when the quota was reached or who was still continuing.
 * @param {ReadonlyArray<readonly StageFigure[] | null | undefined>} candidates  each candidate's stages
 */
export function stagesMove(candidates) {
  for (const counts of candidates) {
    const totals = ordered(counts).map((c) => numeric(c.total)).filter((v) => v !== null);
    if (totals.some((v) => Math.abs(/** @type {number} */ (v) - /** @type {number} */ (totals[0])) > STAGE_EPS)) return true;
  }
  return false;
}

/**
 * Whether a polled contest's count is on record stage by stage (each election summary row's
 * `stages`, which the Elections app counts for its coverage note; w46-elections-ready):
 *   'recorded'     some candidate's total moves between stages, or a transfer is recorded after
 *                  the first count (the app's count sheet reads such a contest as 'stages');
 *   'first-count'  one count settled it: on first preferences as many candidates reached the quota
 *                  as there were seats, so there were no transfers to record (the quota on file, or
 *                  where none is, the Droop quota of the first preferences: a winner with a majority
 *                  of a one-seat contest needed no second count);
 *   'missing'      anything else: first preferences only, or totals repeated unchanged at every
 *                  count (padded imports).
 * @typedef {'recorded' | 'first-count' | 'missing'} StagesRecorded
 * @param {ReadonlyArray<{ firstPrefs?: unknown, counts?: readonly StageFigure[] | null }>} candidates
 * @param {{ seats?: unknown, quota?: unknown }} [contest]
 * @returns {StagesRecorded}
 */
export function stagesRecorded(candidates, { seats = null, quota = null } = {}) {
  const lists = candidates.map((c) => (Array.isArray(c.counts) ? c.counts : []));
  const transferAfterFirst = lists.some((counts) => ordered(counts).some((c) => Number(c.count) > 1 && Math.abs(numeric(c.transfers) ?? 0) > STAGE_EPS));
  if (stagesMove(lists) || transferAfterFirst) return 'recorded';
  const n = numeric(seats);
  const given = numeric(quota);
  const firstTotal = candidates.reduce((sum, c) => sum + (numeric(c.firstPrefs) ?? 0), 0);
  const q = given !== null && given > 0 ? given : (n !== null && n > 0 && firstTotal > 0 ? Math.floor(firstTotal / (n + 1)) + 1 : null);
  if (q !== null && n !== null && n > 0) {
    const reached = candidates.filter((c) => (numeric(c.firstPrefs) ?? 0) >= q - STAGE_EPS).length;
    if (reached >= n) return 'first-count';
  }
  return 'missing';
}

/**
 * The stages of every candidate of a contest by the rules above: the stage each was elected or
 * excluded at, and whether they were continuing when the count ended. Padded counts (no total
 * ever moves) keep the stages the source records. Every surface that badges a candidate reads
 * this: the records' summaries (election-domain.mjs), the map pane, the Elections app and Browse.
 * @param {ReadonlyArray<{ elected?: unknown, excluded?: unknown, electedAt?: unknown, excludedAt?: unknown, counts?: ReadonlyArray<Record<string, unknown> | StageFigure> | null }>} candidates
 * @param {{ quota?: unknown, lastStage?: unknown }} [contest]  the quota, and the contest's last stage
 * @returns {Array<{ electedAt: number | null, excludedAt: number | null, continuing: boolean }>}
 */
export function contestStages(candidates, { quota = null, lastStage = null } = {}) {
  /** @param {Record<string, unknown>} c @returns {StageFigure} */
  const figure = (c) => ({ count: Number(c['count']), total: numeric(c['total']), transfers: numeric(c['transfers']) });
  const figures = candidates.map((c) => (c.counts || []).map((k) => figure(/** @type {Record<string, unknown>} */ (k))));
  const real = stagesMove(figures);
  const last = numeric(lastStage) ?? Math.max(0, ...figures.flatMap((f) => f.map((k) => k.count)));
  return candidates.map((c, i) => {
    const counts = /** @type {StageFigure[]} */ (figures[i]);
    const recordedElected = numeric(c.electedAt);
    const recordedExcluded = numeric(c.excludedAt);
    if (c.elected) return { electedAt: real ? electedStage(recordedElected, counts, quota) : (recordedElected || null), excludedAt: null, continuing: false };
    if (!real) return { electedAt: null, excludedAt: c.excluded || recordedExcluded ? (recordedExcluded || null) : null, continuing: false };
    if (last > 1 && continuingAtEnd(counts, last)) return { electedAt: null, excludedAt: null, continuing: true };
    const out = c.excluded || recordedExcluded || votesOutAt(counts) !== null
      ? exclusionStage({ recorded: recordedExcluded, counts, lastStage: last > 1 ? last : null })
      : null;
    return { electedAt: null, excludedAt: out, continuing: false };
  });
}

/**
 * The stage an excluded candidate's badge gives (decision O4, Elections benchmark of 29 Nov 2026,
 * fix 7): the stage that passes their votes on, the one whose header names them ("Count 2
 * Exclusion of Ian Smyth"), so the badge and the column agree: the next of the contest's stages
 * after the one at whose end they were lowest (excludedAt), or excludedAt itself when no stage
 * follows. Null when not excluded.
 * @param {number | null | undefined} excludedAt  the stage at whose end they were lowest
 * @param {ReadonlyArray<number>} stages  the contest's stage numbers
 * @returns {number | null}
 */
export function exclusionShownAt(excludedAt, stages) {
  if (excludedAt === null || excludedAt === undefined || !Number.isFinite(excludedAt)) return null;
  const next = [...stages].filter((s) => Number.isFinite(s) && s > excludedAt).sort((a, b) => a - b)[0];
  return next ?? excludedAt;
}

/**
 * The number of a contest's last count, for "Excluded Count 15 of 19": the highest number its counts
 * carry, never how many of them are held (17 Dáil contests of 1923 to 1944 skip some: Galway 1923
 * holds 1, 2, 3, 4, 15 and 19). Where the counts themselves are not held, the last one the source
 * elects or excludes anyone at. 1 at least.
 * @param {Iterable<unknown>} numbers  the counts' own numbers
 * @param {Iterable<unknown>} [recorded]  the counts candidates were elected or excluded at
 * @returns {number}
 */
export function lastCountNumber(numbers, recorded = []) {
  return Math.max(1, ...[...numbers, ...recorded].map(Number).filter(Number.isFinite));
}

/** @typedef {{ order: number | null, basis: 'source' | 'derived' | null }} ElectionOrder */

/**
 * The order in which a contest's candidates were elected (owner, 28 Nov 2026). Where the source
 * prints it (`sourceOrder`, as the NI and Irish local returning officers declare it), that order.
 * Otherwise derived from the count only where it is unambiguous: by the stage each reached the
 * quota (or was deemed elected), then, within one stage, the larger total first (the larger
 * surplus is transferred first: SI 2001/2599 Sch 1 r.44L; S.I. 297/1995 art 88). Candidates level
 * at one stage get no order (ties are never guessed); nor does anyone where the figures are padded,
 * the quota is not known, or one seat was filled.
 * @param {ReadonlyArray<{ elected?: unknown, electedAt?: unknown, sourceOrder?: unknown, counts?: ReadonlyArray<Record<string, unknown> | StageFigure> | null }>} candidates  electedAt: the stage by contestStages
 * @param {{ quota?: unknown }} [contest]
 * @returns {ElectionOrder[]}
 */
export function electionOrder(candidates, { quota = null } = {}) {
  const none = () => candidates.map(() => /** @type {ElectionOrder} */ ({ order: null, basis: null }));
  const elected = candidates.map((c, i) => ({ c, i })).filter(({ c }) => c.elected);
  if (elected.length && elected.every(({ c }) => numeric(c.sourceOrder) !== null)) {
    const out = none();
    for (const { c, i } of elected) out[i] = { order: numeric(c.sourceOrder), basis: 'source' };
    return out;
  }
  /** @param {Record<string, unknown>} k @returns {StageFigure} */
  const figure = (k) => ({ count: Number(k['count']), total: numeric(k['total']), transfers: numeric(k['transfers']) });
  const figures = candidates.map((c) => (c.counts || []).map((k) => figure(/** @type {Record<string, unknown>} */ (k))));
  if (elected.length < 2 || numeric(quota) === null || !stagesMove(figures)) return none();
  if (elected.some(({ c }) => numeric(c.electedAt) === null)) return none();
  /** @param {number} i @param {number} stage */
  const totalAt = (i, stage) => numeric(/** @type {StageFigure[]} */ (figures[i]).find((k) => k.count === stage)?.total) ?? -Infinity;
  const ranked = elected.map(({ c, i }) => ({ i, stage: /** @type {number} */ (numeric(c.electedAt)), total: totalAt(i, /** @type {number} */ (numeric(c.electedAt))) }))
    .sort((a, b) => a.stage - b.stage || b.total - a.total);
  const out = none();
  ranked.forEach((r, pos) => {
    const level = ranked.some((o) => o !== r && o.stage === r.stage && Math.abs(o.total - r.total) <= STAGE_EPS);
    if (!level && Number.isFinite(r.total)) out[r.i] = { order: pos + 1, basis: 'derived' };
  });
  return out;
}

/**
 * Which English ordinal ending a number takes (1st, 2nd, 3rd, 4th, 11th, 22nd): the key of the
 * keyed pattern a surface shows ("{n}st elected"), so each pattern translates on its own.
 * @param {number} n
 * @returns {'st' | 'nd' | 'rd' | 'th'}
 */
export function ordinalKey(n) {
  const tens = Math.abs(n) % 100;
  if (tens >= 11 && tens <= 13) return 'th';
  const last = Math.abs(n) % 10;
  return last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th';
}
