/**
 * Pure helpers of the map app (packages/map/app/app.js and packages/map/src/app/*): HTML escaping, election entity keys
 * and the page= address parameter, byte and search-text formatting. No DOM, no app state.
 */
import electionBodies from '../../../registries/src/browser/election-bodies.mjs';

/** @param {unknown} value */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => (/** @type {string} */ (/** @type {Record<string, string>} */ ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch])));
}

/** @param {unknown} value */
export function slugifyEntityKey(value) {
  return /** @type {string} */ (String(value || '')
    .split('|')[0])
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(party|candidate|person|name):/, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** @param {unknown} value */
export function normalizeEntityName(value) {
  return /** @type {string} */ (String(value || '')
    .split('|')[0])
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/['\u2018\u2019`]/g, '')
    .replace(/[-_/.,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * A body the election-bodies registry describes (data/registries/election-bodies.json), or undefined.
 * @param {string} id
 * @returns {{ name?: string, typeLabel?: string } | undefined}
 */
function registryBody(id) {
  return Object.prototype.hasOwnProperty.call(electionBodies, id)
    ? /** @type {Record<string, { name?: string, typeLabel?: string }>} */ (electionBodies)[id]
    : undefined;
}

/** @param {unknown} key */
export function electionBodyFromEntityKey(key) {
  const bodyKey = String(key || '').split('__')[0];
  if (!bodyKey) return '';
  if (bodyKey.startsWith('local-government')) return 'Local Government Districts';
  const bodies = new Map([
    ['dail-eireann', 'Dáil Éireann'],
    ['house-of-commons-of-the-united-kingdom', 'House of Commons of the United Kingdom'],
    ['northern-ireland-assembly', 'Northern Ireland Assembly'],
    ['northern-ireland-forum-for-political-dialogue', 'Northern Ireland Forum for Political Dialogue'],
    ['northern-ireland-constitutional-convention', 'Northern Ireland Constitutional Convention'],
    ['parliament-of-northern-ireland', 'Parliament of Northern Ireland'],
    ['european-parliament', 'European Parliament'],
    ['ireland-european', 'European Parliament (Ireland)'],
    ['ireland-president', 'President of Ireland'],
    ['president-of-ireland', 'President of Ireland'],
    ['ireland-referendum', 'Referendum (Ireland)'],
    ['ireland-local', 'Local Government (Ireland)']
  ]);
  return bodies.get(bodyKey) || registryBody(bodyKey)?.name || bodyKey.replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * @param {unknown} key
 * @param {string} [title]
 */
export function electionTypeFromEntityKey(key, title = '') {
  const bodyKey = /** @type {string} */ (String(key || '').split('__')[0]);
  const label = `${bodyKey} ${title || ''}`;
  const registered = registryBody(bodyKey)?.typeLabel;
  if (registered) return registered;
  if (bodyKey.startsWith('local-government') || bodyKey === 'ireland-local') return 'Local';
  if (bodyKey === 'house-of-commons-of-the-united-kingdom') return 'Westminster';
  if (bodyKey === 'dail-eireann') return 'Dáil';
  if (bodyKey === 'northern-ireland-assembly') return 'Assembly';
  if (bodyKey === 'northern-ireland-forum-for-political-dialogue') return 'Forum';
  if (bodyKey === 'northern-ireland-constitutional-convention') return 'Convention';
  if (bodyKey === 'parliament-of-northern-ireland') return 'Parliament of NI';
  if (bodyKey === 'european-parliament' || bodyKey === 'ireland-european') return 'European';
  if (bodyKey === 'ireland-president' || bodyKey === 'president-of-ireland') return 'Presidential';
  if (/referendum/i.test(label)) return 'Referendum';
  // Belfast County Borough, Strabane Urban District and the like: councils, so local elections.
  // arch-ok R6: words matched inside a body key, old ones too (strabane-urban-district), not a list of the registry's council types
  if (/council|borough|urban-district|rural-district|corporation/i.test(bodyKey)) return 'Local';
  if (bodyKey === 'seanad-eireann') return 'Seanad';
  return bodyKey ? bodyKey.replace(/-/g, ' ') : 'Election';
}

/** @param {unknown} value */
export function formatBytes(value) {
  const bytes = Number(value || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let amount = bytes;
  let unitIndex = 0;
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024;
    unitIndex += 1;
  }
  return `${amount.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

/** @param {unknown} name */
export function shortCacheName(name) {
  return String(name || '')
    .replace(/^civgraph-test2-sw-v\d+-/, '')
    .replace(/^civgraph-/, '');
}

/** @param {unknown} value */
export function normalizeSearchText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** The kinds of page the catalogue pane opens for an election entity; "person" is a candidate. */
export const ENTITY_TYPE_LABEL = Object.freeze({
  party: 'Party',
  candidate: 'Person',
  constituency: 'Constituency',
  dea: 'District Electoral Area',
  lgd: 'Council',
  feature: 'Feature'
});

/** @param {unknown} kind */
export function canonicalEntityKind(kind) {
  const value = String(kind || '').toLowerCase();
  if (value === 'person' || value === 'candidate') return 'candidate';
  return ENTITY_TYPE_LABEL[/** @type {keyof typeof ENTITY_TYPE_LABEL} */ (value)] && value !== 'feature' ? value : '';
}

/**
 * How the address names a page: page=person:ian-paisley-48601, page=party:dup.
 * @param {{ kind?: string, key?: string } | null | undefined} page
 */
export function pageParamOf(page) {
  if (!page?.kind || !page.key) return '';
  return `${page.kind === 'candidate' ? 'person' : page.kind}:${page.key}`;
}

/**
 * @param {unknown} value
 * @returns {{ kind: string, key: string } | null}
 */
export function parsePageParam(value) {
  const text = String(value || '');
  const at = text.indexOf(':');
  if (at <= 0) return null;
  const rawKind = text.slice(0, at);
  const key = text.slice(at + 1);
  if (!key) return null;
  if (rawKind === 'feature') return { kind: 'feature', key };
  const kind = canonicalEntityKind(rawKind);
  return kind ? { kind, key } : null;
}

/** A readable name for a page whose data has not arrived: the name part of a "Name|Party" key,
 * else the key, else for a bare person id, "Person 48601".
 * @param {string} kind
 * @param {unknown} key
 */
export function entityKeyLabel(kind, key) {
  const text = /** @type {string} */ (String(key || '').split('|')[0]).trim();
  if (kind === 'candidate' && /^\d+$/.test(text)) return `Person ${text}`;
  if (kind === 'candidate' && /-\d+$/.test(text)) {
    return text.replace(/-\d+$/, '').split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
  }
  return text;
}

/**
 * Where to look for a page in Browse when it cannot be opened here: a search of its section.
 * @param {string} kind
 * @param {unknown} label
 */
export function entityBrowseSearchUrl(kind, label) {
  const section = kind === 'party' ? 'parties' : kind === 'candidate' ? 'persons' : 'features';
  return `/browse/#/${section}?q=${encodeURIComponent(/** @type {string} */ (String(label || '').split('|')[0]).trim())}`;
}

/**
 * fn over items, at most `limit` at a time, results in the items' order.
 * @template T, R
 * @param {readonly T[]} items
 * @param {number} limit
 * @param {(item: T, index: number) => R | Promise<R>} fn
 * @returns {Promise<R[]>}
 */
export async function mapWithConcurrency(items, limit, fn) {
  /** @type {R[]} */
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(/** @type {T} */ (items[index]), index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Whether marking an opened election in the catalogue list may put the list back in front of
 * the reader. Never while a page is in the pane (a party's, person's, constituency's or a map's
 * details), or while the address names a page still being restored: the election in the same
 * address loads first, and putting the list back then swapped a shared page=person link for
 * the catalogue and dropped its search (review 28 Nov 2026, E1). Asked when the mark is
 * scheduled and again each time it runs, since the page may open in between.
 * @param {{ currentPage?: object | null, currentDetailMapId?: string | null, pendingPage?: object | null, detailViewOpen?: boolean }} state
 * @returns {boolean}
 */
export function catalogueListMayTakeOver({ currentPage = null, currentDetailMapId = null, pendingPage = null, detailViewOpen = false }) {
  if (pendingPage) return false;
  if ((currentPage || currentDetailMapId) && detailViewOpen) return false;
  return true;
}
