// Browse's document head: title, description, canonical link and link-preview tags; moved verbatim from
// browse.js (refactor R8c, 5 Dec 2026).
import { slugify } from '../pkg/core/src/format.js';
import { SITE } from '../pkg/config/src/config.js';
import { publicSubtitle, repairText } from './record-model.js';
import { PATH_ROUTE_TYPES, pathRouteParts, SECTION_LAYER } from './context.js';
import { readerSummaryText } from './detail.js';
import { countText, formatDate, formatNumber, joinList, normalizeArray } from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').Json} Json
 */

// THE DOCUMENT HEAD FOLLOWS THE VIEW. Every Browse, Records and Catalogue view used to be
// titled "Browse - Civgraph" with the same description, so a bookmark, a tab and a search
// result could not tell Gerry Adams from the 2024 election. packages/api/src/pages/browse-page.js
// writes the same title, description and canonical into the HTML of the path-style URLs.
const SITE_ORIGIN = SITE.origin;
// The shell's own head, restored on the landing view. A path-style page arrives with the
// record's head already written in, so it uses the /browse/ shell's values instead.
export const BASE_HEAD = pathRouteParts()
  ? {
    title: 'Browse – Civgraph',
    description: 'Browse Civgraph maps, elections, features, parties, persons, books, tables, and sources.',
    canonical: `${SITE_ORIGIN}/browse/`
  }
  : {
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href')
      || `${SITE_ORIGIN}${SECTION_LAYER === 'source' ? '/catalogue/' : SECTION_LAYER === 'data' ? '/records/' : '/browse/'}`
  };

export function sectionName() {
  if (SECTION_LAYER === 'source') return 'Catalogue';
  if (SECTION_LAYER === 'data') return 'Records';
  return 'Browse';
}

/** "Gerry Adams – Person – Civgraph"; an election's title already says what it is. @param {string} type @param {{ singular?: string } | undefined} config @param {string} title */
export function recordDocumentTitle(type, config, title) {
  if (type === 'elections' || !config?.singular) return `${title} – Civgraph`;
  return `${title} – ${config.singular} – Civgraph`;
}

/** @param {{ title?: string, description?: string, canonical?: string }} [head] */
export function setDocumentHead({ title, description, canonical } = {}) {
  document.title = title || BASE_HEAD.title;
  const text = truncateDescription(description || BASE_HEAD.description);
  let meta = document.querySelector('meta[name="description"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'description');
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', text);
  let link = document.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', canonical || BASE_HEAD.canonical);
}

export function resetDocumentHead() {
  setDocumentHead({});
}

/** @param {Json} value @param {number} [limit] */
function truncateDescription(value, limit = 300) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > limit * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

// Records with a path-style page canonicalise there, whichever shell (/browse/, /records/,
// /catalogue/) and whichever id they were opened by, so each is indexed once.
/** @param {string} type @param {BrowseItem} item */
export function recordCanonicalUrl(type, item) {
  if (!PATH_ROUTE_TYPES.has(type)) return BASE_HEAD.canonical;
  const slug = item['slug'] || slugify(item['id'] || item['key'] || item['title']);
  return `${SITE_ORIGIN}/browse/${type}/${encodeURIComponent(slug)}`;
}

/** @param {string} type @param {BrowseItem} item */
export function documentDescriptionForItem(type, item) {
  if (type === 'persons') {
    const name = item['name'] || item['title'];
    const parties = joinList(normalizeArray(item['parties']).slice(0, 3).map((party) => party.name));
    const stood = Number(item['totals']?.stood) || normalizeArray(item['elections']).length;
    const elected = Number(item['totals']?.elected) || normalizeArray(item['elections']).filter((row) => row.elected).length;
    const places = joinList(normalizeArray(item['constituencies']).slice(0, 4).map((place) => place.name));
    const who = parties ? `${name} (${parties})` : name;
    if (!stood) return `${who}. Election results, parties and sources on Civgraph.`;
    const contests = `${formatNumber(stood)} ${stood === 1 ? 'election' : 'elections'}`;
    const won = `${formatNumber(elected)} ${elected === 1 ? 'time' : 'times'}`;
    let sentence = places ? `${who} stood in ${contests} in ${places}.` : `${who} stood in ${contests}.`;
    if (elected) sentence = places ? `${who} stood in ${contests} in ${places}, elected ${won}.` : `${who} stood in ${contests}, elected ${won}.`;
    return `${sentence} Election results, parties and sources on Civgraph.`;
  }
  return heroDescriptionForItem(type, item) || readerSummaryText(type, item) || `${item['title']} on Civgraph.`;
}

/** @param {string} type @param {BrowseItem} item */
export function heroDescriptionForItem(type, item) {
  if (type === 'register-interests') {
    const parts = [
      item['memberName'],
      item['electedBody'],
      formatDate(item['date']),
      item['interestCount'] ? countText(item['interestCount'], 'interest') : null,
      item['nonNilInterestCount'] !== undefined ? `${formatNumber(item['nonNilInterestCount'])} declared` : null
    ].filter(Boolean);
    return parts.join(' · ');
  }
  return repairText(item['description']) || publicSubtitle(item['subtitle']);
}
