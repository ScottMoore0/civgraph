/**
 * One id, one area. MapLibre knows a tiled area by its promoted id, so an id that two areas share
 * gives them one label, one highlight and one set of figures: on counties-ireland, joined from a
 * Northern Ireland and a Republic file that both number from 1, "Armagh" was written over Kildare
 * and choosing either county outlined both (found 8 Dec 2026).
 *
 * idClashes finds the ids that cover areas of different names. An area in several pieces repeats
 * its id and its name, so it is not a clash; nor is a spelling variant that differs only in case,
 * accents, spacing or punctuation.
 *
 * areaIds gives every row an id of its own area: the id it has, unless that id clashes or is
 * missing. So the published links to all the other areas go on working.
 *
 * Used by tiles/label-points.mjs and tiles/pmtiles.mjs (which refuse a layer with a clash) and by
 * tiles/area-id-source.mjs (which writes the area_id field that cures it). Pure.
 */

/** A source row: its id, its area's name, and a code to tell rows without an id apart. */
/** @typedef {{ id: unknown, name: unknown, code?: unknown }} AreaRow */
/** @typedef {{ id: string, names: string[] }} IdClash */

/** @param {unknown} value */
const text = (value) => String(value ?? '').trim();

/**
 * A name reduced to its letters and digits: "Dún na nGall" is "dun-na-ngall".
 * @param {unknown} name
 * @returns {string}
 */
export function areaNameKey(name) {
  return text(name).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
}

/**
 * The ids that cover areas of different names, each with the names. A row with no id or no name
 * says nothing about a clash.
 * @param {Iterable<AreaRow>} rows
 * @returns {IdClash[]}
 */
export function idClashes(rows) {
  /** @type {Map<string, Map<string, string>>} */
  const namesById = new Map();
  for (const row of rows) {
    const id = text(row.id);
    const key = areaNameKey(row.name);
    if (!id || !key) continue;
    const names = namesById.get(id) || new Map();
    if (!names.has(key)) names.set(key, text(row.name));
    namesById.set(id, names);
  }
  return [...namesById].filter(([, names]) => names.size > 1).map(([id, names]) => ({ id, names: [...names.values()] }));
}

/**
 * An id for every row, in order: its own where that names one area, "<id>-<name>" where the id
 * clashes, "<code>-<name>" where the row has no id. The last two always hold a letter, so they
 * never equal another area's number.
 * @param {readonly AreaRow[]} rows
 * @returns {string[]}
 */
export function areaIds(rows) {
  const clashing = new Set(idClashes(rows).map((clash) => clash.id));
  const ids = rows.map((row) => {
    const id = text(row.id);
    if (id && !clashing.has(id)) return id;
    const name = areaNameKey(row.name);
    const stem = id || text(row.code);
    if (!stem || !/\p{L}/u.test(name)) throw new Error(`No area id for ${JSON.stringify(row)}: it needs a name, and an id or a code.`);
    return `${stem}-${name}`;
  });
  const left = idClashes(rows.map((row, i) => ({ id: ids[i], name: row.name })));
  if (left.length) throw new Error(`The area ids still clash: ${describeClashes(left)}`);
  return ids;
}

/**
 * The clashes in one line, for a build's message.
 * @param {readonly IdClash[]} clashes
 * @returns {string}
 */
export function describeClashes(clashes) {
  const shown = clashes.slice(0, 5).map((clash) => `${clash.id} is ${clash.names.slice(0, 4).join(' and ')}`).join('; ');
  return clashes.length > 5 ? `${shown}; and ${clashes.length - 5} more` : shown;
}
