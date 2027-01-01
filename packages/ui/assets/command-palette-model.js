/**
 * Pure model for the Civgraph Global Search Command Palette (architecture rule R12).
 *
 * Groups results from /_api/find?view=suggest into reader-friendly entity categories, builds
 * direct jump actions to PRONI Search, QUB Catalogue, University Libraries, Maps and Browse,
 * and handles keyboard selection clamping. No DOM, no network I/O.
 */
import { defineToggle } from './state/machine.js';

/**
 * Open/closed state machine for the command palette dialog (architecture rule R7).
 */
export const PALETTE_DIALOG = defineToggle('command palette dialog', ['closed', 'open']);

/**
 * @typedef {import('./site-api.js').FindSuggestItem} FindSuggestItem
 */

/**
 * One item rendered inside a Command Palette group.
 * @typedef {object} PaletteEntry
 * @property {string} id
 * @property {string} title
 * @property {string} subtitle
 * @property {string} meta
 * @property {string} href
 * @property {string} badge
 */

/**
 * One grouped section of the Command Palette listbox.
 * @typedef {object} PaletteGroup
 * @property {string} id
 * @property {string} label
 * @property {number} total
 * @property {PaletteEntry[]} items
 */

/**
 * Ordered entity groups shown in the palette. Each maps one or more /_api/find record types.
 * @type {readonly { id: string, label: string, types: readonly string[], badges: Readonly<Record<string, string>> }[]}
 */
export const PALETTE_GROUPS = Object.freeze([
  Object.freeze({
    id: 'people',
    label: 'People',
    types: Object.freeze(['persons']),
    badges: Object.freeze({ persons: 'Person' }),
  }),
  Object.freeze({
    id: 'elections',
    label: 'Elections',
    types: Object.freeze(['elections']),
    badges: Object.freeze({ elections: 'Election' }),
  }),
  Object.freeze({
    id: 'maps',
    label: 'Maps & Statistics',
    types: Object.freeze(['maps']),
    badges: Object.freeze({ maps: 'Map' }),
  }),
  Object.freeze({
    id: 'places',
    label: 'Places & Areas',
    types: Object.freeze(['constituencies', 'places', 'bodies']),
    badges: Object.freeze({ constituencies: 'Constituency', places: 'Place', bodies: 'Body' }),
  }),
  Object.freeze({
    id: 'offices-parties',
    label: 'Offices & Parties',
    types: Object.freeze(['parties', 'offices', 'register-interests']),
    badges: Object.freeze({ parties: 'Party', offices: 'Office', 'register-interests': 'Register' }),
  }),
  Object.freeze({
    id: 'sources',
    label: 'Sources & Archives',
    types: Object.freeze(['sources', 'publishers']),
    badges: Object.freeze({ sources: 'Source', publishers: 'Publisher' }),
  }),
]);

/** Maximum items shown per entity group inside the command palette. */
export const MAX_ITEMS_PER_GROUP = 5;

/**
 * Format an optional start/end year span into concise metadata text.
 * @param {number | null | undefined} yearFrom
 * @param {number | null | undefined} yearTo
 * @returns {string}
 */
export function formatYearRange(yearFrom, yearTo) {
  const from = typeof yearFrom === 'number' && Number.isFinite(yearFrom) ? yearFrom : null;
  const to = typeof yearTo === 'number' && Number.isFinite(yearTo) ? yearTo : null;
  if (from === null && to === null) return '';
  if (from !== null && to !== null && from !== to) return `${from}–${to}`;
  return String(from ?? to);
}

/**
 * Canonical Civgraph URL for a /_api/find item.
 * @param {{ type: string, slug: string }} item
 * @returns {string}
 */
export function paletteItemHref(item) {
  const type = String(item.type || '').trim();
  const slug = String(item.slug || '').trim();
  if (!type || !slug) return '/browse/';
  return `/browse/${encodeURIComponent(type)}/${encodeURIComponent(slug)}`;
}

/**
 * Group /_api/find?view=suggest items into ordered display categories.
 * @param {readonly FindSuggestItem[] | null | undefined} items
 * @param {Readonly<Record<string, number>> | null | undefined} [counts]
 * @param {number} [perGroup]
 * @returns {PaletteGroup[]}
 */
