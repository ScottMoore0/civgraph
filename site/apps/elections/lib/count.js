/**
 * The count sheet of one contest, from the elections API's candidates (each with its counts:
 * [{ count, total, transfers, status }]) and the contest row. Pure (no DOM):
 * unit test elections-app-lib.test.mjs.
 *
 * Kinds (docs/tasks/elections-app-data-audit.md, "What each view can show"):
 *   'stages'    real stage-by-stage totals: the full sheet, transfers and the flow diagram;
 *   'order'     the count at which each candidate was elected or excluded, but totals padded
 *               unchanged across stages (some Irish sources): first preferences plus the order;
 *   'ballots'   repeated ballots: fresh votes on fewer names, nothing transferred;
 *   'single'    one round of votes (first past the post, or a one-count STV result);
 *   'unopposed' no poll: the members returned unopposed (packages/core/src/unopposed.mjs);
 *   'none'      no votes recorded and not known to be unopposed ("votes not recorded").
 * (state-machines.js SHEET_KINDS, EL-12; whether a contest was unopposed is core's one rule.)
 */
import { candidateReturnWithoutPoll, contestPollStatus, missingFirstPrefs } from '../../../pkg/core/src/unopposed.mjs';
import { contestStages, electionOrder } from '../../../pkg/core/src/stv-stages.mjs';
import { nonTransferableNoteFor, paperValueFor, votingSystemsWithTransfers } from '../../../pkg/registries/src/browser/election-type-names.mjs';
import { contestCountWord } from '../../../pkg/core/src/contest-outcomes.mjs';
import { printedLabelBeside } from '../../../pkg/core/src/party-names.mjs';
import { ballotsOf } from '../../../pkg/core/src/repeated-ballots.mjs';
import { num } from './format.js';

/**
 * @typedef {{ count: number, total: number | null, transfers: number | null, status: string }} Cell
 * @typedef {{ id: string, name: string, nameAsPrinted: string | null, party: string, partyAsPrinted: string | null, partyId: string | null, colour: string, personId: string | null, personSlug: string | null,
 *   firstPrefs: number | null, finalVotes: number | null, elected: boolean, unopposed: boolean, autoReturned: boolean,
 *   electedAt: number | null, excludedAt: number | null, status: string, cells: Cell[],
 *   electedOrder: number | null, electedOrderBasis: 'source' | 'derived' | null }} SheetRow
 * @typedef {{ id: string, name: string, party: string, colour: string, amount: number }} Flow
 * @typedef {import('../state-machines.js').SheetKind} SheetKind
 * @typedef {import('../state-machines.js').StageKind} StageKind
 */

/**
 * @param {Array<Record<string, unknown>>} candidates  the API's candidates (each with its counts)
 * The stages a candidate was elected and excluded at are read by the shared rules
 * (packages/core/src/stv-stages.mjs, owner 28 Nov 2026) wherever the sheet has real stages:
 * elected at the stage they reached the quota, excluded at the stage at whose end they were
 * lowest, and a candidate still holding votes when the count ended is not excluded. `word` is the
 * body's word for one round of the count ('count' or 'stage', the election-types registry).
 *
 * Also (owner, 28 Nov 2026): each elected candidate's order of election (the source's, else derived
 * from the count where unambiguous: electedOrderBasis); the note the non-transferable row carries
 * (`ntNote`); and where a ballot paper is worth more than one vote in the printed figures (the
 * Seanad panels, 1,000), the figures as votes, the value divided out, unless `showValues`.
 * @param {{ quota?: unknown, validPoll?: unknown, seatsTotal?: unknown, nonTransferable?: unknown, contestStatus?: unknown, bodySlug?: unknown, votingSystem?: unknown, name?: unknown, showValues?: boolean, ballots?: unknown }} contest  the contest row as the API gives it, the election's body, the contest's name (its count word: core contestCountWord) and the contest's system
 */
