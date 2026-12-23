/**
 * "Rejected ballot papers" and "Postal and proxy votes" on a Northern Ireland election's and
 * contest's pages, and "Turnout by constituency" on the 1998 referendum's (stream w63-figures;
 * owner approval of 23 Dec 2026). An election's tables come with its detail (ballotPaperStatistics)
 * and a contest's own figures with its result (ballotPapers), both from
 * packages/core/src/ballot-paper-statistics.mjs; this module only writes them out. The column names
 * are the booklets' own terms, keyed in data/i18n/strings/elections.txt (R10). Pure: unit test
 * elections-app-ballot-papers.test.mjs.
 */
import { chartCsv, csvFileName, csvHref, CHART_DATA_TEXT, fill } from './chart-data.js';

/** The sections' fixed words (keys elections.ballot_papers.* of data/i18n/strings/elections.txt). */
export const BALLOT_PAPERS_TEXT = Object.freeze({
  rejectedHeading: 'Rejected ballot papers',
  postalHeading: 'Postal and proxy votes',
  postalOnlyHeading: 'Postal votes',
  turnoutHeading: 'Turnout by constituency',
  constituency: 'Constituency',
  total: 'Total',
  reason: 'Reason',
  papers: 'Ballot papers',
  number: 'Number',
  officialMark: 'Want of official mark',
  moreThanOneCandidate: 'Voting for more than one candidate',
  moreThanOneQuestion: 'Voting for more than one question',
  identifiable: 'Writing or mark by which voter could be identified',
  uncertain: 'Unmarked or void for uncertainty',
  issued: 'Postal ballot papers issued',
  replacements: 'Issued under Regulation {regulation}(2)',
  returnedTooLateToReplace: 'Returned too late for another ballot paper to be issued',
  receivedInTime: 'Received before the close of the poll',
  receivedLate: 'Received after the close of the poll',
  undelivered: 'Returned as undelivered',
  notReceived: 'Not received',
  counted: 'Included in the count of ballot papers',
  envelopesRejected: 'Covering envelope or its contents marked “rejected”',
  proxies: 'Proxy votes',
  electorate: 'Electorate',
  votesPolled: 'Total votes polled',
  turnout: 'Turnout',
  separate: 'Postal and proxy votes are separate: a proxy votes for another elector, and is not in the postal figures.',
  issuedNote: 'Papers issued are not votes: some came back late, undelivered or not at all, and some were rejected.',
  countedAsOne: 'The votes were counted for Northern Ireland as a whole, so there are no Yes and No figures for the constituencies.',
  source: 'Source: {source}',
  page: 'p. {page}',
  pdfPage: 'page {page} of the PDF',
  proxyPage: 'proxy votes, p. {page}',
  alsoIn: 'Also in: {sources}',
  searchExtract: 'page seen only in a newspaper archive’s search extract',
  archivedCopy: 'archived copy',
  licence: 'Licence',
});

const T = BALLOT_PAPERS_TEXT;

/**
 * @typedef {NonNullable<import('./api.js').ElectionDetail['ballotPaperStatistics']>} BallotPaperStatistics
 * @typedef {BallotPaperStatistics['source']} SourceLine
 * @typedef {'officialMark' | 'moreThanOne' | 'identifiable' | 'uncertain'} Reason
 * @typedef {'issued' | 'replacements' | 'returnedTooLateToReplace' | 'receivedInTime' | 'receivedLate' | 'undelivered' | 'notReceived' | 'counted' | 'envelopesRejected'} PostalColumn
 * @typedef {{ esc: (s: unknown) => string, fmtInt: (v: unknown) => string, fmtPct: (v: unknown, digits?: number) => string, fmtDate: (d: string) => string }} Formatters
 * @typedef {{ [k in Reason]: number } & { total: number, of: 'candidate' | 'question', page: string }} ContestRejected
 * @typedef {{ [k in PostalColumn]?: number | null } & { proxies: number | null, page: string, regulation: string | null }} ContestPostal
 * @typedef {{ rejected: ContestRejected | null, postal: ContestPostal | null, source: SourceLine }} ContestBallotPapers
 */

/** @type {Reason[]} */
const REASONS = ['officialMark', 'moreThanOne', 'identifiable', 'uncertain'];
/** @type {PostalColumn[]} */
const COLUMNS = ['issued', 'replacements', 'returnedTooLateToReplace', 'receivedInTime', 'receivedLate', 'undelivered', 'notReceived', 'counted', 'envelopesRejected'];

/** A reason's name, which says "question" at a referendum. @param {Reason} reason @param {string} of */
export const reasonLabel = (reason, of) => (reason !== 'moreThanOne' ? T[reason] : of === 'question' ? T.moreThanOneQuestion : T.moreThanOneCandidate);
/** A postal column's name. @param {PostalColumn} column @param {string | null} [regulation] */
export const postalLabel = (column, regulation = null) => fill(T[column], { regulation: regulation ?? '' });

/**
 * One source: its publisher, title (linked), date and page, its archived copy, and a mark where the
 * page was read only in a search extract.
 * @param {SourceLine} s @param {Formatters} f @param {string[]} [pages]  page references instead of the source's own
 */
