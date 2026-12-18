#!/usr/bin/env node
/**
 * Write a copy of a map source with an area_id field, for a layer whose promoted id is shared by
 * different areas (../area-ids.mjs). The layer then takes sourceFile <out>, promoteId area_id and
 * spatialIdProperty <its old id field>, so a link that names an area by the old id still finds it.
 *
 *   node packages/maps-pipeline/src/tiles/area-id-source.mjs --source <file> [--id <field>] --name <field>
 *       [--code <field>] --out <file.fgb>
 *
 * --code tells apart the rows that have no id (rowid, the row's place in the file, when the source
 * has no code). A source with no id field at all takes no --id. Rows keep their order (no spatial index, which
 * would sort them), so a civ_fid in the tiles still means the same area.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { areaIds } from '../area-ids.mjs';
import { readAreaRows } from './area-rows.mjs';

/** @param {string} name */
const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? (process.argv[i + 1] || '') : ''; };
const [source, id, name, code, out] = /** @type {[string, string, string, string, string]} */ (['--source', '--id', '--name', '--code', '--out'].map(arg));
if (!source || !name || !out || (!id && !code)) throw new Error('--source, --name, --out and one of --id and --code are needed');
if (existsSync(out)) throw new Error(`${out} exists: a source file is not overwritten`);

/** @param {string} v */
const q = (v) => `"${v.replace(/"/g, '""')}"`;
/** @param {string} v */
const s = (v) => `'${v.replace(/'/g, "''")}'`;
const info = JSON.parse(spawnSync('ogrinfo', ['-json', '-so', source], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).stdout);
const layerName = String(info.layers[0].name);
const rows = readAreaRows(source, layerName, { id, name, ...(code && { code }) });
const ids = areaIds(rows);
// Only the rows whose id changes are named, each by its place in the file (rowid starts at 0).
const changed = ids.flatMap((areaId, i) => (areaId === String(rows[i]?.id ?? '').trim() ? [] : [`WHEN ${i} THEN ${s(areaId)}`]));
const value = id ? `CAST(CAST(${q(id)} AS INTEGER) AS TEXT)` : 'NULL';
const sql = `SELECT *, ${changed.length ? `CASE rowid ${changed.join(' ')} ELSE ${value} END` : value} AS area_id FROM ${q(layerName)} ORDER BY rowid`;
// The query goes by file: with a new id for every row it is longer than a Windows command line can be.
const sqlFile = `${out}.sql`;
writeFileSync(sqlFile, sql);
const r = spawnSync('ogr2ogr', ['-f', 'FlatGeobuf', out, source, '-dialect', 'SQLite', '-sql', `@${sqlFile}`,
  '-nln', basename(out, '.fgb'), '-lco', 'SPATIAL_INDEX=NO'], { encoding: 'utf8' });
rmSync(sqlFile);
if (r.status !== 0) throw new Error(r.stderr || String(r.error));

const written = readAreaRows(out, basename(out, '.fgb'), { id: 'area_id', name });
const wrong = written.findIndex((row, i) => row.id !== ids[i] || row.name !== rows[i]?.name);
if (written.length !== rows.length || wrong >= 0) {
  rmSync(out);
  throw new Error(`${out} was not written as planned (row ${wrong}, ${written.length} of ${rows.length} rows)`);
}
console.log(`${out}: ${rows.length} rows, ${changed.length} given a new id: ${ids.filter((areaId, i) => areaId !== String(rows[i]?.id ?? '').trim()).join(', ')}`);
