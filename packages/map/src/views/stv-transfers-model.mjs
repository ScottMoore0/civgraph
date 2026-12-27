/**
 * The STV transfers view, its model: what happened at each stage (NI) or count (Ireland) of a
 * single transferable vote count, worked out from the same contest payload the classic viewer
 * plays (`animationPayload`, `{ Constituency: { countInfo, countGroup } }`), and the seat-by-seat
 * D'Hondt allocation of the 1996 Forum lists (`Constituency.forum`, `is_forum_election`).
 *
 * Pure: no DOM. The candidates come from the shared summary (core election-domain.mjs
 * summarizeResult: names, parties, colours, each candidate's total at each count, the
 * non-transferable rows); everything else is derived here from the totals, never from a row's
 * status or `Occurred_On_Count`, which sources write in different conventions:
 *   - a donor at a stage is a candidate whose total falls: a surplus when they held the quota or
 *     more before it, an exclusion when they fall to nothing; a candidate whose column stops (the
 *     Dáil and Wikipedia sheets) passed everything on at that stage, or, when elected, has a
 *     surplus waiting. A stage with gains and no donor passed on a waiting surplus, the largest
 *     first (the rule of the count: NI 2001 Order Sch 1 r.44G(1); Electoral Act 1992 s.121(9));
 *   - elected at stage N: the stage at whose end the candidate reached the quota (r.44E(3);
 *     s.120(2)), else, for a candidate the source returns without it, the stage the source gives
 *     or the last one ("deemed elected", r.44J; s.124);
 *   - excluded (the owner's rule, 28 Nov 2026): a candidate, or several together, is excluded at
 *     the stage at whose end their votes fall below the next candidate's, so the stage that
 *     passes their votes on is the one after, headed "Exclusion of A, B". A candidate still in
 *     the count when the seats are filled is "not elected", never excluded;
 *   - non-transferable: the source's figure for the stage where it gives one, else what was
 *     passed on less what was received (NI: no further preference, or value lost to rounding;
 *     Ireland: "non-transferable papers not effective").
 * Several candidates passing votes on at once (a bulk exclusion) give no split by source: their
 * votes travel as one parcel, and no candidate-to-candidate figure is invented.
 *
 * The labels follow each statute's word: "Stage" for Northern Ireland bodies, "Count" for Irish
 * ones (the election-bodies registry's jurisdiction), and "Seat" for a D'Hondt allocation.
 * Every phrase is a pattern of TRANSFERS_TEXT, keyed for translation in the i18n string files.
 */
import { NEUTRAL_PARTY_COLOUR, normalizeName, parseNumber, resolvePartyColour, summarizeResult } from '../../../core/src/election-domain.mjs';
import { divisor } from '../../../core/src/apportionment.mjs';
import { siteNumber } from '../../../core/src/format.js';
import electionBodies from '../../../registries/src/browser/election-bodies.mjs';

/**
 * @typedef {'stage' | 'count' | 'seat'} CountUnit
 * @typedef {'first' | 'surplus' | 'exclusion' | 'mixed' | 'unrecorded' | 'quiet' | 'seat'} TransferStageKind
 * @typedef {'stv' | 'dhondt' | 'none'} TransfersKind
 * @typedef {'continuing' | 'elected' | 'excluded'} TransferStanding
 * @typedef {{ id: string, amount: number }} TransferAmount
 * @typedef {{
 *   id: string, name: string, party: string, colour: string,
 *   totals: number[],
 *   firstPrefs: number,
 *   elected: boolean,
 *   electedAt: number | null,
 *   reachedQuota: boolean,
 *   excludedAt: number | null,
 *   seats: number[]
 * }} TransferCandidate
 * @typedef {{
 *   index: number, number: number, kind: TransferStageKind,
 *   surpluses: TransferAmount[], exclusions: TransferAmount[], unknown: TransferAmount[], gains: TransferAmount[],
 *   distributed: number, received: number, nonTransferable: number, ntRecorded: boolean,
 *   elected: string[], excluded: string[], deferred: TransferAmount[],
 *   threshold: number | null, divisorUsed: number | null
 * }} TransferStage
 * @typedef {{
 *   kind: TransfersKind,
 *   unit: CountUnit,
 *   constituency: string,
 *   jurisdiction: 'ni' | 'ireland',
 *   quota: number | null,
 *   seats: number | null,
 *   validPoll: number | null,
 *   fractional: boolean,
 *   paperValue: number,
 *   candidates: TransferCandidate[],
 *   stages: TransferStage[],
 *   nonTransferable: number[],
 *   maxTotal: number,
 *   seatMismatch: boolean
 * }} TransfersModel
 * @typedef {{
 *   payload: unknown,
 *   constituency?: string | undefined,
 *   bodySlug?: string | undefined,
 *   body?: string | undefined
 * }} TransfersInput
 */