function sourceHtml(s, f, pages = []) {
  const { esc } = f;
  const title = s.url ? `<a href="${esc(s.url)}" rel="noopener">${esc(s.title)}</a>` : esc(s.title);
  const refs = pages.length ? pages : s.page ? [fill(T.page, { page: s.page })] : [];
  return [
    esc(s.publisher), title, s.date ? esc(f.fmtDate(s.date)) : '', ...refs.map(esc),
  ].filter(Boolean).join(', ')
    + (s.archiveUrl ? ` (<a href="${esc(s.archiveUrl)}" rel="noopener">${esc(T.archivedCopy)}</a>)` : '')
    + (s.searchExtract ? ` <span data-search-extract>(${esc(T.searchExtract)})</span>` : '');
}

/** @param {string} html @param {{ name: string, url: string } | null | undefined} licence @param {string} also @param {Formatters} f */
const sourceLine = (html, licence, also, f) => `<p class="el-muted" data-ballot-papers-source>${f.esc(T.source).replace('{source}', html)}.${also}`
  + `${licence ? ` ${f.esc(T.licence)}: <a href="${f.esc(licence.url)}" rel="noopener license">${f.esc(licence.name)}</a>.` : ''}</p>`;

/**
 * A table with a row for each constituency and the total, and its CSV.
 * @param {{ id: string, heading: string, columns: Array<{ label: string, pct?: boolean }>, rows: Array<Array<string | number | null>>, total: Array<string | number | null>, notes: string[], source: string, file: string }} t
 * @param {Formatters} f
 */
