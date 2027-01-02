#!/usr/bin/env node
/**
 * Label points for the boundary layers (styling plan OT22, decision 3: approved by Phelim Birch
 * 21 Nov and the owner 23 Nov 2026; PLAN.md section 4.4).
 *
 * A tiled polygon's label used to sit in the middle of the tile fragment in view, so it moved as
 * the map panned, fell on coasts and lines, and an area cut by many tiles could go unlabelled. A
 * label-point file gives each area of a layer one point inside it (ST_PointOnSurface of the
 * area's pieces joined) and its area, so the map puts the label there and places larger areas
 * first (packages/map/src/renderer/label-text.mjs).
 *
 * Which layers: the tiled polygon layers at a boundary level (packages/maps-pipeline/src/
 * boundary-levels.mjs), with a label property and their source file on disk. Thematic layers
 * (labels that name a class) get none. An alias shares its target's file. A layer whose id covers
 * areas of different names is refused, and the run fails: one point would put one area's name on
 * another (../area-ids.mjs; area-id-source.mjs cures it).
 *
 * From what: the layer's source file, else its published FlatGeobuf, else its own tile archive
 * (label-data.mjs labelPointSourcePaths says when), each in the mirror under its key. An archive's
 * pieces at its deepest zoom are joined back into areas, so its points are the drawn areas' own.
 *
 * Where: one GeoJSON FeatureCollection of points per layer, in the local map mirror at
 * data/maps/labels/<layerId>.labels.geojson, uploaded to the same key on the data origin. Each
 * point has `id` (the layer's promoteId value, or the row number for civ_fid layers), `area_m2`,
 * `label_rank` (round(10 log10 area), 0 to 100) and `label_name` / `label_name_ga` (NFC), the
 * last two for native symbol labels later (plan Phase 2). data/database/label-points.json
 * records each file's level, count, size and SHA-256, and the source it was built from (its path,
 * size and SHA-256): a layer whose tiles move to another source, or whose source changes, needs
 * its label points built again under a new --version, or its labels keep the old names and places
 * (label-point-sources.test.mjs holds the path; --stale checks the bytes).
 *
 *   node packages/maps-pipeline/src/tiles/label-points.mjs [--ids a,b] [--source-root <checkout>] [--version <name>]
 *       build the files (sources read under --source-root, default this checkout). --version writes
 *       <layerId>-<name>.labels.geojson, so a live file is not overwritten; the record keeps the name
 *   node packages/maps-pipeline/src/tiles/label-points.mjs --apply
 *       once the files are on the data origin: give each built layer, and its aliases,
 *       labelPointsUrl in render/metadata/maps-test.json (and take it from any other layer)
 *   node packages/maps-pipeline/src/tiles/label-points.mjs --plan
 *       list the layers that would get a file, and which have no source on disk
 *   node packages/maps-pipeline/src/tiles/label-points.mjs --stale [--ids a,b] [--source-root <checkout>]
 *       list the files on record whose source is not the one the layer reads now, or has changed
 *       since (fails when any is); the remedy is a build of those --ids with a new --version
 */
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { SITE } from '@civgraph/config/node';
import { boundaryLevelOf } from '../boundary-levels.mjs';
import { describeClashes, idClashes } from '../area-ids.mjs';
import { centreInIreland, extentIsIrelandLonLat, isTileArchive, labelPointColumns, labelPointSourcePaths, publishedFgbUrls } from '../label-data.mjs';
import { readAreaRows } from './area-rows.mjs';
import { formatMapsTestJson } from '../compact-metadata.mjs';

const ROOT = resolve(process.cwd());
const METADATA_PATH = resolve(ROOT, 'render/metadata/maps-test.json');
const RECORD_PATH = resolve(ROOT, 'data/database/label-points.json');
const PLACE_NAME_FIELDS = resolve(ROOT, 'site/assets/i18n/place-name-fields.json');
const CATALOGUE_PATH = resolve(ROOT, 'data/database/maps.json');
/** The bucket key of the files, which the local mirror (data/maps/) repeats. */
export const LABEL_POINTS_PREFIX = 'data/maps/labels/';

