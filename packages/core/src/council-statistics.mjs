/**
 * A council table for a Republic of Ireland local election round: each county council's and
 * county borough's electorate, poll and turnout, as the Department of Housing, Local Government
 * and Heritage gives them (data/elections/roi-local-department-statistics.json, CC BY-SA 4.0;
 * stream w52-local-stat-rounds, owner's "1. B" of 10 Dec 2026). The Browse build attaches it to
 * the election's detail (councilStatistics) and the Elections app's round page shows it above the
 * contests. Pure: no DOM, no Node APIs. Unit test council-statistics.test.mjs.
 *
 * Nothing is made up: a council with no election that year is a row that says so; turnout is
 * worked out from the two figures given (votes cast where the Department gives them, else the poll
 * as given); a printed turnout the source data marks as a misprint is carried, with the figure as
 * printed, so the page can say so.
 */

/** The Department's kinds of council, in the order its tables give them. */
export const COUNCIL_KINDS = Object.freeze(['county', 'county-borough', 'borough-or-urban-district']);

/**
 * @typedef {'county' | 'county-borough' | 'borough-or-urban-district'} CouncilKind
 * @typedef {{
 *   name: string, kind: string, seats?: number, electorate?: number, poll?: number, validPoll?: number,
 *   votesCast?: number, invalid?: number, printedPercent?: number, printedPercentMisprint?: boolean,
 *   noElection?: boolean, note?: string
 * }} StatisticsRow
 * @typedef {{ what: string, where?: string, sumOf?: string[], electorate?: number, poll?: number, validPoll?: number, votesCast?: number }} PrintedTotal
 * @typedef {{ title: string, portalPage: string, licence: string }} StatisticsSource
 * @typedef {{
 *   year: number, election: string | null, source: StatisticsSource, rowsWhere?: string,
 *   measure: Record<string, string>, rows: StatisticsRow[], printedTotals?: PrintedTotal[], notes?: string[]
 * }} StatisticsRound
 * @typedef {{ publisher: string, licence: { name: string, url: string }, rounds: StatisticsRound[] }} StatisticsDocument
 */

/**
 * One council's row on the page. `poll` is the valid poll, or the poll as given (`pollBasis`).
 * @typedef {{
 *   name: string, electorate: number | null, votesCast: number | null, poll: number | null,
 *   turnoutPct: number | null, noElection: boolean, printedPercent: number | null, misprint: boolean, note: string | null
 * }} CouncilRow
 * @typedef {{ kind: CouncilKind, rows: CouncilRow[] }} CouncilGroup
 * @typedef {{ what: string, electorate: number | null, votesCast: number | null, poll: number | null }} CouncilTotal
 * @typedef {{
 *   year: number, publisher: string, title: string, where: string | null, url: string, licence: string, licenceUrl: string,
 *   pollBasis: 'valid-poll' | 'as-given', turnoutBasis: 'votes-cast' | 'valid-poll' | 'as-given', votesCast: boolean,
 *   groups: CouncilGroup[], totals: CouncilTotal[], notes: string[]
 * }} CouncilStatistics
 */

/** @param {unknown} v @returns {number | null} */
const count = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/**
 * The election key a round belongs to (`ireland-local/1942-08-19` -> `ireland-local__1942-08-19`),
 * or null for a round Civgraph holds no election for.
 * @param {StatisticsRound} round
 */
export function statisticsElectionKey(round) {
  const election = typeof round.election === 'string' ? round.election.trim() : '';
  return election ? election.replace('/', '__') : null;
}

/**
 * Turnout in per cent of the electorate, worked out; null where either figure is missing or the
 * result is not a turnout (over 100).
 * @param {number | null} poll
 * @param {number | null} electorate
 */
export function workedTurnout(poll, electorate) {
  if (poll === null || electorate === null || electorate <= 0) return null;
  const pct = (100 * poll) / electorate;
  return pct <= 100 ? pct : null;
}

/**
 * The table of one round.
 * @param {StatisticsRound} round
 * @param {Pick<StatisticsDocument, 'publisher' | 'licence'>} doc
 * @returns {CouncilStatistics}
 */
export function councilStatisticsTable(round, doc) {
  const validPoll = Object.hasOwn(round.measure || {}, 'validPoll');
  const votesCast = round.rows.some((r) => count(r.votesCast) !== null);
  /** @param {{ poll?: unknown, validPoll?: unknown }} r */
  const pollOf = (r) => count(validPoll ? r.validPoll : r.poll);
  /** @type {CouncilGroup[]} */
  const groups = [];
  for (const kind of /** @type {readonly CouncilKind[]} */ (COUNCIL_KINDS)) {
    const rows = round.rows.filter((r) => r.kind === kind).map((r) => {
      const electorate = count(r.electorate);
      const cast = count(r.votesCast);
      const poll = pollOf(r);
      const noElection = r.noElection === true;
      return {
        name: r.name,
        electorate,
        votesCast: cast,
        poll: noElection ? null : poll,
        turnoutPct: noElection ? null : workedTurnout(cast ?? poll, electorate),
        noElection,
        printedPercent: count(r.printedPercent),
        misprint: r.printedPercentMisprint === true,
        note: typeof r.note === 'string' && r.note.trim() ? r.note.trim() : null,
      };
    });
    if (rows.length) groups.push({ kind, rows });
  }
  const totals = (round.printedTotals || []).filter((t) => Array.isArray(t.sumOf) && t.sumOf.length).map((t) => ({
    what: t.what,
    electorate: count(t.electorate),
    votesCast: count(t.votesCast),
    poll: pollOf(t),
  }));
  return {
    year: round.year,
    publisher: doc.publisher,
    title: round.source.title,
    where: round.rowsWhere || null,
    url: round.source.portalPage,
    licence: round.source.licence || doc.licence.name,
    licenceUrl: doc.licence.url,
    pollBasis: validPoll ? 'valid-poll' : 'as-given',
    turnoutBasis: votesCast ? 'votes-cast' : validPoll ? 'valid-poll' : 'as-given',
    votesCast,
    groups,
    totals,
    notes: (round.notes || []).filter((n) => typeof n === 'string' && n.trim()),
  };
}

/**
 * Every round Civgraph holds an election for, by election key.
 * @param {StatisticsDocument} doc
 * @returns {Map<string, CouncilStatistics>}
 */
export function councilStatisticsByElection(doc) {
  /** @type {Map<string, CouncilStatistics>} */
  const out = new Map();
  for (const round of doc.rounds || []) {
    const key = statisticsElectionKey(round);
    if (key) out.set(key, councilStatisticsTable(round, doc));
  }
  return out;
}
