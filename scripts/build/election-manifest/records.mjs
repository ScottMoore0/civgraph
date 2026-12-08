// Small value helpers the election manifest stages share (names, slugs, numbers, JSON).
import { readFileSync } from 'node:fs';
import { manifestNameKey } from '../../lib/manifest-name-key.mjs';
import { writeStableGeneratedJson } from '../../lib/stable-generated-json.mjs';
/** @typedef {import('./types.mjs').NameMemo} NameMemo */

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** @param {unknown} value */
export function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @param {Set<string>} a
 * @param {Set<string>} b
 */
export function setIntersects(a, b) {
  if (!a?.size || !b?.size) return false;
  for (const value of a) {
    if (b.has(value)) return true;
  }
  return false;
}


// Memoised: a pure string function called hundreds of thousands of times on a few thousand
// distinct names (the largest single cost of the election manifest build). The cache lives on
// the function so it exists however early the module calls it.
/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeName(value) {
  if (typeof value !== 'string') return normalizeNameUncached(value);
  // The memo lives on the function (above).
  const cache = /** @type {NameMemo} */ (normalizeName).cache || (/** @type {NameMemo} */ (normalizeName).cache = new Map());
  let result = cache.get(value);
  if (result === undefined) {
    if (cache.size > 200000) cache.clear();
    result = normalizeNameUncached(value);
    cache.set(value, result);
  }
  return result;
}

// The key itself (scripts/lib/manifest-name-key.mjs): it reads ’ ‘ and ` as the straight
// apostrophe, as core's normalizeName does.
/** @param {unknown} value */
function normalizeNameUncached(value) {
  return manifestNameKey(value);
}

/** @param {unknown} value */
export function slugify(value) {
  return normalizeName(value).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
export function parseNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(number) ? number : null;
}

/** @param {unknown} value */
export function numberOrZero(value) {
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

/**
 * The object without its empty fields (null, undefined, '', [] and {}).
 * @template {object} T
 * @param {T | null | undefined} object
 * @returns {Partial<T>}
 */
export function compactObject(object) {
  /** @type {Record<string, unknown>} */
  const output = {};
  for (const [key, value] of Object.entries(object || {})) {
    if (value === null || value === undefined || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) continue;
    output[key] = value;
  }
  // Only T's own fields were copied, each with its own value.
  return /** @type {Partial<T>} */ (output);
}

/**
 * @param {number} value
 * @param {number} [decimals]
 */
export function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * The distinct non-empty values, in first-seen order.
 * @template T
 * @param {T[]} values
 * @returns {NonNullable<T>[]}
 */
export function unique(values) {
  // The filter dropped the null and undefined values.
  return /** @type {NonNullable<T>[]} */ ([...new Set(values.filter((value) => value !== null && value !== undefined && String(value).trim() !== ''))]);
}

/** @param {string} file */
export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * @param {string} file
 * @param {unknown} data
 */
export function writeJson(file, data) {
  return writeStableGeneratedJson(file, data);
}

/** @param {unknown} value */
export function slash(value) {
  return String(value).replace(/\\/g, '/');
}

/**
 * The Electorate note's source for a Wikipedia electorate record (wikipedia-electorates.json):
 * the article, and, where the History of Parliament's constituency page prints the same figure
 * (the record's alsoIn, stream w42b-decisions), that page and the figure it prints. Where that page
 * estimates a different number (differsFrom, stream w48-small-data), the note gives its estimate.
 * @param {{ source?: { title?: string }, alsoIn?: { title?: string, figure?: string }, differsFrom?: { title?: string, figure?: string } }} record
 */
export function wikipediaElectorateSource(record) {
  const own = `Wikipedia, ${record.source?.title || 'constituency article'}`;
  const also = record.alsoIn;
  const differs = record.differsFrom;
  if (differs?.title && differs.figure) return `${own}; ${differs.title} estimates the number qualified to vote differently (${differs.figure})`;
  if (!also?.title) return own;
  return `${own}; the same figure in ${also.title}${also.figure ? ` (${also.figure})` : ''}`;
}
