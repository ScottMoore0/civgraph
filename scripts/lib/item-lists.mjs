// @ts-check
/**
 * Whether every collection in the holdings master list says what is in it, one by one. A row that
 * said "116 papers" without naming them had the owner asked to approve a download of two papers
 * already held (27 Dec 2026). A row's `itemList` gives one of three things: `file`, a list in the
 * private items/ folder; `manifest`, a full list of its own beside the files (a crawl's manifest or
 * database); or `none`, why it needs none (one book, one data set, a closed folder).
 *
 * A list also says how far each held item has been read: 372 papers were held with nothing on that
 * (28 Dec 2026). An item says it in `read`, `readFor`, `reading` or `stage` ("not read" is an
 * answer); a list says it for all its items in its own `reading`; and a row whose `stage.extracted`
 * is "all", "none" or "not-applicable" has said it already. `itemList.noReading` is the number of
 * items still without it when the rule came in: more than that is flagged, so it may only fall.
 * Pure: the folder and the disk are handed in.
 */
/** @typedef {{ file?: string, manifest?: string, none?: string, items?: number, noReading?: number, checked: string }} ItemList */
/** @typedef {{ id: string, itemList?: ItemList, citedOnly?: unknown, stage: { reached: string, extracted: string }, locations: unknown[] }} Row */
/** @typedef {{ id?: string, title?: string, held?: unknown, read?: unknown, readFor?: unknown, reading?: unknown, stage?: unknown }} Item */
/** @typedef {{ items: Item[], reading?: string }} List */

/** Whether a row has anything to list. @param {Row} row */
export const needsList = (row) => !row.citedOnly && row.stage.reached !== 'not-held' && row.locations.length > 0;

/** Whether words or a record say how far something has been read. @param {unknown} v @returns {boolean} */
function says(v) {
  if (typeof v === 'string') return /\S/.test(v) && !/no reading|not recorded/i.test(v);
  if (Array.isArray(v)) return v.some(says);
  return typeof v === 'object' && v !== null && Object.values(v).some(says);
}

/** The held items of a list that do not say how far they have been read. @param {Row} row @param {List} list */
export function withoutReading(row, list) {
  if (['all', 'none', 'not-applicable'].includes(row.stage.extracted) || says(list.reading)) return [];
  return list.items.filter((i) => ['yes', 'part', true].includes(/** @type {string | boolean} */ (i.held)) && ![i.read, i.readFor, i.reading, i.stage].some(says));
}

/** @param {Row} row @param {ItemList} l @param {List} list @returns {string[]} */
function readingFlags(row, l, list) {
  const blank = withoutReading(row, list);
  if (blank.length <= (l.noReading ?? 0)) return [];
  const some = blank.slice(-3).map((i) => i.id ?? i.title ?? 'an item without a name').join(', ');
  return [`no reading state: ${row.id}: ${blank.length} held items${l.noReading ? `, ${l.noReading} before` : ''}, such as ${some} (say how far each has been read, or "not read")`];
}

/**
 * @param {Row[]} rows
 * @param {{ listOf: (file: string) => List | null, exists: (p: string) => boolean }} disk
 *   listOf: a list in items/, or null where it cannot be read
 * @returns {string[]}
 */
export function itemListFlags(rows, { listOf, exists }) {
  return rows.filter(needsList).flatMap((row) => {
    const l = row.itemList;
    if (!l) return [`no item list: ${row.id} (name what is in it, or say why it needs no list)`];
    const said = [l.file, l.manifest, l.none].filter(Boolean).length;
    if (said !== 1) return [`item list: ${row.id} must give one of file, manifest and none, not ${said}`];
    if (l.manifest) return exists(l.manifest) ? [] : [`item list gone: ${row.id}: ${l.manifest}`];
    if (!l.file) return [];
    const list = listOf(l.file);
    if (!list) return [`item list cannot be read: ${row.id}: items/${l.file}`];
    const n = list.items.length;
    if (n === 0) return [`item list is empty: ${row.id}: items/${l.file}`];
    const count = l.items !== undefined && l.items !== n ? [`item list: ${row.id} says ${l.items} items, items/${l.file} has ${n}`] : [];
    return [...count, ...readingFlags(row, l, list)];
  });
}
