/**
 * Pure model for the unified Share / Cite popover and Download Metadata helpers (R7, R12).
 *
 * Provides deterministic download filenames (`civgraph-<slug>-<date>.<ext>`), compact download
 * badges (`CSV · 42 KB`), plain-text citations, and progressive action lists including native
 * `navigator.share()` when available. No DOM, no network I/O.
 */
import { defineToggle } from './state/machine.js';

/** Open/closed state machine for a Share/Cite popover (architecture rule R7). */
export const SHARE_POPOVER = defineToggle('share popover', ['closed', 'open']);

/**
 * @typedef {'copy-link' | 'copy-citation' | 'print' | 'native-share'} ShareActionId
 */

/**
 * @typedef {{ id: ShareActionId, label: string }} ShareActionItem
 */

/**
 * Format a byte count into a compact human-readable file size (`840 B`, `42 KB`, `1.8 MB`).
 * Returns empty string when bytes is not a positive finite number.
 * @param {number | null | undefined} bytes
 * @returns {string}
 */
export function formatFileSize(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Format a compact download badge label, e.g. `CSV · 42 KB` or `GeoJSON · 1.8 MB`.
 * @param {string} format
 * @param {number | null | undefined} [bytes]
 * @returns {string}
 */
export function formatDownloadBadge(format, bytes = null) {
  const cleanFormat = String(format || '').trim();
  const size = formatFileSize(bytes);
  if (cleanFormat && size) return `${cleanFormat} · ${size}`;
  return cleanFormat || size;
}

/**
 * Clean a slug fragment for safe ASCII filenames (lowercase, letters, digits, single hyphens).
 * @param {unknown} raw
 * @returns {string}
 */
function cleanSlugFragment(raw) {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'export';
}

/**
 * Normalize an ISO date string (YYYY-MM-DD) or Date object for deterministic filenames.
 * @param {string | Date | null | undefined} date
 * @returns {string}
 */
function normalizeDateToken(date) {
  if (date instanceof Date && Number.isFinite(date.getTime())) {
    return date.toISOString().slice(0, 10);
  }
  const str = String(date || '').trim();
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(str);
  if (iso && iso[1]) return iso[1];
  const yearOnly = /^(\d{4})$/.exec(str);
  if (yearOnly && yearOnly[1]) return yearOnly[1];
  return '';
}

/**
 * Build a deterministic Civgraph download filename: `civgraph-<slug>-<date>.<ext>`.
 * Avoids double `civgraph-` prefix and sanitizes extension and slug cleanly.
 * @param {string} slug
 * @param {string} ext
 * @param {string | Date | null | undefined} [date]
 * @returns {string}
 */
export function deterministicDownloadFilename(slug, ext, date = null) {
  const base = cleanSlugFragment(slug).replace(/^civgraph-/, '') || 'export';
  const cleanExt = String(ext || 'csv')
    .trim()
    .replace(/^\.+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '') || 'csv';
  const dateToken = normalizeDateToken(date);
  return dateToken ? `civgraph-${base}-${dateToken}.${cleanExt}` : `civgraph-${base}.${cleanExt}`;
}

/**
 * Build a clean plain-text bibliographic citation for clipboard copy.
 * @param {{
 *   title?: string | null | undefined,
 *   url?: string | null | undefined,
 *   publisher?: string | null | undefined,
 *   date?: string | null | undefined,
 *   accessed?: string | null | undefined
 * }} input
 * @returns {string}
 */
export function buildCitationText(input) {
  const parts = [];
  const title = String(input?.title || '').trim();
  const publisher = String(input?.publisher || 'Civgraph').trim();
  const date = String(input?.date || '').trim();
  const url = String(input?.url || '').trim();
  const accessed = String(input?.accessed || '').trim();

  if (title) parts.push(`${title}.`);
  if (publisher) parts.push(date ? `${publisher} (${date}).` : `${publisher}.`);
  if (url) parts.push(url);
  if (accessed) parts.push(`(Accessed ${accessed})`);
  return parts.join(' ').trim();
}

/**
 * Build the ordered action menu for the Share / Cite popover.
 * Progressive enhancement: includes `Share…` only when `canNativeShare` is true.
 * @param {{
 *   hasUrl?: boolean,
 *   hasCitation?: boolean,
 *   canPrint?: boolean,
 *   canNativeShare?: boolean
 * }} [options]
 * @returns {ShareActionItem[]}
 */
export function buildShareActions(options = {}) {
  /** @type {ShareActionItem[]} */
  const actions = [];
  if (options.hasUrl !== false) actions.push({ id: 'copy-link', label: 'Copy link' });
  if (options.hasCitation !== false) actions.push({ id: 'copy-citation', label: 'Copy citation' });
  if (options.canPrint !== false) actions.push({ id: 'print', label: 'Print / Save PDF' });
  if (options.canNativeShare === true) actions.push({ id: 'native-share', label: 'Share…' });
  return actions;
}
