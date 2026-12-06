/**
 * Notional results' pure parts (moved from views/notional.js, 29 Nov 2026, so the election and
 * contest pages' seat change can use them too): the boundary pairs Civgraph holds weights for,
 * old votes carried onto new areas, and the names the boundary files use. No DOM, no fetch.
 * unit test elections-app-lib.test.mjs, elections-app-improve.test.mjs.
 */

export const PAIRS = ['pc-2008__pc-2023'];
/** "BELFAST SOUTH AND MID DOWN" -> "Belfast South and Mid Down" (the boundary files' names are upper case). */
export const titleCase = (/** @type {string} */ s) => s.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/ (And|Of|The) /g, (m) => m.toLowerCase());
export const foldArea = (/** @type {unknown} */ s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/**
 * Notional votes in each new area: sum over old areas of weight(old -> new) x votes(old).
 * @param {Array<{ area: string, party: string, votes: number }>} rows  the base election's votes by area and party
 * @param {Array<[string, string, number]>} weights  [old area, new area, share of old in new]
 * @returns {{ areas: Map<string, Map<string, number>>, unmatched: string[] }}
 */
export function notionalVotes(rows, weights) {
  /** @type {Map<string, Array<[string, number]>>} */
  const byOld = new Map();
  for (const [o, n, w] of weights) {
    if (!byOld.has(foldArea(o))) byOld.set(foldArea(o), []);
    /** @type {Array<[string, number]>} */ (byOld.get(foldArea(o))).push([n, w]);
  }
  /** @type {Map<string, Map<string, number>>} */
  const areas = new Map();
  const unmatched = new Set();
  for (const r of rows) {
    const to = byOld.get(foldArea(r.area));
    if (!to) { unmatched.add(r.area); continue; }
    for (const [n, w] of to) {
      if (!areas.has(n)) areas.set(n, new Map());
      const m = /** @type {Map<string, number>} */ (areas.get(n));
      m.set(r.party, (m.get(r.party) || 0) + w * (Number(r.votes) || 0));
    }
  }
  return { areas, unmatched: [...unmatched] };
}


/**
 * The held boundary pair that carries an election on `oldLayer` onto `newLayer` (the weights file
 * names both sets' layer ids), or null.
 * @param {Array<{ pair: string, old: string[], new: string[] }>} pairs  each pair's layer ids
 * @param {string | null | undefined} oldLayer @param {string | null | undefined} newLayer
 */
export function pairFor(pairs, oldLayer, newLayer) {
  if (!oldLayer || !newLayer || oldLayer === newLayer) return null;
  return pairs.find((p) => p.old.includes(oldLayer) && p.new.includes(newLayer))?.pair ?? null;
}

/**
 * The boundary maps each held pair carries votes between (the election records' sourceMapId, or
 * layerId): the weights file names the same sets (tests pin them together).
 * @type {ReadonlyArray<{ pair: string, old: string[], new: string[] }>}
 */
export const PAIR_MAPS = Object.freeze([
  { pair: 'pc-2008__pc-2023', old: ['pc-2008', 'assembly-areas-2008', 'pc-2008-vector', 'assembly-areas-2008-alias'], new: ['pc-2023', 'assembly-areas-2023', 'pc-2023-vector', 'assembly-areas-2023-alias'] },
]);

/**
 * Whether two elections are each one vote of the whole country (the President: one contest, broken
 * down on the map by the areas it was counted in). Its boundary map is only that breakdown, so no
 * boundary changed, and its one seat is an office, not an area that a party holds.
 * @param {WholeVote} a @param {WholeVote} b
 * @typedef {{ bodySlug?: string, areaResults?: unknown, resultEntries?: Array<{ resultName?: string | undefined, resultKind?: string | undefined }> | undefined }} WholeVote
 */
export function wholeCountryVotes(a, b) {
  const names = (/** @type {WholeVote} */ e) => (e.resultEntries || []).filter((r) => !r.resultKind || r.resultKind === 'constituency-result').map((r) => foldArea(r.resultName));
  const [x, y] = [names(a), names(b)];
  return a.bodySlug === b.bodySlug && Boolean(a.areaResults || b.areaResults) && x.length === 1 && y.length === 1 && x[0] === y[0];
}

/** An election's boundary map: its sourceMapId, else its layer. @param {{ sourceMapId?: string | null, layerId?: string | null } | null | undefined} e */
export const boundaryMapOf = (e) => (e && (e.sourceMapId || e.layerId)) || null;