export function countSheet(candidates, contest = {}) {
  const paper = paperValueFor({ bodySlug: contest.bodySlug, votingSystem: contest.votingSystem, contest: contest.name, validPoll: contest.validPoll });
  const scale = paper > 1 && !contest.showValues ? paper : 1;
  /** @param {number | null} v */
  const scaled = (v) => (v === null || scale === 1 ? v : v / scale);
  // The stage rules read the figures as printed: their margin for rounding (STAGE_EPS) is a part of
  // a vote, and on a Seanad panel's figures divided by 1,000 it would take 118,000 for a quota of 118,001.
  /** @param {Cell[]} cells */
  const printed = (cells) => (scale === 1 ? cells : cells.map((k) => ({ ...k, total: k.total === null ? null : k.total * scale, transfers: k.transfers === null ? null : k.transfers * scale })));
  const stageSet = new Set();
  /** @type {SheetRow[]} */
  const rows = (candidates || []).map((c) => {
    /** @type {Cell[]} */
    const cells = (Array.isArray(c['counts']) ? c['counts'] : []).map((/** @type {Record<string, unknown>} */ k) => ({
      count: Number(k['count']), total: scaled(num(k['total'])), transfers: scaled(num(k['transfers'])), status: String(k['status'] || ''),
    })).filter((/** @type {Cell} */ k) => Number.isFinite(k.count)).sort((/** @type {Cell} */ a, /** @type {Cell} */ b) => a.count - b.count);
    for (const k of cells) if (k.total !== null) stageSet.add(k.count);
    // packages/core/src/unopposed.mjs (QA H4): an "Elected unopposed" or auto-returned (Ceann
    // Comhairle) seat had no poll; 252 older rows carry 0 votes for it.
    const returned = candidateReturnWithoutPoll(c);
    const unopposed = returned === 'unopposed';
    const autoReturned = returned === 'auto-returned';
    const noPoll = returned !== null;
    return {
      id: String(c['id'] ?? c['name']),
      // The cleaned name where the records build made one (displayName: the pre-1973 NI councils'
      // printed names, decision O5), else the name; the name as printed stays beside it where it
      // differs (lib/party.js nameAsPrintedHtml).
      name: String(c['displayName'] || c['name'] || ''),
      nameAsPrinted: c['nameAsPrinted'] ? String(c['nameAsPrinted']).trim() || null : null,
      // The merged party (the records' party resolver, owner O3), else the label; the label as
      // printed stays beside it where it differs (lib/party.js asPrintedHtml).
      party: String(c['partyName'] || c['party'] || 'No party recorded'),
      partyAsPrinted: c['partyName'] || c['partyAsPrinted'] ? printedLabelBeside(c) || null : null,
      partyId: c['partyId'] ? String(c['partyId']) : null,
      colour: String(c['colour'] || ''),
      personId: c['personId'] ? String(c['personId']) : null,
      personSlug: c['personSlug'] ? String(c['personSlug']) : null,
      firstPrefs: noPoll && !num(c['firstPrefs']) ? null : scaled(num(c['firstPrefs'])),
      finalVotes: scaled(num(c['finalVotes'])),
      elected: c['elected'] === 1 || c['elected'] === true || noPoll,
      unopposed,
      autoReturned,
      electedAt: num(c['electedAt']),
      excludedAt: num(c['excludedAt']),
      status: String(c['status'] || ''),
      cells,
      electedOrder: num(c['electedOrder']),
      electedOrderBasis: c['electedOrderBasis'] === 'source' || c['electedOrderBasis'] === 'derived' ? /** @type {'source' | 'derived'} */ (c['electedOrderBasis']) : null,
    };
  });
  const stages = [...stageSet].sort((a, b) => a - b);
  // Real stages: some candidate's total changes between stages, or a transfer is recorded.
  let moving = false;
  for (const r of rows) {
    let prev = null;
    for (const k of r.cells) {
      if (k.total === null) continue;
      if ((prev !== null && k.total !== prev) || (k.transfers !== null && k.transfers !== 0 && k.count > 1)) moving = true;
      prev = k.total;
    }
  }
  const votes = rows.some((r) => r.firstPrefs !== null);
  const ordered = rows.some((r) => (r.electedAt || 0) > 1 || (r.excludedAt || 0) > 1);
  const ballots = ballotsOf(contest);
  /** @type {SheetKind} */
  let kind = 'single';
  if (ballots) kind = 'ballots';
  else if (!votes) {
    kind = contestPollStatus({ candidates: candidates || [], contestStatus: contest.contestStatus }) === 'unopposed' ? 'unopposed' : 'none';
  } else if (stages.length > 1 && moving) kind = 'stages';
  else if (ordered) kind = 'order';
  if (kind === 'stages') {
    const polled = rows.filter((r) => !r.unopposed && !r.autoReturned);
    const read = contestStages(polled.map((r) => ({ ...r, excluded: r.excludedAt !== null || /^excluded$/i.test(r.status), counts: printed(r.cells) })), { quota: num(contest.quota), lastStage: stages[stages.length - 1] ?? null });
    polled.forEach((r, i) => {
      const s = /** @type {(typeof read)[number]} */ (read[i]);
      if (r.elected) r.electedAt = s.electedAt;
      else r.excludedAt = s.excludedAt;
      // Left over when the seats were filled: "Not elected", whatever the source's sheet says.
      if (!r.elected && s.excludedAt === null && /^excluded$/i.test(r.status)) r.status = '';
    });
    // The order of election where the records carry none: derived only where unambiguous.
    if (!rows.some((r) => r.electedOrder !== null)) {
      const orders = electionOrder(rows.map((r) => ({ elected: r.elected && !r.unopposed && !r.autoReturned, electedAt: r.electedAt, counts: printed(r.cells) })), { quota: num(contest.quota) });
      rows.forEach((r, i) => {
        const o = orders[i];
        if (o && o.order !== null) { r.electedOrder = o.order; r.electedOrderBasis = o.basis; }
      });
    }
  }

  // Non-transferable votes per stage, where the source records them.
  const ntByCount = new Map();
  for (const k of Array.isArray(contest.nonTransferable) ? contest.nonTransferable : []) {
    const c = num(k?.count);
    if (c !== null) ntByCount.set(c, { total: scaled(num(k.total)), transfers: scaled(num(k.transfers)) });
  }
  const sorted = [...rows].sort((a, b) => {
    // elected first (in order of election), then the rest by their last total / first preferences
    if (a.elected !== b.elected) return a.elected ? -1 : 1;
    if (a.elected && b.elected) return (a.electedAt ?? 99) - (b.electedAt ?? 99) || (b.firstPrefs ?? 0) - (a.firstPrefs ?? 0);
    return (b.excludedAt ?? 999) - (a.excludedAt ?? 999) || (b.firstPrefs ?? 0) - (a.firstPrefs ?? 0);
  });
  return {
    kind,
    stages: kind === 'stages' || kind === 'ballots' ? stages : stages.slice(0, 1),
    rows: sorted,
    quota: scaled(num(contest.quota)),
    ballots,
    validPoll: ballots ? null : scaled(num(contest.validPoll)) ?? (votes && !missingFirstPrefs(rows.filter((r) => !r.autoReturned), contest.seatsTotal).length ? rows.reduce((s, r) => s + (r.firstPrefs || 0), 0) : null),
    nonTransferable: ntByCount,
    seats: num(contest.seatsTotal),
    word: contestCountWord({ bodySlug: /** @type {string} */ (contest.bodySlug ?? ''), contest: /** @type {string} */ (contest.name ?? '') }),
    // Only a transferable vote has non-transferable papers: no note on a party-list
    // contest (the 1996 Forum's lists carried the STV note, benchmark of 29 Nov 2026, fix 6), nor
    // on a first-past-the-post one (Westminster's did, benchmark of 6 Dec 2026, bug 3).
    ntNote: contest.votingSystem && !votingSystemsWithTransfers.includes(String(contest.votingSystem)) ? null : nonTransferableNoteFor({ bodySlug: contest.bodySlug, votingSystem: contest.votingSystem, contest: contest.name }),
    // A ballot paper's value in the printed figures, and whether the figures shown are those values.
    paper,
    showsValues: paper > 1 && !!contest.showValues,
  };
}

