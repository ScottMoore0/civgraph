/**
 * The council table on a Republic of Ireland local election's page (1942, 1950, 1967): each county
 * council's and county borough's electorate, poll and turnout as the Department of Housing, Local
 * Government and Heritage gives them, shown above the contests (stream w52-local-stat-rounds,
 * owner's "1. B" of 10 Dec 2026). The rows come with the election's detail (councilStatistics,
 * packages/core/src/council-statistics.mjs); this module only writes them out. Pure: the unit test
 * elections-app-council-statistics.test.mjs.
 *
 * In 1934, 1955 and 1960 the councils polled on different days, and each proved polling day is a
 * round of its own that holds only the Department's figures (statisticsOnly; stream
 * w52-local-stat-dates, owner's "1" of 10 Dec 2026): its table says how the day is dated, links
 * the year's other days and names the councils not shown.
 */
import { fill } from './chart-data.js';

/** The section's fixed words (keys elections.council_statistics.* of data/i18n/strings/elections.txt). */
export const COUNCIL_STATS_TEXT = Object.freeze({
  heading: 'Councils: electorate and poll',
  lead: 'The Department of Housing, Local Government and Heritage gives these figures for each council as a whole. The contests below are the councils\' electoral areas, as far as Civgraph holds them.',
  council: 'Council',
  electorate: 'Electorate',
  votesCast: 'Votes cast',
  validPoll: 'Valid poll',
  pollAsGiven: 'Poll (as given)',
  turnout: 'Turnout',
  county: 'County councils',
  countyBorough: 'County boroughs',
  boroughOrUrban: 'Borough and urban district councils (only these are transcribed)',
  noElection: 'No election this year',
  misprint: 'Turnout printed as {printed}%, which the two figures do not give: a misprint.',
  totalAsPrinted: 'Total as printed: {what}',
  turnoutVotesCast: 'Turnout is worked out here: the votes cast over the electorate.',
  turnoutValidPoll: 'Turnout is worked out here: the valid poll over the electorate. Spoilt papers are not in the valid poll, so the figure is a little low.',
  turnoutAsGiven: 'Turnout is worked out here: the poll over the electorate. The Department gives the poll without saying whether it is the total or the valid poll.',
  notesHeading: 'Notes on the source',
  source: 'Source',
  licence: 'Licence',
  dayLead: 'The councils that polled on this day. The Department of Housing, Local Government and Heritage gives these figures for each council as a whole.',
  statisticsOnly: 'Only the council figures are on file for this polling day: Civgraph holds no contests, candidates or seats for it.',
  dayHeading: 'This polling day',
  datedBy: "Each council's day is dated by two or more independent sources among these:",
  otherDays: "The year's other polling days:",
  noElectionYear: 'No election this year: {councils}.',
  unfiled: 'Not shown on any polling day, as their day is not proved by two sources: {councils}.',
  held: '{council} is not shown on any polling day: {note}.',
});

/**
 * @typedef {NonNullable<import('./api.js').ElectionDetail['councilStatistics']>} CouncilStatistics
 * @typedef {CouncilStatistics['groups'][number]} CouncilGroup
 * @typedef {CouncilGroup['rows'][number]} CouncilRow
 * @typedef {NonNullable<CouncilStatistics['pollDay']>} PollDay
 * @typedef {{ esc: (s: unknown) => string, fmtInt: (v: unknown) => string, fmtPct: (v: unknown, digits?: number) => string,
 *   fmtDate?: (d: string) => string, electionUrl?: (key: string) => string }} Formatters
 */

/** @type {Record<CouncilGroup['kind'], string>} */
const GROUP_LABEL = {
  county: COUNCIL_STATS_TEXT.county,
  'county-borough': COUNCIL_STATS_TEXT.countyBorough,
  'borough-or-urban-district': COUNCIL_STATS_TEXT.boroughOrUrban,
};

/**
 * The turnout sentence for the table: what the worked-out turnout is the share of.
 * @param {CouncilStatistics} stats
 */
export function turnoutSentence(stats) {
  return stats.turnoutBasis === 'votes-cast' ? COUNCIL_STATS_TEXT.turnoutVotesCast
    : stats.turnoutBasis === 'valid-poll' ? COUNCIL_STATS_TEXT.turnoutValidPoll
      : COUNCIL_STATS_TEXT.turnoutAsGiven;
}

/**
 * The section, or '' when the election has no council statistics.
 * @param {CouncilStatistics | null | undefined} stats
 * @param {Formatters} f
 * @returns {string}
 */
