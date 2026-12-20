const { test, expect } = require('./helpers/no-tile-network.cjs');

/**
 * Pointing at an area near its boundary lights that area, not its neighbour, and the area pointed at
 * before does not stay lit.
 *
 * Found on 17 Dec 2026 (w58-maps, report section c) and fixed on 18 Dec 2026 (w59-hover). A polygon
 * layer is drawn as a fill with an outline layer above it, and the hover query asks both. MapLibre
 * lists the outline's hits first, and on a boundary line both areas' outlines are hit, so with the
 * pointer just inside one area the neighbour often lit; coming from the neighbour, it simply stayed
 * lit. On a map made of several layers (one per province) a layer whose outline alone was under the
 * pointer lit its area over the area another layer had under the pointer.
 *
 * Each spot is a whole pixel on the map canvas (no label or panel over it) inside exactly one area,
 * where the old query's first hit was another area's outline. The pointer comes to it from inside
 * that other area. Desktop and phone sizes; a single-layer map and a group map.
 */
test.use({ serviceWorkers: 'block' });
const { BASE } = require('./helpers/base-url.cjs');

const CASES = [
  { name: 'a single-layer map (wards-1993)', layers: 'wards-1993', center: [-5.93, 54.6], zoom: 12, across: false },
  { name: 'a group map (eds-roi-1946), two areas of one province', layers: 'eds-roi-1946', center: [-7.0, 52.6], zoom: 11, across: false },
  { name: 'a group map (eds-roi-1946), two areas of two provinces', layers: 'eds-roi-1946', center: [-6.95, 53.82], zoom: 11, across: true },
];
const SIZES = { desktop: { width: 1280, height: 720 }, phone: { width: 390, height: 844 } };

/** What is lit: "<layer id> <feature id>", or null. */
const lit = (page) => page.evaluate(() => {
  const hovered = window.__civgraphTest2.mapController.renderer.hovered;
  return hovered ? `${hovered.layerId} ${hovered.id}` : null;
});

for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(`${size} size`, () => {
    test.use({ viewport });
    for (const c of CASES) {
      test(`${c.name}: the area under the pointer lights, not its neighbour`, async ({ page }) => {
        test.setTimeout(180000);
        await page.goto(`${BASE}/maps/#layers=${c.layers}&lng=${c.center[0]}&lat=${c.center[1]}&zoom=${c.zoom}`, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => {
          const renderer = window.__civgraphTest2?.mapController?.renderer;
          return renderer && renderer.layers.size > 0 && [...renderer.layers.keys()].every((id) => renderer.map.getLayer(`${id}-fill`));
        }, null, { timeout: 90000 });
        // Drawn at this view: the map's next idle after the jump (areTilesLoaded alone can be true
        // before the new view's tiles are even asked for), with areas on the screen.
        await page.evaluate(([center, zoom]) => new Promise((resolve) => {
          const map = window.__civgraphTest2.mapController.renderer.map;
          map.once('idle', resolve);
          map.jumpTo({ center, zoom });
          map.triggerRepaint();
        }), [c.center, c.zoom]);
        await page.waitForFunction(() => {
          const renderer = window.__civgraphTest2.mapController.renderer;
          const map = renderer.map;
          return map.areTilesLoaded() && !map.isMoving()
            && map.queryRenderedFeatures({ layers: [...renderer.layers.keys()].map((id) => `${id}-fill`) }).length > 0;
        }, null, { timeout: 60000 });
        await page.waitForTimeout(800);

        const spots = await page.evaluate((across) => {
          const renderer = window.__civgraphTest2.mapController.renderer;
          const map = renderer.map;
          const ids = [...renderer.layers.keys()];
          const fills = ids.map((id) => `${id}-fill`);
          const box = map.getContainer().getBoundingClientRect();
          const onCanvas = (cx, cy) => document.elementFromPoint(cx, cy)?.classList.contains('maplibregl-canvas');
          /** The one area whose fill holds a whole client pixel, or null. */
          const areaAt = (cx, cy) => {
            if (!onCanvas(cx, cy)) return null;
            const hits = map.queryRenderedFeatures([cx - box.left, cy - box.top], { layers: fills });
            return hits.length === 1 && hits[0].id !== undefined ? { layer: hits[0].layer.id.replace(/-fill$/, ''), id: String(hits[0].id) } : null;
          };
          const out = [];
          const seen = new Set();
          const step = 3;
          for (let cy = Math.ceil(box.top + box.height * 0.15); cy < box.top + box.height * 0.85 && out.length < 3; cy += step) {
            for (let cx = Math.ceil(box.left + box.width * 0.1); cx < box.left + box.width * 0.9 && out.length < 3; cx += step) {
              const area = areaAt(cx, cy);
              if (!area) continue;
              // The old hover query: this layer's fill and outline together, the first hit.
              const own = map.queryRenderedFeatures([cx - box.left, cy - box.top], { layers: [`${area.layer}-fill`, `${area.layer}-line`] })[0];
              // Another area's outline under the pointer: of this layer, or (across) of another.
              const lines = map.queryRenderedFeatures([cx - box.left, cy - box.top], { layers: ids.map((id) => `${id}-line`) })
                .map((hit) => ({ layer: hit.layer.id.replace(/-line$/, ''), id: String(hit.id) }))
                .filter((hit) => hit.id !== area.id || hit.layer !== area.layer)
                .filter((hit) => (across ? hit.layer !== area.layer : hit.layer === area.layer));
              if (!lines.length) continue;
              if (!across && String(own?.id) === area.id) continue;
              const other = lines[0];
              const key = `${area.layer} ${area.id} ${other.layer} ${other.id}`;
              if (seen.has(key)) continue;
              // A whole pixel inside the other area, close by, to come from.
              let from = null;
              for (let r = 4; r <= 30 && !from; r += 2) {
                for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) {
                  const there = areaAt(cx + dx, cy + dy);
                  if (there && there.layer === other.layer && there.id === other.id) { from = { x: cx + dx, y: cy + dy }; break; }
                }
              }
              if (!from) continue;
              seen.add(key);
              out.push({ x: cx, y: cy, want: `${area.layer} ${area.id}`, from, other: `${other.layer} ${other.id}` });
            }
          }
          return out;
        }, c.across);
        expect(spots.length, `a spot on a boundary, inside one area, in ${c.name}`).toBeGreaterThan(0);

        for (const spot of spots) {
          await page.mouse.move(spot.from.x, spot.from.y);
          await expect.poll(() => lit(page), { message: 'the area the pointer comes from is lit first', timeout: 5000 }).toBe(spot.other);
          await page.mouse.move(spot.x, spot.y, { steps: 3 });
          await expect.poll(() => lit(page), {
            message: `the area under the pointer (${spot.want}) is lit, not ${spot.other}, the area next to it`,
            timeout: 3000,
          }).toBe(spot.want);
        }
      });
    }
  });
}
