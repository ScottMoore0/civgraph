/**
 * Party colours and chips in the Elections app, from the packages (served at /pkg/, packages/served.json):
 * the neutral colour from packages/core/src/election-domain.mjs, the chip from the shared UI
 * templates (packages/ui/src/templates/components/index.js). Loaded by the views that draw
 * parties, not by the home page. Pure: unit test elections-app-lib.test.mjs.
 */
import { NEUTRAL_PARTY_COLOUR } from '../../../pkg/core/src/election-domain.mjs';
import { escapeHtml, raw } from '../../../pkg/core/src/html.js';
import { partyAbbrHtml, partyFullName } from '../../../pkg/core/src/party-names.mjs';
import { partyChip as chip } from '../../../pkg/ui/src/templates/components/index.js';

export { NEUTRAL_PARTY_COLOUR };

/** A party colour from the records, or the neutral colour. @param {unknown} colour */
export const partyColour = (colour) => (/^#[0-9a-f]{3,8}$/i.test(String(colour || '')) ? String(colour) : NEUTRAL_PARTY_COLOUR);

/**
 * A party chip (the shared .cg-party component) as HTML; a candidacy with no party reads "No
 * party recorded", in the neutral colour.
 * @param {unknown} name
 * @param {unknown} colour
 * @param {string | null} [partyId]  the party's record where the row carries it: the chip links to its page (party-links.js)
 */
export function partyChip(name, colour, partyId) {
  return String(chip(String(name || 'No party recorded'), partyColour(colour), partyId));
}

/**
 * A party chip that shows the party's abbreviation where space is short (the swingometer): the
 * full name on hover and for a screen reader (core's partyAbbrHtml), and as the chip's text where
 * the party has no abbreviation of its own.
 * @param {unknown} name
 * @param {unknown} colour
 * @param {string | null} [partyId]  as partyChip's
 * @param {string} [date]  the election's (core's partyInfo)
 */
export function partyChipShort(name, colour, partyId, date) {
  if (!name) return partyChip(name, colour);
  return String(chip(raw(partyAbbrHtml(name, escapeHtml, date)), partyColour(colour), partyId));
}

/** A party's full name, and its abbreviation as HTML with the full name kept (core's party-names). */
export { partyAbbrHtml, partyFullName };

/**
 * The key a party-summary row is matched by across elections: its party id (the records' party
 * resolver, owner O3), else its name, as before party ids.
 * @param {{ partyId?: unknown, party?: unknown }} row
 */
export const partyKey = (row) => String(row.partyId || row.party || '');

/**
 * The party words (keys of data/i18n/strings/elections.txt, R10). asPrinted: the label on the
 * ballot paper or in the source, shown beside the merged party where the two differ (owner,
 * 28 Nov 2026, O3).
 */
export const PARTY_TEXT = Object.freeze({ asPrinted: 'as printed: {label}' });

/**
 * The label as printed beside a merged party, as HTML ('' when there is none or it is the party's
 * own name, accents, case and punctuation aside).
 * @param {unknown} party  the merged party's name
 * @param {unknown} printed  the label as printed
 * @param {(s: string) => string} esc
 */
export function asPrintedHtml(party, printed, esc) {
  const fold = (/** @type {unknown} */ v) => String(v || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!printed || !fold(printed) || fold(printed) === fold(party)) return '';
  return ` <span class="el-muted el-as-printed">${esc(PARTY_TEXT.asPrinted.replace('{label}', String(printed)))}</span>`;
}

/**
 * The name words (keys of data/i18n/strings/elections.txt, R10). asPrinted: a candidate's name as
 * the source printed it, beside the name shown where the two differ (decision O5, 28 Nov 2026), in
 * Browse's words ("Wm. Scott" beside William Scott).
 */
export const NAME_TEXT = Object.freeze({ asPrinted: '(as printed: {name})' });

/**
 * A candidate's name as printed beside the name shown, as HTML: '' when there is none or it is the
 * name shown, as Browse decides it (site/browse/elections.js printedNameHtml).
 * @param {unknown} shown  the name the page shows (the cleaned name where the build made one)
 * @param {unknown} printed  the name as the source printed it
 * @param {(s: string) => string} esc
 */
export function nameAsPrintedHtml(shown, printed, esc) {
  const text = String(printed || '').trim();
  if (!text || text === String(shown || '').trim()) return '';
  return ` <span class="el-muted el-as-printed">${esc(NAME_TEXT.asPrinted.replace('{name}', text))}</span>`;
}

/**
 * The labels as printed of a party-summary row (`labels`, the labels the records' party resolver
 * merged into it), less the row's own name: what asPrintedHtml shows beside the row.
 * @param {{ party?: unknown, labels?: unknown }} row
 * @returns {string}
 */
export function rowLabelsAsPrinted(row) {
  const labels = Array.isArray(row.labels) ? row.labels.map(String) : [];
  const own = String(row.party || '').trim().toLowerCase();
  return [...new Set(labels.filter((l) => l.trim() && l.trim().toLowerCase() !== own))].join(', ');
}

/**
 * The party a page's `party=` parameter names, as a row's name: matched against the row's name, its
 * party id or any label as printed it counts, ignoring case, so an address written before party
 * ids (party=DUP, when the row is "Democratic Unionist Party") still opens that party (R13).
 * @param {ReadonlyArray<{ party: string, partyId?: string, labels?: string[] }>} rows
 * @param {string | null | undefined} param
 * @returns {string | null}
 */
export function partyFromParam(rows, param) {
  const want = String(param || '').trim().toLowerCase();
  if (!want) return null;
  const hit = rows.find((r) => r.party.toLowerCase() === want)
    || rows.find((r) => String(r.partyId || '').toLowerCase() === want)
    || rows.find((r) => (r.labels || []).some((l) => String(l).toLowerCase() === want));
  return hit ? hit.party : null;
}

/** @param {unknown} v  a key as a party id is spelled: accents dropped, lower case, runs of other characters one hyphen */
export const idLike = (v) => String(v || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/**
 * A party's value in a page address (`d.<party>` on the swingometer, `t.<party>` on the notional
 * page). The address is written with the party's id (`d.alliance`), and one written before party
 * ids, with the party's label or name (`d.Alliance`, `d.Sinn Féin`), still reads (R13).
 * @param {URLSearchParams} query
 * @param {string} prefix  'd.' or 't.'
 * @param {string} name  the party's name
 * @param {string} id  the party's id
 * @returns {string | null}
 */
export function partyParam(query, prefix, name, id) {
  for (const [key, value] of query) {
    if (!key.startsWith(prefix)) continue;
    const k = key.slice(prefix.length);
    if (k === id || idLike(k) === id || k.toLowerCase() === name.toLowerCase()) return value;
  }
  return null;
}
