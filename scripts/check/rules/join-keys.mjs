#!/usr/bin/env node
/**
 * One key, one area, in every statistic drawn on a map (26 Dec 2026).
 *
 * A statistic's table is joined to its boundaries by a key (data-entries.json: joinKey on the map,
 * csvKeyColumn in the table). Where two areas share the key, both are drawn with one row's figures
 * and nothing looks broken: the parish religion of 1891 to 1911 gave Clonduff and Comber, both
 * parish 19 of the map, the sum of the two.
 *
 * Fails when
 *   - a table has a key in two rows (the map would draw the last), or lacks its key column;
 *   - a crosswalk sends two of a table's keys to one area;
 *   - a map's key is shared by areas of different names, and the table's row for it does not name
 *     them all. ("Howth Urban and Howth Rural together" does: the CSO gives them one code.)
 *   - a map or a table has not been tested: the boundary files, and most tables, are not in git, so
 *     data/database/statistic-join-keys.json holds what each was found to be. A map with new tiles
 *     has a new source file and must be read again.
 *
 * `unread` in that file lists the tables nobody has tested, because only the CDN has them. The list
 * only shrinks (join-keys.test.mjs pins it).
 *
 *   node scripts/check/rules/join-keys.mjs
 *   node scripts/build/statistic-join-keys.mjs     reads what is new (needs the files and GDAL)
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { overlayParts, parseCsv } from '@civgraph/map/census-overlay.mjs';
import { areaNameKey, idClashes } from '../../../packages/maps-pipeline/src/area-ids.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** @typedef {import('@civgraph/map/census-overlay.mjs').CensusEntry} CensusEntry */
/** @typedef {import('@civgraph/map/census-overlay.mjs').CsvRow} CsvRow */
/** A statistic's join to one map. @typedef {ReturnType<typeof overlayParts>[number] & { entry: string }} Join */
/** @typedef {import('../../../packages/maps-pipeline/src/area-ids.mjs').IdClash} IdClash */
/**
 * What one property of a map was found to be: the file it was read from, its areas, those without
 * the key, and the keys areas of different names share.
 * @typedef {{ source: string, areas: number, without?: number, shared?: IdClash[] }} MapKeys
 */
/**
 * data/database/statistic-join-keys.json. maps: map id -> property -> MapKeys. tables: a table that is
 * not in git -> its key column -> its rows, each with a key of its own.
 * @typedef {{ maps: Record<string, Record<string, MapKeys>>, tables: Record<string, Record<string, number>>, unread: string[] }} KeyRecord
 */
/** A map's layer in maps-test.json, as far as this reads it. @typedef {{ id: string, sourceMapId?: string, sourceFile?: string, labelProperty?: string, promoteId?: string }} Layer */

/** The key every tiled area has: its row in the boundary file, so never shared. */
export const ROW_KEY = 'civ_fid';

/** Every different join the statistics make. @param {CensusEntry[]} entries @returns {Join[]} */
export function statisticJoins(entries) {
  /** @type {Map<string, Join>} */
  const joins = new Map();
  for (const entry of entries) {
    for (const part of overlayParts(entry)) {
      const key = JSON.stringify([part.geography, part.joinKey, part.csv, part.csvKeyColumn, part.joinCrosswalk]);
      if (!joins.has(key)) joins.set(key, { ...part, entry: entry.id });
    }
  }
  return [...joins.values()];
}

/** The file a map's tiles were made from, by its name. @param {Layer | undefined} layer */
export const sourceName = (layer) => path.posix.basename(layer?.sourceFile || '');

/** Each map id's layer. @param {Layer[]} layers @returns {Map<string, Layer>} */
export function layersByMap(layers) {
  /** @type {Map<string, Layer>} */
  const byMap = new Map();
  for (const layer of layers) {
    const id = layer.sourceMapId || layer.id;
    if (!byMap.has(id)) byMap.set(id, layer);
  }
  return byMap;
}

/**
 * What a boundary file's rows say of a key. One area drawn in pieces repeats its key and its name,
 * which is no fault; but where the key is the name itself, nothing tells pieces from two areas of
 * one name, so any repeat counts as shared.
 * @param {Array<{ id: unknown, name: unknown }>} rows
 * @param {boolean} keyIsName
 * @returns {Omit<MapKeys, 'source'>}
 */
export function keysOf(rows, keyIsName) {
  const text = (/** @type {unknown} */ value) => String(value ?? '').trim();
  const without = rows.filter((row) => !text(row.id)).length;
  const repeated = new Set(repeatedKeys(rows.map((row) => text(row.id))));
  const shared = keyIsName ? [...repeated].map((id) => ({ id, names: rows.filter((row) => text(row.id) === id).map(() => id) })) : idClashes(rows);
  return { areas: rows.length, ...(without ? { without } : {}), ...(shared.length ? { shared } : {}) };
}

/** The keys that come more than once; blanks are no key. @param {string[]} keys @returns {string[]} */
export function repeatedKeys(keys) {
  const seen = new Set();
  const twice = new Set();
  for (const key of keys) {
    if (!key) continue;
    if (seen.has(key)) twice.add(key);
    seen.add(key);
  }
  return [...twice];
}

/** @param {string[]} list */
const some = (list) => `${list.slice(0, 5).join(', ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}`;

/**
 * What is wrong with one table for one join, given its rows.
 * @param {Join} join
 * @param {{ header: string[], rows: CsvRow[] }} table
 * @param {IdClash[]} shared  the keys the map's areas share
 * @param {{ map?: Record<string, unknown> } | null} [crosswalk]
 * @returns {string[]}
 */
