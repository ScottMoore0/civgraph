const { test, expect } = require('./helpers/no-tile-network.cjs');

// The census statistic overlays (data/database/data-entries.json) on the MapLibre map.
//
// They were listed as "To be added" and a link to one threw "not converted for the MapLibre
// route yet" (census explorer review, 2026-11-01). Each is now its geography's tiles shaded
// by a CSV joined on a real code (src/census-overlay.mjs). These check the three things a
// reader sees: the overlay opens by link, the strip under the map gives its classes, and clicking an area
// gives its figure.

async function openByLink(page, id) {
  await page.goto(`/maps/#layers=${id}`);
  await page.waitForFunction(
    (layerId) => window.__civgraphTest2?.mapController?.layerStates?.get(layerId)?.censusOverlay,
    id,
    { timeout: 90000 }
  );
}

test.describe('census statistic overlays', () => {
  test.setTimeout(180000);

  test('a statistic opens by link, with its classes in the strip and its source', async ({ page }) => {
    const id = 'data-2021-religion-catholic-ward';
    await openByLink(page, id);
    const state = await page.evaluate((layerId) => {
      const st = window.__civgraphTest2.mapController.layerStates.get(layerId);
      return { rows: st.censusOverlay.rows.length, matched: st.censusOverlay.joined.byTileValue.size, classes: st.censusOverlay.classes.length };
    }, id);
    expect(state.rows).toBe(462);
    expect(state.matched).toBe(462);
    expect(state.classes).toBe(10);

    const legend = page.locator(`[data-census-legend="${id}"]`);
    await expect(legend).toHaveCount(1);
    await expect(legend.locator('.test2-statistic-strip__bar li')).toHaveCount(10);
    await expect(legend).toContainText('<10%');
    await expect(legend).toContainText('90%+');
    await expect(legend).toContainText('NISRA');
    // The source table and the licence are on the Details page, which the strip's menu opens.
    await expect(legend).not.toContainText('MS-B19');
    await legend.locator('[data-statistic-more]').click();
    await page.getByRole('menuitem', { name: 'Details' }).click();
    const details = page.locator('#catalogueDetailView');
    await expect(details.locator('a[href^="http"]', { hasText: /MS-B/ }).first()).toBeVisible();
    await expect(details).toContainText('Open Government Licence v3.0');
    await expect(details).toContainText('Ward 2014');
    await expect(details).toContainText('Blue towards 0 %');
    await expect(details.locator('a[download]')).toHaveAttribute('href', /^https:.*[.]csv$/);
    await expect(details.locator('#catalogueAttrTable')).toHaveCount(0);
    await details.locator('[data-statistic-boundary="wards-2012"]').click();
    await expect(page).toHaveURL(/detail=wards-2012/);
  });

  test('the strip is small, and its text and its key read in both themes', async ({ page }) => {
    for (const [theme, size] of [['light', { width: 1280, height: 800 }], ['dark', { width: 1280, height: 800 }], ['light', { width: 390, height: 844 }], ['dark', { width: 390, height: 844 }]]) {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: theme });
      await openByLink(page, 'data-2021-no-car-settlement');
      await expect(page.locator('#statisticStrip [data-statistic-choice]')).toHaveCount(3, { timeout: 30000 });
      await page.locator('[data-statistic-key]').click();
      const { box, worst } = await page.evaluate(() => {
        const strip = document.getElementById('statisticStrip');
        const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        /** A colour, or several drawn one over the other, as the browser mixes them. */
        const drawn = (...colours) => {
          for (const colour of colours) { pixel.fillStyle = colour; pixel.fillRect(0, 0, 1, 1); }
          return [...pixel.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const luminance = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const ratio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
        const key = document.querySelector('.test2-statistic-key');
        const rect = strip.getBoundingClientRect();
        return {
          box: [rect.width, rect.height],
          worst: Math.min(...[strip, key].flatMap((box) => [box, ...box.querySelectorAll('button, li, p, h2, span')].map((el) => ratio(drawn(getComputedStyle(el).color), drawn('black', getComputedStyle(box).backgroundColor)))),
            ...[...strip.querySelectorAll('.stat-choices__text')].map((el) => ratio(drawn(getComputedStyle(el).color), drawn('black', getComputedStyle(el).backgroundColor))))
        };
      });
      expect(worst, `${theme} ${size.width}`).toBeGreaterThanOrEqual(4.5);
      // One line where the map is wide, two on a phone (owner, 8 Dec 2026).
      expect(box[1]).toBeLessThanOrEqual(size.width < 768 ? 76 : 42);
      await page.goto('about:blank');
    }
  });

  test('the statistics are fetched only when one is asked for', async ({ page }) => {
    const fetched = [];
    page.on('request', (request) => { if (/data-entries\.json|database\/statistics\//.test(request.url())) fetched.push(new URL(request.url()).pathname); });
    await page.goto('/maps/');
    await page.waitForFunction(() => window.uiController?._catalogueNext?.seriesOfMap?.size, null, { timeout: 90000 });
    await page.waitForLoadState('networkidle');
    expect(fetched).toEqual([]);
    await page.locator('[data-cn-tab="statistics"]').click();
    await page.locator('[data-cn-shelf="statistics-census-population"]').click();
    const row = page.locator('[data-cn-series="census-statistics-median-age"]');
    expect(fetched).toEqual([]);
    await row.locator('[data-cn-act="statistic-more"]').click();
    await page.getByRole('menuitem', { name: 'Details' }).click();
    await expect(page.locator('#catalogueDetailView')).toContainText('LGD 2014');
    // One small file of them (packages/core/src/statistic-files.mjs), never the whole list.
    expect(fetched).toHaveLength(1);
    expect(fetched[0]).toMatch(/^\/data\/database\/statistics\/\d{3}\.json$/);
  });

  test('clicking an area shows its value and the total it is a share of', async ({ page }) => {
    const id = 'data-2021-religion-catholic-lgd';
    await openByLink(page, id);
    const mc = 'window.__civgraphTest2.mapController';
    // Mid Ulster, well inland: the middle of the map is then a district, not Lough Neagh.
    await page.evaluate(() => window.__civgraphTest2.mapController.map.jumpTo({ center: [-6.85, 54.62], zoom: 9 }));
    await page.evaluate(`${mc}.waitUntilSettled({ timeoutMs: 30000 })`);
    const box = await page.locator('#map').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const details = page.locator('#featureInfoContent [data-census-statistic]');
    await expect(details).toHaveCount(1, { timeout: 15000 });
    await expect(details.locator('[data-census-value]')).toHaveText(/^\d+(\.\d+)?%$/);
    await expect(details.locator('[data-census-denominator]')).toContainText(/of [\d,]+ usual residents/);
    await expect(page.locator('#featureInfoContent')).toContainText('OGL v3.0');
  });

  test('every geography joins: one statistic each, all their rows matched to tiles', async ({ page }) => {
    // One statistic per boundary layer the 80 are drawn on, including the 1972 wards, whose
    // tiles carry no code the CSV has and are joined through a crosswalk to civ_fid.
    const ids = [
      'data-2021-population-lgd', 'data-2021-population-dea', 'data-2021-no-car-ward',
      'data-2021-level-4-plus-settlement', 'data-2021-population-sdz', 'data-2021-population-dz',
      'nimdm-2017-mdm-decile-sa', 'data-population-change-1971-1981-ward1972'
    ];
    await page.goto('/maps/');
    await page.waitForFunction(() => window.__civgraphTest2?.app && window.__civgraphTest2?.metadataService?.layers?.length, null, { timeout: 90000 });
    const results = await page.evaluate(async (list) => {
      const app = window.__civgraphTest2.app;
      const mc = app.mapController;
      const out = [];
      for (const id of list) {
        try {
          await app.loadMap(id);
          await mc.waitUntilSettled({ timeoutMs: 25000 }).catch(() => {});
          const st = mc.layerStates.get(id);
          const fillId = `${mc.mainToTest.get(id)}-fill`;
          const key = st.censusOverlay.joined.tileKey;
          const drawn = mc.map.queryRenderedFeatures({ layers: [fillId] })
            .filter((f) => st.censusOverlay.joined.byTileValue.has(String(f.properties[key]))).length;
          out.push({ id, unmatched: st.censusOverlay.joined.unmatched.length, matched: st.censusOverlay.joined.byTileValue.size, drawn });
          await app.unloadMap(id);
        } catch (error) {
          out.push({ id, error: String(error?.message || error) });
        }
      }
      return out;
    }, ids);
    for (const r of results) {
      expect(r.error, `${r.id}: ${r.error}`).toBeUndefined();
      expect(r.unmatched, r.id).toBe(0);
      expect(r.matched, r.id).toBeGreaterThan(0);
      expect(r.drawn, `${r.id} drew no shaded area`).toBeGreaterThan(0);
    }
  });

  test('a statistic on a grouped map is one map: four provinces, one legend, one switch', async ({ page }) => {
    // Made-up figures: each Electoral Division's OBJECTID, modulo 100.
    const id = 'roi-2022-made-up-ed';
    // With its small file missing, the map reads the whole list instead.
    await page.route('**/data/database/statistics/*.json', (route) => route.fulfill({ status: 404 }));
    await page.route('**/data/database/data-entries.json*', async (route) => {
      const doc = await (await route.fetch()).json();
      doc.dataEntries.push({
        ...doc.dataEntries.find((e) => e.id === 'data-2021-no-car-lgd'), id, slug: id, name: 'Made-up figures', geography: 'eds-2022',
        csv: 'data/census/derived/made-up.csv', joinKey: 'OBJECTID', csvKeyColumn: 'Code', valueColumn: 'X',
        parts: ['connacht', 'leinster', 'munster', 'ulster'].map((province) => ({ geography: `eds-${province}-2022` }))
      });
      await route.fulfill({ json: doc });
    });
    await page.route('**/made-up.csv', (route) => route.fulfill({
      contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' }, body: `Code,X\n${Array.from({ length: 4000 }, (_, i) => `${i},${i % 100}`).join('\n')}`
    }));
    await page.goto(`/maps/#layers=${id}`);
    await page.waitForFunction((layerId) => window.__civgraphTest2?.mapController?.getLayerState?.(layerId)?.censusOverlay, id, { timeout: 90000 });
    const drawn = () => page.evaluate(async () => {
      const mc = window.__civgraphTest2.mapController;
      await mc.waitUntilSettled({ timeoutMs: 25000 }).catch(() => {});
      return [...mc.layerStates.keys()].map((key) => mc.map.queryRenderedFeatures({ layers: [`${mc.mainToTest.get(key)}-fill`] }).length > 0);
    });
    expect(await drawn()).toEqual([true, true, true, true]);
    await expect(page.locator('[data-census-legend]')).toHaveCount(1);
    await expect(page.locator('.active-layer-item')).toHaveCount(1);
    const counts = await page.evaluate((layerId) => window.__civgraphTest2.mapController.getCensusOverlayLegend(layerId), id);
    expect(counts.areaCount).toBe(4000);

    // Athlone: a click answers with the statistic, whichever province's map is under it.
    await page.evaluate(() => window.__civgraphTest2.mapController.map.jumpTo({ center: [-8.3, 53.4], zoom: 10 }));
    await drawn();
    const box = await page.locator('#map').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('#featureInfoContent [data-census-value]')).toHaveText(/^\d+(\.\d+)?%$/, { timeout: 15000 });

    await page.evaluate((layerId) => window.__civgraphTest2.app.unloadMap(layerId), id);
    expect(await drawn()).toEqual([]);
    await expect(page.locator('[data-census-legend]')).toHaveCount(0);
  });

  test('the catalogue offers a statistic to add, not "To be added"', async ({ page }) => {
    await page.goto('/maps/');
    await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 90000 });
    const status = await page.evaluate(async () => {
      const doc = await fetch('/data/catalogue/catalogue.json').then((r) => r.json());
      const entries = await fetch('/data/database/data-entries.json').then((r) => r.json());
      return entries.dataEntries.map((e) => ({ id: e.id, hidden: e.hidden === true, status: doc.maps[e.id]?.status || 'missing' }));
    });
    expect(status.length).toBeGreaterThanOrEqual(87);
    // Entries marked hidden (data-entries.json `hidden: true`: the Pobal 2011 and 2016 indexes,
    // hidden in Phelim's catalogue review, 11 Nov 2026) are left out of the catalogue; every
    // other one is offered, ready to add.
    // So are the 28 maps of 16 Dec 2026 that have no place in the Statistics list yet
    // (ni_stats_topics.py AWAITING_PLACE).
    const AWAITING_PLACE = /^ni-(2011|2021|2011-2021)-(deprived|low-paying|married|never-married|crowded)-/;
    const hidden = status.filter((s) => s.hidden);
    expect(hidden.filter((s) => s.status !== 'missing')).toEqual([]);
    expect(hidden.filter((s) => !AWAITING_PLACE.test(s.id)).map((s) => s.id)).toEqual(['pobal-hp-2016-ed', 'pobal-hp-2011-ed']);
    expect(status.filter((s) => AWAITING_PLACE.test(s.id)).map((s) => s.hidden)).toEqual(Array(28).fill(true));
    expect(status.filter((s) => !s.hidden && s.status !== 'ready')).toEqual([]);
  });
});
