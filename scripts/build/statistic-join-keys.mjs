#!/usr/bin/env node
/**
 * Test the keys the statistics are joined to their maps by, and write what was found to
 * data/database/statistic-join-keys.json (scripts/check/rules/join-keys.mjs, which reads it, says why).
 *
 *   node scripts/build/statistic-join-keys.mjs [--at <folder>]... [--file <map id>=<path>]... [--all]
 *
 * Reads the maps and tables the record lacks (--all: every one) from this checkout and from each
 * --at folder that holds the same paths (another checkout, or a folder staged for upload). A map's
 * file is its layer's sourceFile, else the FlatGeobuf the site offers for download, kept under
 * data/maps; --file names one kept elsewhere. A map with no file here is read from its feature
 * index, where that holds the key. Makes no request.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { readAreaRows } from '../../packages/maps-pipeline/src/tiles/area-rows.mjs';
import { ROW_KEY, keysOf, repeatedKeys, repositoryJoins, sourceName, tableReader } from '../check/rules/join-keys.mjs';

/** @typedef {import('../check/rules/join-keys.mjs').Layer} Layer */

const OUT = path.join(REPO_ROOT, 'data/database/statistic-join-keys.json');
const args = process.argv.slice(2);
/** @param {string} flag */
const valuesOf = (flag) => args.flatMap((arg, i) => (args[i - 1] === flag ? [arg] : []));
const roots = [REPO_ROOT, ...valuesOf('--at')];
const given = new Map(valuesOf('--file').map((pair) => /** @type {[string, string]} */ ([pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)])));

const { joins, layers, record, crosswalkOf } = repositoryJoins();
/** @type {Array<{ id: string, files?: Record<string, unknown> }>} */
const maps = JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/database/maps.json'), 'utf8')).maps;
const downloadOf = new Map(maps.map((map) => {
  const url = map.files?.['fgb'] || map.files?.['geojson'];
  return [map.id, typeof url === 'string' ? decodeURIComponent(url.slice(url.indexOf('data/maps/'))) : ''];
}));

/** @param {string} geography @param {Layer} layer */
function boundaryFile(geography, layer) {
  const own = given.get(geography);
  if (own) return own;
  const candidates = [layer.sourceFile, downloadOf.get(geography)].filter(Boolean);
  return candidates.flatMap((file) => roots.map((root) => path.join(root, /** @type {string} */ (file)))).find((file) => existsSync(file)) || '';
}

/** @param {string} file */
const layerName = (file) => String(execFileSync('ogrinfo', ['-ro', '-q', file], { encoding: 'utf8' })).match(/^\d+: (.+?)(?: \(.*\))?\s*$/m)?.[1] || path.parse(file).name;

/**
 * The key and name of every area of a map.
 * @param {string} geography @param {string} property @param {Layer} layer
 */
function areaRows(geography, property, layer) {
  const file = boundaryFile(geography, layer);
  if (file) return readAreaRows(file, layerName(file), { id: property, name: layer.labelProperty || property });
  const index = path.join(REPO_ROOT, 'render/metadata/feature-indexes', `${layer.id}.json`);
  const field = property === layer.promoteId ? 'id' : property === layer.labelProperty ? 'name' : '';
  if (!field || !existsSync(index)) return null;
  /** @type {{ truncated: boolean, items: Array<{ id: unknown, name: unknown }> }} */
  const { truncated, items } = JSON.parse(readFileSync(index, 'utf8'));
  return truncated ? null : items.map((item) => ({ id: item[/** @type {'id' | 'name'} */ (field)], name: item.name }));
}

const all = args.includes('--all');
/** @type {typeof record} */
const next = { maps: {}, tables: {}, unread: [] };
/** @type {string[]} */
const missing = [];
for (const join of joins) {
  const property = (join.joinCrosswalk && crosswalkOf(join.joinCrosswalk).tileKey) || join.joinKey;
  if (property === ROW_KEY || next.maps[join.geography]?.[property]) continue;
  const layer = layers.get(join.geography);
  if (!layer) throw new Error(`${join.geography}: no layer`);
  const known = record.maps[join.geography]?.[property];
  const source = sourceName(layer);
  let keys = !all && known?.source === source ? known : null;
  if (!keys) {
    const rows = areaRows(join.geography, property, layer);
    if (!rows) { missing.push(`${join.geography} (${property})`); continue; }
    keys = { source, ...keysOf(rows, property === layer.labelProperty) };
  }
  (next.maps[join.geography] ||= {})[property] = keys;
}

const inGit = new Set(execFileSync('git', ['ls-files', 'data/census'], { cwd: REPO_ROOT, encoding: 'utf8' }).split('\n'));
const readers = roots.map(tableReader);
for (const join of [...joins].sort((a, b) => a.csv.localeCompare(b.csv))) {
  if (inGit.has(join.csv) || next.tables[join.csv]?.[join.csvKeyColumn] !== undefined) continue;
  let rows = all ? undefined : record.tables[join.csv]?.[join.csvKeyColumn];
  if (rows === undefined) {
    const table = readers.map((reader) => reader(join.csv)).find(Boolean);
    if (!table) { if (!next.unread.includes(join.csv)) next.unread.push(join.csv); continue; }
    const twice = repeatedKeys(table.rows.map((row) => String(row[join.csvKeyColumn] ?? '').trim()));
    if (twice.length || !table.header.includes(join.csvKeyColumn)) throw new Error(`${join.csv}: ${twice.length ? `${join.csvKeyColumn} ${twice.slice(0, 5).join(', ')} in more than one row` : `no column ${join.csvKeyColumn}`}`);
    rows = table.rows.length;
  }
  (next.tables[join.csv] ||= {})[join.csvKeyColumn] = rows;
}

/** @template T @param {Record<string, T>} of @returns {Record<string, T>} */
const sorted = (of) => Object.fromEntries(Object.entries(of).sort(([a], [b]) => (a < b ? -1 : 1)));
const about = 'What each key that joins a statistic to its map was found to be (scripts/build/statistic-join-keys.mjs; read by scripts/check/rules/join-keys.mjs). maps: map id, property, then the boundary file, its areas, how many have no key, and the keys that areas of different names share. tables: the tables not in git, their key column and their rows, no key twice. unread: tables nobody has tested, because only the CDN holds them; the list only shrinks.';
writeFileSync(OUT, `${JSON.stringify({ about, maps: sorted(next.maps), tables: sorted(next.tables), unread: next.unread }, null, 1)}\n`);
console.log(`${path.basename(OUT)}: ${Object.keys(next.maps).length} maps, ${Object.keys(next.tables).length} tables not in git, ${next.unread.length} not read`);
if (missing.length) { console.error(`No file here for ${missing.join(', ')}`); process.exitCode = 1; }
