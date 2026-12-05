// Small value helpers the graph stages share (text, keys, statement values, sorting).
import { localPathForUrl } from '@civgraph/loader/paths.mjs';
/** @typedef {import('./types.mjs').EntityValue} EntityValue */
/** @typedef {import('./types.mjs').TextValue} TextValue */
/** @typedef {import('./types.mjs').BooleanValue} BooleanValue */
/** @typedef {import('./types.mjs').NumberValue} NumberValue */
/** @typedef {import('./types.mjs').GraphValue} GraphValue */
/** @typedef {import('./types.mjs').Qualifier} Qualifier */
/** @typedef {import('./types.mjs').GraphReference} GraphReference */
/** @typedef {import('./types.mjs').GraphStatement} GraphStatement */
/** @typedef {import('./types.mjs').NameOrRef} NameOrRef */
/** @typedef {import('./types.mjs').Relation} Relation */

/** @param {unknown} value */
function extractYear(value) {
  const text = cleanText(value);
  if (!text) return null;
  const match = text.match(/\b(1[5-9]\d{2}|20\d{2})\b/);
  return match ? match[1] : null;
}

// Pull {year, month} from a date. Handles ISO (YYYY-MM-DD / YYYY-MM, including
// ISO-prefixed referendum ids like 2015-05-22-equal-marriage) and bare years.
/** @param {unknown} value */
export function parseDateParts(value) {
  const text = cleanText(value);
  if (!text) return {};
  const iso = text.match(/(\d{4})-(\d{2})(?:-\d{2})?/);
  if (iso && Number(iso[2]) >= 1 && Number(iso[2]) <= 12) return { year: iso[1], month: iso[2] };
  const year = extractYear(text);
  return year ? { year } : {};
}

/**
 * @param {unknown} value
 * @returns {TextValue | null}
 */
export function urlValue(value) {
  const text = cleanText(value);
  if (!text) return null;
  return { type: 'url', value: text };
}

/** @param {unknown} value */
export function isLikelyUrl(value) {
  return /^https?:\/\//i.test(cleanText(value)) || /^\//.test(cleanText(value));
}

/** @param {unknown} value */
export function inferFileName(value) {
  const text = /** @type {string} */ (cleanText(value).split('?')[0]);
  return text.split(/[\\/]/).filter(Boolean).pop() || '';
}

/** @param {unknown} value */
export function inferFormat(value) {
  const text = /** @type {string} */ (cleanText(value).split('?')[0]).toLowerCase();
  const extension = text.match(/\.([a-z0-9]{2,8})$/)?.[1];
  if (extension) return extension.toUpperCase();
  const known = ['GeoJSON', 'KML', 'ZIP', 'CSV', 'PDF', 'PNG', 'JPG', 'JPEG', 'WEBP', 'FGB', 'PMTILES', 'MBTILES'];
  const match = known.find((format) => text.includes(format.toLowerCase()));
  return match || '';
}

/** @param {Relation[]} relations */
export function dedupeRelations(relations) {
  const byKey = new Map();
  for (const relation of relations) {
    const key = JSON.stringify([
      relation.statementId,
      relation.subjectId,
      relation.propertyId,
      relation.sourceRowId || ''
    ]);
    if (!byKey.has(key)) byKey.set(key, relation);
  }
  return [...byKey.values()].sort((a, b) => (
    String(a.subjectLabel || '').localeCompare(String(b.subjectLabel || ''), 'en') ||
    String(a.propertyLabel || '').localeCompare(String(b.propertyLabel || ''), 'en') ||
    String(a.statementId || '').localeCompare(String(b.statementId || ''), 'en')
  ));
}

/**
 * @param {unknown} url  a site path (/data/browse/..., /data/graph/...)
 * @returns {string}
 */
export function siteUrlToPath(url) {
  // /data/browse/... and /data/graph/... are wherever this build writes them (records/paths.mjs).
  // null only for an empty or http(s) URL; the indexes' URLs are site paths
  return /** @type {string} */ (localPathForUrl(decodeURIComponent(String(url || ''))));
}