function tableSection(t, f) {
  const { esc, fmtInt, fmtPct } = f;
  const cell = (/** @type {string | number | null} */ v, /** @type {number} */ i) => `<td class="num">${v === null ? '—' : t.columns[i]?.pct ? fmtPct(v, 2) : fmtInt(v)}</td>`;
  const row = (/** @type {Array<string | number | null>} */ r, tag = 'data-ballot-row') => `<tr ${tag}><th scope="row">${esc(r[0])}</th>${r.slice(1).map((v, i) => cell(v, i + 1)).join('')}</tr>`;
  const csv = chartCsv({ columns: t.columns, rows: [...t.rows, t.total] });
  return `<section aria-labelledby="el-${t.id}" data-ballot-papers="${t.id}">
      <h2 id="el-${t.id}">${esc(t.heading)}</h2>
      ${t.notes.map((n) => `<p class="el-muted" data-ballot-note>${esc(n)}</p>`).join('')}
      <div class="cg-table-wrap" tabindex="0" role="region" aria-labelledby="el-${t.id}"><table class="cg-table cg-table--compact cg-table--sticky-first el-ballot-papers">
        <thead><tr>${t.columns.map((c, i) => `<th scope="col"${i ? ' class="num"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead>
        <tbody>${t.rows.map((r) => row(r)).join('')}</tbody><tfoot>${row(t.total, 'data-ballot-total')}</tfoot>
      </table></div>
      <p class="el-chart-data__csv"><a href="${esc(csvHref(csv))}" download="${esc(csvFileName(t.file))}">${esc(CHART_DATA_TEXT.download)}</a></p>
      ${t.source}
    </section>`;
}

/** The notes a postal table needs. @param {boolean} proxies @param {boolean} fuller  more than the papers issued is given */
const postalNotes = (proxies, fuller) => [proxies ? T.separate : '', fuller ? T.issuedNote : ''].filter(Boolean);

/**
 * An election's sections, or '' where it has none. A table of one row that is the whole contest
 * (the 1973 border poll) is written as the contest page writes it.
 * @param {BallotPaperStatistics | null | undefined} stats
 * @param {Formatters} f
 * @param {string} file  the CSVs' file name stem
 */
export function ballotPapersHtml(stats, f, file) {
  if (!stats) return '';
  const { rejected, postal, turnout } = stats;
  const also = stats.alsoIn.length ? ` ${f.esc(T.alsoIn).replace('{sources}', stats.alsoIn.map((s) => sourceHtml(s, f)).join('; '))}.` : '';
  const out = [];
  if (turnout) {
    out.push(tableSection({
      id: 'turnout-areas', heading: T.turnoutHeading, file: `${file}-turnout`, notes: [T.countedAsOne],
      columns: [{ label: T.constituency }, { label: T.electorate }, { label: T.votesPolled }, { label: T.turnout, pct: true }],
      rows: turnout.rows.map((r) => [r.name, r.electorate, r.votesCast, r.turnoutPct]),
      total: [T.total, turnout.total.electorate, turnout.total.votesCast, turnout.total.turnoutPct],
      source: sourceLine(sourceHtml(stats.source, f, [fill(T.page, { page: turnout.page })]), stats.licence, '', f),
    }, f));
  }
  const only = rejected && rejected.rows.length === 1 ? rejected.rows[0] : undefined;
  if (rejected && only) {
    out.push(rejectedList({ ...only, of: rejected.of, page: rejected.page }, stats.source, stats.licence, also, f));
  } else if (rejected) {
    out.push(tableSection({
      id: 'rejected', heading: T.rejectedHeading, file: `${file}-rejected-ballot-papers`, notes: [],
      columns: [{ label: T.constituency }, ...REASONS.map((r) => ({ label: reasonLabel(r, rejected.of) })), { label: T.total }],
      rows: rejected.rows.map((r) => [r.name, ...REASONS.map((k) => r[k]), r.total]),
      total: [T.total, ...REASONS.map((k) => rejected.total[k]), rejected.total.total],
      source: sourceLine(sourceHtml(stats.source, f, [fill(T.page, { page: rejected.page })]), stats.licence, also, f),
    }, f));
  }
  if (postal) {
    const cols = COLUMNS.filter((c) => postal.columns.includes(c));
    const pages = [fill(postal.pageOfPdf ? T.pdfPage : T.page, { page: postal.page }), ...(postal.proxyPage && postal.proxyPage !== postal.page ? [fill(T.proxyPage, { page: postal.proxyPage })] : [])];
    out.push(tableSection({
      id: 'postal', heading: postal.proxies ? T.postalHeading : T.postalOnlyHeading, file: `${file}-postal-votes`, notes: postalNotes(postal.proxies, cols.length > 1),
      columns: [{ label: T.constituency }, ...cols.map((c) => ({ label: postalLabel(c, postal.regulation) })), ...(postal.proxies ? [{ label: T.proxies }] : [])],
      rows: postal.rows.map((r) => [r.name, ...cols.map((c) => r[c] ?? null), ...(postal.proxies ? [r.proxies ?? null] : [])]),
      total: [T.total, ...cols.map((c) => postal.total[c] ?? null), ...(postal.proxies ? [postal.total.proxies ?? null] : [])],
      source: sourceLine(sourceHtml(stats.source, f, pages), stats.licence, '', f),
    }, f));
  }
  return out.join('\n    ');
}

/** @param {string} id @param {string} heading @param {string} head @param {Array<[string, number]>} rows @param {string[]} notes @param {string} source @param {Formatters} f */
const listSection = (id, heading, head, rows, notes, source, f) => `<section aria-labelledby="el-${id}" data-ballot-papers="${id}">
      <h2 id="el-${id}">${f.esc(heading)}</h2>
      ${notes.map((n) => `<p class="el-muted" data-ballot-note>${f.esc(n)}</p>`).join('')}
      <div class="cg-table-wrap"><table class="cg-table cg-table--compact el-ballot-papers">
        <thead><tr><th scope="col">${f.esc(head)}</th><th scope="col" class="num">${f.esc(T.number)}</th></tr></thead>
        <tbody>${rows.map(([label, n]) => `<tr><th scope="row">${f.esc(label)}</th><td class="num">${f.fmtInt(n)}</td></tr>`).join('')}</tbody>
      </table></div>
      ${source}
    </section>`;

/** @param {ContestRejected} r @param {SourceLine} source @param {{ name: string, url: string } | null | undefined} licence @param {string} also @param {Formatters} f */
const rejectedList = (r, source, licence, also, f) => listSection('rejected', T.rejectedHeading, T.reason,
  [...REASONS.map((k) => /** @type {[string, number]} */ ([reasonLabel(k, r.of), r[k]])), [T.total, r.total]], [],
  sourceLine(sourceHtml(source, f, [fill(T.page, { page: r.page })]), licence, also, f), f);

/**
 * A contest's own sections, or '' where it has none.
 * @param {ContestBallotPapers | null | undefined} papers  the contest's ballotPapers
 * @param {Pick<BallotPaperStatistics, 'licence' | 'alsoIn' | 'postal'> | null | undefined} stats  its election's tables, for the licence and the page
 * @param {Formatters} f
 */
export function contestBallotPapersHtml(papers, stats, f) {
  if (!papers) return '';
  const { rejected, postal, source } = papers;
  const also = stats?.alsoIn?.length ? ` ${f.esc(T.alsoIn).replace('{sources}', stats.alsoIn.map((s) => sourceHtml(s, f)).join('; '))}.` : '';
  const out = [];
  if (rejected) out.push(rejectedList(rejected, source, stats?.licence, also, f));
  if (postal) {
    const cols = COLUMNS.filter((c) => postal[c] !== null && postal[c] !== undefined);
    const rows = [
      ...cols.map((c) => /** @type {[string, number]} */ ([postalLabel(c, postal.regulation), Number(postal[c])])),
      ...(postal.proxies !== null ? [/** @type {[string, number]} */ ([T.proxies, postal.proxies])] : []),
    ];
    const pages = [fill(stats?.postal?.pageOfPdf ? T.pdfPage : T.page, { page: postal.page }), ...(postal.proxies !== null && stats?.postal?.proxyPage && stats.postal.proxyPage !== postal.page ? [fill(T.proxyPage, { page: stats.postal.proxyPage })] : [])];
    out.push(listSection('postal', postal.proxies !== null ? T.postalHeading : T.postalOnlyHeading, T.papers, rows, postalNotes(postal.proxies !== null, cols.length > 1), sourceLine(sourceHtml(source, f, pages), stats?.licence, '', f), f));
  }
  return out.join('\n    ');
}
