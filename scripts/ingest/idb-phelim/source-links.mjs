/**
 * The links Phelim Birch asked for in his descriptions (data/intake/phelim-description-links.json):
 * the rows of the catalogue his words name, the Civgraph maps his sources name, and the orders his
 * "(Transcript)" marks stand for. His text stays as written.
 */

/** @typedef {{ text: string, row: string, map?: string }} Ref */
/**
 * @typedef {{ rows: Record<string, Ref[]>, maps: Record<string, Ref[]>, sources: Record<string, string>,
 *   transcripts: Record<string, string> }} DescriptionLinks
 */
/** @typedef {{ n: string, text: unknown, map?: string }} SourceItem */
/** @typedef {{ text?: unknown[], sources?: { items: SourceItem[], [field: string]: unknown }[], [field: string]: unknown }} Described */

const MARK = '(Transcript)';

/** @param {SourceItem} item @param {DescriptionLinks} links @returns {SourceItem} */
function linkedItem(item, links) {
  const { text } = item;
  if (typeof text !== 'string') return item;
  const map = links.sources[text.trim()];
  if (map && !item.map) return { ...item, map };
  const url = Object.entries(links.transcripts).find(([order]) => text.endsWith(order))?.[1];
  return url ? { ...item, text: [{ text: text.slice(0, -MARK.length) }, { text: MARK, url }] } : item;
}

/**
 * Descriptions (rows' or maps') with their links. A row named by words the text no longer has gets none.
 * @template {Described} T
 * @param {Record<string, T>} descriptions @param {Record<string, Ref[]>} refs @param {DescriptionLinks} links
 * @returns {Record<string, T>}
 */
export function withLinks(descriptions, refs, links) {
  return Object.fromEntries(Object.entries(descriptions).map(([id, described]) => {
    const { refs: _old, ...rest } = /** @type {Described} */ (described);
    const words = JSON.stringify(rest['text'] || []);
    const named = (refs[id] || []).filter((r) => words.includes(JSON.stringify(r.text).slice(1, -1)));
    const sources = /** @type {Described} */ (described).sources;
    /** @type {Described} */
    const out = {};
    for (const [field, value] of Object.entries(rest)) {
      out[field] = field === 'sources' && sources
        ? sources.map((g) => ({ ...g, items: g.items.map((item) => linkedItem(item, links)) })) : value;
      if (field === 'text' && named.length) out['refs'] = named;
    }
    return [id, /** @type {T} */ (out)];
  }));
}
