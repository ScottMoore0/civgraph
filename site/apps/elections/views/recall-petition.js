/**
 * A recall petition (North Antrim, 2018): its page and its constituency's, which say the same.
 * A petition is signed, not voted in: it has signatures, signing sheets, a signing period and the
 * number needed, and no seats, candidates or poll, so the election template's words do not apply
 * (stream w63-figures; owner approval of 23 Dec 2026). Called by views/election.js and
 * views/contest.js. Its words are keyed in data/i18n/strings/elections.txt (R10).
 */
import { appUrl, electionSlug, esc, fmtDate, fmtInt, fmtPct } from '../lib/format.js';

/** Every fixed wording and pattern (keys elections.recall_petition.* of data/i18n/strings/elections.txt). */
export const RECALL_PETITION_TEXT = Object.freeze({
  petition: 'Recall petition',
  member: 'Member of Parliament',
  period: 'Signing period',
  between: '{from} to {to}',
  notice: 'Notice of outcome',
  eligible: 'Electors eligible to sign the petition',
  signatures: 'Signatures',
  signaturesPct: 'Signatures as a percentage of electors',
  needed: 'Signatures needed',
  successful: 'Petition successful',
  yes: 'Yes',
  no: 'No',
  rejected: 'Rejected signing sheets',
  reason: 'Reason',
  sheets: 'Signing sheets',
  officialMark: 'No official mark',
  uncertain: 'Unmarked or void for uncertainty',
  total: 'Total',
});
const T = RECALL_PETITION_TEXT;

/**
 * @typedef {{ incumbent?: string, incumbentParty?: string, electorate?: number, signed?: number, threshold?: number, triggered?: boolean,
 *   opened?: string, closed?: string, declared?: string, rejectedSheets?: { officialMark: number, uncertain: number, total: number } }} RecallPetition
 */

/** @param {unknown} v */
const has = (v) => v !== null && v !== undefined && v !== '';

/**
 * The page's HTML.
 * @param {{ detail: import('../lib/api.js').ElectionDetail, petition: RecallPetition, name: string, onContest: boolean, sources: string }} data
 */
export function recallPetitionHtml({ detail, petition: p, name, onContest, sources }) {
  const facts = /** @type {Array<[string, string]>} */ ([
    [T.member, has(p.incumbent) ? `${esc(p.incumbent)}${has(p.incumbentParty) ? ` <span class="el-muted">${esc(p.incumbentParty)}</span>` : ''}` : ''],
    [T.period, p.opened && p.closed ? esc(T.between.replace('{from}', fmtDate(p.opened)).replace('{to}', fmtDate(p.closed))) : ''],
    [T.notice, p.declared ? esc(fmtDate(p.declared)) : ''],
    [T.eligible, has(p.electorate) ? fmtInt(p.electorate) : ''],
    [T.signatures, has(p.signed) ? fmtInt(p.signed) : ''],
    [T.signaturesPct, p.signed && p.electorate ? fmtPct((100 * p.signed) / p.electorate) : ''],
    [T.needed, has(p.threshold) ? fmtInt(p.threshold) : ''],
    [T.successful, typeof p.triggered === 'boolean' ? esc(p.triggered ? T.yes : T.no) : ''],
  ]).filter(([, v]) => v);
  const r = p.rejectedSheets;
  const rejected = r ? `<section aria-labelledby="el-rejected" data-rejected-sheets><h2 id="el-rejected">${esc(T.rejected)}</h2>
      <div class="cg-table-wrap"><table class="cg-table cg-table--compact">
        <thead><tr><th scope="col">${esc(T.reason)}</th><th scope="col" class="num">${esc(T.sheets)}</th></tr></thead>
        <tbody>${/** @type {Array<[string, number]>} */ ([[T.officialMark, r.officialMark], [T.uncertain, r.uncertain], [T.total, r.total]]).map(([l, n]) => `<tr><th scope="row">${esc(l)}</th><td class="num">${fmtInt(n)}</td></tr>`).join('')}</tbody>
      </table></div></section>` : '';
  return `
    <nav class="el-crumbs" aria-label="Breadcrumb"><a href="/elections/">Elections</a> › <a href="${appUrl.body(detail.bodySlug)}">${esc(detail.body)}</a> › ${onContest ? `<a href="${appUrl.election(detail.key)}">${esc(detail.title)}</a> › ${esc(name)}` : esc(detail.title)}</nav>
    <header class="el-head">
      <h1>${esc(onContest ? name : detail.title)}</h1>
      <p class="el-lead">${onContest ? `<a href="${appUrl.election(detail.key)}">${esc(detail.title)}</a>` : esc(name)} · ${esc(T.petition)}</p>
    </header>
    <dl class="cg-facts" data-recall-petition>${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}
      <dt>Elsewhere</dt><dd><a href="/browse/elections/${esc(electionSlug(detail.key))}">Browse record</a>${detail.interactiveUrl && detail.layerId ? ` · <a href="${esc(detail.interactiveUrl)}">on the map</a>` : ''}</dd></dl>
    ${rejected}
    ${sources}`;
}
