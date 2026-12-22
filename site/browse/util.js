// Browse's small helpers: search text, record summaries, status and source labels, formatting; moved
// verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { foldSearchText, siteNumber } from '../pkg/core/src/format.js';
import { SHORT_MONTHS } from '../pkg/core/src/date-format.mjs';
import { publicSubtitle, repairText } from './record-model.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').Json} Json
 */

/** Rows in date order, oldest first; rows without a date keep their place at the end. @param {Json[] | null | undefined} rows */
export function byDate(rows) {
  return [...(rows || [])].sort((a, b) => String(a?.date || '9999').localeCompare(String(b?.date || '9999')));
}

/**
 * @param {unknown} value
 */
export function sourceKindLabel(value) {
  return String(value || '')
    .replace(/^historical-/, '')
    .replace(/-register$/, '')
    .replace(/current-provider-json-api/, 'current API')
    .replace(/filtered-westminster-csv/, 'NI MP CSV')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * @param {Json[]} items
 * @param {string} query
 */
export function filterItems(items, query) {
  if (!query) return [...items];
  // Fadas and other accents are folded on both sides, and every word must appear somewhere:
  // most readers type "Micheal Martin" or "fianna fail", which matched nothing before.
  const phrase = normalizeSearchQuery(query);
  const words = phrase.split(/\s+/).filter(Boolean);
  const matches = items.filter((item) => {
    const text = searchableText(item);
    return words.every((word) => text.includes(word));
  });
  // A record whose own title is the phrase, then one whose title contains it, before records
  // found only through an alias ("Ulster DUP" must not put the DUP above the UUP).
  const rank = (/** @type {BrowseItem} */ item) => {
    const titles = [item['title'] || item['name'], item['shortName']].filter(Boolean).map(normalizeSearchQuery);
    return titles.includes(phrase) ? 0 : titles.some((title) => title.includes(phrase)) ? 1 : 2;
  };
  return matches.map((item, index) => [rank(item), index, item]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , item]) => item);
}

/**
 * @param {BrowseItem} item
 */
function searchableText(item) {
  return foldSearchText([
    item['id'],
    item['key'],
    item['title'],
    item['name'],
    item['subtitle'],
    item['description'],
    item['category'],
    item['group'],
    item['provider'],
    item['body'],
    item['date'],
    item['status'],
    item['canonicalName'],
    item['observedNames'],
    item['knownAliases'],
    item['shortName'],
    item['memberName'],
    item['memberType'],
    item['electedBody'],
    item['chamber'],
    item['jurisdiction'],
    item['constituency'],
    item['constituencies'],
    item['categories'],
    item['parties'],
    item['sourceTitle'],
    item['sourceTitles'],
    item['sourceKind'],
    item['sourceKinds'],
    item['interestSummary'],
    item['interestText'],
    item['keywords']
  ].flat().filter(Boolean).join(' '));
}

/**
 * @param {Json[]} items
 * @param {string} id
 */
export function findItem(items, id) {
  const needle = decodeURIComponent(id || '').toLowerCase();
  // previousSlugs keeps links from an earlier id scheme working. Person slugs changed
  // when candidacies gained registry ids, and these are hash URLs, so the server never
  // sees the slug and a redirect could not catch them. Matched last, so a current slug
  // always wins over another record's old one.
  return items.find((item) => String(item.slug || '').toLowerCase() === needle
      || String(item.id || '').toLowerCase() === needle
      || String(item.key || '').toLowerCase() === needle)
    || items.find((item) => (item.previousSlugs || [])
      .some((/** @type {Json} */ slug) => String(slug || '').toLowerCase() === needle));
}

/**
 * @param {string} type
 * @param {BrowseItem} item
 */
