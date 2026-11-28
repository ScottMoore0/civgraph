/**
 * Same-named wards can be searched and framed (28 Nov 2026): the spatial index listed 568 of the
 * 582 wards of 1993, one per name, so the second CENTRAL, GLEBE or VICTORIA could not be found,
 * and a link to one could not frame it. scripts/build/build-spatial-index.mjs now writes one entry
 * per ward, with its WARD93_ID and a council qualifier on a shared name.
 *
 *   npx playwright test --config config/playwright.config.cjs tests/browser/spatial-index-wards.spec.cjs
 */
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('./helpers/no-tile-network.cjs');

const BOOT_TIMEOUT = 45000;
const WARDS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'database', 'spatial-index', 'wards-1993.json'), 'utf8'));

async function boot(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__civgraphTest2BootStarted === true, null, { timeout: BOOT_TIMEOUT });
  await page.waitForFunction(() => typeof window.__civgraphTest2?.whenIdle === 'function', null, { timeout: BOOT_TIMEOUT });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
}

const centre = (page) => page.evaluate(() => {
  const map = window.__civgraphTest2.mapController.map;
  const c = map.getCenter();
  return { lng: c.lng, lat: c.lat, zoom: map.getZoom() };
});

test.describe('same-named wards of 1993', () => {
  test.setTimeout(120000);

  test('the search finds all three CENTRAL wards, each named with its council', async ({ page }) => {
    await boot(page, '/maps/');
    // The search answers once the catalogue and the names index have loaded.
    const search = () => page.evaluate(async () => (await window.uiController.searchFeatures('central'))
      .filter((r) => r.mapId === 'wards-1993' && /^CENTRAL/.test(r.name)).map((r) => ({ name: r.name, id: r.id, bbox: r.bbox })));
    await expect.poll(async () => (await search()).length, { timeout: 30000 }).toBeGreaterThan(0);
    const found = await search();
    expect(found.map((r) => r.name).sort()).toEqual(['CENTRAL (ARDS)', 'CENTRAL (COLERAINE)', 'CENTRAL (LARNE)']);
    for (const r of found) {
      const entry = WARDS.find((w) => w.name === r.name);
      expect(r.id, r.name).toBe(entry.id);
      expect(r.bbox, `${r.name} has its own box`).toEqual(entry.bbox);
    }
  });

  for (const name of ['CENTRAL (LARNE)', 'GLEBE (BALLYMONEY)']) {
    test(`a link to ${name} by its id frames that ward`, async ({ page }) => {
      const ward = WARDS.find((w) => w.name === name);
      await boot(page, `/maps/#layers=wards-1993&featureMap=wards-1993&featureId=${ward.id}`);
      await expect.poll(async () => (await centre(page)).zoom, { timeout: 20000 }).toBeGreaterThan(10);
      const c = await centre(page);
      const [w, s, e, n] = ward.bbox;
      expect(c.lng).toBeGreaterThan(w);
      expect(c.lng).toBeLessThan(e);
      expect(c.lat).toBeGreaterThan(s);
      expect(c.lat).toBeLessThan(n);
    });
  }
});
