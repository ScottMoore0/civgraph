// Browse's printed-labels switch (party labels as printed on the ballot) and the party link it writes;
// moved verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { PRINTED_LABELS, settle } from './state-machines.js';
import { escapeHtml } from '../pkg/core/src/html.js';
import { partyPageSlug } from '../pkg/core/src/party-browse-slugs.mjs';
import { pageLifetime, state } from './context.js';
import { escapeAttr } from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 */
/**
 * @template {Event} [E=Event]
 * @typedef {import('./browse-types.js').ElementEvent<E>} ElementEvent
 */

// Party labels: the interpreted label by default, the label as printed on request.
//
// Tables show the party or independent label each candidate is read as ("UUP" whether the paper
// printed "U.", "Unionist" or "Official Unionist"). "Show labels as printed" adds an "As printed"
// column: the ballot paper description where the Electoral Office's sheet gives one, otherwise
// the label the cited newspaper or report printed. The choice is kept in this browser and applies
// to every table; the column is always rendered and CSS shows it, so a toggle re-renders nothing.
// src/printed-labels.mjs is the map app's copy (same storage key and root attribute).
const PRINTED_LABELS_STORAGE_KEY = 'civgraph.showPrintedLabels';
const PRINTED_LABELS_ROOT_ATTRIBUTE = 'data-show-printed-labels';
const PRINTED_LABELS_NOTE = 'Ballot papers carried no party descriptions before the late 1960s: '
  + 'a historical label is as printed in the cited newspaper or report. Modern labels are the ballot paper description or, for Northern Ireland councils from 1973 to 1997, the wording of the official results sheet.';
export const NO_LABEL = 'No label';

function printedLabelsShown() {
  try {
    return localStorage.getItem(PRINTED_LABELS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * @param {boolean} shown
 */
function applyPrintedLabels(shown) {
  document.documentElement.toggleAttribute(PRINTED_LABELS_ROOT_ATTRIBUTE, shown);
  for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('input[data-printed-labels-toggle]'))) input.checked = shown;
}

// The reader's choice on this page; it is also kept in localStorage when storage allows.
const printedLabels = PRINTED_LABELS.start();
/** @param {unknown} shown @returns {boolean} the reader's choice, now `shown` */
const setPrintedLabels = (shown) => settle(printedLabels, shown ? 'shown' : 'hidden') === 'shown';

export function initPrintedLabels() {
  applyPrintedLabels(setPrintedLabels(printedLabelsShown()));
  document.addEventListener('change', (/** @type {Event} */ rawEvent) => { const event = /** @type {ElementEvent} */ (rawEvent);
    const input = event.target;
    if (!input?.matches?.('input[data-printed-labels-toggle]')) return;
    try {
      if (input.checked) localStorage.setItem(PRINTED_LABELS_STORAGE_KEY, '1');
      else localStorage.removeItem(PRINTED_LABELS_STORAGE_KEY);
    } catch {
      // Storage blocked: the choice holds for this page only.
    }
    applyPrintedLabels(setPrintedLabels(input.checked));
  }, { signal: pageLifetime.signal });
}

/** The control above a table that lists candidates. */
export function printedLabelsToggleHtml() {
  return `<p class="browse-printed-toggle"><label title="${escapeAttr(PRINTED_LABELS_NOTE)}">`
    + `<input type="checkbox" data-printed-labels-toggle${printedLabelsShown() ? ' checked' : ''}> Show labels as printed</label>`
    + `<span class="browse-printed-note"> ${escapeHtml(PRINTED_LABELS_NOTE)}</span></p>`;
}

/**
 * The "As printed" cell's text: the ballot description, else the printed label, else nothing.
 * @param {BrowseItem} row
 */
export function printedLabelText(row) {
  return String(row?.['ballotDescription'] || '').trim() || String(row?.['partyAsPrinted'] || '').trim();
}

/**
 * A label inferred by research rather than printed is marked so in both views.
 * @param {BrowseItem} row
 */
export function partyInferredHtml(row) {
  if (!row?.['partyInferred']) return '';
  const basis = String(row['partyBasis'] || '').trim();
  return ` <small class="browse-party-printed" title="${escapeAttr(basis ? `Label inferred: ${basis}` : 'Label inferred, not printed for this election')}">inferred</small>`;
}

/** "No label": nothing printed or inferred. Neutral, and never a link to a party page. */
export function noLabelHtml() {
  return `<span class="browse-no-label">${escapeHtml(NO_LABEL)}</span>`;
}

/**
 * A party name as a link to its page when the party is known, else as text: the page of the party
 * `row` is counted under (its partyId or partySlug), else the one the wording names.
 * @param {unknown} name
 * @param {string | undefined} [inner]  the HTML shown
 * @param {BrowseItem | null} [row]
 */
export function partyLinkHtml(name, inner = escapeHtml(name || ''), row = null) {
  // The names once loaded, not the promise of them (that has a then).
  const names = /** @type {Record<string, string> | null} */ (state.partyNames && typeof state.partyNames.then !== 'function' ? state.partyNames : null);
  const slug = name ? partyPageSlug(names, name, row) : null;
  return slug ? `<a href="#/parties/${encodeURIComponent(slug)}" data-browse-link>${inner}</a>` : inner;
}