const args = process.argv.slice(2);
/** @param {string} name */
const argValue = (name) => { const i = args.indexOf(name); return i >= 0 ? (args[i + 1] || '') : ''; };
const ONLY = new Set(argValue('--ids').split(',').map((s) => s.trim()).filter(Boolean));
const SOURCE_ROOT = resolve(argValue('--source-root') || ROOT);
const VERSION = argValue('--version');

/**
 * A layer of maps-test.json, as far as this build reads it.
 * @typedef {{ id: string, sourceMapId?: string, category?: string, geometryType?: string, sourceType?: string,
 *   sourceFile?: string, sourceDatasetLayer?: string, tileUrl?: string, sourceLayer?: string, maxzoom?: number, promoteId?: string, labelProperty?: string | null,
 *   aliasOf?: string, aliasTargetLayerId?: string, cloneOf?: string, hidden?: boolean, labelPointsUrl?: string }} Layer
 */
/** @typedef {{ level: string, features: number, bytes: number, gzipBytes: number, sha256: string, version?: string,
 *   source?: string, sourceBytes?: number, sourceSha256?: string }} Built */

/** @type {{ layers: Layer[] }} */
const metadata = JSON.parse(readFileSync(METADATA_PATH, 'utf8'));
/** @type {{ note?: string, layers: Record<string, Built> }} */
const record = existsSync(RECORD_PATH) ? JSON.parse(readFileSync(RECORD_PATH, 'utf8')) : { layers: {} };
record.note = 'Label points (styling plan OT22 decision 3; packages/maps-pipeline/src/tiles/label-points.mjs): the layers with a label-point file in the local map mirror (data/maps/labels/<layerId>.labels.geojson, or <layerId>-<version>.labels.geojson, uploaded to the same key on the data origin), with the layer\'s boundary level, the point count, the file size raw and gzipped, and its SHA-256.';

/** The published FlatGeobuf of each map and group part, by id. */
const publishedFgb = publishedFgbUrls(/** @type {{ maps?: Parameters<typeof publishedFgbUrls>[0] }} */ (JSON.parse(readFileSync(CATALOGUE_PATH, 'utf8'))).maps || []);

/**
 * A layer's sources on disk, best first: its sourceFile, its map's published FlatGeobuf and its
 * tile archive in the local map mirror (data/maps/ repeats the data origin's keys).
 * @param {Layer} layer
 * @returns {string[]}
 */
function sourcesOnDisk(layer) {
  return sourcePathsOf(layer).map((path) => resolve(SOURCE_ROOT, path)).filter((file) => existsSync(file));
}

/** The sources a layer may be read from, best first, on disk or not. @param {Layer} layer */
function sourcePathsOf(layer) {
  return labelPointSourcePaths(layer, publishedFgb.get(String(layer.sourceMapId || '')) || '', SITE.dataOrigin);
}

/** A source's path under the source root, with forward slashes, as the record keeps it. @param {string} file */
const sourcePath = (file) => relative(SOURCE_ROOT, file).replace(/\\/g, '/');

