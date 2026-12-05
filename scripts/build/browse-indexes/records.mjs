// Small record and text helpers the Browse index stages share (pure functions).

/**
 * @template T
 * @typedef {import('./types.mjs').Compacted<T>} Compacted
 */
/** @typedef {import('./types.mjs').RawReferences} RawReferences */
/** @typedef {import('./types.mjs').Candidate} Candidate */
/** @typedef {import('./types.mjs').ContestResult} ContestResult */
/** @typedef {import('./types.mjs').Keyed} Keyed */

/**
 * @param {unknown} value
 */
export function formatCount(value) {
  return Number(value).toLocaleString('en-GB');
}

/**
 * @param {unknown} value
 * @param {number} [maxLength]
 */
export function truncateText(value, maxLength = 360) {
  const text = String(value || '');
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trim()}\u2026`;
}

/**
 * @param {Keyed[]} records
 */
export function ensureUniqueSlugs(records) {
  const seen = new Map();
  for (const record of records) {
    const base = record.slug || slugify(record.id || record.key || record.title);
    const count = seen.get(base) || 0;
    seen.set(base, count + 1);
    if (count === 0) {
      record.slug = base;
      continue;
    }
    const suffix = slugify(record.id || record.key || `${base}-${count + 1}`);
    record.slug = suffix && suffix !== base ? `${base}-${suffix}` : `${base}-${count + 1}`;
  }
}

/**
 * @param {unknown} value
 */
export function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * "electoral-divisions" -> "Electoral divisions", for a category that arrives as a slug.
 * @param {unknown} value
 */
export function humanizeSlug(value) {
  const text = cleanText(value);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(text)) return text;
  const words = text.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * @template T
 * @param {T | T[] | null | undefined} value
 * @returns {NonNullable<T>[]}
 */
export function normalizeArray(value) {
  // the filter drops null and undefined (and '')
  if (Array.isArray(value)) return /** @type {NonNullable<T>[]} */ (value.filter((item) => item !== null && item !== undefined && item !== ''));
  if (value === null || value === undefined || value === '') return [];
  return [value];
}

/**
 * @param {RawReferences} value
 */
export function normalizeReferences(value) {
  return normalizeArray(value).flatMap((ref) => {
    if (!ref) return [];
    if (typeof ref === 'string') return [{ label: ref, url: isUrl(ref) ? ref : null }];
    return [compactObject({
      label: cleanText(ref.label || ref.title || ref.name || ref.url || ref.href),
      url: ref.url || ref.href || null,
      note: ref.note || ref.notes || null,
      accessed: ref.accessed || ref.accessedDate || null,
      source: ref.source || null,
      role: ref.role || null,
      scope: ref.scope || null,
      type: ref.type || null
    })];
  });
}

/**
 * @param {{ [field: string]: unknown } | null | undefined} value
 */
export function collectYears(value) {
  const years = new Set();
  for (const key of ['year', 'startYear', 'endYear', 'fromYear', 'toYear', 'date']) {
    const current = value?.[key];
    if (!current) continue;
    const matches = String(current).match(/\b(1[5-9]\d{2}|20\d{2})\b/g) || [];
    for (const match of matches) years.add(Number(match));
  }
  for (const item of normalizeArray(value?.['years'])) {
    const year = Number(item);
    if (Number.isFinite(year)) years.add(year);
  }
  return [...years].sort((a, b) => a - b);
}

/**
 * @param {{ [field: string]: unknown } | null | undefined} value
 */
export function formatDateRange(value) {
  const years = collectYears(value);
  if (!years.length) return null;
  if (years.length === 1) return String(years[0]);
  return `${years[0]}-${years[years.length - 1]}`;
}

/**
 * @param {unknown} firstYear
 * @param {unknown} lastYear
 */
export function formatYearRange(firstYear, lastYear) {
  if (!firstYear && !lastYear) return null;
  if (firstYear === lastYear) return String(firstYear);
  return `${firstYear || '?'}-${lastYear || '?'}`;
}

/**
 * @param {{ geography?: string, region?: string, area?: string, country?: string }} value
 */
export function geographyLabel(value) {
  return value.geography || value.region || value.area || value.country || null;
}

/**
 * @param {{ body?: string, bodySlug?: string, bodyGroup?: string | null }} entry
 */
export function electionGeographyLabel(entry) {
  const body = cleanText(entry.body || '');
  if (/dail|referendum|european parliament \(ireland\)/i.test(body)) return 'Republic of Ireland';
  if (/northern ireland|westminster|local government districts|assembly|forum/i.test(body)) return 'Northern Ireland';
  if (entry.bodySlug === 'european-parliament' || normalizeName(body) === 'european parliament') return 'Northern Ireland';
  return entry.bodyGroup || null;
}

/**
 * The four callers that pass a separator get " / " all the same: compactJoin takes one argument.
 * @type {(parts: unknown[], ignoredSeparator?: string) => string | null}
 */
export function compactJoin(parts) {
  return parts.filter((part) => part !== null && part !== undefined && String(part).trim()).map(cleanText).join(' / ') || null;
}

/**
 * @template {object} T
 * @param {T} object
 * @returns {Compacted<T>}
 */
export function compactObject(object) {
  /** @type {Record<string, unknown>} */
  const output = {};
  for (const [key, value] of Object.entries(object)) {
    if (value === null || value === undefined || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) continue;
    output[key] = value;
  }
  // object's own fields, less the empty ones
  return /** @type {Compacted<T>} */ (output);
}

/**
 * @param {unknown} value
 */
export function isUrl(value) {
  return /^https?:\/\//i.test(String(value || ''));
}

/**
 * @param {unknown} value
 */
export function slugify(value) {
  return cleanText(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'entry';
}

/**
 * @param {unknown} value
 */
export function normalizeName(value) {
  return cleanText(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * @param {{ body?: string, displayTitle?: string, bodySlug?: string, key?: string, date?: string }} entry
 */
export function mainElectionLayerId(entry) {
  return `election-${mainElectionSlug(entry.body || entry.displayTitle || entry.bodySlug || entry.key)}-${entry.date || ''}`.replace(/-+$/g, '');
}

/**
 * @param {unknown} value
 */
function mainElectionSlug(value) {
  return slugify(cleanText(value)
    .replace(/DÃ¡il Ã‰ireann/g, 'Dail Eireann')
    .replace(/Dáil Éireann/g, 'Dail Eireann')
    .replace(/Ã‰/g, 'E')
    .replace(/Ã¡/g, 'a')
    .replace(/Ã©/g, 'e'));
}

/**
 * @param {string | null | undefined} layerId
 * @param {Record<string, string | null | undefined>} [extra]
 */
export function interactiveLayerUrl(layerId, extra = {}) {
  if (!layerId) return null;
  const params = new URLSearchParams();
  params.set('layers', layerId);
  for (const [key, value] of Object.entries(extra)) {
    if (value !== null && value !== undefined && value !== '') params.set(key, value);
  }
  // /maps/, not /: the interactive map moved there when the landing page took the root.
  // Links already published in the old form still work -- assets/pages/js/00-legacy-map-links.js
  // forwards them from the home page, which is the only place a fragment can be read.
  return `/maps/#${params.toString()}`;
}

