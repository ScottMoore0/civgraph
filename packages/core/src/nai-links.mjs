// @ts-check
/**
 * Links from Civgraph Browse record pages to the National Archives of Ireland online catalogue
 * (data/database/nai-links.json, through its generated browser slice; owner-approved #17,
 * 31 Dec 2026). Reference codes, plain years, optional constituency labels and links only:
 * nothing of the Archives' titles or descriptions is copied. The entry URL is built in one place
 * (naiEntryUrl) so a single change mends every link.
 * Pure. Unit test nai-links.test.mjs.
 */
import naiLinksSlice from '@civgraph/registries/browser/nai-links.mjs';

/**
 * @typedef {'election' | 'referendum' | 'parish' | 'body' | 'council' | 'office'} NaiPageKind
 * @typedef {{ priref: string, ref: string, years?: string, place?: string, countySeries?: boolean }} NaiLinkItem
 * @typedef {{ head: string, items: readonly NaiLinkItem[] }} NaiLinkGroup
 * @typedef {{ kind: NaiPageKind, groups: readonly NaiLinkGroup[] }} NaiPageRecord
 * @typedef {{ schemaVersion: number, source: string, entryUrlPrefix: string, approvedOn: string, pages: Record<string, NaiPageRecord> }} NaiLinksDocument
 * @typedef {{ kind: NaiPageKind, note: string, total: number, groups: readonly NaiLinkGroup[] }} NaiPageLinks
 */

const DATA = /** @type {NaiLinksDocument} */ (/** @type {unknown} */ (naiLinksSlice));

/** The single prefix from which every National Archives of Ireland catalogue entry URL is built. */
export const NAI_ENTRY_URL_PREFIX = DATA.entryUrlPrefix;

/** The section heading shown on every Browse record page that carries NAI links. */
export const NAI_SECTION_HEADING = 'National Archives of Ireland';

/** The approved note shown under the section heading, by page kind. */
export const NAI_SECTION_NOTES = Object.freeze(/** @type {Record<NaiPageKind, string>} */ ({
  election: 'Files about this election. Each link opens the Archives’ own entry.',
  referendum: 'Files about this referendum. Each link opens the Archives’ own entry.',
  parish: 'About this parish. Each link opens the Archives’ own entry.',
  council: 'Files about this council. Each link opens the Archives’ own entry.',
  body: 'Files about this body. Each link opens the Archives’ own entry.',
  office: 'Files about this office. Each link opens the Archives’ own entry.',
}));

/**
 * Build the catalogue URL for a single NAI entry priref (digits only), or '' if invalid.
 * @param {unknown} priref
 * @param {string} [prefix]
 * @returns {string}
 */
export function naiEntryUrl(priref, prefix = NAI_ENTRY_URL_PREFIX) {
  const id = String(priref ?? '').trim();
  if (!/^\d+$/.test(id)) return '';
  return `${prefix}${id}`;
}

/**
 * Canonical page key ("<type>/<slug>") for NAI link lookup, or '' when either part is empty.
 * @param {unknown} type
 * @param {unknown} slug
 * @returns {string}
 */
export function naiPageKey(type, slug) {
  const t = String(type ?? '').trim();
  const s = String(slug ?? '').trim();
  return t && s ? `${t}/${s}` : '';
}

/**
 * The NAI links for a Browse record page key (e.g. "elections/dail-eireann-1973-02-28"), or null
 * when the page has none.
 * @param {unknown} pageKey
 * @param {NaiLinksDocument} [doc]
 * @returns {NaiPageLinks | null}
 */
export function naiLinksFor(pageKey, doc = DATA) {
  const key = String(pageKey ?? '').trim();
  if (!key) return null;
  const page = Object.hasOwn(doc.pages, key) ? doc.pages[key] : undefined;
  if (!page || !page.groups.length) return null;
  const total = page.groups.reduce((sum, group) => sum + group.items.length, 0);
  if (!total) return null;
  return {
    kind: page.kind,
    note: NAI_SECTION_NOTES[page.kind] || NAI_SECTION_NOTES.election,
    total,
    groups: page.groups,
  };
}

/**
 * All page keys that carry NAI links, in the data file's deterministic order.
 * @param {NaiLinksDocument} [doc]
 * @returns {string[]}
 */
export function allNaiPageKeys(doc = DATA) {
  return Object.keys(doc.pages);
}
