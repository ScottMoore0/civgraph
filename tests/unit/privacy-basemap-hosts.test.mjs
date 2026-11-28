// The privacy page's "Other services your browser contacts" table (site/pages/privacy.html
// #third-parties) names exactly the hosts the map's base map and overlay code can contact
// (packages/map/src/renderer/basemap.mjs basemapHosts, overlays.mjs RASTER_OVERLAYS), and no
// provider since removed (CARTO, Esri, Stamen and the MERIT overlays went on 11 Nov 2026, but the
// page went on naming them until 28 Nov 2026).
//
//   node --test tests/unit/privacy-basemap-hosts.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { basemapHosts } from '../../packages/map/src/renderer/basemap.mjs';
import { RASTER_OVERLAYS } from '../../packages/map/src/renderer/overlays.mjs';

const page = readFileSync(new URL('../../site/pages/privacy.html', import.meta.url), 'utf8');
const section = page.match(/<section id="third-parties">([\s\S]*?)<\/section>/)?.[1] || '';
const table = section.match(/<table[\s\S]*?<\/table>/)?.[0] || '';

// The table's other rows: services the map catalogue's place search contacts, not base maps.
const OTHER_SERVICES = ['photon.komoot.io', 'nominatim.openstreetmap.org', 'api.postcodes.io'];

/** Every hostname written as <code>host</code> in the table. */
const listedHosts = [...table.matchAll(/<code>([a-z0-9.-]+\.[a-z]{2,})<\/code>/gi)].map((m) => m[1].toLowerCase());

const codeHosts = [...new Set([
  ...basemapHosts(),
  ...Object.values(RASTER_OVERLAYS).flatMap((overlay) => overlay.tiles.map((url) => new URL(url).hostname))
])];

test('the privacy page has its third-party table', () => {
  assert.ok(table, 'site/pages/privacy.html #third-parties has a table');
  assert.ok(listedHosts.length > 0);
});

test('every host the base map code can contact is on the privacy page', () => {
  assert.ok(codeHosts.length >= 4, `basemapHosts() gives ${codeHosts.length} hosts`);
  const missing = codeHosts.filter((host) => !listedHosts.includes(host));
  assert.deepEqual(missing, [], `name these hosts in site/pages/privacy.html #third-parties: ${missing.join(', ')}`);
});

test('the privacy page names no base map host the code cannot contact', () => {
  const extra = listedHosts.filter((host) => !codeHosts.includes(host) && !OTHER_SERVICES.includes(host));
  assert.deepEqual(extra, [], `listed on the privacy page but contacted by no code: ${extra.join(', ')}`);
});

test('the removed providers are gone from the privacy page', () => {
  for (const name of ['CARTO', 'Esri', 'Stamen', 'MERIT', 'arcgis', 'cartocdn']) {
    assert.ok(!section.includes(name), `#third-parties still names ${name}`);
  }
});

test('MapLibre gets no subdomain template it cannot expand', () => {
  for (const host of codeHosts) assert.doesNotMatch(host, /[{}]/, host);
});