/**
 * @param {{ title?: unknown }} a
 * @param {{ title?: unknown }} b
 */
export function sortByTitle(a, b) {
  return String(a.title || '').localeCompare(String(b.title || ''));
}

/**
 * @param {Record<string, unknown>[] | null | undefined} rows
 * @param {string} key
 */
export function sumNumbers(rows, key) {
  return normalizeArray(rows).reduce((sum, row) => sum + (Number(row?.[key]) || 0), 0);
}

/**
 * @param {ContestResult} result
 */
export function extractCandidates(result) {
  const candidates = [];
  for (const candidate of normalizeArray(result?.candidates)) {
    candidates.push({ ...candidate, constituency: result.constituency });
  }
  for (const row of normalizeArray(result?.forum?.rows)) {
    for (const candidate of normalizeArray(row?.list_candidates)) {
      candidates.push({ ...candidate, party: row.party, constituency: result.constituency });
    }
  }
  return candidates;
}

/**
 * A candidate's first-preference vote as a percentage of the contest's valid poll, to two
 * places; null where either is unknown, or the vote exceeds the poll (a source error, not a
 * share to show).
 * @param {Candidate} candidate
 * @param {number} poll
 */
export function candidateShare(candidate, poll) {
  const votes = Number(candidate.firstPrefs || candidate.firstPref || candidate.votes || 0);
  if (!(votes > 0) || !(poll > 0) || votes > poll) return null;
  return Math.round((votes / poll) * 10000) / 100;
}

/**
 * @param {Map<string, number>} map
 */
export function mapToSortedArray(map) {
  return [...map.entries()]
    .filter(([name]) => name)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
