const { test, expect } = require('./helpers/no-tile-network.cjs');

/**
 * A map made of several layers (one per province, such as eds-roi-1946) lights the area under the
 * pointer whichever layer draws it.
 *
 * Found on 16 Dec 2026 (w57-layers): each layer reads the pointer on its own, and a layer with
 * nothing under it cleared the highlight another layer had just set. On eds-roi-1955 only the
 * last layer (Ulster) lit; Connacht, Leinster and Munster lit only with the pointer on a label.
 * The pointer is put away from every label here, on the map itself.
 */
test.use({ serviceWorkers: 'block' });
const { BASE } = require('./helpers/base-url.cjs');

// One spot inland in each province, [lng, lat]; every province's layer of eds-roi-1946 is live.
const SPOTS = {
  connacht: [-8.8, 53.3],
  leinster: [-7.0, 52.6],
  munster: [-9.3, 52.1],
  ulster: [-7.4, 54.0],
};

test('each province of a group map lights the area under the pointer, away from its label', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto(`${BASE}/maps/#layers=eds-roi-1946&lng=-8&lat=53.4&zoom=7`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const renderer = window.__civgraphTest2?.mapController?.renderer;
    return renderer && ['connacht', 'leinster', 'munster', 'ulster']
      .every((p) => renderer.map.getLayer(`eds-roi-1946-${p}-alias-fill`));
  }, null, { timeout: 90000 });

  for (const [province, center] of Object.entries(SPOTS)) {
    const layerId = `eds-roi-1946-${province}-alias`;
    // The map's next idle after the jump, with this layer's areas drawn: areTilesLoaded alone can
    // be true before the new view's tiles are asked for (w59-hover, 18 Dec 2026: 1 run in 10 found
    // no spot that way).
    await page.evaluate((c) => new Promise((resolve) => {
      const map = window.__civgraphTest2.mapController.renderer.map;
      map.once('idle', resolve);
      map.jumpTo({ center: c, zoom: 12 });
      map.triggerRepaint();
    }), center);
    await page.waitForFunction((id) => {
      const map = window.__civgraphTest2.mapController.renderer.map;
      return map.areTilesLoaded() && !map.isMoving() && map.queryRenderedFeatures({ layers: [`${id}-fill`] }).length > 0;
    }, layerId, { timeout: 60000 });
    await page.waitForTimeout(800);
    // A point on the map canvas itself (no label over it) inside exactly one area of this layer.
    const spot = await page.evaluate((id) => {
      const map = window.__civgraphTest2.mapController.renderer.map;
      const box = map.getContainer().getBoundingClientRect();
      for (let k = 0; k < 400; k += 1) {
        const x = box.width * (0.3 + 0.4 * ((k * 0.618) % 1));
        const y = box.height * (0.3 + 0.4 * ((k * 0.382) % 1));
        if (!document.elementFromPoint(box.left + x, box.top + y)?.classList.contains('maplibregl-canvas')) continue;
        const hits = map.queryRenderedFeatures([x, y], { layers: [`${id}-fill`] });
        if (hits.length === 1 && hits[0].id !== undefined) return { x: box.left + x, y: box.top + y, id: String(hits[0].id) };
      }
      return null;
    }, layerId);
    expect(spot, `a spot off the labels in ${province}`).not.toBeNull();
    await page.mouse.move(spot.x + 6, spot.y + 6);
    await page.mouse.move(spot.x, spot.y);
    await expect.poll(() => page.evaluate(() => {
      const hovered = window.__civgraphTest2.mapController.renderer.hovered;
      return hovered ? `${hovered.layerId} ${hovered.id}` : null;
    }), { message: `${province}: the area under the pointer is lit`, timeout: 5000 }).toBe(`${layerId} ${spot.id}`);
  }
});