/** The cell of a row at a stage (or null). */
export const cellAt = (/** @type {SheetRow} */ row, /** @type {number} */ stage) => row.cells.find((k) => k.count === stage) || null;

/**
 * The transfers at each stage after the first: who was distributed (negative transfers) and who
 * gained (positive), plus non-transferable where recorded. The records hold each candidate's
 * net transfer per stage, not who-to-whom flows, so this is as far as a diagram can honestly go.
 * @param {ReturnType<typeof countSheet>} sheet
 */
export function transferStages(sheet) {
  if (sheet.kind !== 'stages') return [];
  const out = [];
  for (const stage of sheet.stages.slice(1)) {
    /** @type {Flow[]} */
    const from = [];
    /** @type {Flow[]} */
    const to = [];
    for (const r of sheet.rows) {
      const k = cellAt(r, stage);
      if (!k) continue;
      let t = k.transfers;
      if (t === null) {
        const prev = cellAt(r, stage - 1);
        t = prev && prev.total !== null && k.total !== null ? k.total - prev.total : null;
      }
      if (t === null || Math.abs(t) < 1e-9) continue;
      (t < 0 ? from : to).push({ id: r.id, name: r.name, party: r.party, colour: r.colour, amount: Math.abs(t) });
    }
    if (!from.length && !to.length) continue;
    const distributed = from.reduce((s, x) => s + x.amount, 0);
    const received = to.reduce((s, x) => s + x.amount, 0);
    const nt = sheet.nonTransferable.get(stage);
    const nonTransferable = nt?.transfers ?? (distributed > received ? Math.round((distributed - received) * 100) / 100 : 0);
    /** @type {StageKind} */
    const kind = from.some((f) => sheet.rows.find((r) => r.id === f.id)?.elected) ? 'surplus' : 'exclusion';
    out.push({ stage, kind, from, to, distributed, received, nonTransferable });
  }
  return out;
}

