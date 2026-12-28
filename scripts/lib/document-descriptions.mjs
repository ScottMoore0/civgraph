// @ts-check
/**
 * The words a map's record (data/database/maps.json) and its layers (render/metadata/maps-test.json) give
 * as its description, where Phelim Birch's document has a text for the map (data/catalogue/descriptions.json
 * `maps`): that text alone, everywhere (Phelim Birch, 28 Dec 2026). The catalogue and Details show the
 * document's text itself; Browse, the search boxes and the Sources panel read the record's.
 * Pure: scripts/build/sync-catalogue-display-fields.mjs applies it and its --check holds it.
 */

/** @typedef {string | Array<{ text: string, url?: string }>} Paragraph */
/** @typedef {{ text?: Paragraph[], by?: string }} Entry */
/** @typedef {{ author?: string, rows?: Record<string, Entry | undefined>, maps: Record<string, Entry | undefined> }} Descriptions */
/** @typedef {{ id: string, description?: unknown, descriptionBy?: unknown, [field: string]: unknown }} DescribedRecord */

/** A line that only gives a page's address ("OpenDataNI page: https://..."): the record's links have it. */
const LINK_LINE = /^(?:[^:]{1,90}:\s*)?(?:https?:\/\/\S+[\s,]*)+$/;

/**
 * A map's text in the document as plain words, without the lines that only give a link.
 * @param {Entry | undefined} entry
 */
export function documentText(entry) {
  return (entry?.text || [])
    .map((p) => (typeof p === 'string' ? p : p.map((part) => part.text).join('')).trim())
    .filter((p) => p && !LINK_LINE.test(p)).join(' ');
}

/**
 * The row of each map that is alone in its row: the document gives such a map its row's text.
 * @param {readonly { id: string, members: string[], topics?: unknown }[]} series catalogue.source.json's rows
 * @returns {Map<string, string>} map id to row id
 */
export const soleMapRows = (series) => new Map(series.flatMap((s) => (s.members.length === 1 && !s.topics ? [[String(s.members[0]), s.id]] : [])));

/**
 * The description a map's record should have, or null where it stays as it is: the document has no text,
 * or the record's was written by somebody else, who is named beside it (`descriptionBy`).
 * @param {DescribedRecord} map @param {Descriptions} descriptions @param {Map<string, string>} [soleRows] soleMapRows
 * @returns {{ description: string, descriptionBy: string } | null}
 */
export function documentDescription(map, descriptions, soleRows = new Map()) {
  const own = descriptions.maps[map.id];
  const entry = documentText(own) ? own : descriptions.rows?.[soleRows.get(map.id) || ''];
  const by = String(entry?.by || descriptions.author || '').trim();
  if (map.descriptionBy && map.descriptionBy !== by) return null;
  const description = documentText(entry);
  return description ? { description, descriptionBy: by } : null;
}
