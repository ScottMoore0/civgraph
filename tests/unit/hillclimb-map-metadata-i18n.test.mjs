/**
 * Regression guards for Ranks #8 (map-startup-metadata-index) and #13 (edge-i18n-payload-bytes):
 *   - compactLayer omits non-startup render/pipeline fields and null/empty values while preserving
 *     startup/catalogue/#fit= fields; TestMetadataService.loadLayerDetails hydrates deferred fields.
 *   - i18n scoped slices split route-specific strings out of en.json while preserving the full
 *     key set across core + slices and keeping languages.json's slice manifest in sync.
 */
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { COMPACT_LAYER_FIELDS, compactLayer, indexEntry } from '@civgraph/core/layer-index.js';
import { TestMetadataService } from '@civgraph/map/renderer/metadata-service.js';
import { SLICES, loadLanguageStrings, sliceForSurface } from '../../scripts/i18n/bundles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const DEFERRED_FIELDS = [
  'keywords', 'labelStyle', 'generatedFrom', 'notes',
  'popupProperties', 'categoricalProperties', 'numericProperties',
  'sourceFile', 'sourceDatasetLayer', 'metadataUrl',
  'tilesFallback', 'labelPointsUrl', 'labelPropertyFallbacks',
  'labelMinZoom', 'labelMaxZoom', 'tilePackage'
];

test('compactLayer defers non-startup fields, drops PMTiles redundant tiles and omits null/empty values', () => {
  for (const field of DEFERRED_FIELDS) {
    assert.equal(COMPACT_LAYER_FIELDS.includes(field), false, `${field} should be deferred to detail shard`);
  }
  const vectorLayer = {
    id: 'sample-vector',
    sourceMapId: 'sample',
    name: 'Sample Map',
    category: 'Boundaries',
    group: null,
    date: '1921',
    dateAdded: null,
    description: 'Long description',
    notes: 'Pipeline note',
    sourceType: 'pmtiles',
    geometryType: 'polygon',
    renderer: 'maplibre',
    tileUrl: 'https://data.civgraph.net/data/maps/test/pmtiles/generated/sample.pmtiles',
    tiles: '/render/tiles/generated/sample/{z}/{x}/{y}.pbf',
    tilesFallback: '/render/tiles/generated/sample/{z}/{x}/{y}.pbf',
    tilePackage: { serving: 'cdn', localPath: 'render/pmtiles/generated/sample.pmtiles' },
    labelProperty: 'NAME',
    labelPropertyFallbacks: ['ALT_NAME'],
    labelMinZoom: 4,
    labelMaxZoom: null,
    labelStyle: { color: '#000', fontSize: 12 },
    labelPointsUrl: 'https://data.civgraph.net/data/maps/labels/sample.labels.geojson',
    popupProperties: ['NAME', 'AREA'],
    categoricalProperties: ['NAME'],
    numericProperties: ['AREA'],
    generatedFrom: { pipeline: 'test', bytes: 123 },
    keywords: ['sample', 'maplibre'],
    sourceFile: 'render/source-cache/vector-intake/sample.fgb',
    sourceDatasetLayer: 'sample',
    metadataUrl: '/render/tiles/generated/sample/metadata.json',
    bounds: [[51, -10], [55, -5]],
    variants: []
  };
  const compact = compactLayer(vectorLayer);
  for (const field of [...DEFERRED_FIELDS, 'description', 'tiles', 'group', 'dateAdded', 'variants']) {
    assert.equal(field in compact, false, `vector compact layer omits ${field}`);
  }
  assert.equal(compact['id'], 'sample-vector');
  assert.equal(compact['tileUrl'], vectorLayer.tileUrl);
  assert.equal(compact['labelProperty'], 'NAME');
  assert.deepEqual(compact['bounds'], vectorLayer.bounds);

  // 3D layers retain description and non-PMTiles tiles templates.
  const terrainLayer = {
    id: 'terrain-3d',
    sourceType: 'raster-dem',
    description: '3D terrain description',
    tiles: 'https://data.civgraph.net/terrain/{z}/{x}/{y}.png',
    hillshadeTiles: 'https://data.civgraph.net/hs/{z}/{x}/{y}.png'
  };
  const compact3d = compactLayer(terrainLayer);
  assert.equal(compact3d['description'], terrainLayer.description);
  assert.equal(compact3d['tiles'], terrainLayer.tiles);
});

