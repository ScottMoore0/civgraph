/**
 * "Gender of those elected" on a general election's page (owner's approval, 7 Dec 2026): shown only
 * when the API gives the figures. The words: lib/elected-gender.js.
 */
import { electionElectedGender } from '../lib/api.js';
import { fill } from '../lib/chart-data.js';
import { GENDER_SOURCE, GENDER_TEXT as T, genderWords } from '../lib/elected-gender.js';
import { esc, fmtInt, fmtPct } from '../lib/format.js';

/** @typedef {import('../lib/api.js').ElectionDetail} ElectionDetail */

/** Whether an election can have the figures. @param {ElectionDetail} detail */
const general = (detail) => detail.kind === 'general' && (!detail.contestType || detail.contestType === 'election');

/** The section's frame, hidden until there are figures. @param {ElectionDetail} detail */
export const electedGenderFrame = (detail) => (general(detail) ? `<section aria-labelledby="el-gender" data-elected-gender hidden><h2 id="el-gender">${esc(T.heading)}</h2><div></div></section>` : '');

/** @param {HTMLElement} root @param {ElectionDetail} detail @param {import('../app.js').ViewContext} ctx */
export async function mountElectedGender(root, detail, ctx) {
  const section = /** @type {HTMLElement | null} */ (root.querySelector('[data-elected-gender]'));
  const body = section?.querySelector('div');
  if (!section || !body) return;
  const data = await electionElectedGender(detail.key).catch(() => null);
  if (ctx.stale() || !data?.held) return;
  const sources = data.sources.map((id) => {
    const [words, url] = GENDER_SOURCE[id] || [id];
    return url ? `<a href="${esc(url)}" rel="noopener">${esc(words)}</a>` : esc(words);
  }).join('; ');
  body.innerHTML = `<div class="cg-table-wrap"><table class="cg-table cg-table--compact" aria-labelledby="el-gender">
      <thead><tr><th scope="col">${esc(T.gender)}</th><th scope="col" class="num">${esc(T.members)}</th><th scope="col" class="num">${esc(T.share)}</th></tr></thead>
      <tbody>${data.counts.map((c) => `<tr><th scope="row">${esc(genderWords(c.gender))}</th><td class="num">${fmtInt(c.members)}</td><td class="num">${fmtPct((100 * c.members) / data.members)}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="el-muted">${esc(fill(T.covers, { n: fmtInt(data.members) }))}</p><p class="el-muted">${esc(T.sources)} ${sources}.</p>`;
  section.hidden = false;
}
