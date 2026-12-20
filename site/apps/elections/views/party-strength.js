/**
 * The party strength of a body or a council between elections (owner's yes of 18 Dec 2026,
 * w59-seats), on the body's page and the council's control page: one small dated table a snapshot,
 * its parties linked to their Browse pages, each with its source. Drawn after the page, once the
 * slice (/pkg/, packages/served.json) and the parties' name list (the app's API client) are read.
 * The shaping is lib/party-strength.js (pure, tested); this only draws.
 */
import { esc, fmtInt } from '../lib/format.js';
import { partyNames } from '../lib/api.js';
import { partyChip } from '../lib/party.js';
import { STRENGTH_TEXT as T, citationPlace, strengthNames, strengthOf, strengthSlugs, strengthTable } from '../lib/party-strength.js';
import { partyColourForId } from '../../../pkg/core/src/election-domain.mjs';

/** The frame, filled by mountPartyStrength. */
export function partyStrengthFrame() {
  return '<div data-party-strength></div>';
}

/**
 * The section, or '' when the page has no snapshot.
 * @param {import('../lib/party-strength.js').StrengthTable[]} tables
 */
export function partyStrengthHtml(tables) {
  if (!tables.length) return '';
  // The colour by the party's id, else by its Browse page's (the palette keys some parties so: irish-labour, green).
  const party = (/** @type {import('../lib/party-strength.js').StrengthRow} */ r) => {
    const chip = partyChip(r.label, partyColourForId(r.partyId) || partyColourForId(r.slug));
    return r.href ? `<a class="el-party-link" href="${esc(r.href)}">${chip}</a>` : chip;
  };
  const table = (/** @type {import('../lib/party-strength.js').StrengthTable} */ t) => `<figure class="el-strength__item" data-strength="${esc(t.id)}">
    <div class="cg-table-wrap"><table class="cg-table cg-table--compact el-strength__table">
      <caption>${esc(t.title)}</caption>
      <thead><tr><th scope="col">${esc(T.party)}</th><th scope="col" class="cg-num">${esc(T.seats)}</th></tr></thead>
      <tbody>${t.rows.map((r) => `<tr><th scope="row">${party(r)}</th><td class="cg-num">${fmtInt(r.seats)}</td></tr>`).join('')}${t.vacant ? `<tr><th scope="row">${esc(T.vacant)}</th><td class="cg-num">${fmtInt(t.vacant)}</td></tr>` : ''}</tbody>
      <tfoot><tr><th scope="row">${esc(T.total)}</th><td class="cg-num">${fmtInt(t.total)}</td></tr></tfoot>
    </table></div>
    <figcaption class="el-muted">${[t.area, t.basis, t.note].filter(Boolean).map((line) => `<span class="el-strength__line">${esc(line)}</span>`).join('')}<span class="el-strength__line">${esc(T.source)}: ${t.citations.map((c) => `${c.url ? `<a href="${esc(c.url)}" rel="noopener">${esc(c.title)}</a>` : esc(c.title)}${citationPlace(c) ? `, ${esc(citationPlace(c))}` : ''}`).join('; ')}</span>${t.printed ? `<span class="el-strength__line" data-strength-printed>${esc(t.printed)}</span>` : ''}</figcaption>
  </figure>`;
  return `<section aria-labelledby="el-strength" data-party-strength-section><h2 id="el-strength">${esc(T.heading)}</h2>
    <p class="el-muted">${esc(T.lead)}</p>
    <div class="el-strength">${tables.map(table).join('')}</div></section>`;
}

/**
 * Fill the frame with the page's snapshots (a body's, or a council's). Nothing is drawn when the
 * page has none, or once the view is gone; without the parties' name list the parties are not linked.
 * @param {HTMLElement} root @param {{ body: string } | { council: string }} page @param {{ stale: () => boolean }} ctx
 */
export async function mountPartyStrength(root, page, ctx) {
  const holder = root.querySelector('[data-party-strength]');
  if (!holder) return;
  const { strengthParties, strengthSnapshots } = await import('../../../pkg/registries/src/browser/party-strength-facts.mjs');
  const mine = strengthOf(strengthSnapshots, page);
  if (!mine.length || ctx.stale()) return;
  const names = await partyNames().catch(() => /** @type {Record<string, string>} */ ({}));
  if (ctx.stale()) return;
  const slugOf = strengthSlugs(strengthParties, names);
  const nameOf = strengthNames(strengthParties);
  holder.innerHTML = partyStrengthHtml(mine.map((s) => strengthTable(s, slugOf, nameOf)));
}
