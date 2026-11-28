#!/usr/bin/env node
/**
 * Rebuild the spatial index's entries for the maps config/spatial-index-sources.json lists.
 *
 *   node scripts/build/build-spatial-index.mjs [--root DIR] [--map ID] [--check] [--report]
 *
 * For each listed map: its FlatGeobuf (from the map mirror, data/maps/ under --root, default this
 * checkout; only read) gives one entry per unit (packages/maps-pipeline/src/spatial-index.mjs),
 * and the map's entries are replaced, where they stood, in
 *   data/database/spatial-index/<mapId>.json   { name, mapId, bbox, id }
 *   data/database/spatial-index/_names.json    { name, mapId, id }   (the search's names index)
 *   data/database/spatial-index.json           features: { name, mapId, bbox, id }
 *   data/database/spatial-index/_manifest.json featureCount
 * in each file's own format, so nothing else in them changes. The index was written in May 2026
 * by a Python tool since lost, which kept one entry per name; this replaces it map by map.
 *
 *   --check   write nothing; exit 1 if a listed map's entries would change (0 when the mirror is
 *             absent, as in CI: the sources are not in the repository)
 *   --report  also list every other map of the manifest whose FlatGeobuf in the mirror has more
 *             features than its entries (the old tool's same-name loss, or parts of one feature)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deserialize } from 'flatgeobuf/lib/mjs/geojson.js';
import {
  areaOfUnits, groupUnits, pythonJson, replaceMapEntries, unitEntries
} from '@civgraph/maps-pipeline/spatial-index.mjs';

/** @typedef {import('@civgraph/maps-pipeline/spatial-index.mjs').FeatureLike} FeatureLike */
/** @typedef {import('@civgraph/maps-pipeline/spatial-index.mjs').SpatialEntry} SpatialEntry */
/** @typedef {import('@civgraph/maps-pipeline/spatial-index.mjs').NameEntry} NameEntry */
/** @typedef {import('@civgraph/maps-pipeline/spatial-index.mjs').Unit} Unit */
/** @typedef {{ areas?: string, nameField?: string, field?: string }} QualifierSpec */
/** @typedef {{ mapId: string, source: string, idField: string, nameField: string, qualifier?: QualifierSpec }} MapSpec */
/** @typedef {{ version: string, generated: string, maps: { id: string, featureCount: number }[] }} Manifest */
/** @typedef {{ version: string, generated: string, maps: unknown[], features: SpatialEntry[] }} FullIndex */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const INDEX_DIR = path.join(ROOT, 'data', 'database', 'spatial-index');
const FULL_INDEX = path.join(ROOT, 'data', 'database', 'spatial-index.json');

const args = process.argv.slice(2);
/** @param {string} name */
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const mirrorRoot = path.resolve(option('--root') || ROOT);
const onlyMap = option('--map');
const check = args.includes('--check');
const report = args.includes('--report');

/** @param {string} file @returns {unknown} */
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/**
 * A FlatGeobuf's features, from the mirror.
 * @param {string} rel
 * @returns {Promise<FeatureLike[]>}
 */
async function readFgb(rel) {
  /** @type {FeatureLike[]} */
  const features = [];
  const bytes = new Uint8Array(readFileSync(path.join(mirrorRoot, rel)));
  for await (const feature of deserialize(bytes)) features.push(/** @type {FeatureLike} */ (feature));
  return features;
}

/**
 * The qualifier of each unit, as the map's spec says.
 * @param {MapSpec} spec
 * @param {Unit[]} units
 * @param {FeatureLike[]} features
 * @returns {Promise<(unit: Unit) => string | null>}
 */
async function qualifierFor(spec, units, features) {
  const q = spec.qualifier;
  if (!q) return () => null;
  if (q.field) {
    const field = q.field;
    /** @type {Map<string, string>} */
    const byId = new Map();
    for (const f of features) {
      const id = String(f.properties?.[spec.idField] ?? '').trim();
      const value = String(f.properties?.[field] ?? '').trim();
      if (id && value && !byId.has(id)) byId.set(id, value);
    }
    return (unit) => byId.get(unit.id) || null;
  }
  if (q.areas && q.nameField) {
    const nameField = q.nameField;
    const areas = (await readFgb(q.areas)).map((f) => ({ name: String(f.properties?.[nameField] ?? ''), geometry: f.geometry }));
    const byId = areaOfUnits(units, areas);
    return (unit) => byId.get(unit.id) || null;
  }
  throw new Error(`${spec.mapId}: a qualifier needs "field", or "areas" and "nameField"`);
}

