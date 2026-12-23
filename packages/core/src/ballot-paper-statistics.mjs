/**
 * Rejected ballot papers by reason, and postal and proxy votes, at Northern Ireland elections and
 * referendums (stream w63-figures; owner approval of 23 Dec 2026), as the Electoral Office's
 * results booklets print them: data/elections/ballot-paper-statistics.json, one round an election.
 *
 * The election manifest attaches a contest's own figures to its result (`ballotPapers`), which the
 * API's contest answers carry; the Browse build puts the election's tables on its detail
 * (`ballotPaperStatistics`), which the Elections app's pages show. A postal or turnout table can
 * list areas that are not contests: the 1998 referendum was counted as one, and its postal votes
 * were given for each of the 18 constituencies.
 *
 * Pure (no I/O): unit test ballot-paper-statistics.test.mjs.
 */

/** Why a ballot paper was rejected, in the booklets' order. */
export const REJECTED_REASONS = Object.freeze(/** @type {const} */ (['officialMark', 'moreThanOne', 'identifiable', 'uncertain']));
/** The columns of a postal-vote table, in the booklets' order (their column 8 repeats column 4). */
export const POSTAL_COLUMNS = Object.freeze(/** @type {const} */ ([
  'issued', 'replacements', 'returnedTooLateToReplace', 'receivedInTime', 'receivedLate', 'undelivered', 'notReceived', 'counted', 'envelopesRejected',
]));

/**
 * @typedef {typeof REJECTED_REASONS[number]} RejectedReason
 * @typedef {typeof POSTAL_COLUMNS[number]} PostalColumn
 * @typedef {Record<RejectedReason, number> & { total: number }} RejectedFigures
 * @typedef {Partial<Record<PostalColumn, number | null>>} PostalFigures
 * @typedef {{ title: string, publisher: string, url?: string, archiveUrl?: string, date?: string, page?: string, seenAs?: string }} StatisticsSource
 * @typedef {{ page: string, of?: 'candidate' | 'question', areas: Array<{ name: string } & RejectedFigures>, printedTotal: RejectedFigures, internalNote?: string }} RejectedRound
 * @typedef {{ page: string, pageOf?: 'pdf', regulation?: string, columns: PostalColumn[], areas: Array<{ name: string } & PostalFigures>, printedTotal: PostalFigures, internalNote?: string }} PostalRound
 * @typedef {{ page: string, areas: Array<{ name: string, proxies: number }>, printedTotal: number }} ProxyRound
 * @typedef {{ page: string, file: string }} TurnoutRound  the file's rows are the figures (constituency, electorate, votes_cast, turnout_pct)
 * @typedef {{ election: string, electorateNote?: string, source: StatisticsSource, alsoIn?: StatisticsSource[], rejected?: RejectedRound, postal?: PostalRound, proxy?: ProxyRound, turnout?: TurnoutRound }} StatisticsRound
 * @typedef {{ licence: { name: string, url: string }, rounds: StatisticsRound[] }} StatisticsDocument
 *
 * @typedef {{ constituency: string, electorate?: number | null, votes_cast?: number | null, turnout_pct?: number | null }} TurnoutFileRow
 * @typedef {{ title: string, publisher: string, url: string | null, archiveUrl: string | null, date: string | null, page: string | null, searchExtract: boolean }} SourceLine
 *
 * @typedef {object} BallotPaperStatistics  an election's tables
 * @property {SourceLine} source
 * @property {SourceLine[]} alsoIn
 * @property {string | null} electorateNote  where the election's electorate comes from, and another figure in print
 * @property {{ name: string, url: string } | null} licence  of the figures; null where the source is not the Electoral Office's
 * @property {{ page: string, of: 'candidate' | 'question', rows: Array<{ name: string } & RejectedFigures>, total: RejectedFigures } | null} rejected
 * `regulation`: the number of the postal voting regulation the booklet names in two column heads.
 * @property {{ page: string, pageOfPdf: boolean, regulation: string | null, columns: PostalColumn[], proxies: boolean, proxyPage: string | null, rows: Array<{ name: string, proxies: number | null } & PostalFigures>, total: PostalFigures & { proxies: number | null } } | null} postal
 * @property {{ page: string, rows: Array<{ name: string, electorate: number, votesCast: number, turnoutPct: number }>, total: { electorate: number, votesCast: number, turnoutPct: number } } | null} turnout
 *
 * @typedef {object} ContestBallotPapers  one contest's own figures
 * @property {(RejectedFigures & { of: 'candidate' | 'question', page: string }) | null} rejected
 * @property {(PostalFigures & { proxies: number | null, page: string, regulation: string | null }) | null} postal
 * @property {SourceLine} source
 */

