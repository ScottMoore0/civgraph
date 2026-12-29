/**
 * The source numbers Phelim Birch left empty in his document and answered in its comments
 * (data/intake/phelim-source-credits.json), put at their numbers in the maps' source lists.
 */

/** @typedef {{ map: string, n: string, text: string, to?: string }} Credit */
/** @typedef {{ n: string, text: unknown, map?: string }} SourceItem */
/** @typedef {{ sources?: { items: SourceItem[], [field: string]: unknown }[], [field: string]: unknown }} Described */

/**
 * The maps' descriptions with each credit in its map's list. A number the list already has (he has
 * since filled it in himself) is left as he wrote it; where what he wrote there is another source and
 * the list names Paddy Matthews nowhere, the credit goes to the next free number, since what a map
 * takes from Paddy is credited to him (26 Dec 2026). A map without a description gets none.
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
    const items = groups.flatMap((g) => g.items);
    const filled = items.some((item) => item.n === n);
    if (filled && items.some((item) => /Paddy Matthews/.test(JSON.stringify(item.text)))) continue;
    const last = groups.length - 1;
    const free = filled ? String(Math.max(...items.map((item) => Number(item.n) || 0)) + 1) : n;
    const item = { n: free, text, ...(to ? { map: to } : {}) };
    const sources = groups.map((g, i) => (i === last ? { ...g, items: [...g.items, item].sort((a, b) => Number(a.n) - Number(b.n)) } : g));
    out[map] = { ...described, sources };
  }
  return out;
}
