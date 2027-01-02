/**
 * Pure glossary registry, lookup helpers, HTML trigger renderer, and viewport clamping math
 * for Civgraph's plain-language civic, historical & GIS glossary popovers (HIG Wave 4).
 *
 * Obeys R7 (defineToggle), R10 (i18n-keyed strings mirrored in data/i18n/strings/chrome.txt),
 * R11 (strict JSDoc), and R12 (pure tested model; no DOM required).
 */
import { defineToggle } from './state/machine.js';

/** Single-active open/closed state machine for the glossary popover (R7). */
export const GLOSSARY_POPOVER = defineToggle('glossary popover', ['closed', 'open']);

/**
 * @typedef {'electoral' | 'geography' | 'archive' | 'gis'} GlossaryCategory
 */

/**
 * @typedef {{
 *   key: string,
 *   term: string,
 *   shortLabel: string,
 *   category: GlossaryCategory,
 *   summary: string,
 *   aliases?: readonly string[],
 *   i18nTermKey: string,
 *   i18nSummaryKey: string,
 * }} GlossaryEntry
 */

/**
 * @typedef {{
 *   top: number,
 *   left: number,
 *   bottom: number,
 *   right: number,
 *   width: number,
 *   height: number,
 * }} RectLike
 */

/**
 * @typedef {{
 *   top: number,
 *   left: number,
 *   placement: 'bottom' | 'top',
 * }} PopoverPosition
 */

/** Category labels (sentence case, mirrored in data/i18n/strings/chrome.txt). */
export const GLOSSARY_CATEGORY_LABELS = Object.freeze(/** @type {Record<GlossaryCategory, string>} */ ({
  electoral: 'Elections',
  geography: 'Historic geography',
  archive: 'Archives',
  gis: 'Map data',
}));