test('TestMetadataService.loadLayerDetails hydrates deferred render/label/popup fields in place', async () => {
  const fullRecord = {
    id: 'sample-vector',
    sourceMapId: 'sample',
    name: 'Sample Map',
    category: 'Boundaries',
    sourceType: 'pmtiles',
    labelProperty: 'NAME',
    labelStyle: { color: '#123456', fontWeight: 'bold' },
    labelMinZoom: 6,
    labelPointsUrl: 'https://data.civgraph.net/data/maps/labels/sample.labels.geojson',
    popupProperties: ['NAME', 'COUNTY'],
    categoricalProperties: ['COUNTY'],
    tilesFallback: '/render/tiles/generated/sample/{z}/{x}/{y}.pbf',
    description: 'Hydrated description'
  };
  const indexDoc = {
    version: 1,
    schemaVersion: 2,
    layers: [indexEntry(fullRecord, null)]
  };
  const origFetch = globalThis.fetch;
  globalThis.fetch = /** @type {typeof fetch} */ (async (url) => {
    const href = String(url);
    if (href === '/_api/layers?view=index') {
      return new Response(JSON.stringify(indexDoc), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (href === '/_api/layers/sample-vector') {
      return new Response(JSON.stringify(fullRecord), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('not found', { status: 404 });
  });
  try {
    const service = new TestMetadataService('/_api/layers?view=index');
    service.loadPortPlan = async () => null;
    await service.load();
    const before = service.getLayer('sample-vector');
    assert.ok(before);
    assert.equal(before['labelStyle'], undefined);
    assert.equal(before['popupProperties'], undefined);
    assert.equal(before['detailLoaded'], undefined);

    const hydrated = await service.loadLayerDetails('sample-vector');
    assert.equal(hydrated, before, 'mutates the cached layer object in place');
    assert.equal(before['detailLoaded'], true);
    assert.deepEqual(before['labelStyle'], fullRecord.labelStyle);
    assert.deepEqual(before['popupProperties'], fullRecord.popupProperties);
    assert.equal(before['labelMinZoom'], 6);
    assert.equal(before['labelPointsUrl'], fullRecord.labelPointsUrl);
    assert.equal(before['tilesFallback'], fullRecord.tilesFallback);
    assert.equal(before['description'], fullRecord.description);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('built maps-test-index.json stays compact (< 1.91 MB) and preserves all layers', () => {
  const indexPath = path.join(ROOT, 'render/metadata/maps-test-index.json');
  const fullPath = path.join(ROOT, 'render/metadata/maps-test.json');
  const bytes = Buffer.byteLength(readFileSync(indexPath, 'utf8').replace(/\r\n/g, '\n'), 'utf8');
  assert.ok(bytes < 1_910_000, `maps-test-index.json is ${bytes} bytes (target < 1.91 MB)`);
  const indexDoc = JSON.parse(readFileSync(indexPath, 'utf8'));
  const fullDoc = JSON.parse(readFileSync(fullPath, 'utf8'));
  assert.equal(indexDoc.layers.length, fullDoc.layers.length);
});

test('i18n scoped bundles preserve every string while keeping core en.json + names.ga.json < 215 KB', () => {
  assert.equal(sliceForSurface('chrome'), 'core');
  assert.equal(sliceForSurface('general'), 'core');
  assert.equal(sliceForSurface('patterns'), 'core');
  assert.equal(sliceForSurface('phrases'), 'core');
  assert.equal(sliceForSurface('units'), 'core');
  assert.equal(sliceForSurface('app'), 'maps');
  assert.equal(sliceForSurface('catalogue'), 'maps');
  assert.equal(sliceForSurface('catalogue-names'), 'maps');
  assert.equal(sliceForSurface('elections'), 'elections');
  assert.equal(sliceForSurface('browse'), 'browse');
  assert.equal(sliceForSurface('search'), 'search');
  assert.equal(sliceForSurface('lawmakers'), 'lawmakers');
  assert.equal(sliceForSurface('words'), 'lawmakers');
  assert.equal(sliceForSurface('pages'), 'pages');

  const enBytes = statSync(path.join(ROOT, 'site/assets/i18n/en.json')).size;
  const namesGaBytes = statSync(path.join(ROOT, 'site/assets/i18n/names.ga.json')).size;
  assert.ok(enBytes + namesGaBytes < 215 * 1024, `en.json (${enBytes}) + names.ga.json (${namesGaBytes}) >= 215 KB`);

  const coverage = JSON.parse(readFileSync(path.join(ROOT, 'data/i18n/review/coverage.json'), 'utf8'));
  const enAll = loadLanguageStrings('en', ROOT).strings;
  const gaAll = loadLanguageStrings('ga', ROOT).strings;
  const scoAll = loadLanguageStrings('sco', ROOT).strings;
  assert.equal(Object.keys(enAll).length, coverage.interfaceStrings.total);
  assert.ok(Object.keys(gaAll).length >= coverage.interfaceStrings.ga);
  assert.ok(Object.keys(scoAll).length >= coverage.interfaceStrings.sco);
  const gaCore = JSON.parse(readFileSync(path.join(ROOT, 'site/assets/i18n/ga.json'), 'utf8')).strings;
  assert.equal(gaCore['catalogue.n_maps'], '{n} léarscáil', 'catalogue counted pattern stays in core');
  assert.equal(gaCore['catalogue.year_irish_general_election'], 'Olltoghchán na hÉireann {year}', 'catalogue election title pattern stays in core');

  const languages = JSON.parse(readFileSync(path.join(ROOT, 'site/assets/i18n/languages.json'), 'utf8'));
  assert.deepEqual(languages.slices.en, [...SLICES]);
  assert.ok(Array.isArray(languages.slices.ga) && languages.slices.ga.includes('maps'));
  assert.ok(languages.slices.sco.length < SLICES.length, 'empty sco slices are omitted');
});