/** An election's key from its folder: "<body>/<date>" -> "<body>__<date>". @param {string} election */
export const statisticsKey = (election) => election.replace('/', '__');

/** @param {StatisticsSource} s @returns {SourceLine} */
const sourceLine = (s) => ({
  title: s.title, publisher: s.publisher, url: s.url ?? null, archiveUrl: s.archiveUrl ?? null,
  date: s.date ?? null, page: s.page ?? null, searchExtract: s.seenAs === 'search extract',
});

/** @param {RejectedFigures} r @returns {RejectedFigures} */
const rejectedOf = (r) => ({ officialMark: r.officialMark, moreThanOne: r.moreThanOne, identifiable: r.identifiable, uncertain: r.uncertain, total: r.total });

/** @param {PostalFigures} r @param {readonly PostalColumn[]} columns @returns {PostalFigures} */
const postalOf = (r, columns) => Object.fromEntries(columns.map((c) => [c, r[c] ?? null]));

/**
 * One round's tables.
 * @param {StatisticsRound} round
 * @param {StatisticsDocument['licence']} licence
 * @param {TurnoutFileRow[] | null} [turnoutRows]  the rows of round.turnout.file
 * @returns {BallotPaperStatistics}
 */
export function statisticsOf(round, licence, turnoutRows = null) {
  const { rejected, postal, proxy, turnout } = round;
  const proxies = new Map((proxy?.areas || []).map((a) => [a.name, a.proxies]));
  const areas = turnout && turnoutRows ? turnoutRows.map((r) => ({ name: r.constituency, electorate: Number(r.electorate), votesCast: Number(r.votes_cast), turnoutPct: Number(r.turnout_pct) }))
    .sort((a, b) => a.name.localeCompare(b.name)) : [];
  const electorate = areas.reduce((s, a) => s + a.electorate, 0);
  const votesCast = areas.reduce((s, a) => s + a.votesCast, 0);
  return {
    source: sourceLine(round.source),
    alsoIn: (round.alsoIn || []).map(sourceLine),
    electorateNote: round.electorateNote ?? null,
    licence: round.source.publisher === 'Electoral Office for Northern Ireland' ? licence : null,
    rejected: rejected ? {
      page: rejected.page, of: rejected.of || 'candidate',
      rows: rejected.areas.map((a) => ({ name: a.name, ...rejectedOf(a) })), total: rejectedOf(rejected.printedTotal),
    } : null,
    postal: postal ? {
      page: postal.page, pageOfPdf: postal.pageOf === 'pdf', regulation: postal.regulation ?? null, columns: postal.columns, proxies: Boolean(proxy), proxyPage: proxy?.page ?? null,
      rows: postal.areas.map((a) => ({ name: a.name, ...postalOf(a, postal.columns), proxies: proxies.get(a.name) ?? null })),
      total: { ...postalOf(postal.printedTotal, postal.columns), proxies: proxy?.printedTotal ?? null },
    } : null,
    turnout: turnout && areas.length ? {
      page: turnout.page, rows: areas,
      total: { electorate, votesCast, turnoutPct: Math.round((10000 * votesCast) / electorate) / 100 },
    } : null,
  };
}