/**
 * Each candidate's progress to the quota at the last stage they have (0..1+), for the quota bars.
 * None where the later counts are not on file and a member was elected on them: the first
 * preferences would draw a member far short of the quota (Dublin Central 1989, benchmark of
 * 6 Dec 2026, bug 10).
 * @param {ReturnType<typeof countSheet>} sheet
 */
export function quotaProgress(sheet) {
  if (!sheet.quota) return [];
  const progress = sheet.rows.map((r) => {
    // The highest total a candidate reached: an excluded candidate's total drops to 0 after
    // their votes are distributed, and an elected one's falls back to the quota after a surplus.
    const totals = r.cells.filter((k) => k.total !== null && (sheet.kind === 'stages' || k.count === 1)).map((k) => /** @type {number} */ (k.total));
    const total = totals.length ? Math.max(...totals) : r.firstPrefs;
    const first = r.firstPrefs;
    return { id: r.id, name: r.name, party: r.party, colour: r.colour, first, total, ratio: total !== null ? total / /** @type {number} */ (sheet.quota) : null, elected: r.elected };
  });
  return sheet.kind !== 'stages' && progress.some((p) => p.elected && p.ratio !== null && p.ratio < 1) ? [] : progress;
}

/** The majority of a first-past-the-post contest (winner minus runner-up), or null. */
/** @param {{ rows: SheetRow[], seats: number | null }} sheet */
export function fptpMajority(sheet) {
  const votes = /** @type {number[]} */ (sheet.rows.map((r) => r.firstPrefs).filter((v) => v !== null)).sort((a, b) => b - a);
  if (votes.length < 2 || sheet.seats !== 1) return null;
  return /** @type {number} */ (votes[0]) - /** @type {number} */ (votes[1]);
}

/** Whether a voting system elects party lists (the 1996 Forum's D'Hondt lists). @param {unknown} system */
export const isListSystem = (system) => /^party-list/.test(String(system || ''));

/**
 * The lists of a party-list contest, most votes first: each list's votes, share, the seats it won
 * and who took them (the Forum's list candidates the source marks elected, in list order, at most
 * the list's seats). A list's seats are the records' `seats`, never its "elected" flag, which some
 * lists that won nothing carry (benchmark of 29 Nov 2026, fix 6). Pure.
 * @param {Array<Record<string, unknown>>} candidates  the contest's list rows ("DUP list")
 * @param {{ rows?: Array<Record<string, unknown>> } | null | undefined} forum  the contest's list candidates
 * @returns {Array<{ name: string, party: string, partyAsPrinted: string | null, partyId: string | null, colour: string, votes: number | null, share: number | null, seats: number, members: Array<{ name: string, personId: string | null }> }>}
 */
export function listContestRows(candidates, forum) {
  const lists = (candidates || []).map((c) => ({ c, votes: num(c['firstPrefs']) ?? num(c['finalVotes']) }));
  const valid = lists.reduce((s, l) => s + (l.votes || 0), 0);
  /** @type {Map<string, Record<string, unknown>>} */
  const byParty = new Map((forum?.rows || []).map((r) => [String(r['party'] || ''), r]));
  return lists.map(({ c, votes }) => {
    const seats = Math.max(0, num(c['seats']) ?? 0);
    const label = String(c['party'] || '');
    const listed = /** @type {Array<Record<string, unknown>>} */ (Array.isArray(byParty.get(label)?.['list_candidates']) ? byParty.get(label)?.['list_candidates'] : []);
    const members = listed
      .filter((m) => m['is_exact_outcome_elected'] === true || m['counted_as_elected'] === true)
      .sort((x, y) => (num(x['rank']) ?? 99) - (num(y['rank']) ?? 99))
      .slice(0, seats)
      .map((m) => ({ name: String(m['name'] || ''), personId: m['person_id'] === null || m['person_id'] === undefined ? null : String(m['person_id']) }));
    return {
      name: String(c['name'] || label),
      party: String(c['partyName'] || label || 'No party recorded'),
      partyAsPrinted: c['partyName'] ? label || null : null,
      partyId: c['partyId'] ? String(c['partyId']) : null,
      colour: String(c['colour'] || ''),
      votes,
      share: votes !== null && valid ? (100 * votes) / valid : null,
      seats,
      members,
    };
  }).sort((x, y) => y.seats - x.seats || (y.votes ?? -1) - (x.votes ?? -1));
}