export function metaForItem(type, item) {
  if (type === 'elections') return [formatDate(item['date']), item['body'], publicSubtitle(String(item['subtitle'] || '').replace(/^1 constituencies\b/, '1 constituency')), item['geography']];
  if (type === 'features') return [item['category'], item['featureCount'] ? countText(item['featureCount'], 'feature') : null, item['relatedElectionCount'] ? countText(item['relatedElectionCount'], 'election') : null];
  // The subtitle already says the years and the number of linked elections; the counts that
  // followed repeated it ("26 contests 26 contests").
  if (type === 'parties') return [publicSubtitle(item['subtitle']), item['occurrenceCount'] ? countText(item['occurrenceCount'], 'candidacy', 'candidacies') : null];
  if (type === 'persons') {
    // Their parties, the years and the contests: the subtitle opens with the first of the parties.
    const parties = normalizeArray(item['parties']).slice(0, 3).map((party) => String(party?.name || party));
    const facts = String(publicSubtitle(item['subtitle']) || '').split(' · ');
    return [joinList(parties), ...facts.filter((fact) => !parties.includes(fact)), item['totals']?.elected !== undefined ? `${formatNumber(item['totals'].elected)} elected` : null];
  }
  // The title already gives the body and the date.
  if (type === 'register-interests') return [
    item['constituency'] || joinList(item['constituencies']),
    item['interestCount'] ? countText(item['interestCount'], 'interest') : item['category']
  ];
  if (type === 'sources') return [sourceTypeLabel(item['type']), item['category'], formatDate(item['date'])];
  return [item['category'], item['group'], item['subtitle']];
}

/**
 * "1969–2007", or one year, or blank.
 * @param {unknown} first
 * @param {unknown} last
 */
export function yearRange(first, last) {
  if (!first && !last) return '';
  if (!first || !last || first === last) return String(first || last);
  return `${first}–${last}`;
}

/**
 * "1 contest", "26 contests": a count with its noun in the right number.
 * @param {number} count
 * @param {string} singular
 * @param {string} [plural]
 */
export function countText(count, singular, plural = `${singular}s`) {
  const number = Number(count) || 0;
  return `${formatNumber(number)} ${number === 1 ? singular : plural}`;
}

/**
 * @param {string} type
 * @param {BrowseItem} item
 */
export function summaryForItem(type, item) {
  // The subtitle already gives an election's number of constituencies.
  if (type === 'elections') return '';
  // Facts only: the sentences built here ("In the party tables of 160 elections.") repeated the
  // counts in the line above in other words (owner: no generated text on the site).
  if (type === 'features') return '';
  if (type === 'parties') return '';
  // Already among the facts beside the title (metaForItem).
  if (type === 'persons' || type === 'offices') return '';
  if (type === 'register-interests') return repairText(item['interestSummary'] || joinList(item['categories']));
  if (type === 'sources') return item['description'] || joinList(item['downloads']?.slice(0, 2).map((/** @type {BrowseItem} */ link) => link['label']));
  return item['subtitle'];
}

// The build's status words, in a reader's: "available" said nothing about what was available.
/** @type {Record<string, string>} */
const STATUS_LABELS = {
  available: 'On the interactive map',
  'metadata only': 'Not on the map',
  'not yet converted': 'Not yet on the map'
};

/**
 * @param {Json} value
 */
export function statusLabel(value) {
  return STATUS_LABELS[String(value || '').toLowerCase()] || value || '';
}

// A source's pipeline type ("approved-table-source") as the kind of thing it is.
/** @type {Record<string, string>} */
const SOURCE_TYPE_LABELS = {
  'approved-table-source': 'Table',
  'approved-source-reference-source': 'Reference',
  'approved-medium-priority-source': 'Dataset',
  'approved-book-or-report-source': 'Book or report',
  'approved-variant-source': 'Variant of another source',
  'approved-spatial-source-source': 'Spatial dataset',
  'election-source': 'Election results',
  'map-source': 'Map source file',
  'raw-source-table': 'Table',
  'raw-source-document': 'Document',
  'raw-source-source': 'Source file',
  'internet-archive-raster-map': 'Scanned map',
  'register-source-document': 'Register document',
  'register-source-dataset': 'Register dataset',
  'register-source-collection': 'Register collection',
  'wikipedia-article': 'Wikipedia article',
  'council-minute-book': 'Minute book',
  'council-minute-book-list': 'List of minute books',
  'image-source': 'Image',
  'document-source': 'Document',
  'dataset-source': 'Dataset',
  'table-source': 'Table',
  'already-on-site-enrichment-source': 'Source note',
  table: 'Table',
  book: 'Book'
};

