// @ts-check
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LABEL_STYLE_FIELDS,
  formatCompactCollectionJson,
  formatMapsTestJson,
  pruneLayerMetadataDefaults
} from '@civgraph/maps-pipeline/compact-metadata.mjs';
import { getLabelStyle } from '@civgraph/map/renderer/labels.js';

test('pruneLayerMetadataDefaults strips default labelStyle keys without changing getLabelStyle output', () => {
  const full = {
    id: 'sample-vector',
    sourceMapId: 'sample',
    style: { color: '#1B5E20', fillColor: '#1B5E20', fillOpacity: 0.18, weight: 2 },
    labelStyle: {
      color: '#1B5E20',
      ...DEFAULT_LABEL_STYLE_FIELDS,
      selectedColor: '#111827',
      haloWidth: 1.2
    }
  };
  const pruned = pruneLayerMetadataDefaults(full);
  assert.deepEqual(pruned.labelStyle, { selectedColor: '#111827', haloWidth: 1.2 });
  assert.deepEqual(getLabelStyle(pruned), getLabelStyle(full));
});

test('pruneLayerMetadataDefaults retains non-default labelStyle overrides', () => {
  const full = {
    id: 'custom-vector',
    style: { color: '#1B5E20' },
    labelStyle: {
      color: '#990000',
      hoverColor: '#ff7a1a',
      fontSize: 15,
      fontWeight: 'regular',
      haloWidth: 2
    }
  };
  const pruned = pruneLayerMetadataDefaults(full);
  assert.deepEqual(pruned.labelStyle, { color: '#990000', fontSize: 15, fontWeight: 'regular', haloWidth: 2 });
  assert.deepEqual(getLabelStyle(pruned), getLabelStyle(full));
});

test('pruneLayerMetadataDefaults removes redundant tilePackage fields and preserves authoritative ones', () => {
  const full = {
    id: 'sample-vector',
    tiles: '/render/tiles/generated/sample/{z}/{x}/{y}.pbf',
    tileUrl: 'https://data.civgraph.net/data/maps/test/pmtiles/generated/sample-vector-test.pmtiles',
    tilesFallback: '/render/tiles/generated/sample/{z}/{x}/{y}.pbf',
    tilePackage: {
      preferred: true,
      localPath: 'render/pmtiles/generated/sample-vector-test.pmtiles',
      url: '/render/pmtiles/generated/sample-vector-test.pmtiles',
      localUrl: '/render/pmtiles/generated/sample-vector-test.pmtiles',
      bytes: 12345,
      maxGithubBytes: 99614720,
      fallback: '/render/tiles/generated/sample/{z}/{x}/{y}.pbf',
      serving: 'cdn',
      cdnUrl: 'https://data.civgraph.net/data/maps/test/pmtiles/generated/sample-vector-test.pmtiles',
      r2Key: 'data/maps/test/pmtiles/generated/sample-vector-test.pmtiles',
      byteRangeVerifiedAt: '2026-08-04T22:09:20.884Z',
      sourceSha256: 'abc123'
    }
  };
  const pruned = pruneLayerMetadataDefaults(full);
  assert.deepEqual(pruned.tilePackage, {
    localPath: 'render/pmtiles/generated/sample-vector-test.pmtiles',
    bytes: 12345,
    serving: 'cdn',
    r2Key: 'data/maps/test/pmtiles/generated/sample-vector-test.pmtiles',
    byteRangeVerifiedAt: '2026-08-04T22:09:20.884Z',
    sourceSha256: 'abc123'
  });
});

test('pruneLayerMetadataDefaults retains identity/code categoricalValues and drops alias copies and unrelated columns', () => {
  const layer = {
    id: 'la-1950-vector',
    labelProperty: 'ENGLISH',
    labelPropertyFallbacks: ['GAEILGE'],
    idProperty: 'id',
    promoteId: 'ENGLISH',
    categoricalProperties: ['ENGLISH', 'GAEILGE', 'COUNTYNAME', 'NOTES', 'URL'],
    categoricalValues: {
      ENGLISH: ['DUBLIN CORPORATION'],
      GAEILGE: ['Baile Átha Cliath'],
      COUNTYNAME: ['Dublin County'],
      NOTES: ['Long freeform note'],
      URL: ['https://example.test/a']
    }
  };
  const pruned = pruneLayerMetadataDefaults(layer);
  assert.deepEqual(pruned.categoricalProperties, ['ENGLISH', 'GAEILGE', 'COUNTYNAME', 'NOTES', 'URL']);
  assert.deepEqual(pruned.categoricalValues, {
    ENGLISH: ['DUBLIN CORPORATION'],
    GAEILGE: ['Baile Átha Cliath'],
    COUNTYNAME: ['Dublin County']
  });

  const alias = pruneLayerMetadataDefaults({ ...layer, id: 'la-1951-alias', aliasOf: 'la-1950', cloneOf: 'la-1950' });
  assert.equal(alias.categoricalValues, undefined);
});

test('formatCompactCollectionJson and formatMapsTestJson emit one compact JSON line per entry and round-trip', () => {
  const doc = {
    schemaVersion: 2,
    layers: [
      { id: 'a', group: null, description: '', references: [], labelPropertyFallbacks: [], dateAdded: null, dateEffective: null, labelMaxZoom: null, numericProperties: [] },
      { id: 'b', description: 'kept', references: [{ label: 'Ref', url: 'https://example.test' }] }
    ]
  };
  const text = formatMapsTestJson(doc);
  const lines = text.trim().split('\n');
  assert.equal(lines.length, 7);
  const parsed = JSON.parse(text);
  assert.deepEqual(parsed.layers, [
    { id: 'a', group: null, description: '', references: [], labelPropertyFallbacks: [] },
    { id: 'b', description: 'kept', references: [{ label: 'Ref', url: 'https://example.test' }] }
  ]);

  const manifestText = formatCompactCollectionJson({ schemaVersion: 1, assets: [{ layerId: 'a' }, { layerId: 'b' }], commands: [] }, ['assets', 'commands']);
  assert.deepEqual(JSON.parse(manifestText), { schemaVersion: 1, assets: [{ layerId: 'a' }, { layerId: 'b' }], commands: [] });

  const mapDoc = { schemaVersion: 2, maps: { a: { ids: ['1', '2'] }, b: { ids: ['3'] } }, empty: {} };
  const mapText = formatCompactCollectionJson(mapDoc, ['maps', 'empty']);
  assert.equal(mapText.trim().split('\n').length, 8);
  assert.deepEqual(JSON.parse(mapText), mapDoc);
});
