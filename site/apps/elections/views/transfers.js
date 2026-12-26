/**
 * Transfer analysis on the contest and election pages (Elections benchmark improvement 2, approved
 * 29 Nov 2026): "where each candidate's votes went" under a contest's count, and an election's
 * transfers between parties as the STV model fits them, beside the counted table. The derivations
 * are lib/transfers.js (pure, tested); this module writes HTML and wires the on-demand part.
 * Words: TRANSFER_TEXT (data/i18n/strings/elections.txt).
 */
import { esc, fmtInt, fmtPct } from '../lib/format.js';
import { partyChip } from '../lib/party.js';
import { countLabel, fill, wordText } from '../lib/stv.js';
import { TRANSFER_TEXT as T, modelShares, votesWent } from '../lib/transfers.js';
import { ANY_DONOR, NOT_TRANSFERRED, SAME } from '../../../pkg/core/src/stv-model.mjs';
import { STV_TRANSFERS } from '../state-machines.js';

/**
 * @typedef {ReturnType<typeof import('../lib/count.js').countSheet>} Sheet
 * @typedef {import('../lib/stv.js').CountEvent} CountEvent
 */

/**
 * "Where each candidate's votes went": one folded entry a count with one donor, its recipients by
 * candidate and by party, the non-transferable papers (marked where worked out).
 * @param {CountEvent[]} events @param {Sheet} sheet
 */
export function votesWentHtml(events, sheet) {
  if (sheet.kind !== 'stages' || !events.length) return '';
  const { went, pooled } = votesWent(events);
  const at = (/** @type {number} */ stage) => fill(wordText(sheet).column, { count: stage });
  const label = (/** @type {number} */ stage) => {
    const ev = events.find((e) => e.stage === stage);
    return ev ? countLabel(ev, sheet) : at(stage);
  };
  const items = went.map((w, i) => `<details class="el-went"${i === 0 ? ' open' : ''} data-went="${w.stage}"><summary>${partyChip(w.donor.party, w.donor.colour)} ${esc(fill(w.kind === 'surplus' ? T.surplus : T.exclusion, { name: w.donor.name, n: fmtInt(w.distributed), count: at(w.stage) }))}</summary>
      <div class="cg-table-wrap"><table class="cg-table cg-table--compact"><caption class="el-sr">${esc(label(w.stage))}</caption>
        <thead><tr><th scope="col">${esc(T.candidate)}</th><th scope="col">${esc(T.party)}</th><th scope="col" class="num">${esc(T.votes)}</th><th scope="col" class="num">${esc(T.share)}</th></tr></thead>
        <tbody>${w.to.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td>${partyChip(r.party, r.colour)}</td><td class="num">${fmtInt(r.amount)}</td><td class="num">${fmtPct(r.share)}</td></tr>`).join('')}
        ${w.nonTransferable > 0 ? `<tr class="el-nt"><th scope="row">${esc(T.nonTransferable)}${w.ntDerived ? ` <span class="el-muted" data-derived>(${esc(T.derived)})</span>` : ''}</th><td></td><td class="num">${fmtInt(w.nonTransferable)}</td><td class="num">${fmtPct(w.ntShare)}</td></tr>` : ''}</tbody>
      </table></div>
      ${w.parties.length > 1 ? `<p class="el-muted el-went-parties">${esc(T.byParty)}: ${w.parties.map((p) => `${partyChip(p.party, p.colour)} ${esc(fmtPct(p.share))}`).join(' · ')}</p>` : ''}
    </details>`).join('');
  const pooledList = pooled.length ? `<ul class="el-muted el-went-pooled">${pooled.map((p) => `<li>${esc(fill(T.pooled, { names: p.donors.join(', '), count: at(p.stage) }))}</li>`).join('')}</ul>` : '';
  return `<section aria-labelledby="el-went" data-votes-went><h2 id="el-went">${esc(T.wentHeading)}</h2>
    <p class="el-muted">${esc(went.length ? T.wentLead : T.wentNone)}</p>${items}${pooledList}</section>`;
}

/** The modelled party table's frame (folded; read when opened). */
export function modelTransfersFrame() {
  return `<section aria-labelledby="el-model-transfers" data-model-transfers><h2 id="el-model-transfers">${esc(T.modelHeading)}</h2>
    <details class="el-model-load"><summary>${esc(T.modelHeading)}</summary><div class="el-model-body" aria-live="polite"></div></details></section>`;
}

/**
 * The modelled table as HTML, party ids named by the election's party summary.
 * @param {ReturnType<typeof modelShares>} m
 * @param {Map<string, { party: string, colour: string }>} parties  party id -> name and colour
 */
export function modelTransfersHtml(m, parties) {
  if (!m.rows.length) return `<p class="el-muted">${esc(T.modelNone)}</p>`;
  const name = (/** @type {string} */ id) => parties.get(id)?.party || id;
  const chip = (/** @type {string} */ id) => partyChip(name(id), parties.get(id)?.colour, id);
  return `<p class="el-muted">${esc(T.modelLead)}</p>
    <div class="cg-table-wrap" tabindex="0" role="region" aria-label="${esc(T.modelHeading)}"><table class="cg-table cg-table--compact cg-table--sticky-first el-party-matrix" data-modelled>
      <caption class="el-sr">${esc(T.modelCaption)}</caption>
      <thead><tr><th scope="col">${esc(T.from)}</th>${m.recipients.map((r) => `<th scope="col" class="num">${esc(name(r))}</th>`).join('')}<th scope="col" class="num">${esc(T.notTransferred)}</th></tr></thead>
      <tbody>${m.rows.map((r) => `<tr><th scope="row">${chip(r.donor)}</th>${m.recipients.map((k) => `<td class="num">${r.shares.has(k) ? esc(fmtPct(/** @type {number} */ (r.shares.get(k)))) : ''}</td>`).join('')}<td class="num">${r.shares.has(NOT_TRANSFERRED) ? esc(fmtPct(/** @type {number} */ (r.shares.get(NOT_TRANSFERRED)))) : ''}</td></tr>`).join('')}</tbody>
    </table></div>`;
}

/**
 * Wire the modelled table: read the extracts' transfer table the first time it is opened.
 * @param {HTMLElement} root
 * @param {{ key: string, partySummary?: Array<{ party: string, partyId?: string | null, colour: string }> | null }} detail
 * @param {{ signal: AbortSignal, stale: () => boolean }} ctx
 */
export function wireModelTransfers(root, detail, ctx) {
  const details = /** @type {HTMLDetailsElement | null} */ (root.querySelector('[data-model-transfers] details'));
  const body = /** @type {HTMLElement | null} */ (root.querySelector('[data-model-transfers] .el-model-body'));
  if (!details || !body) return;
  const run = STV_TRANSFERS.start();
  details.addEventListener('toggle', async () => {
    if (!details.open || run.state() === 'loading' || run.state() === 'shown') return;
    run.to('loading');
    const { transfersTable } = await import('../lib/tables.js');
    const table = await transfersTable().catch(() => null);
    if (ctx.stale()) return;
    run.to('shown');
    const parties = new Map((detail.partySummary || []).filter((p) => p.partyId).map((p) => [String(p.partyId), { party: p.party, colour: p.colour }]));
    const weights = /** @type {Record<string, Record<string, number>> | undefined} */ (/** @type {{ elections?: Record<string, unknown> } | null} */ (table)?.elections?.[detail.key]);
    body.innerHTML = modelTransfersHtml(modelShares(weights, { same: SAME, none: NOT_TRANSFERRED, pooled: ANY_DONOR }), parties);
  }, { signal: ctx.signal });
}