/** @param {unknown} value */
export function canonicalBody(value) {
  const raw = cleanText(value);
  const lower = raw.toLowerCase();
  if (lower.includes('house of commons')) {
    return {
      slug: 'house-of-commons',
      label: 'House of Commons',
      description: 'House of Commons of the United Kingdom',
      jurisdiction: 'United Kingdom'
    };
  }
  if (lower.includes('northern ireland assembly') || lower === 'assembly') {
    return {
      slug: 'northern-ireland-assembly',
      label: 'Northern Ireland Assembly',
      description: 'Northern Ireland Assembly',
      jurisdiction: 'Northern Ireland'
    };
  }
  return {
    slug: raw || 'unknown-elected-body',
    label: raw || 'Unknown elected body',
    description: '',
    jurisdiction: ''
  };
}

/** @param {unknown} value */
export function canonicalOffice(value) {
  const raw = cleanText(value);
  const lower = raw.toLowerCase();
  if (lower === 'mp' || lower.includes('member of parliament')) {
    return {
      slug: 'mp',
      label: 'Member of Parliament',
      shortLabel: 'MP',
      description: 'Member of Parliament in the House of Commons'
    };
  }
  if (lower === 'mla' || lower.includes('member of the legislative assembly')) {
    return {
      slug: 'mla',
      label: 'Member of the Legislative Assembly',
      shortLabel: 'MLA',
      description: 'Member of the Northern Ireland Assembly'
    };
  }
  return {
    slug: raw || 'unknown-office',
    label: raw || 'Unknown office',
    shortLabel: raw,
    description: ''
  };
}

/**
 * @param {string} subjectId
 * @param {string} propertyId
 * @param {GraphValue} value
 * @param {Qualifier[]} qualifiers
 */
export function statementSemanticKey(subjectId, propertyId, value, qualifiers) {
  return JSON.stringify({
    subjectId,
    propertyId,
    value: normalizeValueForKey(value),
    qualifiers: normalizeArray(qualifiers)
      .map((item) => ({ propertyId: item.propertyId, value: normalizeValueForKey(item.value) }))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), 'en'))
  });
}

/** @param {GraphValue | null | undefined} value */
function normalizeValueForKey(value) {
  if (!value) return null;
  if (value.type === 'entity') return { type: value.type, id: value.id };
  return { type: value.type, value: value.value };
}

/**
 * @param {string | null | undefined} id
 * @returns {EntityValue | null}
 */
export function entityValue(id) {
  if (!id) return null;
  return { type: 'entity', id };
}

/**
 * @param {unknown} value
 * @returns {TextValue | null}
 */
export function stringValue(value) {
  const text = cleanText(value);
  if (!text) return null;
  return { type: 'string', value: text };
}

/**
 * @param {unknown} value
 * @returns {TextValue | null}
 */
export function dateValue(value) {
  const text = cleanText(value);
  if (!text) return null;
  return { type: 'date', value: text };
}

/**
 * @param {unknown} value
 * @returns {BooleanValue | null}
 */
export function booleanValue(value) {
  if (value === null || value === undefined || value === '') return null;
  return { type: 'boolean', value: Boolean(value) };
}

/**
 * @param {unknown} value
 * @returns {NumberValue | null}
 */
export function numberValue(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return { type: 'number', value: number };
}

/**
 * @param {string} propertyId
 * @param {GraphValue | null} value
 * @returns {Qualifier | null}
 */
export function qualifier(propertyId, value) {
  if (!propertyId || !value) return null;
  return { propertyId, value };
}

/**
 * @param {GraphReference[] | undefined} existing
 * @param {GraphReference[]} next
 */
export function mergeReferences(existing, next) {
  const byKey = new Map();
  for (const ref of [...normalizeArray(existing), ...normalizeArray(next)]) {
    byKey.set(JSON.stringify(sortObjectByKey(compactObject(ref))), compactObject(ref));
  }
  return [...byKey.values()].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), 'en'));
}

