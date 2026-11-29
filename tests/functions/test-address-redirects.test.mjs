/**
 * "test" out of public addresses (launch decision D6, 29 Nov 2026): every old address in
 * docs/test-address-redirects-2026-11-29.csv answers with the new one.
 *
 *   layer-id   a share link's #layers=<old id> opens the layer under its new id (the map's
 *              resolveLegacyLayerId), and the records build keeps the old id as an alias
 *   layer-api  /_api/layers/<old id> answers 301 to /_api/layers/<new id>; the layer-details
 *              file address answers 301 to /_api/layers/<old id>, which then does the same
 *   place      /browse/places/<old slug> answers 301 to /browse/places/<new slug>
 *
 * The list is the whole rename: each layer's new id is live in the layer metadata, and each new
 * place slug is the one the records build writes for that feature (renameNumberedFeatureId).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createDatabase, TableWriter, transaction } from '@civgraph/loader/db.mjs';
import { layerAliasRows, MAP_SOURCES } from '@civgraph/loader/ingest-maps.mjs';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { renameLayerId, renameNumberedFeatureId } from '@civgraph/core/layer-renames.mjs';
import { resolveLegacyLayerId } from '../../packages/map/src/app/url-compat.mjs';
import { toD1 } from '@civgraph/storage/store.js';
import { openSqlite } from '@civgraph/storage/node';
import { browsePageHandler } from '../../functions/_browse-page.js';
import { resetDatasetVersionCache } from '@civgraph/api/respond.js';
import { resetDatasetMemo } from '@civgraph/api/handlers/_records.js';
import * as layersApi from '@civgraph/api/handlers/layers/[[path]].js';
import * as metadataRoute from '../../functions/render/metadata/[[path]].js';

const LIST = path.join(REPO_ROOT, 'docs', 'test-address-redirects-2026-11-29.csv');
const ROWS = readFileSync(LIST, 'utf8').trim().split('\n').slice(1).map((line) => {
  const [kind, from, to] = line.split(',');
  return { kind: String(kind), from: String(from), to: String(to) };
});
const of = (/** @type {string} */ kind) => ROWS.filter((r) => r.kind === kind);
const LIVE = /** @type {{ layers: { id: string, sourceMapId?: string }[] }} */ (
  JSON.parse(readFileSync(path.join(REPO_ROOT, ...MAP_SOURCES.layers.split('/')), 'utf8'))).layers;
const LIVE_IDS = new Set(LIVE.map((l) => l.id));

test('the list: 70 layer ids (and their API addresses) and 2,022 place pages, none with "test" left in the new address', () => {
  assert.equal(of('layer-id').length, 70);
  assert.equal(of('layer-api').length, 70);
  assert.equal(of('place').length, 2022);
  assert.equal(ROWS.length, 70 + 70 + 2022, 'no other kind of row');
  for (const r of ROWS) {
    assert.match(r.from, /-test(-\d+)?$/, r.from);
    assert.doesNotMatch(r.to, /-test(-|$)/, r.to);
  }
  assert.equal(new Set(ROWS.map((r) => r.from)).size, ROWS.length, 'each old address once');
  assert.equal(new Set(ROWS.map((r) => r.to)).size, ROWS.length, 'no two old addresses share a new one');
});

test('layer ids: the new id is live, the old one is not, and both the map and the records build resolve the old one', () => {
  const aliases = new Map(layerAliasRows([...LIVE_IDS]).map((r) => [r.alias, r.layer_id]));
  const isKnown = (/** @type {string} */ id) => LIVE_IDS.has(id);
  for (const { from, to } of of('layer-id')) {
    assert.equal(renameLayerId(from), to);
    assert.ok(LIVE_IDS.has(to), `${to} is a live layer`);
    assert.ok(!LIVE_IDS.has(from), `${from} is no longer a live id`);
    assert.equal(resolveLegacyLayerId(from, isKnown), to, `#layers=${from}`);
    assert.equal(aliases.get(from), to, `layer_aliases ${from}`);
  }
  assert.deepEqual([...LIVE_IDS].filter((id) => /-test$/.test(id)), [], 'no live layer id ends in -test');
});