/** Canonical plain-language glossary entries for civic, historical, and GIS terms. */
export const GLOSSARY_ENTRIES = Object.freeze(/** @type {readonly GlossaryEntry[]} */ ([
  Object.freeze({
    key: 'dea',
    term: 'District Electoral Area (DEA)',
    shortLabel: 'DEA',
    category: 'electoral',
    summary: 'A multi-seat local council constituency in Northern Ireland, typically electing 5 to 7 councillors.',
    aliases: Object.freeze(['district-electoral-area', 'district-electoral-areas', 'deas']),
    i18nTermKey: 'glossary.term.dea',
    i18nSummaryKey: 'glossary.def.dea',
  }),
  Object.freeze({
    key: 'stv',
    term: 'Single Transferable Vote (STV)',
    shortLabel: 'STV',
    category: 'electoral',
    summary: 'A proportional ranked-choice voting system in multi-seat areas: voters number candidates 1, 2, 3 and votes transfer from elected surpluses or eliminated candidates.',
    aliases: Object.freeze(['single-transferable-vote', 'pr-stv']),
    i18nTermKey: 'glossary.term.stv',
    i18nSummaryKey: 'glossary.def.stv',
  }),
  Object.freeze({
    key: 'droop-quota',
    term: 'Droop quota',
    shortLabel: 'Quota',
    category: 'electoral',
    summary: 'The minimum votes needed to guarantee a seat under STV: floor(valid votes ÷ (seats + 1)) + 1.',
    aliases: Object.freeze(['quota', 'droop']),
    i18nTermKey: 'glossary.term.droop_quota',
    i18nSummaryKey: 'glossary.def.droop_quota',
  }),
  Object.freeze({
    key: 'transferable-surplus',
    term: 'Transferable surplus',
    shortLabel: 'Transferable surplus',
    category: 'electoral',
    summary: 'Votes above the Droop quota redistributed to voters’ next available preferences at a proportional transfer value.',
    aliases: Object.freeze(['surplus', 'surplus-transfer', 'transferable-votes']),
    i18nTermKey: 'glossary.term.transferable_surplus',
    i18nSummaryKey: 'glossary.def.transferable_surplus',
  }),
  Object.freeze({
    key: 'townland',
    term: 'Townland',
    shortLabel: 'Townland',
    category: 'geography',
    summary: 'The smallest traditional land division across Ireland (over 61,000 in total), used in historic censuses, land valuation, and local maps.',
    aliases: Object.freeze(['townlands']),
    i18nTermKey: 'glossary.term.townland',
    i18nSummaryKey: 'glossary.def.townland',
  }),
  Object.freeze({
    key: 'barony',
    term: 'Barony',
    shortLabel: 'Barony',
    category: 'geography',
    summary: 'A historic subdivision of an Irish county, widely used in 17th- to 19th-century censuses, surveys, and local administration.',
    aliases: Object.freeze(['baronies']),
    i18nTermKey: 'glossary.term.barony',
    i18nSummaryKey: 'glossary.def.barony',
  }),
  Object.freeze({
    key: 'civil-parish',
    term: 'Civil parish',
    shortLabel: 'Civil parish',
    category: 'geography',
    summary: 'A historic secular administrative unit (distinct from church parishes) used for 19th-century valuation, tithe, and census records across Ireland.',
    aliases: Object.freeze(['civil-parishes']),
    i18nTermKey: 'glossary.term.civil_parish',
    i18nSummaryKey: 'glossary.def.civil_parish',
  }),
  Object.freeze({
    key: 'poor-law-union',
    term: 'Poor Law Union',
    shortLabel: 'Poor Law Union',
    category: 'geography',
    summary: 'A 19th- and early 20th-century administrative area centred on a market-town workhouse, used for poor relief, civil registration, and census returns.',
    aliases: Object.freeze(['poor-law-unions', 'plu']),
    i18nTermKey: 'glossary.term.poor_law_union',
    i18nSummaryKey: 'glossary.def.poor_law_union',
  }),
  Object.freeze({
    key: 'ded',
    term: 'District Electoral Division (DED)',
    shortLabel: 'DED',
    category: 'geography',
    summary: 'A historic subdivision of a Poor Law Union (now called an Electoral Division in the Republic of Ireland) used for local elections and small-area census statistics.',
    aliases: Object.freeze(['district-electoral-division', 'district-electoral-divisions', 'deds']),
    i18nTermKey: 'glossary.term.ded',
    i18nSummaryKey: 'glossary.def.ded',
  }),
  Object.freeze({
    key: 'lgd',
    term: 'Local Government District (LGD)',
    shortLabel: 'LGD',
    category: 'geography',
    summary: 'A local council area in Northern Ireland: 26 districts existed from 1973 to 2015, reorganised into 11 districts in 2015.',
    aliases: Object.freeze(['local-government-district', 'local-government-districts', 'lgds']),
    i18nTermKey: 'glossary.term.lgd',
    i18nSummaryKey: 'glossary.def.lgd',
  }),
  Object.freeze({
    key: 'proni-d-series',
    term: 'PRONI D-series',
    shortLabel: 'PRONI D-series',
    category: 'archive',
    summary: 'Private-deposit collections at the Public Record Office of Northern Ireland (reference prefix D/), covering family papers, estate records, solicitors’ files, and community archives.',
    aliases: Object.freeze(['d-series', 'proni-d']),
    i18nTermKey: 'glossary.term.proni_d_series',
    i18nSummaryKey: 'glossary.def.proni_d_series',
  }),
  Object.freeze({
    key: 'pmtiles',
    term: 'PMTiles',
    shortLabel: 'PMTiles',
    category: 'gis',
    summary: 'A single-file, cloud-optimised vector tile archive that lets Civgraph stream zoomable map layers directly over HTTP range requests without a separate tile server.',
    aliases: Object.freeze(['pm-tiles']),
    i18nTermKey: 'glossary.term.pmtiles',
    i18nSummaryKey: 'glossary.def.pmtiles',
  }),
  Object.freeze({
    key: 'flatgeobuf',
    term: 'FlatGeobuf',
    shortLabel: 'FlatGeobuf',
    category: 'gis',
    summary: 'A compact binary GIS format (.fgb) with a built-in spatial index for fast streaming in the browser and direct opening in QGIS or other GIS software.',
    aliases: Object.freeze(['fgb']),
    i18nTermKey: 'glossary.term.flatgeobuf',
    i18nSummaryKey: 'glossary.def.flatgeobuf',
  }),
]));