/**
 * @template {object} T
 * @param {T | null | undefined} input
 * @returns {Partial<T>} its fields less the empty ones (null, undefined, '', [] and {})
 */
export function compactObject(input) {
  /** @type {Record<string, unknown>} */
  const output = {};
  for (const [key, value] of Object.entries(input || {})) {
    if (value === null || value === undefined || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) continue;
    output[key] = value;
  }
  // the input's own fields, less the empty ones
  return /** @type {Partial<T>} */ (output);
}

/**
 * @template T
 * @param {Record<string, T>} input
 * @returns {Record<string, T>}
 */
export function sortObjectByKey(input) {
  return Object.fromEntries(Object.entries(input || {}).sort(([a], [b]) => a.localeCompare(b, 'en')));
}

/**
 * @param {{ id: string }} a
 * @param {{ id: string }} b
 */
export function compareById(a, b) {
  return String(a.id).localeCompare(String(b.id), 'en');
}

/**
 * @param {GraphStatement} a
 * @param {GraphStatement} b
 */
export function compareStatements(a, b) {
  return (
    String(a.subjectId).localeCompare(String(b.subjectId), 'en') ||
    String(a.propertyId).localeCompare(String(b.propertyId), 'en') ||
    String(a.id).localeCompare(String(b.id), 'en')
  );
}

/**
 * @template T
 * @param {T | T[] | null | undefined} value
 * @returns {T[]}
 */
export function normalizeArray(value) {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * @template T
 * @param {T} value
 * @param {string} label
 * @returns {T & unknown[]} the value itself, which is an array (or this throws)
 */
export function requireArray(value, label) {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
  return value;
}

/**
 * @template T
 * @param {T[]} values
 */
export function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

/** @param {unknown} value */
export function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * @param {unknown} value
 * @param {number} maxLength
 */
export function truncateText(value, maxLength) {
  const text = cleanText(value);
  if (!maxLength || text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trim()}...`;
}

/** @param {unknown} value */
export function normalizeKey(value) {
  return cleanText(value).toLowerCase();
}

/** @param {unknown} value */
export function normalizePersonName(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** @param {unknown} value */
export function normalizePartyName(value) {
  return normalizePersonName(value);
}

/**
 * @param {unknown} a
 * @param {unknown} b
 */
export function sameText(a, b) {
  return normalizeKey(a) === normalizeKey(b);
}

/** @param {unknown} value */
export function joinDistinct(value) {
  const items = normalizeArray(value).map(cleanText).filter(Boolean);
  return unique(items).join(', ');
}

/**
 * @param {unknown} value
 * @param {number} [maxItems]
 */
export function searchHintList(value, maxItems = 25) {
  /** @type {unknown[]} */
  const hints = [];
  collectSearchHints(value, hints);
  return unique(hints.map(cleanText).filter(Boolean)).slice(0, maxItems);
}

/**
 * @param {unknown} value
 * @param {unknown[]} hints
 */
function collectSearchHints(value, hints) {
  if (value === null || value === undefined || value === '') return;
  if (Array.isArray(value)) {
    for (const item of value) collectSearchHints(item, hints);
    return;
  }
  if (typeof value === 'object') {
    for (const key of ['name', 'title', 'label', 'resultName', 'constituency', 'party', 'body', 'category', 'group', 'sourceMapId', 'layerId', 'key']) {
      collectSearchHints(/** @type {Record<string, unknown>} */ (value)[key], hints); // an object, by the test above
    }
    return;
  }
  hints.push(value);
}

/** @param {unknown} value */
export function formatNumberLike(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  return number.toLocaleString('en-GB');
}

/** @param {NameOrRef | NameOrRef[] | undefined} value */
export function firstArrayName(value) {
  const first = normalizeArray(value)[0];
  if (typeof first === 'object') return first?.name || first?.title || '';
  return first || '';
}