/** Every phrase the transfers view writes: a pattern each, keyed in the i18n string files (R10). */
export const TRANSFERS_TEXT = Object.freeze({ // arch-ok R6: elected and excluded here are phrase keys of the view's text (R10 patterns), not status values
  stageN: 'Stage {n}',
  countN: 'Count {n}',
  seatN: 'Seat {n}',
  stageNofM: 'Stage {n} of {m}',
  countNofM: 'Count {n} of {m}',
  seatNofM: 'Seat {n} of {m}',
  first: 'First preferences',
  surplus: "Transfer of {name}'s surplus",
  surpluses: 'Transfer of the surpluses of {names}',
  exclusion: 'Exclusion of {names}',
  unrecorded: 'Not recorded whose votes were transferred',
  quiet: 'No votes transferred',
  seatTo: '{name}: {votes} ÷ {d}',
  quota: 'Quota {n}',
  quotient: 'Highest average {n}',
  nonTransferable: 'Non-transferable',
  elected: 'Elected',
  excluded: 'Excluded',
  notElected: 'Not elected',
  electedNoQuota: 'Elected without reaching the quota',
  transferred: '{n} transferred',
  ntAtStage: '{n} non-transferable',
  seatsWon: '{n} seats',
  seatWon: '1 seat',
  ntNi: 'Non-transferable: no further preference for a continuing candidate, or value lost by rounding transfer values down.',
  ntIreland: 'Non-transferable papers not effective: no further preference for a continuing candidate.',
  paperValues: 'Totals are values: each ballot paper counts 1,000.',
  pooled: "The source gives each candidate's gain, not whose votes it came from, so these votes travel as one parcel.",
  deferredStage: "{name}'s surplus of {n} was not transferred at this stage.",
  deferredCount: "{name}'s surplus of {n} was not transferred at this count.",
  dhondt: "Seats allocated by the D'Hondt method: each list's votes are divided by one more than the seats it has won, and the highest average takes the next seat.",
  seatMismatch: 'The seats worked out here differ from the seats the source records.',
  noCount: 'No count figures are recorded for this contest.',
  // The controls (packages/map/src/stv-transfers.mjs).
  region: 'Transfers: {name}',
  controls: 'Transfers controls',
  restart: 'Restart',
  previous: 'Previous',
  next: 'Next',
  play: 'Play',
  pause: 'Pause',
  view: 'View',
  viewStages: 'Stages',
  viewFlow: 'Flow',
  downloadSvg: 'Download SVG',
  downloadPng: 'Download PNG',
  flowLabel: 'Every transfer of the count, stage by stage: {name}',
  tableCaption: 'Votes at the end of each stage: {name}',
  tableCaptionCount: 'Votes at the end of each count: {name}',
  tableCaptionSeat: 'Highest averages for each seat: {name}',
  keys: 'Keys: Space plays or pauses, the arrow keys step, Home and End go to the first and last.',
});

/** Below this a fractional vote is rounding, not a transfer. */
const EPS = 0.005;
/** @param {number} v */
const round2 = (v) => Math.round(v * 100) / 100;

/**
 * A pattern with its values put in; a value missing from `params` leaves its placeholder.
 * @param {string} pattern @param {Record<string, string | number>} params
 */
export function fillTransfersText(pattern, params) {
  return pattern.replace(/\{([a-zA-Z0-9_]+)\}/g, (all, key) => (params[key] === undefined ? all : String(params[key])));
}

/**
 * The word a body's statute counts in: 'count' for the bodies the election-bodies registry places
 * in Ireland (the Dáil, the Seanad, the President, Irish local and European elections), else
 * 'stage' (the Northern Ireland bodies' rules: "stage of the count").
 * @param {{ bodySlug?: string | undefined, body?: string | undefined }} where
 * @returns {'ni' | 'ireland'}
 */