/**
 * @param {unknown} value
 */
export function sourceTypeLabel(value) {
  const text = String(value || '');
  if (!text) return '';
  if (SOURCE_TYPE_LABELS[text]) return SOURCE_TYPE_LABELS[text];
  if (/^peatland-geoportal/.test(text)) return 'Peatland Geoportal source';
  const words = text.replace(/^approved-/, '').replace(/-source$/, '').replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Publication-pipeline states, as what they mean for a reader. Filter values stay the codes the
// API accepts; only the words shown change.
/**
 * @param {unknown} value
 */
export function publicationStatusLabel(value) {
  const text = String(value || '');
  if (!text) return '';
  if (/review-only|duplicate-review/.test(text)) return 'Under review';
  if (/raw-source-mirrored-internet-archive/.test(text)) return 'Source copy kept (Internet Archive)';
  if (/external-reference-live-link-only/.test(text)) return 'Link to the source only';
  if (/source-copy-in-repo-archive/.test(text)) return 'Source copy kept';
  if (/staged/.test(text)) return 'Being prepared';
  if (/approval-ready|approved|published|enriched|source-record/.test(text)) return 'Published';
  return text.replace(/-/g, ' ');
}

/**
 * @param {string | { status?: string, note?: string } | null | undefined} value
 */
export function licenceText(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.status ? `${value.status.replace(/-/g, ' ')}${value.note ? ` (${value.note})` : ''}` : '';
}

/**
 * @param {Json[]} parts
 */
export function renderMeta(parts) {
  return parts.filter((part) => part !== null && part !== undefined && part !== '').map((part) => `<span>${escapeHtml(String(part))}</span>`).join('');
}

/**
 * @param {unknown} value
 */
export function cleanStatus(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * @param {unknown} value
 */
export function normalizeSearchQuery(value) {
  return foldSearchText(value || '').trim();
}

/**
 * @param {Json} value
 */
export function joinList(value) {
  if (Array.isArray(value)) return value.filter(Boolean).join(', ');
  return value || '';
}

/**
 * @param {Json} value
 * @returns {Json[]}
 */
export function normalizeArray(value) {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * @param {unknown} value
 */
export function formatDate(value) {
  if (!value) return '';
  // A date known only to the year ("1961", an election whose day the source does not give)
  // reads "1961": parsed as a date it became a false "1 Jan 1961".
  if (/^\d{4}$/.test(String(value).trim())) return String(value).trim();
  // A date known only to the month ("1884-10", from a reference work) reads "Oct 1884".
  const month = /^(\d{4})-(\d{2})$/.exec(String(value));
  if (month) return `${SHORT_MONTHS[Number(month[2]) - 1]} ${month[1]}`;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(value);
  // "1 Jan 1950": no zero-padded day, and the shared formatter's month list
  // (packages/core/src/date-format.mjs), because Intl's short month for September is "Sept".
  return `${date.getUTCDate()} ${SHORT_MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/**
 * A count for a table cell: "–" when it is missing, or when it is 0 but cannot be (`zeroIsUnknown`).
 * @param {unknown} value
 * @param {boolean} zeroIsUnknown
 */
export function knownCount(value, zeroIsUnknown) {
  if (value === null || value === undefined || value === '') return '–';
  if (zeroIsUnknown && Number(value) === 0) return '–';
  return formatNumber(value);
}

/**
 * @param {unknown} value
 */
export function formatNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return value === null || value === undefined ? '' : String(value);
  return siteNumber(number);
}

/**
 * @param {unknown} value
 * @param {number} [maxLength]
 */
export function truncate(value, maxLength = 32) {
  const text = String(value || '');
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trim()}…`;
}

/**
 * @param {unknown} value
 */
export function humanizeKey(value) {
  return String(value || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * @param {unknown} value
 */
export function fileName(value) {
  const text = String(value || '');
  return text.split(/[\\/]/).pop()?.split('?')[0] || text;
}

/**
 * @param {unknown} value
 */
export function escapeAttr(value) {
  return escapeHtml(value);
}

/**
 * @param {unknown} value
 */
export function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
