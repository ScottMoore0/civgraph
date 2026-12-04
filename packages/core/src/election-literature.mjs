/**
 * Election literature (w40-leaflets, owner decision 23; the per-contest design of 4 Dec 2026): links to
 * the leaflets, posters and other items an archive holds (Irish Election Literature), by contest and
 * candidate. The records hold titles and links only; these helpers shape the rows the named queries
 * (packages/api/src/queries/elections.js contestLiterature, electionLiterature, personLiterature)
 * return. Pure: unit test election-literature.test.mjs.
 */

/**
 * One item as the API answers it.
 * @typedef {{ title: string, url: string, published: string | null, kind: string | null, archive: string,
 *   candidates: Array<{ name: string, personId: string | null }> }} LiteratureItem
 */

/** The words the pages show with the links (data/i18n/strings: elections.txt and app.txt). */
export const LITERATURE_TEXT = Object.freeze({
  heading: 'Election literature',
  credit: 'Links to Irish Election Literature (irishelectionliterature.com), which holds these items. Civgraph keeps no copy.',
  posted: 'posted',
});

/**
 * The candidates of a row: its JSON [{ name, personId }] (contestLiterature) parsed; [] for none.
 * @param {unknown} value
 * @returns {LiteratureItem['candidates']}
 */
function candidatesOf(value) {
  let list = value;
  if (typeof value === 'string') {
    try { list = JSON.parse(value); } catch { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return list.flatMap((c) => {
    const name = typeof c === 'string' ? c : c?.name;
    if (typeof name !== 'string' || !name) return [];
    const id = typeof c === 'object' && c ? c.personId : null;
    return [{ name, personId: id === null || id === undefined || id === '' ? null : String(id) }];
  });
}

/**
 * A literature row as an item: only an https link is kept (null otherwise).
 * @param {Record<string, unknown>} row
 * @returns {LiteratureItem | null}
 */
export function literatureItem(row) {
  const url = String(row?.['url'] ?? '');
  const title = String(row?.['title'] ?? '').trim();
  if (!/^https:\/\//i.test(url) || !title) return null;
  const text = (/** @type {unknown} */ v) => (v === null || v === undefined || v === '' ? null : String(v));
  return {
    title, url, published: text(row['published']), kind: text(row['kind']), archive: String(row['archive'] ?? ''),
    candidates: candidatesOf(row['candidates']),
  };
}

/**
 * Rows as items, the unusable ones dropped.
 * @param {ReadonlyArray<Record<string, unknown>>} rows
 * @returns {LiteratureItem[]}
 */
export const literatureItems = (rows) => (rows || []).map(literatureItem).filter((i) => i !== null);

/**
 * A person's literature rows (personLiterature) grouped by candidacy, in order.
 * @param {ReadonlyArray<Record<string, unknown>>} rows
 * @returns {Array<{ electionKey: string, seq: number, constituency: string, literature: LiteratureItem[] }>}
 */
export function literatureByCandidacy(rows) {
  /** @type {Map<string, { electionKey: string, seq: number, constituency: string, literature: LiteratureItem[] }>} */
  const out = new Map();
  for (const row of rows || []) {
    const item = literatureItem(row);
    if (!item) continue;
    const electionKey = String(row['electionKey']);
    const seq = Number(row['seq']);
    const id = `${electionKey}|${seq}`;
    if (!out.has(id)) out.set(id, { electionKey, seq, constituency: String(row['constituency'] ?? ''), literature: [] });
    out.get(id)?.literature.push(item);
  }
  return [...out.values()];
}
