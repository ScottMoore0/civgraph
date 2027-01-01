/**
 * Pure model for the Citation Source Drawer (architecture rule R12).
 *
 * Normalizes source metadata from either /_api/sources?slug=...&view=detail or inline citation
 * data attributes, classifies external / Internet Archive / download links, and builds the link
 * to view all records citing the source. No DOM, no network I/O.
 */
import { defineToggle } from './state/machine.js';

/** Open/closed state machine for the source drawer dialog (architecture rule R7). */
export const SOURCE_DRAWER = defineToggle('source drawer dialog', ['closed', 'open']);

/**
 * @typedef {import('./site-api.js').SourceDetailRecord} SourceDetailRecord
 */

/**
 * Raw citation metadata passed from a trigger button, footnote item, or API response.
 * @typedef {object} SourceTriggerInput
 * @property {string | null} [slug]
 * @property {string | null} [title]
 * @property {string | null} [publisher]
 * @property {string | null} [date]
 * @property {string | null} [category]
 * @property {string | null} [kind]
 * @property {string | null} [url]
 * @property {string | null} [archiveUrl]
 * @property {string | null} [licence]
 * @property {string | null} [licenceUrl]
 * @property {string | null} [note]
 * @property {string | null} [citation]
 */

/**
 * One classified link displayed inside the Source Drawer.
 * @typedef {object} DrawerLink
 * @property {string} label
 * @property {string} url
 * @property {'publisher' | 'archive' | 'file' | 'external'} role
 */

/**
 * Normalized Source Drawer view model.
 * @typedef {object} SourceDrawerView
 * @property {string} title
 * @property {string | null} slug
 * @property {string} publisher
 * @property {string} date
 * @property {string} category
 * @property {string} kind
 * @property {string} shortCitation
 * @property {string} description
 * @property {string} note
 * @property {{ name: string, url: string | null } | null} licence
 * @property {DrawerLink[]} links
 * @property {string | null} browseSourceUrl
 * @property {string} browseSourceLabel
 * @property {number | null} citedByCount
 */

/**
 * Accept only http(s) or root-relative site URLs.
 * @param {unknown} raw
 * @returns {string}
 */
export function cleanLinkUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value) || value.startsWith('/')) return value;
  return '';
}

/**
 * Detect whether a URL points at the Internet Archive / Wayback Machine.
 * @param {string} url
 * @returns {boolean}
 */
export function isInternetArchiveUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'archive.org' || host.endsWith('.archive.org');
  } catch {
    return false;
  }
}

/**
 * Extract a Browse source slug from a /browse/sources/<slug> path if present.
 * @param {unknown} href
 * @returns {string | null}
 */
export function sourceSlugFromHref(href) {
  const m = /^\/browse\/sources\/([^/?#]+)/.exec(String(href || '').trim());
  if (!m || !m[1]) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

/**
 * Format a provider string or string array.
 * @param {string | string[] | null | undefined} provider
 * @returns {string}
 */
function formatProvider(provider) {
  if (Array.isArray(provider)) return provider.map((p) => String(p || '').trim()).filter(Boolean).join(', ');
  return String(provider || '').trim();
}

/**
 * Normalize licence information from either an API record or inline trigger input.
 * @param {SourceDetailRecord['license'] | undefined} apiLicence
 * @param {string | null | undefined} fallbackName
 * @param {string | null | undefined} fallbackUrl
 * @returns {{ name: string, url: string | null } | null}
 */
function resolveLicence(apiLicence, fallbackName, fallbackUrl) {
  if (apiLicence) {
    if (typeof apiLicence === 'string' && apiLicence.trim()) {
      return { name: apiLicence.trim(), url: cleanLinkUrl(fallbackUrl) || null };
    }
    if (typeof apiLicence === 'object') {
      const name = [apiLicence.name || apiLicence.status, apiLicence.note].filter(Boolean).join(': ').trim();
      if (name) return { name, url: cleanLinkUrl(apiLicence.url) || cleanLinkUrl(fallbackUrl) || null };
    }
  }
  const name = String(fallbackName || '').trim();
  if (!name) return null;
  return { name, url: cleanLinkUrl(fallbackUrl) || null };
}

/**
 * Merge inline citation metadata with an optional /_api/sources detail record into one drawer model.
 * @param {SourceTriggerInput} inline
 * @param {SourceDetailRecord | null | undefined} [apiRecord]
 * @returns {SourceDrawerView}
 */
export function buildSourceDrawerView(inline, apiRecord = null) {
  const rec = apiRecord || {};
  const slug = String(rec.slug || inline.slug || '').trim() || null;
  const title = String(rec.title || inline.title || '').trim() || 'Source details';
  const publisher = formatProvider(rec.provider) || String(inline.publisher || '').trim();
  const date = String(rec.dateDisplay || rec.date || inline.date || '').trim();
  const category = String(rec.category || inline.category || '').trim();
  const kind = String(inline.kind || rec.type || '').trim();
  const shortCitation = String(rec.shortCitation || inline.citation || '').trim();
  const description = String(rec.description || '').trim();
  const note = String(inline.note || '').trim();
  const licence = resolveLicence(rec.license, inline.licence, inline.licenceUrl);

  /** @type {DrawerLink[]} */
  const links = [];
  /** @type {Set<string>} */
  const seenUrls = new Set();

  /** @param {string} label @param {unknown} rawUrl @param {DrawerLink['role']} role */
  const addLink = (label, rawUrl, role) => {
    const url = cleanLinkUrl(rawUrl);
    if (!url || seenUrls.has(url)) return;
    seenUrls.add(url);
    links.push({ label, url, role });
  };

  const primaryUrl = cleanLinkUrl(rec.originalUrl || rec.url || inline.url);
  if (primaryUrl) {
    addLink(
      isInternetArchiveUrl(primaryUrl) ? 'Open on Internet Archive' : 'Open external source',
      primaryUrl,
      isInternetArchiveUrl(primaryUrl) ? 'archive' : 'publisher',
    );
  }
  if (rec.originalUrl && rec.url && rec.url !== rec.originalUrl) {
    addLink(isInternetArchiveUrl(rec.url) ? 'Archived copy (Internet Archive)' : 'Archived copy', rec.url, 'archive');
  }
  addLink('Open on Internet Archive', rec.archiveItemUrl, 'archive');
  addLink('Archived copy (Internet Archive)', rec.viewport?.waybackUrl, 'archive');
  addLink('Archived copy', inline.archiveUrl, 'archive');
  addLink('Dataset page', rec.viewport?.canonicalDatasetUrl, 'external');

  const downloads = Array.isArray(rec.downloads) ? rec.downloads : [];
  for (const dl of downloads.slice(0, 4)) {
    const dlUrl = cleanLinkUrl(dl?.url);
    if (!dlUrl) continue;
    const dlLabel = String(dl.label || dl.name || dl.type || 'Download source file').trim();
    addLink(dlLabel, dlUrl, 'file');
  }

  const browseSourceUrl = slug
    ? `/browse/sources/${encodeURIComponent(slug)}`
    : (title && title !== 'Source details' ? `/browse/?q=${encodeURIComponent(title)}` : null);
  const browseSourceLabel = slug ? 'View all records citing this source' : 'Search Civgraph records for this source';
  const citedByCount = typeof rec.referenceCount === 'number' && rec.referenceCount > 0 ? rec.referenceCount : null;

  return {
    title,
    slug,
    publisher,
    date,
    category,
    kind,
    shortCitation,
    description,
    note,
    licence,
    links,
    browseSourceUrl,
    browseSourceLabel,
    citedByCount,
  };
}
