/**
 * The id and name of every row of a map source, in file order, read with GDAL (area-ids.mjs).
 */
import { spawnSync } from 'node:child_process';

/** @param {string} field */
const q = (field) => `"${field.replace(/"/g, '""')}"`;

/**
 * @param {string} file
 * @param {string} layerName
 * @param {{ id: string, name: string, code?: string }} fields  id '' for a source with no id field
 * @returns {Array<{ id: unknown, name: unknown, code?: unknown }>}
 */
export function readAreaRows(file, layerName, fields) {
  const columns = [`${fields.id ? q(fields.id) : 'NULL'} AS id`, `${q(fields.name)} AS name`, ...(fields.code ? [`${q(fields.code)} AS code`] : [])];
  const r = spawnSync('ogr2ogr', ['-f', 'GeoJSONSeq', '/vsistdout/', file, '-dialect', 'SQLite',
    '-sql', `SELECT ${columns.join(', ')} FROM ${q(layerName)} ORDER BY rowid`], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`${file}: the area names could not be read: ${(r.stderr || '').trim().split('\n').pop()}`);
  return r.stdout.split('\n').filter((line) => line.trim())
    .map((line) => /** @type {{ properties: { id: unknown, name: unknown, code?: unknown } }} */ (JSON.parse(line.replace(/^\x1e/, ''))).properties);
}
