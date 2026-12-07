/**
 * The results-by-area section of an election's page: shown for an election whose detail has
 * areaResults (the presidential elections), as a table that sorts and downloads. The rows and sums
 * are lib/area-results.js.
 */
import { areaResults } from '../lib/api.js';
import { CHART_TEXT, csvFileName, csvHref, fill } from '../lib/chart-data.js';
import { esc, fmtInt, fmtPct } from '../lib/format.js';
import { AREA_RESULTS_TEXT as T, areaCsv, areaTable, sortRows } from '../lib/area-results.js';

/** The section's frame, filled by mountAreaResults; empty for an election not counted by area. @param {Record<string, unknown>} detail */
export function areaResultsFrame(detail) {
  const meta = /** @type {{ label?: string } | null | undefined} */ (detail['areaResults']);
  if (!meta) return '';
  return `<section aria-labelledby="el-areas" data-area-results><h2 id="el-areas">${esc(fill(T.heading, { area: String(meta.label || CHART_TEXT.area).toLowerCase() }))}</h2><div data-area-body aria-live="polite"></div></section>`;
}

/**
 * Read the figures and draw the table.
 * @param {HTMLElement} root @param {Record<string, unknown> & { key: string }} detail
 * @param {import('../app.js').ViewContext} ctx
 */
export async function mountAreaResults(root, detail, ctx) {
  const body = /** @type {HTMLElement | null} */ (root.querySelector('[data-area-body]'));
  if (!body) return;
  const data = await areaResults(detail.key).catch(() => null);
  if (ctx.stale()) return;
  if (!data?.areas.length) {
    body.innerHTML = `<p class="el-muted">${esc(T.failed)}</p>`;
    return;
  }
  const meta = /** @type {{ interactiveUrl?: string }} */ (detail['areaResults']);
  const later = Array.from({ length: Math.max(1, data.numCounts) - 1 }, (_, i) => i + 2);
  const notes = [data.note, ...data.areas.flatMap((a) => (a.notes || []).map((n) => `${a.name}: ${n}`))].filter(Boolean);
  const sources = (data.references || []).filter((r) => r.url).map((r) => `<a href="${esc(r.url)}" rel="noopener">${esc(r.label || r.url)}</a>${r.note ? ` (${esc(r.note)})` : ''}`).join('; ');
  body.innerHTML = `<p>${esc(T.lead)}</p>
    <p class="el-areas__tools"><label>${esc(T.show)} <select class="cg-select" data-area-show>
      <option value="1">${esc(T.firstPreferences)}</option><option value="share">${esc(T.firstShare)}</option>
      ${later.map((n) => `<option value="${n}">${esc(fill(T.count, { n }))}</option>`).join('')}</select></label>
      <a href="${esc(csvHref(areaCsv(data)))}" download="${esc(csvFileName(`${detail.key}-by-area`))}">${esc(T.download)}</a>
      ${meta.interactiveUrl ? `<a href="${esc(meta.interactiveUrl)}">${esc(T.map)}</a>` : ''}</p>
    <div class="cg-table-wrap" tabindex="0" role="region" aria-labelledby="el-areas" data-area-table></div>
    ${notes.map((n) => `<p class="el-muted">${esc(n)}</p>`).join('')}
    ${sources ? `<p class="el-muted">${esc(T.source)}: ${sources}</p>` : ''}`;
  const wrap = /** @type {HTMLElement} */ (body.querySelector('[data-area-table]'));
  const select = /** @type {HTMLSelectElement} */ (body.querySelector('[data-area-show]'));
  /** @type {{ key: string, dir: 'asc' | 'desc' }} */
  let sort = { key: 'name', dir: 'asc' };
  const draw = () => {
    const share = select.value === 'share';
    const { columns, rows, total } = areaTable(data, { count: share ? 1 : Number(select.value), share });
    const column = columns.findIndex((c) => c.key === sort.key);
    // A candidate excluded before this count has no column to sort by: back to the names.
    if (column < 0 && sort.key !== 'name') sort = { key: 'name', dir: 'asc' };
    const head = (/** @type {string} */ key, /** @type {string} */ label, /** @type {string} */ cls) => `<th scope="col"${cls} aria-sort="${sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" class="el-sort" data-sort="${esc(key)}">${esc(label)}</button></th>`;
    const line = (/** @type {import('../lib/area-results.js').Row} */ r) => `<tr><th scope="row">${esc(r.name)}</th>${r.values.map((v, i) => `<td class="num">${esc(v === null ? '—' : columns[i]?.pct ? fmtPct(v, 2) : fmtInt(v))}</td>`).join('')}</tr>`;
    wrap.innerHTML = `<table class="cg-table cg-table--compact el-areas"><thead><tr>${head('name', data.areaLabel || CHART_TEXT.area, '')}${columns.map((c) => head(c.key, c.label, ' class="num"')).join('')}</tr></thead>
      <tbody>${sortRows(rows, column, sort.dir).map(line).join('')}</tbody><tfoot>${line(total)}</tfoot></table>`;
  };
  draw();
  select.addEventListener('change', () => { draw(); }, { signal: ctx.signal });
  wrap.addEventListener('click', (e) => {
    const key = (e.target instanceof Element ? /** @type {HTMLElement | null} */ (e.target.closest('button[data-sort]')) : null)?.dataset['sort'];
    if (!key) return;
    // Names start at A, figures at the largest.
    const first = key === 'name' ? 'asc' : 'desc';
    sort = { key, dir: sort.key === key ? (sort.dir === 'asc' ? 'desc' : 'asc') : first };
    draw();
    /** @type {HTMLElement | null} */ (wrap.querySelector(`button[data-sort="${CSS.escape(key)}"]`))?.focus();
  }, { signal: ctx.signal });
}