export function councilStatisticsHtml(stats, f) {
  if (!stats || !Array.isArray(stats.groups) || !stats.groups.length) return '';
  const { esc, fmtInt, fmtPct } = f;
  const cols = stats.votesCast ? 5 : 4;
  const pollHead = stats.pollBasis === 'valid-poll' ? COUNCIL_STATS_TEXT.validPoll : COUNCIL_STATS_TEXT.pollAsGiven;
  const head = `<tr><th scope="col">${esc(COUNCIL_STATS_TEXT.council)}</th><th scope="col" class="num">${esc(COUNCIL_STATS_TEXT.electorate)}</th>`
    + `${stats.votesCast ? `<th scope="col" class="num">${esc(COUNCIL_STATS_TEXT.votesCast)}</th>` : ''}`
    + `<th scope="col" class="num">${esc(pollHead)}</th><th scope="col" class="num">${esc(COUNCIL_STATS_TEXT.turnout)}</th></tr>`;
  const row = (/** @type {CouncilRow} */ r) => {
    const notes = [
      r.misprint && r.printedPercent !== null ? fill(COUNCIL_STATS_TEXT.misprint, { printed: String(r.printedPercent) }) : '',
      r.note || '',
    ].filter(Boolean).map((n) => `<br><span class="el-muted" data-council-note>${esc(n)}</span>`).join('');
    const name = `<th scope="row">${esc(r.name)}${notes}</th>`;
    if (r.noElection) {
      return `<tr data-council-row data-no-election>${name}<td class="num">${r.electorate === null ? '' : fmtInt(r.electorate)}</td>`
        + `<td colspan="${cols - 2}" class="el-muted">${esc(COUNCIL_STATS_TEXT.noElection)}</td></tr>`;
    }
    return `<tr data-council-row${r.misprint ? ' data-misprint' : ''}>${name}<td class="num">${fmtInt(r.electorate)}</td>`
      + `${stats.votesCast ? `<td class="num">${fmtInt(r.votesCast)}</td>` : ''}`
      + `<td class="num">${fmtInt(r.poll)}</td><td class="num">${fmtPct(r.turnoutPct)}</td></tr>`;
  };
  const bodies = stats.groups.map((g) => `<tbody><tr><th scope="colgroup" colspan="${cols}">${esc(GROUP_LABEL[g.kind] || g.kind)}</th></tr>${g.rows.map(row).join('')}</tbody>`).join('');
  const totals = (stats.totals || []).map((t) => `<tr data-council-total><th scope="row">${esc(fill(COUNCIL_STATS_TEXT.totalAsPrinted, { what: t.what }))}</th>`
    + `<td class="num">${fmtInt(t.electorate)}</td>${stats.votesCast ? `<td class="num">${fmtInt(t.votesCast)}</td>` : ''}<td class="num">${fmtInt(t.poll)}</td><td></td></tr>`).join('');
  const notes = (stats.notes || []).map((n) => `<li>${esc(n)}</li>`).join('');
  const where = stats.where ? `, ${esc(stats.where)}` : '';
  return `<section aria-labelledby="el-councils" data-council-statistics>
      <h2 id="el-councils">${esc(COUNCIL_STATS_TEXT.heading)}</h2>
      <p>${esc(stats.pollDay ? COUNCIL_STATS_TEXT.dayLead : COUNCIL_STATS_TEXT.lead)}</p>
      <div class="cg-table-wrap"><table class="cg-table cg-table--compact el-councils">
        <thead>${head}</thead>${bodies}${totals ? `<tfoot>${totals}</tfoot>` : ''}
      </table></div>
      <p class="el-muted" data-council-turnout>${esc(turnoutSentence(stats))}</p>
      ${pollDayHtml(stats.pollDay, f)}
      ${notes ? `<h3>${esc(COUNCIL_STATS_TEXT.notesHeading)}</h3><ul class="el-muted" data-council-notes>${notes}</ul>` : ''}
      <p data-council-source>${esc(COUNCIL_STATS_TEXT.source)}: ${esc(stats.publisher)}, <a href="${esc(stats.url)}" rel="noopener">${esc(stats.title)}</a>${where}. ${esc(COUNCIL_STATS_TEXT.licence)}: <a href="${esc(stats.licenceUrl)}" rel="noopener license">${esc(stats.licence)}</a>.</p>
    </section>`;
}

/**
 * How a polling day of a staggered year is dated, and where the year's other councils are; ''
 * for a round of one polling day.
 * @param {PollDay | null | undefined} day
 * @param {Formatters} f
 * @returns {string}
 */
export function pollDayHtml(day, f) {
  if (!day) return '';
  const { esc } = f;
  const date = (/** @type {string} */ d) => (f.fmtDate ? f.fmtDate(d) : d);
  const sources = (day.sources || []).map((s) => `<li>${s.url ? `<a href="${esc(s.url)}" rel="noopener">${esc(s.cite)}</a>` : esc(s.cite)}</li>`).join('');
  const others = (day.otherDays || []).map((d) => (f.electionUrl ? `<a href="${esc(f.electionUrl(d.key))}">${esc(date(d.date))}</a>` : esc(date(d.date)))).join(', ');
  return `<div data-poll-day>
        <h3>${esc(COUNCIL_STATS_TEXT.dayHeading)}</h3>
        ${sources ? `<p>${esc(COUNCIL_STATS_TEXT.datedBy)}</p><ul class="cg-citations" data-poll-day-sources>${sources}</ul>` : ''}
        ${others ? `<p data-poll-day-others>${esc(COUNCIL_STATS_TEXT.otherDays)} ${others}.</p>` : ''}
        ${day.noElection?.length ? `<p class="el-muted" data-poll-day-no-election>${esc(fill(COUNCIL_STATS_TEXT.noElectionYear, { councils: day.noElection.join(', ') }))}</p>` : ''}
        ${day.unfiled?.length ? `<p class="el-muted" data-poll-day-unfiled>${esc(fill(COUNCIL_STATS_TEXT.unfiled, { councils: day.unfiled.join(', ') }))}</p>` : ''}
        ${(day.held || []).map((h) => `<p class="el-muted" data-poll-day-held>${esc(fill(COUNCIL_STATS_TEXT.held, { council: h.council, note: h.note }))}</p>`).join('')}
      </div>`;
}