/**
 * Every round, by election key.
 * @param {StatisticsDocument} doc
 * @param {(file: string) => TurnoutFileRow[] | null} [readTurnout]  reads a round's turnout file
 * @returns {Map<string, BallotPaperStatistics>}
 */
export function statisticsByElection(doc, readTurnout = () => null) {
  return new Map((doc.rounds || []).map((round) => [statisticsKey(round.election), statisticsOf(round, doc.licence, round.turnout ? readTurnout(round.turnout.file) : null)]));
}

/**
 * One contest's own figures, by its name; null where the round has none for it.
 * @param {BallotPaperStatistics | null | undefined} stats
 * @param {string} name
 * @returns {ContestBallotPapers | null}
 */
export function contestBallotPapers(stats, name) {
  if (!stats) return null;
  const rejected = stats.rejected?.rows.find((r) => r.name === name);
  const postal = stats.postal?.rows.find((r) => r.name === name);
  if (!rejected && !postal) return null;
  const { name: _r, ...rejectedFigures } = rejected || { name };
  const { name: _p, ...postalFigures } = postal || { name };
  return {
    rejected: rejected && stats.rejected ? { .../** @type {RejectedFigures} */ (rejectedFigures), of: stats.rejected.of, page: stats.rejected.page } : null,
    postal: postal && stats.postal ? { .../** @type {PostalFigures & { proxies: number | null }} */ (postalFigures), page: stats.postal.page, regulation: stats.postal.regulation } : null,
    source: stats.source,
  };
}

/**
 * What is wrong with the document: a reason missing, a row whose reasons do not make its total, a
 * column that does not make the printed total, a postal row whose papers counted are not those
 * received in time less those rejected, or a name given twice.
 * @param {StatisticsDocument} doc
 * @returns {string[]}
 */
export function statisticsErrors(doc) {
  /** @type {string[]} */
  const errors = [];
  /** @param {string} at @param {Array<{ name: string }>} areas */
  const once = (at, areas) => { if (new Set(areas.map((a) => a.name)).size !== areas.length) errors.push(`${at}: a name is given twice`); };
  for (const { election, rejected, postal, proxy } of doc.rounds || []) {
    if (rejected) {
      once(`${election} rejected`, rejected.areas);
      for (const a of rejected.areas) if (REJECTED_REASONS.reduce((s, k) => s + a[k], 0) !== a.total) errors.push(`${election} rejected, ${a.name}: the reasons do not make the total`);
      for (const k of /** @type {const} */ ([...REJECTED_REASONS, 'total'])) if (rejected.areas.reduce((s, a) => s + a[k], 0) !== rejected.printedTotal[k]) errors.push(`${election} rejected, ${k}: not the printed total`);
    }
    if (postal) {
      once(`${election} postal`, postal.areas);
      for (const c of postal.columns) {
        if (!POSTAL_COLUMNS.includes(c)) errors.push(`${election} postal: no such column ${c}`);
        if (postal.areas.some((a) => !Number.isInteger(a[c]))) errors.push(`${election} postal, ${c}: a figure is missing`);
        if (postal.areas.reduce((s, a) => s + Number(a[c]), 0) !== postal.printedTotal[c]) errors.push(`${election} postal, ${c}: not the printed total`);
      }
      if (postal.columns.includes('envelopesRejected')) {
        for (const a of postal.areas) if (Number(a.counted) + Number(a.envelopesRejected) !== a.receivedInTime) errors.push(`${election} postal, ${a.name}: counted and rejected do not make those received in time`);
      }
    }
    if (proxy) {
      once(`${election} proxy`, proxy.areas);
      if (proxy.areas.reduce((s, a) => s + a.proxies, 0) !== proxy.printedTotal) errors.push(`${election} proxy: not the printed total`);
    }
  }
  return errors;
}
