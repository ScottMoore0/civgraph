#!/usr/bin/env node
/**
 * The join keys the published boundary tiles carry, for the areas the statistics beyond the census
 * are drawn on. Writes scripts/ingest/statistics/area-keys.json, {map id: {joinKey, areas: {key: name}}},
 * which build_beyond.py and tests/unit/statistics-beyond.test.mjs check every CSV against.
 *
 *   node scripts/ingest/statistics/read-area-keys.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import Pbf from 'pbf';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { REPO_ROOT } from '@civgraph/config/node';

/** map id: [the tile property joined on, the one that names the area, the zoom every area is drawn at] */
/** @type {Record<string, [string, string, number]>} */
const LAYERS = {
  'lgd-2012': ['LGDCode', 'LGDNAME', 8],
  'deas-2012': ['FinalR_DEA', 'FinalR_DEA', 8],
  'wards-2012': ['WardCode', 'WARDNAME', 9],
  'sdz-2021': ['SDZ2021_cd', 'SDZ2021_nm', 8],
  'dz-2021': ['DZ2021_cd', 'DZ2021_nm', 10],
  'roi-lea-2019': ['GUID', 'ENGLISH', 9],
  'local-authorities-2024': ['ENG_NAME_VALUE', 'ENG_NAME_VALUE', 8],
  'counties-ireland': ['GUID', 'ENGLISH', 8],
  'roi-garda-divisions': ['DIVISION', 'DIVISION', 8],
  'nuts-3-2016-2021': ['NUTS_ID', 'NAME', 8]
};

/** @type {{ layers: Array<{ sourceMapId?: string, tileUrl?: string }> }} */
const metadata = JSON.parse(readFileSync(path.join(REPO_ROOT, 'render/metadata/maps-test.json'), 'utf8'));

/** @param {number} lon @param {number} zoom */
const column = (lon, zoom) => Math.floor(((lon + 180) / 360) * 2 ** zoom);
/** @param {number} lat @param {number} zoom */
const row = (lat, zoom) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** zoom);
};

/** @type {Record<string, { joinKey: string, areas: Record<string, string> }>} */
const out = {};
for (const [id, [joinKey, nameKey, zoom]] of Object.entries(LAYERS)) {
  const url = metadata.layers.find((layer) => layer.sourceMapId === id && layer.tileUrl)?.tileUrl;
  if (!url) throw new Error(`${id}: no tiles`);
  const tiles = new PMTiles(url);
  const box = await tiles.getHeader();
  /** @type {Map<string, string>} */
  const areas = new Map();
  for (let x = column(box.minLon, zoom); x <= column(box.maxLon, zoom); x += 1) {
    for (let y = row(box.maxLat, zoom); y <= row(box.minLat, zoom); y += 1) {
      const tile = await tiles.getZxy(zoom, x, y);
      if (!tile) continue;
      for (const layer of Object.values(new VectorTile(new Pbf(new Uint8Array(tile.data))).layers)) {
        for (let i = 0; i < layer.length; i += 1) {
          const { properties } = layer.feature(i);
          // The six counties of Northern Ireland have no GUID on the counties map: no CSO figure covers them.
          if (properties[joinKey] !== undefined) areas.set(String(properties[joinKey]), String(properties[nameKey]));
        }
      }
    }
  }
  out[id] = { joinKey, areas: Object.fromEntries([...areas].sort(([a], [b]) => (a < b ? -1 : 1))) };
  console.log(`${id}: ${areas.size}`);
}
writeFileSync(path.join(REPO_ROOT, 'scripts/ingest/statistics/area-keys.json'), `${JSON.stringify(out, null, 0).replace(/\},"/g, '},\n"')}\n`);
