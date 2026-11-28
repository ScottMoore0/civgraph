/**
 * Moving between views leaves no duplicate listeners on document or window
 * (docs/ARCHITECTURE-RULES.md R8, check C7; rf8-frontend, 12 Nov 2026).
 *
 * An init script counts the listeners live on document and window, as the browser holds them:
 * a listener added twice is one, removeEventListener and an aborted { signal } take it away.
 * Each page is opened, taken through its views and back, and the count on returning to a view
 * must be the count the first visit left; dispose() (the owners' lifecycle signals) must take
 * the page's own listeners away.
 *
 *   npx playwright test --config config/playwright.config.cjs tests/browser/listener-lifecycle.spec.cjs
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');
const { emptyFlatGeobuf, fulfillBytes } = require('./helpers/layer-data-stand-ins.cjs');

function countListeners() {
  const live = new Map([[document, new Set()], [window, new Set()]]);
  const ids = new WeakMap();
  let next = 0;
  const key = (type, listener, options) => {
    if (!ids.has(listener)) ids.set(listener, ++next);
    const capture = typeof options === 'boolean' ? options : Boolean(options && options.capture);
    return `${type}|${ids.get(listener)}|${capture}`;
  };
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    const set = live.get(this);
    const signal = options && typeof options === 'object' ? options.signal : null;
    if (set && listener && !(signal && signal.aborted)) {
      const k = key(type, listener, options);
      set.add(k);
      if (signal) signal.addEventListener('abort', () => set.delete(k), { once: true });
    }
    return add.call(this, type, listener, options);
  };
  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    const set = live.get(this);
    if (set && listener) set.delete(key(type, listener, options));
    return remove.call(this, type, listener, options);
  };
  window.__liveListeners = () => ({ document: live.get(document).size, window: live.get(window).size });
}

let pageErrors = [];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.addInitScript(countListeners);
});
test.afterEach(() => {
  expect(pageErrors, 'uncaught page errors').toEqual([]);
});

const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const live = (page) => page.evaluate(() => window.__liveListeners());

test('Browse: going between its views and back adds no listener to document or window', async ({ page }) => {
  await page.route('**/data/browse/index.json', (route) => route.fulfill(json({ counts: { parties: 2 }, groups: [] })));
  await page.route('**/_api/parties', (route) => route.fulfill(json({ items: [{ id: 'alpha', slug: 'alpha', title: 'Alpha Party' }] })));
  await page.route('**/_api/auth/status', (route) => route.fulfill(json({ auth: { authenticated: false, allowed: false } })));
  await page.route('**/_api/contributions/whoami', (route) => route.fulfill(json({ auth: { authenticated: false, allowed: false } })));

  await page.goto('/browse/#/parties');
  await expect(page.getByText('Alpha Party')).toBeVisible();
  const first = await live(page);
  expect(first.window).toBeGreaterThan(0);

  for (let round = 0; round < 3; round += 1) {
    await page.evaluate(() => { location.hash = '#/'; });
    await expect(page.getByText('Alpha Party')).toHaveCount(0);
    await page.evaluate(() => { location.hash = '#/parties?labels=1'; });
    await expect(page).toHaveURL(/labels=1/);
    await page.goBack();
    await page.goForward();
    await page.evaluate(() => { location.hash = '#/parties'; });
    await expect(page.getByText('Alpha Party')).toBeVisible();
    expect(await live(page), `after round ${round + 1}`).toEqual(first);
  }
});

// Settled: the counts on document and window are the same for a second (five reads 250 ms apart).
// The settle conditions below replaced fixed sleeps (28 Nov 2026), which under parallel load ended
// before the app's start-up and lazily loaded code had bound their listeners.
async function quiet(page) {
  let last = '';
  let same = 0;
  await expect.poll(async () => {
    const now = JSON.stringify(await live(page));
    same = now === last ? same + 1 : 0;
    last = now;
    return same;
  }, { timeout: 30000, intervals: [250] }).toBeGreaterThanOrEqual(4);
}

test('the map: opening maps and going back adds no listener, and dispose() takes the app listeners away', async ({ page }) => {
  test.setTimeout(180000);
  // A Details page reads its map's FlatGeobuf for the attribute table: a stand-in answers.
  const fgb = emptyFlatGeobuf({ NAME: 'Stand-in' });
  await page.route('https://data.civgraph.net/data/maps/**/*.fgb*', (route) => fulfillBytes(route, fgb));
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length
    && typeof window.uiController?.showCatalogueDetailView === 'function'
    && window.__civgraphTest2?.mapController?.map?.loaded?.(), null, { timeout: 60000 });
  await quiet(page);
  // Three maps' Details pages. Until 28 Nov 2026 this took the render layers' own ids (such as
  // "...-vector"), which name no map, so no Details page opened and only the list was visited.
  const ids = await page.evaluate(() => window.__civgraphTest2.metadataService.layers.slice(0, 3).map((layer) => layer.sourceMapId || layer.id));
  const detail = page.locator('#catalogueDetailView');
  const visit = async () => {
    for (const id of ids) {
      await page.evaluate((mapId) => window.uiController.showCatalogueDetailView(mapId), id);
      await expect(detail).toBeVisible();
      await page.evaluate(() => window.uiController.showCatalogueListView(true));
      await expect(detail).toBeHidden();
    }
    const here = page.url();
    await page.goBack();
    await expect.poll(() => page.url()).not.toBe(here);
    await page.goForward();
    await expect.poll(() => page.url()).toBe(here);
    await quiet(page);
  };
  // Start-up finishes on the first visits: the map's load listeners go, and the catalogue's code,
  // loaded on demand, binds its own once. Visit until a visit changes nothing (a listener added
  // per visit never gets there), then every further visit must leave the same count.
  let settled = await live(page);
  for (let i = 0; i < 4; i += 1) {
    await visit();
    const now = await live(page);
    if (now.document === settled.document && now.window === settled.window) break;
    settled = now;
  }
  expect(settled.document).toBeGreaterThan(0);
  for (let round = 0; round < 2; round += 1) {
    await visit();
    expect(await live(page), `after round ${round + 1}`).toEqual(settled);
  }

  // The owners' lifecycle signals: the app (and its map controller) and the catalogue's controller.
  await page.evaluate(() => {
    window.__civgraphTest2.app.dispose();
    window.uiController.dispose();
  });
  const after = await live(page);
  expect(after.document).toBeLessThan(settled.document);
  expect(after.window).toBeLessThan(settled.window);
});