const sources = /** @type {{ maps: MapSpec[] }} */ (readJson(path.join(ROOT, 'config', 'spatial-index-sources.json')));
const specs = sources.maps.filter((spec) => !onlyMap || spec.mapId === onlyMap);
if (onlyMap && !specs.length) throw new Error(`config/spatial-index-sources.json lists no map ${onlyMap}`);
const missing = specs.filter((spec) => !existsSync(path.join(mirrorRoot, spec.source)));
if (missing.length) {
  const message = `the map mirror under ${mirrorRoot} lacks ${missing.map((s) => s.source).join(', ')}`;
  if (check) {
    console.log(`spatial index: not checked (${message})`);
    process.exit(0);
  }
  throw new Error(`${message}: pass --root with the checkout that has data/maps/`);
}

const namesFile = path.join(INDEX_DIR, '_names.json');
const manifestFile = path.join(INDEX_DIR, '_manifest.json');
let names = /** @type {NameEntry[]} */ (readJson(namesFile));
const manifest = /** @type {Manifest} */ (readJson(manifestFile));
const full = /** @type {FullIndex} */ (readJson(FULL_INDEX));
/** @type {Map<string, string>} */
const perMap = new Map();
const stale = [];

for (const spec of specs) {
  const features = await readFgb(spec.source);
  const units = groupUnits(features, spec);
  const qualify = await qualifierFor(spec, units, features);
  const entries = unitEntries(spec.mapId, units, qualify);
  const file = path.join(INDEX_DIR, `${spec.mapId}.json`);
  const before = existsSync(file) ? /** @type {SpatialEntry[]} */ (readJson(file)) : [];
  const text = JSON.stringify(entries);
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) stale.push(spec.mapId);
  perMap.set(file, text);
  names = replaceMapEntries(names, spec.mapId, entries.map(({ name, mapId, id }) => ({ name, mapId, ...(id ? { id } : {}) })));
  full.features = replaceMapEntries(full.features, spec.mapId, entries);
  const record = manifest.maps.find((m) => m.id === spec.mapId);
  if (record) record.featureCount = entries.length;
  else manifest.maps.push({ id: spec.mapId, featureCount: entries.length });
  const qualified = entries.filter((e, i) => e.name !== units[i]?.name);
  console.log(`${spec.mapId}: ${features.length} features, ${units.length} units -> ${entries.length} entries (was ${before.length}); ${qualified.length} names qualified`);
  for (const e of qualified) console.log(`  ${e.name}  [${e.id}]`);
}

if (report) {
  const listed = new Set(sources.maps.map((s) => s.mapId));
  const catalogue = /** @type {{ maps: { id: string, files?: { fgb?: string }, variants?: { id: string, files?: { fgb?: string } }[] }[] }} */ (readJson(path.join(ROOT, 'data', 'database', 'maps.json')));
  /** @type {Map<string, string>} */
  const fgbOf = new Map();
  for (const m of catalogue.maps) {
    if (m.files?.fgb) fgbOf.set(m.id, m.files.fgb);
    for (const v of m.variants || []) if (v.files?.fgb && !fgbOf.has(v.id)) fgbOf.set(v.id, v.files.fgb);
  }
  console.log('\nOther maps whose FlatGeobuf has more features than entries (map: entries / features):');
  for (const { id, featureCount } of manifest.maps) {
    if (listed.has(id)) continue;
    const url = fgbOf.get(id);
    if (!url) continue;
    const rel = decodeURIComponent(url.replace(/^https:\/\/data\.civgraph\.net\//, '').replace(/\?.*$/, ''));
    if (!existsSync(path.join(mirrorRoot, rel))) continue;
    const count = (await readFgb(rel)).length;
    if (count > featureCount) console.log(`  ${id}: ${featureCount} / ${count}`);
  }
}

if (check) {
  if (stale.length) {
    console.error(`spatial index stale for ${stale.join(', ')}: run node scripts/build/build-spatial-index.mjs`);
    process.exit(1);
  }
  console.log(`spatial index current for ${specs.map((s) => s.mapId).join(', ')}`);
  process.exit(0);
}

for (const [file, text] of perMap) writeFileSync(file, text);
writeFileSync(namesFile, pythonJson(names));
writeFileSync(manifestFile, pythonJson(manifest));
writeFileSync(FULL_INDEX, `${JSON.stringify(full)}\n`);
console.log(`wrote ${perMap.size} map file(s), _names.json, _manifest.json and spatial-index.json`);
