// A click, or a tap, on the map opens the feature under it (packages/map/src/renderer/hover-hit.mjs
// pickClickHit; 26 Dec 2026: just inside a border it opened the area next door). Real clicks on
// published layers: councils, a map of several layers (parishes), small islands, points and lines,
// at computer width, and touch on a phone's. The places clicked are found on the drawn map, each one
// chosen because the box round the pointer holds something else, or because only the box reaches it.
const { test, expect } = require('./helpers/no-tile-network.cjs');

/** [what, map, centre, zoom, where to click: 'inside' an area by its border, 'beside' a feature nothing else covers] */
const CASES = [
  ['councils', 'lgd-2012', [-5.93, 54.6], 10, 'inside'],
  ['parishes, a map of several layers', 'civil-parishes-by-province', [-6.4, 53.9], 11, 'inside'],
  ['small islands and the shore (Strangford Lough)', 'ni-townlands', [-5.62, 54.48], 11, 'beside'],
  ['points', 'dcc-dublin-city-libraries', [-6.27, 53.35], 12, 'beside'],
  ['lines', 'rivers-2016', [-6.3, 54.5], 10, 'beside'],
];

test.beforeEach(async ({ page }) => {
  await page.route('https://data.civgraph.net/**', async (route) => {
    const answer = await route.fetch({ headers: { ...route.request().headers(), 'accept-encoding': 'gzip' } }).catch(() => null);
    if (!answer) return route.abort();
    const headers = Object.fromEntries(Object.entries(answer.headers()).filter(([name]) => !/^content-(encoding|length)$/i.test(name)));
    return route.fulfill({ response: answer, headers: { ...headers, 'access-control-allow-origin': '*' } });
  });
});

/** Up to `wanted` places on the drawn map, each with the names of what a click there may open. */
const places = (page, where, wanted) => page.evaluate(([where, wanted]) => {
  const renderer = window.__civgraphTest2.mapController.renderer;
  const map = renderer.map, canvas = map.getCanvas(), box = canvas.getBoundingClientRect();
  const ids = [...renderer.layers.keys()];
  const layers = ids.flatMap((id) => [`${id}-fill`, `${id}-line`]).filter((id) => map.getLayer(id));
  const key = (f) => { const id = ids.find((x) => f.layer.id === `${x}-fill` || f.layer.id === `${x}-line`); return `${id}|${renderer.readFeatureId(renderer.layers.get(id).config, f)}`; };
  const found = [];
  for (let x = 30; x < box.width - 30 && found.length < 400; x += 5) for (let y = 30; y < box.height - 30; y += 5) {
    if (document.elementFromPoint(box.left + x, box.top + y) !== canvas) continue;
    const at = map.queryRenderedFeatures([x, y], { layers });
    const near = map.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers });
    const fills = [...new Set(at.filter((f) => f.layer.type === 'fill').map(key))];
    const reach = [...new Set(near.map(key))];
    const place = { x: box.left + x, y: box.top + y };
    if (where === 'inside' && fills.length === 1 && reach.length > 1 && key(near[0]) !== fills[0]) found.push({ ...place, opens: fills });
    if (where === 'beside' && !at.length && reach.length) found.push({ ...place, opens: reach });
  }
  return found.filter((_, i) => i % Math.max(1, Math.floor(found.length / wanted)) === 0).slice(0, wanted);
}, [where, wanted]);

const selected = (page) => page.evaluate(() => { const s = window.__civgraphTest2.mapController.renderer.selected; return s ? `${s.layerId}|${s.id}` : ''; });

for (const [device, use, press] of [
  ['computer', { viewport: { width: 1280, height: 850 } }, (page, at) => page.mouse.click(at.x, at.y)],
  ['phone, by touch', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, (page, at) => page.touchscreen.tap(at.x, at.y)],
]) {
  test.describe(device, () => {
    test.use(use);
    for (const [what, id, center, zoom, where] of CASES) {
      test(`${what}: a click ${where} opens what it is on`, async ({ page }) => {
        test.setTimeout(120000);
        await page.goto(`/maps/#layers=${id}`);
        await page.waitForFunction((wanted) => window.__civgraphTest2?.mapController?.renderer && window.__civgraphTest2.app.isMapVisible(wanted), id, { timeout: 60000 });
        const look = async () => {
          await page.evaluate(([c, z]) => window.__civgraphTest2.mapController.map.jumpTo({ center: c, zoom: z }), [center, zoom]);
          await page.waitForFunction(() => { const { map } = window.__civgraphTest2.mapController; return !map.isMoving() && map.areTilesLoaded(); }, null, { timeout: 60000 });
        };
        await look();
        await expect.poll(async () => (await places(page, where, 5)).length, { timeout: 45000, message: 'places to click' }).toBeGreaterThan(1);
        const count = (await places(page, where, 5)).length;
        for (let i = 0; i < count; i += 1) {
          // Whatever the last click opened is closed, and the map stands where it stood.
          await page.evaluate(() => { window.__civgraphTest2.mapController.renderer.selected = null; });
          await page.keyboard.press('Escape');
          await look();
          const at = (await places(page, where, 5))[i];
          if (!at) continue;
          await press(page, at);
          await expect.poll(() => selected(page), { timeout: 10000, message: `at ${Math.round(at.x)}, ${Math.round(at.y)}` }).not.toBe('');
          expect(at.opens, `at ${Math.round(at.x)}, ${Math.round(at.y)}`).toContain(await selected(page));
        }
      });
    }
  });
}
