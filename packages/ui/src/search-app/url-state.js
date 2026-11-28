/**
 * The search apps' URL state (architecture rule R8: one pure, tested parse and serialise per view),
 * from a declared field list, so an app states its fields and the codec is written once. Defaults
 * are left out of the address, so the plain app address is the default search. Served at
 * /pkg/ui/src/search-app/url-state.js (packages/served.json).
 *
 * A field is one of:
 *   { kind: 'text', param, max? }                    free text, trimmed (and cut to max)
 *   { kind: 'year', param }                          a year of one to four digits, else ''
 *   { kind: 'enum', param, values, default }         one of `values`, else the default
 *   { kind: 'list', param, values }                  a comma-separated set of `values`, sorted, deduplicated
 */

/**
 * @typedef {{ kind: 'text', param: string, max?: number }
 *   | { kind: 'year', param: string }
 *   | { kind: 'enum', param: string, values: readonly string[], default: string }
 *   | { kind: 'list', param: string, values: readonly string[], upper?: boolean }} UrlField
 */
/** @typedef {Record<string, UrlField>} UrlFields */
/** @typedef {Record<string, string | string[]>} UrlState */

/**
 * Read a query string into a state, every field present.
 * @param {UrlFields} fields
 * @param {string | URLSearchParams} search  location.search, or its parameters
 * @returns {UrlState}
 */
export function parseState(fields, search) {
  const p = typeof search === 'string' ? new URLSearchParams(search) : search;
  /** @type {UrlState} */
  const out = {};
  for (const [key, f] of Object.entries(fields)) {
    const raw = (p.get(f.param) || '').trim();
    if (f.kind === 'text') out[key] = f.max ? raw.slice(0, f.max) : raw;
    else if (f.kind === 'year') out[key] = /^\d{1,4}$/.test(raw) ? raw : '';
    else if (f.kind === 'enum') out[key] = f.values.includes(raw) ? raw : f.default;
    else {
      const items = (f.upper ? raw.toUpperCase() : raw).split(/[\s,]+/).filter((v) => f.values.includes(v));
      out[key] = [...new Set(items)].sort();
    }
  }
  return out;
}

/**
 * The query string of a state ('' or '?…'), defaults and empty fields left out, in field order.
 * @param {UrlFields} fields
 * @param {UrlState} state
 * @param {string[]} [only]  write only these fields (the API's parameters, say)
 */
export function serializeState(fields, state, only) {
  const p = new URLSearchParams();
  for (const [key, f] of Object.entries(fields)) {
    if (only && !only.includes(key)) continue;
    const v = state[key];
    if (Array.isArray(v)) { if (v.length) p.set(f.param, [...v].sort().join(',')); continue; }
    if (!v) continue;
    if (f.kind === 'enum' && v === f.default) continue;
    p.set(f.param, v);
  }
  const text = p.toString();
  return text ? `?${text}` : '';
}

/**
 * The default state of a field list (what parseState gives for an empty address).
 * @param {UrlFields} fields
 */
export const defaultState = (fields) => parseState(fields, '');

/**
 * Does a state differ from the default in any of `keys`?
 * @param {UrlFields} fields @param {UrlState} state @param {string[]} keys
 */
export function differsFromDefault(fields, state, keys) {
  const base = defaultState(fields);
  return keys.some((k) => JSON.stringify(state[k]) !== JSON.stringify(base[k]));
}