/** @type {Map<string, GlossaryEntry>} */
const ENTRY_BY_KEY = new Map();
/** @type {Map<string, GlossaryEntry>} */
const ENTRY_BY_ALIAS = new Map();

for (const entry of GLOSSARY_ENTRIES) {
  ENTRY_BY_KEY.set(entry.key, entry);
  ENTRY_BY_ALIAS.set(entry.key, entry);
  if (entry.aliases) {
    for (const alias of entry.aliases) {
      ENTRY_BY_ALIAS.set(alias, entry);
    }
  }
}

/**
 * Normalize a raw glossary key or alias into a lowercase hyphenated lookup token.
 * @param {string | null | undefined} raw
 * @returns {string}
 */
export function normalizeGlossaryKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Look up a glossary entry by canonical key or alias.
 * @param {string | null | undefined} termKey
 * @returns {GlossaryEntry | null}
 */
export function getGlossaryEntry(termKey) {
  const norm = normalizeGlossaryKey(termKey);
  if (!norm) return null;
  return ENTRY_BY_KEY.get(norm) || ENTRY_BY_ALIAS.get(norm) || null;
}

/**
 * Return all glossary entries in canonical order.
 * @returns {readonly GlossaryEntry[]}
 */
export function listGlossaryEntries() {
  return GLOSSARY_ENTRIES;
}

/**
 * Escape HTML special characters for safe attribute/text interpolation.
 * @param {string} text
 * @returns {string}
 */
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Render a compact inline glossary trigger button with subtle dotted underline and accessible
 * ARIA attributes. Falls back to escaped plain text if `termKey` is not in the glossary.
 *
 * @param {string} termKey
 * @param {string} [label]
 * @returns {string}
 */
export function glossaryTermHtml(termKey, label) {
  const entry = getGlossaryEntry(termKey);
  const display = label !== undefined && label !== '' ? String(label) : (entry?.shortLabel || String(termKey || ''));
  if (!entry) return escapeHtml(display);
  return `<button type="button" class="cg-glossary-term" data-glossary-term="${escapeHtml(entry.key)}" aria-haspopup="dialog" aria-expanded="false" aria-controls="cgGlossaryPopover">${escapeHtml(display)}</button>`;
}

/**
 * Compute viewport-clamped coordinates for a fixed-position glossary popover anchored to a
 * trigger's bounding rect. Prefers below the trigger, flips above when bottom space is tight,
 * and clamps horizontally inside `[margin, viewport.width - popover.width - margin]`.
 *
 * @param {RectLike} triggerRect
 * @param {{ width: number, height: number }} popoverSize
 * @param {{ width: number, height: number }} viewport
 * @param {{ gap?: number, margin?: number }} [options]
 * @returns {PopoverPosition}
 */
export function computeGlossaryPosition(triggerRect, popoverSize, viewport, options = {}) {
  const gap = options.gap ?? 8;
  const margin = options.margin ?? 12;

  const vw = Math.max(0, viewport.width);
  const vh = Math.max(0, viewport.height);
  const pw = Math.max(0, Math.min(popoverSize.width, Math.max(0, vw - margin * 2)));
  const ph = Math.max(0, popoverSize.height);

  const spaceBelow = vh - triggerRect.bottom - margin;
  const spaceAbove = triggerRect.top - margin;
  /** @type {'bottom' | 'top'} */
  const placement = (spaceBelow >= ph + gap || spaceBelow >= spaceAbove) ? 'bottom' : 'top';

  const rawTop = placement === 'bottom'
    ? triggerRect.bottom + gap
    : triggerRect.top - ph - gap;

  const maxTop = Math.max(margin, vh - ph - margin);
  const top = Math.round(Math.min(Math.max(margin, rawTop), maxTop));

  const triggerCenterX = triggerRect.left + triggerRect.width / 2;
  const rawLeft = triggerCenterX - pw / 2;
  const maxLeft = Math.max(margin, vw - pw - margin);
  const left = Math.round(Math.min(Math.max(margin, rawLeft), maxLeft));

  return { top, left, placement };
}