/** The SHA-256 of a file, read in pieces (a source can be several hundred MB). @param {string} file */
function fileSha256(file) {
  const hash = createHash('sha256');
  const buffer = Buffer.alloc(8 * 1024 * 1024);
  const fd = openSync(file, 'r');
  try {
    for (let n = readSync(fd, buffer); n > 0; n = readSync(fd, buffer)) hash.update(buffer.subarray(0, n));
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
}

/** @param {Layer} layer */
const isAlias = (layer) => Boolean(layer.aliasOf || layer.aliasTargetLayerId || layer.cloneOf);

/** The layers that get a label-point file. */
function selectedLayers() {
  return metadata.layers.filter((layer) => layer.sourceType === 'pmtiles'
    && /polygon/i.test(String(layer.geometryType || ''))
    && !isAlias(layer)
    && layer.labelProperty
    && boundaryLevelOf(layer) !== 'other'
    && (!ONLY.size || ONLY.has(layer.id)));
}

/** The version in a layer's file name, '' for none. @param {string} id */
const versionOf = (id) => VERSION || record.layers[id]?.version || '';
/** @param {string} id */
const keyFor = (id) => `${LABEL_POINTS_PREFIX}${id}${versionOf(id) && `-${versionOf(id)}`}.labels.geojson`;
/** @param {string} id */
const fileFor = (id) => resolve(ROOT, keyFor(id));
/** @param {string} id */
export const labelPointsUrl = (id) => `${SITE.dataOrigin}/${keyFor(id)}`;
/** @param {unknown} v */
const q = (v) => `"${String(v).replace(/"/g, '""')}"`;

/**
 * The source's layer names, field names, EPSG code (null when it has none) and extent.
 * @param {string} file
 * @returns {{ layerNames: string[], fields: Set<string>, epsg: number | null, extent: unknown }}
 */
function sourceInfo(file) {
  const r = spawnSync('ogrinfo', ['-json', '-so', file], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  try {
    const payload = JSON.parse(r.stdout);
    const first = payload.layers?.[0];
    const crs = first?.geometryFields?.[0]?.coordinateSystem?.projjson?.id;
    return {
      layerNames: /** @type {string[]} */ ((payload.layers || []).map((/** @type {{ name?: string }} */ l) => l.name).filter(Boolean)),
      fields: new Set(/** @type {string[]} */ ((first?.fields || []).map((/** @type {{ name?: string }} */ f) => f.name).filter(Boolean))),
      epsg: crs?.authority === 'EPSG' ? Number(crs.code) : null,
      extent: first?.geometryFields?.[0]?.extent
    };
  } catch {
    return { layerNames: [], fields: /** @type {Set<string>} */ (new Set()), epsg: null, extent: null };
  }
}

/**
 * The areas of a tile archive as a FlatGeobuf beside the label files: a layer's pieces at its
 * deepest zoom joined by id and name, as lon/lat. The caller removes it. Null when the archive
 * cannot be read or carries no such fields.
 * @param {string} archive
 * @param {Layer} layer
 * @param {string[]} fields  the id, the name, and the Irish name where the map has one
 * @returns {string | null}
 */
function archiveAreas(archive, layer, fields) {
  const pieces = resolve(ROOT, LABEL_POINTS_PREFIX, `${layer.id}.tmp-pieces.gpkg`);
  const areas = resolve(ROOT, LABEL_POINTS_PREFIX, `${layer.id}.tmp-areas.fgb`);
  const clear = (/** @type {string[]} */ ...files) => files.forEach((file) => rmSync(file, { force: true }));
  clear(pieces, areas);
  const columns = fields.map(q).join(', ');
  // ogr2ogr stops at a row it cannot write and leaves the rows before it, so its exit code is the answer.
  const run = (/** @type {string[]} */ ogrArgs) => spawnSync('ogr2ogr', ogrArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).status === 0;
  // The row number is _row: a map may have an FID field of its own. A piece with no surface is no area.
  const done = run(['-f', 'GPKG', pieces, archive, String(layer.sourceLayer), '-oo', `ZOOM_LEVEL=${layer.maxzoom ?? 12}`, '-lco', 'FID=_row',
    '-t_srs', 'EPSG:4326', '-nln', 'pieces', '-nlt', 'PROMOTE_TO_MULTI', '-select', fields.join(',')])
    && run(['-f', 'FlatGeobuf', areas, pieces, '-dialect', 'SQLite', '-nlt', 'PROMOTE_TO_MULTI',
      '-sql', `SELECT * FROM (SELECT ${columns}, ST_Multi(ST_CollectionExtract(ST_Union(ST_MakeValid(geom)), 3)) AS geometry FROM pieces GROUP BY ${columns}) WHERE ST_Area(geometry) > 0`]);
  clear(pieces, `${pieces}.aux.xml`);
  if (!done) clear(areas);
  return done ? areas : null;
}

if (args.includes('--apply')) {
  const built = new Set(Object.keys(record.layers));
  let set = 0;
  let cleared = 0;
  for (const layer of metadata.layers) {
    const target = isAlias(layer) ? (layer.aliasTargetLayerId || layer.aliasOf || layer.cloneOf || '') : layer.id;
    const wanted = built.has(target) ? labelPointsUrl(target) : undefined;
    if (wanted && layer.labelPointsUrl !== wanted) { layer.labelPointsUrl = wanted; set += 1; }
    if (!wanted && layer.labelPointsUrl) { delete layer.labelPointsUrl; cleared += 1; }
  }
  writeFileSync(METADATA_PATH, formatMapsTestJson(metadata));
  console.log(`labelPointsUrl set on ${set} layer(s), cleared on ${cleared}.`);
  process.exit(0);
}

if (args.includes('--stale')) {
  /** @type {string[]} */
  const stale = [];
  let unknown = 0;
  let current = 0;
  for (const [id, built] of Object.entries(record.layers)) {
    if (ONLY.size && !ONLY.has(id)) continue;
    const layer = metadata.layers.find((l) => l.id === id);
    const sources = layer ? sourcesOnDisk(layer) : [];
    // A file built from the layer's archive is as current as the archive, whatever else is on disk.
    const source = sources.find((file) => isTileArchive(file) && built.source === sourcePath(file)) || sources[0];
    if (!layer || !source || !built.source) { unknown += 1; continue; }
    // Built from a file the layer still reads, which is not on disk here: the archive cannot say.
    if (isTileArchive(source) && built.source !== sourcePath(source) && sourcePathsOf(layer).includes(built.source)) { unknown += 1; continue; }
    const why = built.source !== sourcePath(source) ? `built from ${built.source}, the layer reads ${sourcePath(source)}`
      : built.sourceBytes !== statSync(source).size || built.sourceSha256 !== fileSha256(source) ? `${built.source} has changed since the build` : '';
    if (why) stale.push(`${id}: ${why}`); else current += 1;
  }
  console.log(`${current} label-point file(s) built from their layer's source as it is; ${stale.length} stale; ${unknown} not known (no layer, no source on disk, or no source on record).`);
  for (const line of stale) console.error(`  STALE ${line}`);
  if (stale.length) process.exitCode = 1;
  process.exit();
}

const layers = selectedLayers();
if (args.includes('--plan')) {
  const missing = layers.filter((l) => !sourcesOnDisk(l).length);
  console.log(`${layers.length} layer(s) at a boundary level; ${missing.length} without a source under ${SOURCE_ROOT}:`);
  for (const l of missing) console.log(`  ${l.id} (${l.sourceFile || 'no sourceFile'})`);
  process.exit(0);
}

/** @type {Record<string, string>} */
const irishFields = existsSync(PLACE_NAME_FIELDS) ? (JSON.parse(readFileSync(PLACE_NAME_FIELDS, 'utf8')).layers || {}) : {};
mkdirSync(resolve(ROOT, LABEL_POINTS_PREFIX), { recursive: true });
let built = 0;
/** @type {string[]} */
const skipped = [];
/** @type {string[]} */
const refused = [];
for (const layer of layers) {
  const sources = sourcesOnDisk(layer);
  if (!sources.length) { skipped.push(`${layer.id}: no source on disk`); continue; }
  const idField = layer.promoteId || 'id';
  const irish = irishFields[layer.id] || irishFields[String(layer.sourceMapId)] || '';
  const lacks = [];
  let source = '';
  let file = '';
  let fid = false;
  let info = sourceInfo('');
  for (const candidate of sources) {
    const archive = isTileArchive(candidate);
    const seen = sourceInfo(candidate);
    // A source's row number is its civ_fid; the tiles carry it as a field.
    const byRow = idField === 'civ_fid' && !archive;
    const missing = !seen.layerNames.length ? 'a layer' : !byRow && !seen.fields.has(idField) ? `the id field ${idField}`
      : !seen.fields.has(String(layer.labelProperty)) ? `the label field ${layer.labelProperty}` : '';
    if (missing) { lacks.push(`${sourcePath(candidate)} lacks ${missing}`); continue; }
    const areas = archive ? archiveAreas(candidate, layer, [...new Set([idField, String(layer.labelProperty), ...(irish && seen.fields.has(irish) ? [irish] : [])])]) : candidate;
    if (!areas) { lacks.push(`${sourcePath(candidate)} could not be read`); continue; }
    source = candidate;
    file = areas;
    fid = byRow;
    info = archive ? sourceInfo(areas) : seen;
    break;
  }
  if (!source) { skipped.push(`${layer.id}: ${lacks.join('; ')}`); continue; }
  const layerName = layer.sourceDatasetLayer && info.layerNames.includes(layer.sourceDatasetLayer) ? layer.sourceDatasetLayer : String(info.layerNames[0]);
  const clashes = fid ? [] : idClashes(readAreaRows(file, layerName, { id: idField, name: String(layer.labelProperty) }));
  if (clashes.length && file !== source) rmSync(file, { force: true });
  if (clashes.length) { refused.push(`${layer.id}: one ${idField} covers different areas (${describeClashes(clashes)})`); continue; }
  const idColumn = fid ? 'rowid' : q(idField);
  const sql = [
    `SELECT ${idColumn} AS id,`,
    `MIN(${q(layer.labelProperty)}) AS label_name,`,
    irish && info.fields.has(irish) ? `MIN(${q(irish)}) AS label_name_ga,` : '',
    labelPointColumns(info.epsg, info.epsg === null && extentIsIrelandLonLat(info.extent)).join(', '),
    `FROM ${q(layerName)}`,
    `WHERE geometry IS NOT NULL AND ${idColumn} IS NOT NULL GROUP BY ${idColumn}`
  ].filter(Boolean).join(' ');
  const tmp = resolve(ROOT, LABEL_POINTS_PREFIX, `${layer.id}.tmp.geojson`);
  rmSync(tmp, { force: true });
  const r = spawnSync('ogr2ogr', ['-f', 'GeoJSON', tmp, file, '-dialect', 'SQLite', '-sql', sql,
    '-lco', 'COORDINATE_PRECISION=5', '-lco', 'RFC7946=YES'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (file !== source) rmSync(file, { force: true });
  if (r.status !== 0 || !existsSync(tmp)) { skipped.push(`${layer.id}: ogr2ogr failed: ${(r.stderr || '').trim().split('\n').pop()}`); continue; }
  /** @type {{ features?: Array<{ type: string, properties: Record<string, unknown>, geometry: { coordinates?: number[] } | null }> }} */
  const doc = JSON.parse(readFileSync(tmp, 'utf8'));
  rmSync(tmp, { force: true });
  const features = (doc.features || []).filter((f) => Array.isArray(f.geometry?.coordinates));
  const outside = features.filter((f) => !centreInIreland(/** @type {number[]} */ (f.geometry?.coordinates)));
  if (!features.length) { skipped.push(`${layer.id}: no feature has an id (${idField})`); delete record.layers[layer.id]; rmSync(fileFor(layer.id), { force: true }); continue; }
  if (outside.length * 2 > features.length) { skipped.push(`${layer.id}: ${outside.length} of ${features.length} points are not lon/lat on the island (source EPSG ${info.epsg ?? 'none'})`); continue; }
  const points = features.filter((f) => !outside.includes(f)).map((f) => {
    const area = Number(f.properties['area_m2']) || 0;
    /** @type {Record<string, unknown>} */
    const properties = {
      id: f.properties['id'],
      area_m2: Math.round(area),
      label_rank: area > 0 ? Math.max(0, Math.min(100, Math.round(10 * Math.log10(area)))) : 0,
      label_name: String(f.properties['label_name'] ?? '').trim().normalize('NFC')
    };
    const ga = f.properties['label_name_ga'];
    if (typeof ga === 'string' && ga.trim()) properties['label_name_ga'] = ga.trim().normalize('NFC');
    return { type: 'Feature', properties, geometry: f.geometry };
  });
  const body = `${JSON.stringify({ type: 'FeatureCollection', features: points })}\n`;
  writeFileSync(fileFor(layer.id), body);
  record.layers[layer.id] = {
    level: boundaryLevelOf(layer),
    features: points.length,
    bytes: statSync(fileFor(layer.id)).size,
    gzipBytes: gzipSync(body).length,
    sha256: createHash('sha256').update(body).digest('hex'),
    ...(versionOf(layer.id) && { version: versionOf(layer.id) }),
    source: sourcePath(source),
    sourceBytes: statSync(source).size,
    sourceSha256: fileSha256(source)
  };
  built += 1;
  console.log(`${layer.id}: ${points.length} label points${outside.length ? ` (${outside.length} off the island left out)` : ''}`);
}
record.layers = Object.fromEntries(Object.entries(record.layers).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(RECORD_PATH, `${JSON.stringify(record, null, 1)}\n`);
const total = Object.values(record.layers).reduce((sum, b) => sum + b.gzipBytes, 0);
console.log(`Built ${built} label-point file(s); ${Object.keys(record.layers).length} on record, ${(total / 1048576).toFixed(1)} MB gzipped. Skipped ${skipped.length}.`);
for (const line of skipped) console.log(`  skipped ${line}`);
for (const line of refused) console.error(`  REFUSED ${line}`);
if (refused.length) process.exitCode = 1;