test('/_api/layers/<old id> and the layer-details address answer 301 towards the new id', async () => {
  const sqlite = createDatabase(':memory:');
  transaction(sqlite, () => {
    const layers = new TableWriter(sqlite, 'layers');
    LIVE.forEach((l, ord) => layers.add({ layer_id: l.id, map_id: l.sourceMapId ?? null, kind: 'other', alias_of: null, ord, record: JSON.stringify(l), duplicates: null }));
    layers.finish();
    const aliases = new TableWriter(sqlite, 'layer_aliases');
    for (const row of layerAliasRows([...LIVE_IDS])) aliases.add(row);
    aliases.finish();
    sqlite.prepare("INSERT INTO dataset (key, value) VALUES ('version', 'test-1')").run();
  });
  const env = { ELECTIONS_DB: toD1(openSqlite(sqlite)) };
  /** @param {any} mod @param {string} url @param {string[]} parts */
  const get = async (mod, url, parts) => {
    resetDatasetMemo();
    return mod.onRequestGet({ request: new Request(new URL(url, 'https://civgraph.net')), env, params: { path: parts }, waitUntil: () => {}, next: async () => new Response('static') });
  };
  const ids = new Map(of('layer-id').map((r) => [r.from, r.to]));
  for (const { from, to } of of('layer-api')) {
    const oldId = from.slice('/_api/layers/'.length);
    const res = await get(layersApi, from, [oldId]);
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.get('Location'), to, from);
    assert.equal(`/_api/layers/${ids.get(oldId)}`, to);
    const fresh = await get(layersApi, to, [to.slice('/_api/layers/'.length)]);
    assert.equal(fresh.status, 200, to);
    const details = await get(metadataRoute, `/render/metadata/layer-details-test2/${oldId}.json`, ['layer-details-test2', `${oldId}.json`]);
    assert.equal(details.status, 301);
    assert.equal(new URL(String(details.headers.get('Location')), 'https://civgraph.net').pathname, from, 'the details address goes to the API, which resolves the old id');
  }
});

test('/browse/places/<old slug> answers 301 to the new slug, for every place in the list', async () => {
  const sqlite = createDatabase(':memory:');
  transaction(sqlite, () => {
    const rows = new TableWriter(sqlite, 'browse_entities');
    of('place').forEach(({ to }, ord) => {
      const slug = to.slice('/browse/places/'.length);
      rows.add({ type: 'places', slug, title: slug, ord, year_from: null, year_to: null, card: JSON.stringify({ slug, title: slug }), detail: JSON.stringify({ slug, title: slug, kind: 'Settlements' }) });
    });
    rows.finish();
  });
  const env = { ELECTIONS_DB: toD1(openSqlite(sqlite)), CIVGRAPH_SSR_RECORDS: 'all', ASSETS: { fetch: async () => new Response('<html><head><title>Browse</title></head><body></body></html>') } };
  const handler = browsePageHandler('places');
  for (const { from, to } of of('place')) {
    assert.equal(`/browse/places/${renameNumberedFeatureId(from.slice('/browse/places/'.length))}`, to, 'the records build writes this slug');
    resetDatasetVersionCache();
    const res = await handler({ request: new Request(`https://civgraph.net${from}`), env });
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.get('location'), `https://civgraph.net${to}`, from);
  }
});

test('the committed places sitemap lists the new addresses, not the old', { skip: !existsSync(path.join(REPO_ROOT, 'site', 'sitemaps', 'browse-places.xml')) }, () => {
  const xml = readFileSync(path.join(REPO_ROOT, 'site', 'sitemaps', 'browse-places.xml'), 'utf8');
  const locs = new Set([...xml.matchAll(/<loc>https:\/\/civgraph\.net([^<]+)<\/loc>/g)].map((m) => m[1]));
  for (const { from, to } of of('place')) {
    assert.ok(!locs.has(from), `${from} is still in the sitemap`);
    assert.ok(locs.has(to), `${to} is not in the sitemap`);
  }
});