export function tableProblems(join, table, shared, crosswalk = null) {
  const at = `${join.entry}: ${join.csv}`;
  if (!table.header.includes(join.csvKeyColumn)) return [`${at} has no column ${join.csvKeyColumn}`];
  /** @param {CsvRow} row */
  const keyOf = (row) => String(row[join.csvKeyColumn] ?? '').trim();
  const keys = table.rows.map(keyOf);
  /** @type {string[]} */
  const problems = [];
  const twice = repeatedKeys(keys);
  if (twice.length) problems.push(`${at} has ${join.csvKeyColumn} ${some(twice)} in more than one row; the map draws only the last`);
  /** @param {string} key */
  const areaOf = (key) => (crosswalk ? String(crosswalk.map?.[key] ?? '') : key);
  const areas = repeatedKeys([...new Set(keys)].map(areaOf));
  if (areas.length) problems.push(`${at}: the crosswalk sends two rows to area ${some(areas)} of ${join.geography}`);
  for (const { id, names } of shared) {
    const row = table.rows.find((r) => areaOf(keyOf(r)) === id);
    const said = row ? areaNameKey(Object.values(row).join(' ')) : '';
    if (row && !names.every((name) => said.includes(areaNameKey(name)))) {
      problems.push(`${at}: ${join.joinKey} ${id} of ${join.geography} is ${names.join(' and ')}, and all are drawn with one row. Join on a property each has to itself (area_id), or say in the row that it is all of them`);
    }
  }
  return problems;
}

/**
 * Every problem, as sentences.
 * @param {Join[]} joins
 * @param {Map<string, Layer>} layers
 * @param {KeyRecord} record
 * @param {(file: string) => { header: string[], rows: CsvRow[] } | null} table  null for a file not on disk
 * @param {(file: string) => { tileKey?: string, map?: Record<string, unknown> }} crosswalkOf
 * @returns {string[]}
 */
export function joinKeyProblems(joins, layers, record, table, crosswalkOf) {
  const problems = new Set();
  const again = 'run node scripts/build/statistic-join-keys.mjs';
  const usedMaps = new Set();
  const usedTables = new Set();
  const unread = new Set(record.unread);
  for (const join of joins) {
    const crosswalk = join.joinCrosswalk ? crosswalkOf(join.joinCrosswalk) : null;
    const property = crosswalk?.tileKey || join.joinKey;
    usedMaps.add(`${join.geography} ${property}`);
    usedTables.add(`${join.csv} ${join.csvKeyColumn}`);
    const keys = record.maps[join.geography]?.[property];
    const source = sourceName(layers.get(join.geography));
    if (property !== ROW_KEY && (!keys || keys.source !== source)) {
      problems.add(`${join.geography}: ${property} has not been tested in ${source || 'its boundary file'}; ${again}`);
    }
    const found = table(join.csv);
    const shared = keys?.shared || [];
    if (found) tableProblems({ ...join, joinKey: property }, found, shared, crosswalk).forEach((p) => problems.add(p));
    else if (shared.length) problems.add(`${join.csv}: ${join.geography} has areas that share a ${property}, and the table is not here to say it knows; put it in git`);
    else if (record.tables[join.csv]?.[join.csvKeyColumn] === undefined && !unread.has(join.csv)) problems.add(`${join.csv}: ${join.csvKeyColumn} has not been tested, and the table is not here; ${again}`);
    if (unread.has(join.csv) && record.tables[join.csv]) problems.add(`${join.csv}: tested, so it must leave the unread list`);
  }
  for (const [map, properties] of Object.entries(record.maps)) for (const property of Object.keys(properties)) if (!usedMaps.has(`${map} ${property}`)) problems.add(`${map}: no statistic joins on ${property} any more; ${again}`);
  for (const [csv, columns] of Object.entries(record.tables)) for (const column of Object.keys(columns)) if (!usedTables.has(`${csv} ${column}`)) problems.add(`${csv}: no statistic reads it by ${column} any more; ${again}`);
  for (const csv of unread) if (!joins.some((join) => join.csv === csv)) problems.add(`${csv}: on the unread list, but no statistic uses it; ${again}`);
  return /** @type {string[]} */ ([...problems]);
}

/** @param {string} rel */
const read = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

/** The statistics' joins, the maps' layers and the record, from the repository. */
export function repositoryJoins() {
  return {
    joins: statisticJoins(read('data/database/data-entries.json').dataEntries),
    layers: layersByMap(read('render/metadata/maps-test.json').layers),
    record: /** @type {KeyRecord} */ (existsSync(path.join(ROOT, 'data/database/statistic-join-keys.json')) ? read('data/database/statistic-join-keys.json') : { maps: {}, tables: {}, unread: [] }),
    crosswalkOf: read
  };
}

/** A table under a folder, read once; null when it is not there. @param {string} root */
export function tableReader(root) {
  /** @type {{ file: string, table: { header: string[], rows: CsvRow[] } | null }} */
  let last = { file: '', table: null };
  return (/** @type {string} */ file) => {
    if (file !== last.file) {
      const at = path.join(root, file);
      last = { file, table: existsSync(at) ? parseCsv(readFileSync(at, 'utf8')) : null };
    }
    return last.table;
  };
}

function main() {
  const { joins, layers, record, crosswalkOf } = repositoryJoins();
  joins.sort((a, b) => a.csv.localeCompare(b.csv));
  const problems = joinKeyProblems(joins, layers, record, tableReader(ROOT), crosswalkOf);
  if (problems.length) {
    console.error(`join-keys: ${problems.length} problem${problems.length === 1 ? '' : 's'}:`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`join-keys: OK (${joins.length} joins of a table to a map, one key an area; ${record.unread.length} tables not tested)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
