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
 *
 * In 1934, 1955 and 1960 the councils polled on different days (OT28, roi-local-years.mjs).
 * pollDayRounds files each council's row on its own polling day, a statistics-only round
 * (ireland-local__YYYY-MM-DD), from data/elections/roi-local-poll-dates.json: only days proved by
 * two independent sources (status "settled"); the rest are named on the page, not filed (stream
 * w52-local-stat-dates, owner's "1" of 10 Dec 2026). Unit test council-poll-days.test.mjs.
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

/**
 * A council's polling day in a year whose councils polled on different days (1934, 1955, 1960),
 * from data/elections/roi-local-poll-dates.json (stream w52-local-stat-dates, owner's "1" of
 * 10 Dec 2026). A day is filed only when two independent sources agree ('settled', the owner's
 * standing rule); a 'probable' day (one source) and a council 'held' back are listed, not filed.
 * @typedef {'settled' | 'probable' | 'held' | 'no-election'} PollDateStatus
 * @typedef {{ id: string, cite: string, url?: string }} PollDateSource
 * @typedef {{ name: string, kind: string, date?: string | null, status: PollDateStatus, sources?: string[], note?: string }} CouncilPollDate
 * @typedef {{ year: number, sources: PollDateSource[], councils: CouncilPollDate[] }} PollDateYear
 * @typedef {{ years: PollDateYear[] }} PollDatesDocument
 */

/**
 * A polling day's place in its year: the day, the sources that date its councils, the year's
 * other days, the councils that had no election that year, and those whose day is not filed.
 * @typedef {{
 *   date: string, sources: Array<{ cite: string, url: string | null }>,
 *   otherDays: Array<{ key: string, date: string }>, noElection: string[], unfiled: string[],
 *   held?: Array<{ council: string, note: string }>
 * }} PollDay
 * @typedef {CouncilStatistics & { pollDay?: PollDay }} DayStatistics
 */

/** The ireland-local key of a polling day: `ireland-local__1960-06-29`. @param {string} date */
export const pollDayKey = (date) => `ireland-local__${date}`;

/** @param {{ name: string, kind: string }} r */
const councilId = (r) => `${r.kind}|${r.name}`;

/**
 * The statistics-only rounds of the staggered years: one per settled polling day, holding the
 * councils that polled that day. A round the Department gives an election for already
 * (`election` set) is not split. Days sorted; councils in the Department's order.
 * @param {StatisticsDocument} doc
 * @param {PollDatesDocument | null | undefined} datesDoc
 * @returns {Array<{ key: string, date: string, year: number, table: DayStatistics }>}
 */
export function pollDayRounds(doc, datesDoc) {
  /** @type {Array<{ key: string, date: string, year: number, table: DayStatistics }>} */
  const out = [];
  for (const dates of datesDoc?.years || []) {
    const round = (doc.rounds || []).find((r) => r.year === dates.year && !statisticsElectionKey(r));
    if (!round) continue;
    const byId = new Map(dates.councils.map((c) => [councilId(c), c]));
    const sourceById = new Map((dates.sources || []).map((s) => [s.id, s]));
    /** @type {Map<string, StatisticsRow[]>} */
    const byDate = new Map();
    for (const row of round.rows) {
      const dated = byId.get(councilId(row));
      if (row.noElection || !dated || dated.status !== 'settled' || !/^\d{4}-\d{2}-\d{2}$/.test(String(dated.date || ''))) continue;
      const date = /** @type {string} */ (dated.date);
      if (!byDate.has(date)) byDate.set(date, []);
      /** @type {StatisticsRow[]} */ (byDate.get(date)).push(row);
    }
    const days = [...byDate.keys()].sort();
    const noElection = round.rows.filter((r) => r.noElection).map((r) => r.name);
    /** @param {StatisticsRow} r */
    const label = (r) => (r.kind === 'county-borough' ? `${r.name} county borough` : r.name);
    // A council "held" back for a reason other than its day (e.g. Dublin 1934: no election that
    // year) is named with that reason rather than in the not-proved list (owner, 10 Dec 2026).
    const isHeld = (/** @type {StatisticsRow} */ r) => byId.get(councilId(r))?.status === 'held' && !!byId.get(councilId(r))?.note;
    const unfiled = round.rows.filter((r) => !r.noElection && !isHeld(r) && byId.get(councilId(r))?.status !== 'settled').map(label);
    const held = round.rows.filter((r) => !r.noElection && isHeld(r))
      .map((r) => ({ council: label(r), note: String(byId.get(councilId(r))?.note) }));
    for (const date of days) {
      const rows = /** @type {StatisticsRow[]} */ (byDate.get(date));
      const ids = [...new Set(rows.flatMap((r) => byId.get(councilId(r))?.sources || []))];
      const sources = ids.map((id) => sourceById.get(id)).filter((s) => s !== undefined)
        .map((s) => ({ cite: /** @type {PollDateSource} */ (s).cite, url: /** @type {PollDateSource} */ (s).url || null }));
      // The year's printed totals are for every council of the year, not this day's: left out.
      const table = councilStatisticsTable({ ...round, rows, printedTotals: [] }, doc);
      out.push({
        key: pollDayKey(date),
        date,
        year: round.year,
        table: {
          ...table,
          pollDay: {
            date,
            sources,
            otherDays: days.filter((d) => d !== date).map((d) => ({ key: pollDayKey(d), date: d })),
            noElection,
            unfiled,
            ...(held.length ? { held } : {}),
          },
        },
      });
    }
  }
  return out;
}