export function groupSearchResults(items, counts = {}, perGroup = MAX_ITEMS_PER_GROUP) {
  const list = Array.isArray(items) ? items : [];
  const totals = counts || {};
  /** @type {PaletteGroup[]} */
  const groups = [];

  for (const def of PALETTE_GROUPS) {
    const matched = list.filter((item) => def.types.includes(item.type)).slice(0, perGroup);
    if (!matched.length) continue;
    const total = def.types.reduce((sum, type) => sum + (Number(totals[type]) || 0), 0) || matched.length;
    groups.push({
      id: def.id,
      label: def.label,
      total,
      items: matched.map((item, idx) => ({
        id: `cg-cmdk-opt-${def.id}-${idx}`,
        title: String(item.label || item.slug || ''),
        subtitle: String(item.detail || ''),
        meta: formatYearRange(item.yearFrom, item.yearTo),
        href: paletteItemHref(item),
        badge: def.badges[item.type] || item.type,
      })),
    });
  }

  return groups;
}

/**
 * Direct jump actions for a typed query (PRONI Search, QUB Catalogue, University Libraries, Maps,
 * Browse), or curated navigation shortcuts when the search box is empty.
 * @param {string} rawQuery
 * @returns {PaletteGroup}
 */
export function buildJumpGroup(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) {
    return {
      id: 'destinations',
      label: 'Jump to',
      total: 7,
      items: [
        { id: 'cg-cmdk-dest-maps', title: 'Interactive Maps', subtitle: 'Historical boundaries, census overlays & election maps', meta: '', href: '/maps/', badge: 'Maps' },
        { id: 'cg-cmdk-dest-browse', title: 'Browse Records', subtitle: 'People, elections, parties, offices, sources & maps', meta: '', href: '/browse/', badge: 'Browse' },
        { id: 'cg-cmdk-dest-elections', title: 'Elections App', subtitle: 'Constituency histories, STV counts & party trends', meta: '', href: '/apps/elections/', badge: 'App' },
        { id: 'cg-cmdk-dest-lawmakers', title: 'Lawmakers', subtitle: 'Members, parliamentary votes & speeches', meta: '', href: '/apps/lawmakers/', badge: 'App' },
        { id: 'cg-cmdk-dest-proni', title: 'PRONI Search', subtitle: 'Public Record Office of Northern Ireland catalogue', meta: '', href: '/apps/proni-search/', badge: 'Archive' },
        { id: 'cg-cmdk-dest-qub', title: 'QUB Library Catalogue', subtitle: 'Queen’s University Belfast library holdings', meta: '', href: '/apps/qub-catalogue/', badge: 'Library' },
        { id: 'cg-cmdk-dest-libs', title: 'Irish University Libraries', subtitle: 'Combined search across Irish university catalogues', meta: '', href: '/apps/library-search/', badge: 'Library' },
      ],
    };
  }

  const encoded = encodeURIComponent(q);
  return {
    id: 'jump-actions',
    label: 'Search across Civgraph & Archives',
    total: 5,
    items: [
      { id: 'cg-cmdk-jump-maps', title: `Search Maps for “${q}”`, subtitle: 'Boundary maps, places & statistical layers', meta: '', href: `/maps/#q=${encoded}`, badge: 'Maps' },
      { id: 'cg-cmdk-jump-browse', title: `All Browse records for “${q}”`, subtitle: 'Full paginated search across all record types', meta: '', href: `/browse/?q=${encoded}`, badge: 'Browse' },
      { id: 'cg-cmdk-jump-proni', title: `Search PRONI for “${q}”`, subtitle: 'Public Record Office of Northern Ireland eCatalogue', meta: '', href: `/apps/proni-search/?q=${encoded}`, badge: 'PRONI' },
      { id: 'cg-cmdk-jump-qub', title: `Search QUB Catalogue for “${q}”`, subtitle: 'Queen’s University Belfast library catalogue', meta: '', href: `/apps/qub-catalogue/?q=${encoded}`, badge: 'QUB' },
      { id: 'cg-cmdk-jump-libs', title: `Search University Libraries for “${q}”`, subtitle: 'Irish university library catalogues', meta: '', href: `/apps/library-search/?q=${encoded}`, badge: 'Libraries' },
    ],
  };
}

/**
 * Wrap-around keyboard index calculation for ArrowDown / ArrowUp navigation.
 * @param {number} current  current active index (-1 when none selected)
 * @param {number} delta    +1 or -1
 * @param {number} count    total selectable options
 * @returns {number}
 */
export function nextActiveIndex(current, delta, count) {
  if (count <= 0) return -1;
  if (current < 0) return delta >= 0 ? 0 : count - 1;
  return (current + delta + count) % count;
}
