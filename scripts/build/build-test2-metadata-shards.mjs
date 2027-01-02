#!/usr/bin/env node
/**
 * Build lightweight /test2 metadata for startup and lazy detail/duplicate-id
 * sidecars from the existing /test MapLibre metadata.
 *
 * Since data phase 4 the per-layer sidecars are written to tmp/layer-metadata/, not committed:
 * production answers their URLs from D1 (/_api/layers/<id>, .../duplicates; the old
 * /render/metadata/layer-details-test2/ and duplicate-feature-ids/ URLs answer 301 there), and
 * only the local test server (scripts/dev/test-server.py) reads the files. maps-test-index.json
 * stays committed while the scripts that read it from disk do.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeStableGeneratedJson } from '../lib/stable-generated-json.mjs';
// The index entry and the duplicate-id sidecar are built by the same code the /_api/layers
// Function uses (data design phase 3), with the file URLs this committed copy has always had.
import { FILE_URLS, duplicateSidecar, indexDocument, indexEntry, layerFileName } from '@civgraph/core/layer-index.js';
import { clientPortPlan } from '@civgraph/map/renderer/metadata-service.js';

const ROOT = process.cwd();
const INPUT = path.join(ROOT, 'render', 'metadata', 'maps-test.json');
const INDEX_OUTPUT = path.join(ROOT, 'render', 'metadata', 'maps-test-index.json');
const SIDECAR_ROOT = path.join(ROOT, 'tmp', 'layer-metadata');
const DETAIL_DIR = path.join(SIDECAR_ROOT, 'layer-details-test2');
const DUPLICATE_DIR = path.join(SIDECAR_ROOT, 'duplicate-feature-ids');
const PORT_PLAN = path.join(ROOT, 'render', 'metadata', 'main-site-port-plan.json');
// The part of the port plan the map app reads, built into its bundle (clientPortPlan).
const CLIENT_PORT_PLAN = path.join(ROOT, 'packages', 'map', 'src', 'renderer', 'port-plan-client.generated.json');

/**
 * The generated file's text: the client port plan as JSON, the data the map app's bundle imports.
 * It is data, not code: its citation links (to the site, rule R6) and its layers' own style colours
 * (rule R9) are values of render/metadata/main-site-port-plan.json, which it is a slice of, so no
 * architecture check reads it and nothing here writes an exception marker (owner, 12 Nov 2026:
 * exceptions are written by a person with a reason, never emitted by a tool).
 * @param {unknown} plan
 */
export function clientPortPlanJson(plan) {
  return `${JSON.stringify(clientPortPlan(plan), null, 1)}\n`;
}

/** @typedef {import('@civgraph/core/layer-index.js').LayerRecord} LayerRecord */

function readJson(/** @type {string} */ file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * @param {string} file
 * @param {unknown} value
 */
function writeJsonIfChanged(file, value) {
  const nextText = `${JSON.stringify(value, null, 2)}\n`;
  try {
    if (readFileSync(file, 'utf8') === nextText) return false;
  } catch {
    // Missing or unreadable: fall through to writeStableGeneratedJson.
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeStableGeneratedJson(file, value);
  return true;
}

function localPathForUrl(/** @type {string | null | undefined} */ url) {
  if (!url || /^https?:\/\//i.test(url)) return null;
  const clean = /** @type {string} */ (String(url).split('?')[0]).replace(/^\/+/, '');
  return path.join(ROOT, clean);
}

function duplicateIdsForFeatureIndex(/** @type {LayerRecord} */ layer) {
  const file = localPathForUrl(layer.featureIndexUrl);
  if (!file || !existsSync(file)) return null;
  return duplicateSidecar(layer, readJson(file));
}

/**
 * @param {string} dir
 * @param {Set<string>} expectedNames
 */
function removeStaleJsonFiles(dir, expectedNames) {
  if (!existsSync(dir)) return 0;
  let removed = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    if (expectedNames.has(entry.name)) continue;
    unlinkSync(path.join(dir, entry.name));
    removed += 1;
  }
  return removed;
}

/**
 * Write the startup index with one compact JSON line per layer so it stays small to parse and
 * transfer while keeping git diffs one line per layer.
 * @param {string} file
 * @param {Record<string, unknown> & { layers: readonly unknown[] }} doc
 */
function writeCompactIndexIfChanged(file, doc) {
  const parts = [];
  for (const [key, value] of Object.entries(doc)) {
    if (key === 'layers') {
      const rows = doc.layers.map((entry) => JSON.stringify(entry)).join(',\n');
      parts.push(`"layers":[\n${rows}\n]`);
    } else {
      parts.push(`${JSON.stringify(key)}:${JSON.stringify(value)}`);
    }
  }
  const nextText = `{\n${parts.join(',\n')}\n}\n`;
  const before = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (before === nextText) return false;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, nextText, 'utf8');
  return true;
}

function build() {
  const raw = readJson(INPUT);
  mkdirSync(DETAIL_DIR, { recursive: true });
  mkdirSync(DUPLICATE_DIR, { recursive: true });

  let detailsWritten = 0;
  let duplicateSidecarsWritten = 0;
  /** @type {Set<string>} */
  const expectedDetailFiles = new Set();
  /** @type {Set<string>} */
  const expectedDuplicateFiles = new Set();
  const layers = (raw.layers || []).map((/** @type {LayerRecord} */ layer) => {
    const fileName = layerFileName(layer.id);
    expectedDetailFiles.add(fileName);
    if (writeJsonIfChanged(path.join(DETAIL_DIR, fileName), layer)) {
      detailsWritten += 1;
    }
    const sidecar = duplicateIdsForFeatureIndex(layer);
    if (sidecar) {
      expectedDuplicateFiles.add(fileName);
      if (writeJsonIfChanged(path.join(DUPLICATE_DIR, fileName), sidecar)) {
        duplicateSidecarsWritten += 1;
      }
    }
    return indexEntry(layer, sidecar, FILE_URLS);
  });

  const index = indexDocument(raw, layers);
  writeCompactIndexIfChanged(INDEX_OUTPUT, index);
  const portPlanJson = clientPortPlanJson(readJson(PORT_PLAN));
  if (!existsSync(CLIENT_PORT_PLAN) || readFileSync(CLIENT_PORT_PLAN, 'utf8') !== portPlanJson) {
    writeFileSync(CLIENT_PORT_PLAN, portPlanJson);
    console.log(`Client port plan: ${path.relative(ROOT, CLIENT_PORT_PLAN)} rewritten`);
  }
  const staleDetailsRemoved = removeStaleJsonFiles(DETAIL_DIR, expectedDetailFiles);
  const staleDuplicateSidecarsRemoved = removeStaleJsonFiles(DUPLICATE_DIR, expectedDuplicateFiles);

  console.log(`Test2 metadata index: ${layers.length} compact layers`);
  console.log(`Test2 layer details: ${detailsWritten} changed, ${staleDetailsRemoved} stale removed`);
  console.log(`Test2 duplicate-id sidecars: ${duplicateSidecarsWritten} changed, ${staleDuplicateSidecarsRemoved} stale removed`);
}

// Run as a script (not when a test imports clientPortPlanJson).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) build();
