const { test, expect } = require('./helpers/no-tile-network.cjs');

/**
 * The 1931 and 1936 ED composites must be reachable and must render their OWN geometry.
 *
 * Reported broken on 2026-08-04: 1936 loaded the 1941 map and 1931 was absent entirely,
 * because maps-test-index.json was stale and eds-roi-1931 was in no catalogue card. The
 * distinguishing assertion is the sourceLayer -- if 1936 renders eds_leinster_1941 then
 * it is serving the wrong year again.
 */
test.use({ serviceWorkers: 'block' });
const { BASE } = require('./helpers/base-url.cjs');

for (const [year, expectLayer] of [['1931', 'eds_leinster_1931'], ['1936', 'eds_leinster_1936']]) {
  test(`eds-roi-${year} is present and renders its own Leinster geometry`, async ({ page }) => {
    test.setTimeout(180000);
    await page.goto(`${BASE}/maps/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 60000 });
    await page.waitForTimeout(2500);

    const r = await page.evaluate(async (y) => {
      const t = window.__civgraphTest2;
      const aliasId = `eds-roi-${y}-leinster-alias`;
      const alias = t.metadataService.getLayer(aliasId);
      if (!alias) return { error: `${aliasId} not in the live index` };
      await t.app.loadMap(alias.sourceMapId);
      await new Promise((res) => t.mapController.map.once('idle', res));
      const sources = t.mapController.map.getStyle().sources;
      const key = Object.keys(sources).find((k) => k.includes(alias.sourceMapId) || k.includes(aliasId));
      const feats = key ? t.mapController.map.querySourceFeatures(key, { sourceLayer: alias.sourceLayer }) : [];
      return {
        aliasSourceLayer: alias.sourceLayer,
        aliasTarget: alias.aliasTargetLayerId,
        renderedFeatures: feats.length,
        sample: feats[0]?.properties?.ENGLISH || null,
      };
    }, year);

    expect(r.error, r.error).toBeUndefined();
    // the crux: it must be this year's Leinster layer, not 1941's
    expect(r.aliasSourceLayer).toBe(expectLayer);
    expect(r.aliasTarget).toBe(`eds-leinster-${year}-vector`);
    expect(r.renderedFeatures, 'rendered no features').toBeGreaterThan(0);
  });
}

/**
 * Reachability. Layer ids are not rendered as text, so the earlier version of this test
 * -- searching document.body.innerHTML for the id -- was meaningless: it reported both
 * years absent even when 1936 worked. What determines it is whether the catalogue offers each
 * year and adds that year's map, and whether the alias layers resolve.
 *
 * Until 16 Dec 2026 this read the app's own chunk for the ids. That chunk has not held them since
 * 8 Dec (ac449af1d4: the statistic strip became a chunk of its own, so the code both import, with the
 * old card's list of ids, moved to a third), and the reader's catalogue has come from
 * data/catalogue/catalogue.json since 12 Oct. So the spec now does what a reader does.
 */
test('both years are reachable: listed in the card and resolvable as layers', async ({ page }) => {
  test.setTimeout(150000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE}/maps/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.uiController?._catalogueNext?.drawn, null, { timeout: 60000 });
  await page.fill('#searchInput', 'Electoral Divisions');
  const row = page.locator('[data-cn-series="electoral-divisions-electoral-divisions"]');
  await row.locator('[data-cn-expand]').click();
  await row.locator('[data-cn-more]').click();
  for (const [id, name] of [['eds-roi-1931', 'Electoral Divisions, 01 Apr 1931'], ['eds-roi-1936', 'Electoral Divisions, 02 Nov 1936']]) {
    const chip = row.locator(`[data-cn-toggle="${id}"]`);
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAccessibleName(name);
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true', { timeout: 60000 });
    await expect.poll(() => page.evaluate((map) => window.__civgraphTest2.app.getLoadedLayerIds().includes(map), id), { timeout: 60000 }).toBe(true);
  }

  // metadataService attaches slightly after app; wait for the thing actually used.
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService, null, { timeout: 60000 });
  const resolvable = await page.evaluate(() => ({
    a1931: !!window.__civgraphTest2.metadataService.getLayer('eds-roi-1931-leinster-alias'),
    a1936: !!window.__civgraphTest2.metadataService.getLayer('eds-roi-1936-leinster-alias'),
    l1931: !!window.__civgraphTest2.metadataService.getLayer('eds-leinster-1931-vector'),
    l1936: !!window.__civgraphTest2.metadataService.getLayer('eds-leinster-1936-vector'),
  }));
  for (const [k, v] of Object.entries(resolvable)) expect(v, `${k} did not resolve`).toBe(true);
});
