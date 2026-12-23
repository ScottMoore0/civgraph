/**
 * The council offices section of a council's control page: its posts and its committees, each linked to its
 * page in Browse. Drawn after the page, once the slice (/pkg/, packages/served.json) is read. The shaping is
 * lib/council-offices.js (pure, tested); this only draws.
 */
import { esc, fmtInt } from '../lib/format.js';
import { OFFICES_TEXT as T, councilOfficeRows } from '../lib/council-offices.js';

/** The frame, filled by mountCouncilOffices. */
export const councilOfficesFrame = () => '<div data-council-offices></div>';

/**
 * The section, or '' for a council with no office in Browse.
 * @param {ReturnType<typeof councilOfficeRows>} rows
 */
export function councilOfficesHtml({ posts, committees }) {
  if (!posts.length && !committees.length) return '';
  const table = (/** @type {string} */ caption, /** @type {string} */ first, /** @type {import('../lib/council-offices.js').OfficeRow[]} */ rows) => (rows.length ? `<div class="cg-table-wrap"><table class="cg-table cg-table--compact">
    <caption>${esc(caption)}</caption>
    <thead><tr><th scope="col">${esc(first)}</th><th scope="col" class="cg-num">${esc(T.records)}</th><th scope="col">${esc(T.years)}</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><th scope="row"><a href="${esc(r.href)}">${esc(r.name)}</a></th><td class="cg-num">${fmtInt(r.records)}</td><td class="el-nowrap">${esc(r.years)}</td></tr>`).join('')}</tbody>
  </table></div>` : '');
  return `<section aria-labelledby="el-council-offices" data-council-offices-section><h2 id="el-council-offices">${esc(T.heading)}</h2>
    ${table(T.posts, T.office, posts)}${table(T.committees, T.committee, committees)}</section>`;
}

/**
 * Fill the frame for a council; nothing is drawn when it has no office, or once the view is gone.
 * @param {HTMLElement} root @param {string} council @param {{ stale: () => boolean }} ctx
 */
export async function mountCouncilOffices(root, council, ctx) {
  const holder = root.querySelector('[data-council-offices]');
  if (!holder) return;
  const { councilOffices } = await import('../../../pkg/registries/src/browser/council-offices-facts.mjs');
  if (ctx.stale()) return;
  holder.innerHTML = councilOfficesHtml(councilOfficeRows(councilOffices[council]));
}