export function transfersJurisdiction({ bodySlug, body } = {}) {
  /** @type {Record<string, { jurisdiction?: string, name?: string }>} */
  const bodies = electionBodies;
  const slug = String(bodySlug || '');
  if (slug && bodies[slug]?.jurisdiction === 'ireland') return 'ireland';
  // Irish bodies filed under another slug (ireland-european, the party contests): their name.
  if (/^ireland-/.test(slug)) return 'ireland';
  const name = normalizeName(body);
  if (name && Object.values(bodies).some((entry) => entry.jurisdiction === 'ireland' && normalizeName(entry.name) === name)) return 'ireland';
  if (/\(ireland\)/i.test(String(body || ''))) return 'ireland';
  return 'ni';
}

/**
 * A vote total as the view writes it: whole numbers grouped, fractions to two places (NI
 * transfer values), as the count sheets print them.
 * @param {number | null | undefined} value
 */
export function formatTransferVotes(value) {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n)) return '';
  const r = round2(n);
  return Number.isInteger(r) ? siteNumber(r) : siteNumber(r, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * The contest's count, stage by stage, from its payload.
 * @param {TransfersInput} input
 * @returns {TransfersModel}
 */
export function buildTransfersModel(input) {
  const payload = /** @type {import('../../../core/src/election-domain.mjs').RawResult | null} */ (input?.payload && typeof input.payload === 'object' ? input.payload : null);
  const summary = summarizeResult(payload, input?.constituency || '');
  const jurisdiction = transfersJurisdiction(input || {});
  const source = /** @type {{ is_forum_election?: unknown, forum?: { rows?: unknown[] } | null } | undefined} */ (payload?.Constituency);
  const forumRows = Array.isArray(source?.forum?.rows) ? source.forum.rows : null;
  const base = {
    constituency: String(summary.constituency || input?.constituency || ''),
    jurisdiction,
    seats: summary.seatsTotal ?? null,
    validPoll: summary.validPoll ?? null,
  };
  if (forumRows && (source?.is_forum_election || forumRows.length)) return buildDhondtModel(forumRows, base);
  return buildStvModel(summary, base);
}

/**
 * @typedef {{ constituency: string, jurisdiction: 'ni' | 'ireland', seats: number | null, validPoll: number | null }} ModelBase
 */

/** @param {ModelBase} base @returns {TransfersModel} */
function emptyModel(base) {
  return {
    ...base, kind: 'none', unit: base.jurisdiction === 'ireland' ? 'count' : 'stage', quota: null, fractional: false, paperValue: 1,
    candidates: [], stages: [], nonTransferable: [], maxTotal: 0, seatMismatch: false,
  };
}

/** @param {Partial<TransferStage> & { index: number, number: number, kind: TransferStageKind }} fields @returns {TransferStage} */
function stageRecord(fields) {
  // arch-ok R6: elected and excluded are a stage record's own fields (the candidates elected and excluded at it), not status values
  return {
    surpluses: [], exclusions: [], unknown: [], gains: [], distributed: 0, received: 0, nonTransferable: 0, ntRecorded: false,
    elected: [], excluded: [], deferred: [], threshold: null, divisorUsed: null, ...fields,
  };
}

/**
 * @param {ReturnType<typeof summarizeResult>} summary
 * @param {ModelBase} base
 * @returns {TransfersModel}
 */
function buildStvModel(summary, base) {
  const unit = base.jurisdiction === 'ireland' ? 'count' : 'stage';
  const sourceCandidates = (summary.candidates || []).filter((c) => Array.isArray(c.counts) && c.counts.length);
  const numbers = [...new Set(sourceCandidates.flatMap((c) => (c.counts || []).map((k) => Number(k.count)).filter((n) => Number.isFinite(n) && n > 0)))].sort((a, b) => a - b);
  if (!sourceCandidates.length || !numbers.length) return emptyModel(base);
  const quota = summary.quota && summary.quota > 0 ? summary.quota : null;
  const S = numbers.length;
  const last = S - 1;

  /** Each candidate's recorded total at each stage (null where the source has none). */
  const raw = sourceCandidates.map((c) => {
    /** @type {Map<number, number | null>} */
    const byNumber = new Map((c.counts || []).map((k) => [Number(k.count), k.total === null || k.total === undefined ? null : Number(k.total)]));
    return numbers.map((n) => {
      const v = byNumber.get(n);
      return v === undefined || v === null || !Number.isFinite(v) ? null : v;
    });
  });
  // The flow of votes cannot be drawn from a first count that is not all known.
  if (sourceCandidates.some((c, i) => raw[i]?.[0] === null && (c.firstPrefs ?? null) === null)) return emptyModel(base);
  const lastRecorded = raw.map((row) => row.reduce((at, v, i) => (v !== null ? i : at), -1));
  /** @type {TransferCandidate[]} */
  const candidates = sourceCandidates.map((c, ci) => ({
    id: String(c.id ?? `c${ci}`),
    name: String(c.name || ''),
    party: String(c.party || ''),
    colour: resolvePartyColour(c.party, c.colour) || NEUTRAL_PARTY_COLOUR,
    totals: new Array(S).fill(0),
    firstPrefs: Number(raw[ci]?.[0] ?? c.firstPrefs ?? 0) || 0,
    elected: Boolean(c.elected),
    electedAt: null,
    reachedQuota: false,
    excludedAt: null,
    seats: [],
  }));
  const sourceElectedAt = sourceCandidates.map((c) => {
    const at = numbers.indexOf(Number(c.electedAt));
    return at >= 0 ? at : null;
  });

  /** The source's non-transferable figures by count number. */
  /** @type {Map<number, { total: number | null, transfers: number | null }>} */
  const ntByNumber = new Map();
  for (const row of /** @type {Array<{ count?: unknown, total?: unknown, transfers?: unknown }>} */ (summary['nonTransferable'] || [])) {
    const n = Number(row?.count);
    if (!Number.isFinite(n)) continue;
    ntByNumber.set(n, { total: parseNumber(row?.total), transfers: parseNumber(row?.transfers) });
  }

  const cur = candidates.map((_, ci) => raw[ci]?.[0] ?? 0);
  /** @type {Array<TransferStanding>} */
  const standing = candidates.map(() => 'continuing');
  /** @type {TransferStage[]} */
  const stages = [];
  const atQuota = (/** @type {number} */ v) => quota !== null && v >= quota - EPS;

  for (let i = 0; i < S; i += 1) {
    const number = /** @type {number} */ (numbers[i]);
    if (i === 0) {
      candidates.forEach((c, ci) => { c.totals[0] = round2(cur[ci] ?? 0); });
      stages.push(stageRecord({ index: 0, number, kind: 'first' }));
    } else {
      const stage = stageRecord({ index: i, number, kind: 'quiet' });
      /** @type {number[]} */
      const next = [...cur];
      candidates.forEach((c, ci) => {
        const prev = cur[ci] ?? 0;
        const r = raw[ci]?.[i] ?? null;
        if (r === null) {
          // The column stops: an excluded candidate's votes all move now; an elected one's surplus waits.
          if (prev > EPS && standing[ci] !== 'elected' && !c.elected && (lastRecorded[ci] ?? -1) < i) {
            stage.exclusions.push({ id: c.id, amount: round2(prev) });
            next[ci] = 0;
          }
          return;
        }
        const d = r - prev;
        next[ci] = r;
        if (d > EPS) stage.gains.push({ id: c.id, amount: round2(d) });
        else if (d < -EPS) {
          if (standing[ci] === 'elected' || atQuota(prev)) stage.surpluses.push({ id: c.id, amount: round2(-d) });
          else if (r <= EPS) stage.exclusions.push({ id: c.id, amount: round2(prev) });
          else stage.unknown.push({ id: c.id, amount: round2(-d) });
        }
      });
      const gained = stage.gains.reduce((s, g) => s + g.amount, 0);
      if (!stage.surpluses.length && !stage.exclusions.length && !stage.unknown.length && gained > EPS) {
        // Gains no loss explains: a waiting surplus moved, the largest first.
        const waiting = candidates
          .map((c, ci) => ({ c, ci, amount: quota !== null && standing[ci] === 'elected' ? round2((cur[ci] ?? 0) - quota) : 0 }))
          .filter((w) => w.amount > EPS)
          .sort((a, b) => b.amount - a.amount);
        let covered = 0;
        for (const w of waiting) {
          stage.surpluses.push({ id: w.c.id, amount: w.amount });
          next[w.ci] = /** @type {number} */ (quota);
          covered += w.amount;
          if (covered >= gained - 0.5) break;
        }
      }
      stage.distributed = round2([...stage.surpluses, ...stage.exclusions, ...stage.unknown].reduce((s, x) => s + x.amount, 0));
      stage.received = round2(gained);
      const nt = ntByNumber.get(number);
      const prevNt = ntByNumber.get(/** @type {number} */ (numbers[i - 1]));
      if (nt && nt.transfers !== null && nt.transfers !== 0) { stage.nonTransferable = nt.transfers; stage.ntRecorded = true; }
      else if (nt && nt.total !== null && prevNt && prevNt.total !== null) { stage.nonTransferable = nt.total - prevNt.total; stage.ntRecorded = true; }
      else if (nt && nt.total !== null && !prevNt && i === 1) { stage.nonTransferable = nt.total; stage.ntRecorded = true; }
      else stage.nonTransferable = stage.distributed - stage.received;
      stage.nonTransferable = round2(Math.max(0, stage.nonTransferable));
      stage.kind = stageKind(stage);
      next.forEach((v, ci) => { cur[ci] = v; });
      candidates.forEach((c, ci) => { c.totals[i] = round2(cur[ci] ?? 0); });
      for (const x of stage.exclusions) {
        const ci = candidates.findIndex((c) => c.id === x.id);
        standing[ci] = 'excluded';
        // Excluded at the end of the stage before the one that passes their votes on.
        const cand = /** @type {TransferCandidate} */ (candidates[ci]);
        cand.excludedAt = i - 1;
        /** @type {TransferStage} */ (stages[i - 1]).excluded.push(cand.id);
      }
      stages.push(stage);
    }
    // Elected at the end of this stage: reached the quota.
    const stage = /** @type {TransferStage} */ (stages[i]);
    candidates.forEach((c, ci) => {
      if (standing[ci] !== 'continuing') return;
      if (atQuota(cur[ci] ?? 0)) {
        standing[ci] = 'elected';
        c.elected = true;
        c.reachedQuota = true;
        c.electedAt = i;
        stage.elected.push(c.id);
      }
    });
  }
  // Returned without reaching the quota (the last vacancies): at the stage the source gives, else the last.
  candidates.forEach((c, ci) => {
    if (!c.elected || c.electedAt !== null) return;
    const at = sourceElectedAt[ci] ?? null;
    c.electedAt = at !== null && (c.excludedAt === null || at <= c.excludedAt) ? at : last;
    /** @type {TransferStage} */ (stages[c.electedAt]).elected.push(c.id);
  });
  // A candidate the count excluded can't also be elected (a source's status disagreeing with its figures).
  candidates.forEach((c) => {
    if (c.excludedAt !== null && c.elected && !c.reachedQuota) {
      c.elected = false;
      const list = /** @type {TransferStage} */ (stages[/** @type {number} */ (c.electedAt)]).elected;
      list.splice(list.indexOf(c.id), 1);
      c.electedAt = null;
    }
  });
  // Surpluses waiting while another stage ran (deferred: r.44F(10); s.121(8)).
  for (let i = 1; i < S; i += 1) {
    const stage = /** @type {TransferStage} */ (stages[i]);
    if (stage.kind !== 'exclusion' || quota === null) continue;
    for (const c of candidates) {
      if (c.electedAt === null || c.electedAt >= i || !c.reachedQuota) continue;
      const held = c.totals[i - 1] ?? 0;
      if (held - quota > EPS) stage.deferred.push({ id: c.id, amount: round2(held - quota) });
    }
  }
  stages.forEach((s) => { s.threshold = quota; });
  const ntCumulative = cumulativeNonTransferable(stages, ntByNumber, numbers);
  const totals = candidates.flatMap((c) => c.totals);
  const fractional = totals.some((v) => Math.abs(v - Math.round(v)) > EPS) || ntCumulative.some((v) => Math.abs(v - Math.round(v)) > EPS);
  const paperValue = isPaperValueCount(candidates, quota) ? 1000 : 1;
  return {
    ...base,
    kind: 'stv',
    unit,
    quota,
    fractional,
    paperValue,
    candidates,
    stages,
    nonTransferable: ntCumulative,
    maxTotal: Math.max(quota || 0, ...totals, 0),
    seatMismatch: false,
  };
}

/** @param {TransferStage} stage @returns {TransferStageKind} */
function stageKind(stage) {
  if (stage.surpluses.length && stage.exclusions.length) return 'mixed';
  if (stage.surpluses.length) return 'surplus';
  if (stage.exclusions.length) return 'exclusion';
  if (stage.unknown.length || stage.gains.length) return 'unrecorded';
  return 'quiet';
}

/**
 * The non-transferable votes set aside by the end of each stage: the source's running total
 * where it gives one, else the sum of each stage's figure.
 * @param {TransferStage[]} stages
 * @param {Map<number, { total: number | null, transfers: number | null }>} ntByNumber
 * @param {number[]} numbers
 */
function cumulativeNonTransferable(stages, ntByNumber, numbers) {
  let running = 0;
  return stages.map((s, i) => {
    const recorded = ntByNumber.get(/** @type {number} */ (numbers[i]))?.total;
    running = recorded !== null && recorded !== undefined ? recorded : running + (i ? s.nonTransferable : 0);
    return round2(running);
  });
}

/**
 * A Seanad panel count (Seanad Electoral (Panel Members) Act 1947, Second Schedule r.4): every
 * paper is worth 1,000, so every first-preference total is a multiple of 1,000, as is the quota
 * plus or minus one.
 * @param {TransferCandidate[]} candidates @param {number | null} quota
 */
function isPaperValueCount(candidates, quota) {
  if (!quota || quota < 1000) return false;
  const firsts = candidates.map((c) => c.firstPrefs).filter((v) => v > 0);
  return firsts.length > 1 && firsts.every((v) => v % 1000 === 0);
}

/**
 * The 1996 Forum: each list's votes and the seats D'Hondt gives them, one seat a stage. The
 * divisors are the shared apportionment's (core apportionment.mjs); ties go to the list with more
 * votes, then the earlier list, as there.
 * @param {unknown[]} rows
 * @param {ModelBase} base
 * @returns {TransfersModel}
 */
function buildDhondtModel(rows, base) {
  const lists = rows.map((row, i) => {
    const r = /** @type {{ party?: unknown, votes?: unknown, allocated_seats?: unknown }} */ (row || {});
    const party = String(r.party || '');
    return { id: `list-${i + 1}-${normalizeName(party) || 'list'}`, party, votes: Number(parseNumber(r.votes) || 0), recorded: Number(parseNumber(r.allocated_seats) || 0) };
  }).filter((l) => l.votes > 0);
  const seats = base.seats && base.seats > 0 ? base.seats : lists.reduce((s, l) => s + l.recorded, 0);
  if (!lists.length || !seats) return emptyModel(base);
  /** @type {TransferCandidate[]} */
  const candidates = lists.map((l) => ({
    id: l.id, name: l.party, party: l.party, colour: resolvePartyColour(l.party) || NEUTRAL_PARTY_COLOUR,
    totals: [], firstPrefs: l.votes, elected: false, electedAt: null, reachedQuota: false, excludedAt: null, seats: [],
  }));
  const held = lists.map(() => 0);
  /** @type {TransferStage[]} */
  const stages = [];
  for (let s = 0; s < seats; s += 1) {
    let best = -1;
    lists.forEach((l, li) => {
      if (best < 0) { best = li; return; }
      const b = /** @type {(typeof lists)[number]} */ (lists[best]);
      const lhs = l.votes * divisor('dhondt', held[best] ?? 0);
      const rhs = b.votes * divisor('dhondt', held[li] ?? 0);
      if (lhs > rhs) best = li;
    });
    candidates.forEach((c, ci) => { c.totals.push(round2((lists[ci]?.votes ?? 0) / divisor('dhondt', held[ci] ?? 0))); });
    const winner = /** @type {TransferCandidate} */ (candidates[best]);
    const d = divisor('dhondt', held[best] ?? 0);
    held[best] = (held[best] ?? 0) + 1;
    candidates.forEach((c, ci) => { c.seats.push(held[ci] ?? 0); });
    if (!winner.elected) { winner.elected = true; winner.electedAt = s; }
    stages.push(stageRecord({ index: s, number: s + 1, kind: 'seat', elected: [winner.id], threshold: winner.totals[s] ?? null, divisorUsed: d }));
  }
  const seatMismatch = lists.some((l, li) => l.recorded !== (held[li] ?? 0));
  return {
    ...base,
    kind: 'dhondt',
    unit: 'seat',
    seats,
    quota: null,
    fractional: candidates.some((c) => c.totals.some((v) => Math.abs(v - Math.round(v)) > EPS)),
    paperValue: 1,
    candidates,
    stages,
    nonTransferable: stages.map(() => 0),
    maxTotal: Math.max(...lists.map((l) => l.votes)),
    seatMismatch,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Labels                                                                                     */
/* ------------------------------------------------------------------------------------------ */

/** @param {TransfersModel} model @param {string} id */
export function transferCandidateName(model, id) {
  return model.candidates.find((c) => c.id === id)?.name || '';
}

/**
 * A stage's heading in two parts: its number ("Stage 3", "Count 3", "Seat 3") and what it did
 * ("Exclusion of Eoin MacNeill", "Transfer of Naomi Long's surplus").
 * @param {TransfersModel} model @param {number} index
 * @returns {{ number: string, action: string, full: string }}
 */
export function transferStageHeading(model, index) {
  const stage = model.stages[index];
  const pattern = model.unit === 'seat' ? TRANSFERS_TEXT.seatN : model.unit === 'count' ? TRANSFERS_TEXT.countN : TRANSFERS_TEXT.stageN;
  if (!stage) return { number: '', action: '', full: '' };
  const number = fillTransfersText(pattern, { n: stage.number });
  const names = (/** @type {TransferAmount[]} */ list) => list.map((x) => transferCandidateName(model, x.id)).join(', ');
  /** @type {string} */
  let action;
  switch (stage.kind) {
    case 'first': action = TRANSFERS_TEXT.first; break;
    case 'surplus': action = stage.surpluses.length === 1
      ? fillTransfersText(TRANSFERS_TEXT.surplus, { name: transferCandidateName(model, /** @type {TransferAmount} */ (stage.surpluses[0]).id) })
      : fillTransfersText(TRANSFERS_TEXT.surpluses, { names: names(stage.surpluses) });
      break;
    case 'exclusion': action = fillTransfersText(TRANSFERS_TEXT.exclusion, { names: names(stage.exclusions) }); break;
    case 'mixed': action = `${stage.surpluses.length === 1
      ? fillTransfersText(TRANSFERS_TEXT.surplus, { name: transferCandidateName(model, /** @type {TransferAmount} */ (stage.surpluses[0]).id) })
      : fillTransfersText(TRANSFERS_TEXT.surpluses, { names: names(stage.surpluses) })}; ${fillTransfersText(TRANSFERS_TEXT.exclusion, { names: names(stage.exclusions) })}`;
      break;
    case 'unrecorded': action = TRANSFERS_TEXT.unrecorded; break;
    case 'seat': {
      const winner = model.candidates.find((c) => c.id === stage.elected[0]);
      action = winner ? fillTransfersText(TRANSFERS_TEXT.seatTo, { name: winner.name, votes: formatTransferVotes(winner.firstPrefs), d: stage.divisorUsed ?? 1 }) : '';
      break;
    }
    default: action = TRANSFERS_TEXT.quiet;
  }
  return { number, action, full: action ? `${number}: ${action}` : number };
}

/**
 * "Stage 3 of 11" (the slider's value text).
 * @param {TransfersModel} model @param {number} index
 */
export function transferStagePosition(model, index) {
  const pattern = model.unit === 'seat' ? TRANSFERS_TEXT.seatNofM : model.unit === 'count' ? TRANSFERS_TEXT.countNofM : TRANSFERS_TEXT.stageNofM;
  return fillTransfersText(pattern, { n: model.stages[index]?.number ?? index + 1, m: model.stages[model.stages.length - 1]?.number ?? model.stages.length });
}

/**
 * Where each candidate stands at the end of a stage.
 * @param {TransferCandidate} c @param {number} index
 * @returns {TransferStanding}
 */
export function transferStandingAt(c, index) {
  if (c.electedAt !== null && c.electedAt <= index) return 'elected';
  if (c.excludedAt !== null && c.excludedAt <= index) return 'excluded';
  return 'continuing';
}

/**
 * The status word for a candidate at the end of a stage: "Elected", "Excluded", or nothing while
 * they are in the count; at the last stage a continuing candidate is "Not elected".
 * @param {TransfersModel} model @param {TransferCandidate} c @param {number} index
 */
export function transferStatusText(model, c, index) {
  const s = transferStandingAt(c, index);
  if (s === 'elected') return model.kind === 'stv' && !c.reachedQuota ? TRANSFERS_TEXT.electedNoQuota : TRANSFERS_TEXT.elected;
  if (s === 'excluded') return TRANSFERS_TEXT.excluded;
  if (model.kind === 'stv' && index === model.stages.length - 1) return TRANSFERS_TEXT.notElected;
  return '';
}

/**
 * The plain notes of a stage: what was transferred, what was not, a parcel of several donors,
 * a surplus left waiting.
 * @param {TransfersModel} model @param {number} index
 * @returns {string[]}
 */
export function transferStageNotes(model, index) {
  const stage = model.stages[index];
  if (!stage || model.kind !== 'stv' || index === 0) return [];
  /** @type {string[]} */
  const out = [];
  if (stage.distributed > EPS) out.push(fillTransfersText(TRANSFERS_TEXT.transferred, { n: formatTransferVotes(stage.distributed) }));
  if (stage.nonTransferable > EPS) out.push(fillTransfersText(TRANSFERS_TEXT.ntAtStage, { n: formatTransferVotes(stage.nonTransferable) }));
  if (stage.surpluses.length + stage.exclusions.length + stage.unknown.length > 1) out.push(TRANSFERS_TEXT.pooled);
  for (const d of stage.deferred) {
    out.push(fillTransfersText(model.unit === 'count' ? TRANSFERS_TEXT.deferredCount : TRANSFERS_TEXT.deferredStage, { name: transferCandidateName(model, d.id), n: formatTransferVotes(d.amount) }));
  }
  return out;
}

/**
 * The notes on the whole count: what non-transferable means under this regime, Seanad values,
 * the D'Hondt rule.
 * @param {TransfersModel} model
 * @returns {string[]}
 */
export function transfersModelNotes(model) {
  if (model.kind === 'dhondt') return [TRANSFERS_TEXT.dhondt, ...(model.seatMismatch ? [TRANSFERS_TEXT.seatMismatch] : [])];
  if (model.kind !== 'stv') return [TRANSFERS_TEXT.noCount];
  /** @type {string[]} */
  const out = [];
  if (model.nonTransferable.some((v) => v > EPS)) out.push(model.jurisdiction === 'ireland' ? TRANSFERS_TEXT.ntIreland : TRANSFERS_TEXT.ntNi);
  if (model.paperValue === 1000) out.push(TRANSFERS_TEXT.paperValues);
  return out;
}

/**
 * The order the rows stand in at the end of a stage: the elected first, in the order they were
 * elected; then those still in the count, most votes first; then the excluded, the latest first.
 * @param {TransfersModel} model @param {number} index
 * @returns {string[]} candidate ids
 */
export function transferRowOrder(model, index) {
  const rank = (/** @type {TransferCandidate} */ c) => {
    const s = transferStandingAt(c, index);
    return s === 'elected' ? 0 : s === 'excluded' ? 2 : 1;
  };
  return [...model.candidates]
    .sort((a, b) => rank(a) - rank(b)
      || (rank(a) === 0 && model.kind === 'stv' ? (a.electedAt ?? 0) - (b.electedAt ?? 0) : 0)
      || (rank(a) === 2 ? (b.excludedAt ?? 0) - (a.excludedAt ?? 0) : 0)
      || (b.totals[index] ?? 0) - (a.totals[index] ?? 0)
      || b.firstPrefs - a.firstPrefs)
    .map((c) => c.id);
}

/**
 * Every transfer of the count as links between parcels and candidates: what the flow view draws.
 * A stage with one donor links the donor to each candidate who gained; a stage with several
 * (a bulk exclusion) links each donor to its parcel and the parcel on, so no split is invented.
 * @param {TransfersModel} model
 * @returns {Array<{ stage: number, from: string[], gains: TransferAmount[], nonTransferable: number, amounts: TransferAmount[] }>}
 */
export function transferParcels(model) {
  if (model.kind !== 'stv') return [];
  return model.stages.slice(1)
    .filter((s) => s.distributed > EPS || s.received > EPS)
    .map((s) => {
      const amounts = [...s.surpluses, ...s.exclusions, ...s.unknown];
      return { stage: s.index, from: amounts.map((a) => a.id), gains: s.gains, nonTransferable: s.nonTransferable, amounts };
    });
}
