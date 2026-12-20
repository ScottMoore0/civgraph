/**
 * The source numbers Phelim Birch left empty in his document and answered in its comments
 * (data/intake/phelim-source-credits.json), put at their numbers in the maps' source lists.
 */

/** @typedef {{ map: string, n: string, text: string, to?: string }} Credit */
/** @typedef {{ n: string, text: unknown, map?: string }} SourceItem */
/** @typedef {{ sources?: { items: SourceItem[], [field: string]: unknown }[], [field: string]: unknown }} Described */

/**
 * The maps' descriptions with each credit in its map's list. A number the list already has (he has
 * since filled it in himself) is left as he wrote it; a map without a description gets none.
 * @template {Described} T
 * @param {Record<string, T>} maps @param {Credit[]} credits
 * @returns {Record<string, T>}
 */
export function withCredits(maps, credits) {
  const out = { ...maps };
  for (const { map, n, text, to } of credits) {
    const described = out[map];
    if (!described) continue;
    const groups = described.sources?.length ? described.sources : [{ items: [] }];
    if (groups.some((g) => g.items.some((item) => item.n === n))) continue;
    const last = groups.length - 1;
    const item = { n, text, ...(to ? { map: to } : {}) };
    const sources = groups.map((g, i) => (i === last ? { ...g, items: [...g.items, item].sort((a, b) => Number(a.n) - Number(b.n)) } : g));
    out[map] = { ...described, sources };
  }
  return out;
}
