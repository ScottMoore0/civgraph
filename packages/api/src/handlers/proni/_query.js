/**
 * Shared query-building for the PRONI endpoints (search, count, export) so they
 * interpret the same operators and filters identically.
 *
 *   q      free text: "phrase", -exclude, +require, field:value
 *          (title/ref/date/dates/description/desc/text)
 *   fields per-field advanced boxes: {title,description,ref,text,dates}
 *   filters letter (A-Z ref prefix) + from/to (inclusive year range)
 */
/**
 * One term of a parsed query: its FTS column (null for all), its text, and whether it came
 * from a field (field:value or an advanced box) rather than free text.
 * @typedef {{ col: string | null, val: string, isField: boolean }} QueryTerm
 */

/** @type {Readonly<Record<string, string>>} */
export const FIELD_COL = { title: 'title', ref: 'ref', date: 'dates', dates: 'dates', description: 'description', desc: 'description', text: '{title description}' };

const cleanTerm = (/** @type {unknown} */ t) => String(t).replace(/["]/g, '').trim();

/** The shortest last word matched as a prefix (owner's decision, 13 Dec 2026). */
export const PREFIX_MIN = 4;

/**
 * Whether free text's last term is matched as a prefix (search as you type): only when its
 * last word, as the full-text index splits it (letters and digits), has PREFIX_MIN or more
 * characters. "leas" finds "lease"; "ba", "bel" and the "1" of "BG/1" match whole words only
 * (owner's decision, 13 Dec 2026: a short prefix read 60,000-180,000 index rows for little use).
 * @param {string} term
 */
export function prefixable(term) {
  const words = cleanTerm(term).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const last = words[words.length - 1] ?? '';
  return [...last].length >= PREFIX_MIN;
}
const ftsPhrase = (/** @type {string} */ t, /** @type {string | null} */ col, /** @type {boolean} */ prefix) => {
  const q = `"${cleanTerm(t)}"${prefix ? '*' : ''}`;
  return col ? `${col}:${q}` : q;
};

/** @param {string} q */
export function parseQuery(q) {
  /** @type {QueryTerm[]} */
  const positives = [];
  /** @type {QueryTerm[]} */
  const negatives = [];
  const re = /(-)?([a-zA-Z]+):"([^"]+)"|(-)?([a-zA-Z]+):(\S+)|(-)?"([^"]+)"|(-)?(\+)?(\S+)/g;
  let m;
  while ((m = re.exec(q)) !== null) {
    let neg = false, col = null, val = null;
    if (m[2]) { neg = !!m[1]; col = FIELD_COL[m[2].toLowerCase()]; val = m[3]; }
    else if (m[5]) { neg = !!m[4]; col = FIELD_COL[m[5].toLowerCase()]; val = m[6]; }
    else if (m[8]) { neg = !!m[7]; val = m[8]; }             // "phrase"
    else if (m[11]) { neg = !!m[9]; val = m[11]; }           // bare / +term
    if (!val) continue;
    if (m[2] && col === undefined) { col = null; val = m[3]; }
    if (m[5] && col === undefined) { col = null; val = m[6]; }
    // each alternative of the pattern captures its value, so val is a string here
    (neg ? negatives : positives).push({ col: col ?? null, val: val ?? '', isField: !!(m[2] || m[5]) });
  }
  return { positives, negatives };
}

/**
 * The FTS5 MATCH text for a query and the advanced boxes, or null when there is nothing to match.
 * @param {string | null | undefined} q
 * @param {Record<string, string | undefined>} [fields] the advanced boxes: title, description, ref, text, dates
 * @returns {string | null}
 */
export function buildMatch(q, fields = {}) {
  const { positives, negatives } = parseQuery(q || '');
  for (const [key, col] of /** @type {Array<[string, string]>} */ ([['title', 'title'], ['description', 'description'], ['ref', 'ref'], ['text', '{title description}'], ['dates', 'dates']])) {
    const v = (fields[key] || '').trim();
    if (v) positives.push({ col, val: v, isField: true });
  }
  if (!positives.length && !negatives.length) return null;
  const parts = [];
  positives.forEach((p, i) => {
    const last = i === positives.length - 1 && !p.isField && prefixable(p.val);
    parts.push(ftsPhrase(p.val, p.col, last));
  });
  for (const n of negatives) parts.push(`NOT ${ftsPhrase(n.val, n.col, false)}`);
  return parts.join(' ').trim() || null;
}

/**
 * The LIKE pattern of an A-Z letter filter ('D' -> 'D%'), or null when there is no letter.
 * @param {string | undefined} letter
 * @returns {string | null}
 */
export function letterPrefix(letter) {
  const L = (letter || '').slice(0, 1).toUpperCase();
  return L && /^[A-Z]$/.test(L) ? `${L}%` : null;
}

// Base-table filters shared by both query modes. `letter` matches a ref prefix;
// `top` restricts to top-level records (fonds, parent='') for letter-browse;
// `level`/`access` are exact-match column filters (advanced search); from/to
// bound the parsed year range inclusively.
//
// The year range is matched against the Extracted Dates layer
// (ext.ext_start_year / ext_end_year), so any caller that passes from/to must
// have `ext` in scope. This used to return a `joinExt` flag so callers could add
// the join conditionally -- but both callers (proni/search.js, proni/export.js)
// always LEFT JOIN ext regardless, and neither ever read the flag. It was a
// documented contract describing an arrangement that was never built, so it has
// been removed rather than left to mislead the next caller.
//
// `years: 'proni'` matches the year range against proni's own start_year/end_year instead, which
// migration 0002 fills from ext (the same values) and indexes, so a search need not join ext.
/**
 * @param {{ letter?: string, from?: number, to?: number, top?: boolean, level?: string, access?: string, years?: 'ext' | 'proni' }} filters
 * @returns {{ where: string[], binds: unknown[] }}
 */
export function buildFilters({ letter, from, to, top, level, access, years = 'ext' }) {
  /** @type {string[]} */
  const where = [];
  /** @type {unknown[]} */
  const binds = [];
  const prefix = letterPrefix(letter);
  if (prefix) { where.push('p.ref LIKE ?'); binds.push(prefix); }
  if (top) where.push("p.parent = ''");
  if (level) { where.push('p.level = ?'); binds.push(level); }
  if (access) { where.push('p.access = ?'); binds.push(access); }
  const [startCol, endCol] = years === 'proni' ? ['p.start_year', 'p.end_year'] : ['ext.ext_start_year', 'ext.ext_end_year'];
  if (Number.isFinite(from)) { where.push(`${endCol} >= ?`); binds.push(from); }
  if (Number.isFinite(to)) { where.push(`${startCol} <= ?`); binds.push(to); }
  return { where, binds };
}
