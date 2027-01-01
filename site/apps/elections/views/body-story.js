/**
 * A body page's story (Elections benchmark improvement 5, approved 29 Nov 2026): seats by party at
 * each general election (with the members elected), turnout over time, and the governments formed,
 * each sourced. Read after the page's list draws: the extracts' story table and the
 * election-context registry. The derivations are lib/body-story.js (pure, tested).
 */
import { appUrl, esc, fmtDate, fmtInt, fmtPct } from '../lib/format.js';
import { lineChart, stackedColumns } from '../lib/charts.js';
import { chartData } from '../lib/chart-data.js';
import { chartTakeawayHtml, seatTakeaway, turnoutTakeaway } from '../lib/chart-takeaway.js';
import { partyChip } from '../lib/party.js';
import { BODY_STORY_TEXT as T, bodyGovernments, seatSeries, turnoutPoints } from '../lib/body-story.js';
import { governments } from '../../../pkg/registries/src/browser/election-context-facts.mjs';

/** The frame, filled by mountBodyStory. */
export function bodyStoryFrame() {
  return '<div data-body-story aria-live="polite"></div>';
}

/**
 * @param {import('../lib/tables.js').StoryTable | null} table @param {string} slug
 * @returns {string}
 */
export function bodyStoryHtml(table, slug) {
  const story = table?.bodies?.[slug];
  const own = governments.some((g) => g.body === slug);
  if (!story || !story.elections.length) return own ? governmentsHtml(slug, [], {}) : '';
  const rows = story.elections;
  const parties = table?.parties || {};
  const { series, columns } = seatSeries(rows, parties, { others: T.others });
  const latestCol = columns[columns.length - 1];
  const seatsTakeaway = latestCol
    ? chartTakeawayHtml(seatTakeaway(latestCol.parts.map((p) => ({ party: p.key, seats: p.value })), latestCol.seats))
    : '';
  const seats = `<section aria-labelledby="el-story-seats" data-story-seats><h2 id="el-story-seats">${esc(T.seatsHeading)}</h2>
    <figure class="cg-chart el-story-chart">${seatsTakeaway}${stackedColumns(columns, { title: T.seatsTitle })}
      <figcaption>${esc(T.seatsCaption)}</figcaption>
      <p class="cg-chart__legend el-legend">${series.map((s) => partyChip(s.name, s.colour)).join(' ')}</p>
      ${chartData({
        id: 'story-seats', caption: T.seatsTitle, file: `${slug}-seats-by-election`,
        columns: [{ label: T.election }, { label: T.members, num: true, format: fmtInt }, ...series.map((s) => ({ label: s.name, num: true, format: fmtInt }))],
        rows: columns.map((c, i) => [/** @type {(typeof rows)[number]} */ (rows[i]).title, c.seats, ...c.parts.map((p) => p.value)]),
      })}</figure></section>`;
  const points = turnoutPoints(rows);
  const anyTurnout = points.some((p) => p.value !== null);
  const turnout = `<section aria-labelledby="el-story-turnout" data-story-turnout><h2 id="el-story-turnout">${esc(T.turnoutHeading)}</h2>
    ${anyTurnout ? `<figure class="cg-chart el-story-chart">${chartTakeawayHtml(turnoutTakeaway(points))}${lineChart(points, { title: T.turnoutTitle, max: 100, format: (v) => fmtPct(v) })}
      <figcaption>${esc(T.turnoutCaption)}</figcaption>
      ${chartData({
        id: 'story-turnout', caption: T.turnoutTitle, file: `${slug}-turnout-by-election`,
        columns: [{ label: T.election }, { label: T.turnout, num: true, format: (v) => (v === null || v === undefined ? '—' : fmtPct(Number(v))) }, { label: T.contestsCovered }],
        rows: points.map((p, i) => [/** @type {(typeof rows)[number]} */ (rows[i]).title, p.value, p.value === null ? '' : `${fmtInt(p.covered)} / ${fmtInt(p.polled)}`]),
      })}</figure>` : `<p class="el-muted">${esc(T.turnoutNone)}</p>`}</section>`;
  return seats + turnout + (own ? governmentsHtml(slug, rows, parties) : '');
}

/**
 * The governments table: appointed, name, head (and deputy), parties, sources.
 * @param {string} slug @param {import('../lib/tables.js').StoryRow[]} rows @param {Record<string, { name: string, colour: string | null }>} parties
 */
function governmentsHtml(slug, rows, parties) {
  const list = bodyGovernments(governments, slug, rows);
  if (!list.length) return '';
  const party = (/** @type {string} */ id) => partyChip(parties[id]?.name || id, parties[id]?.colour || '', id);
  return `<section aria-labelledby="el-story-governments" data-story-governments><h2 id="el-story-governments">${esc(T.governmentsHeading)}</h2>
    <p class="el-muted">${esc(T.governmentsLead)}</p>
    <div class="cg-table-wrap"><table class="cg-table cg-table--compact el-governments">
      <thead><tr><th scope="col">${esc(T.appointed)}</th><th scope="col">${esc(T.government)}</th><th scope="col">${esc(T.head)}</th><th scope="col">${esc(T.parties)}</th><th scope="col">${esc(T.sources)}</th></tr></thead>
      <tbody>${list.map((g) => `<tr><td>${esc(fmtDate(g.appointed))}</td><th scope="row">${esc(g.name)}${g.after ? `<div class="el-muted">${esc(T.formedAfter)} <a href="${appUrl.election(g.after.key)}">${esc(g.after.title)}</a></div>` : ''}</th>`
        + `<td>${esc(g.head)} <span class="el-muted">${esc(g.headOffice)}</span>${g.deputy ? `<div>${esc(g.deputy)} <span class="el-muted">${esc(g.deputyOffice || '')}</span></div>` : ''}${g.note ? `<div class="el-muted">${esc(g.note)}</div>` : ''}</td>`
        + `<td>${g.parties.map(party).join(' ')}${g.minority ? ` <span class="el-muted">(${esc(T.minority)})</span>` : ''}</td>`
        + `<td>${g.citations.map((c) => (c.url ? `<a href="${esc(c.url)}" rel="noopener">${esc(c.title)}</a>` : esc(c.title)) + (c.note ? ` <span class="el-muted">${esc(c.note)}</span>` : '')).join('; ')}</td></tr>`).join('')}</tbody>
    </table></div></section>`;
}

/**
 * Fill the story once the extracts' story table is read (the page's list is already drawn).
 * @param {HTMLElement} root @param {string} slug @param {{ stale: () => boolean }} ctx
 */
export async function mountBodyStory(root, slug, ctx) {
  const holder = root.querySelector('[data-body-story]');
  if (!holder) return;
  const { storyTable } = await import('../lib/tables.js');
  const table = await storyTable().catch(() => null);
  if (ctx.stale()) return;
  holder.innerHTML = bodyStoryHtml(table, slug);
}
