/**
 * The returns of about 1659 on the map and the Townlands page: a barony's panel holds a closed box, filled from its
 * county's file when it is opened (packages/map/src/ui/returns-1659.js), and the page draws a townland's
 * (site/assets/pages/js/townland-1659.js).
 *
 * The first needs the app bundle. The files are the committed ones: the site's are on R2.
 */
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test, expect } = require('./helpers/no-tile-network.cjs');

const BOOT_TIMEOUT = 45000;
const FOLDER = path.join(__dirname, '../../data/census/derived/1659-2026-12-26');
const LECALE = { lng: -5.72, lat: 54.33, zoom: 10 };

test.describe('returns of about 1659', () => {
  test.setTimeout(150000);

  test.beforeEach(async ({ page }) => {
    await page.route(/data\/census\/derived\/1659-[\d-]+\/([a-z-]+\.json)/, (route) => {
      const file = /1659-[\d-]+\/([a-z-]+\.json)/.exec(route.request().url())[1];
      return route.fulfill({ body: readFileSync(path.join(FOLDER, file), 'utf8'), contentType: 'application/json' });
    });
  });

  test('a barony: nothing is fetched until its box is opened, then its figures, cautions, people and surnames', async ({ page }) => {
    const asked = [];
    page.on('request', (request) => { if (request.url().includes('derived/1659-')) asked.push(request.url()); });
    await page.goto('/maps/#layers=baronies-all-ireland', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__civgraphTest2?.whenIdle === 'function', null, { timeout: BOOT_TIMEOUT });
    await page.evaluate(() => window.__civgraphTest2.restorePromise);
    await page.evaluate(async ({ lng, lat, zoom }) => {
      const { mapController } = window.__civgraphTest2;
      mapController.map.jumpTo({ center: [lng, lat], zoom });
      await mapController.waitUntilSettled({ timeoutMs: 30000 });
    }, LECALE);
    const map = await page.locator('#map').boundingBox();
    await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
    const box = page.locator('#featureInfo [data-returns-1659]');
    await expect(box.locator('summary').first()).toHaveText('People returned about 1659');
    expect(asked).toEqual([]);
    await box.locator('summary').first().click();
    await expect(box.getByRole('row', { name: /^People [\d,]+$/ }).first()).toBeVisible();
    await expect(box).toContainText('These returns may count only people over 15.');
    await expect(box).toContainText('Common surnames');
    expect(asked).toHaveLength(2);
  });

  test('the Townlands page: a townland with a return is drawn, one without is left as it was', async ({ page }) => {
    // A stand-in for site/pages/townlands.html, which sends this event each time it shows a townland.
    await page.route('**/stand-in', (route) => route.fulfill({ contentType: 'text/html', body: '<link rel="stylesheet" href="/maps/test2.css"><main id="townlands"><div id="tl-1659"></div></main><script type="module" src="/assets/pages/js/townland-1659.js"></script>' }));
    await page.goto('/stand-in');
    const down = JSON.parse(readFileSync(path.join(FOLDER, 'down.json'), 'utf8'));
    const [id, [, at]] = Object.entries(down.townlands).find(([, [, n]]) => down.places[n][7] && down.places[n][4]);
    const show = (townland) => page.evaluate((key) => document.getElementById('townlands').dispatchEvent(new CustomEvent('townland', { detail: { key: `tl-down-${key}`, county: 'down', id: key } })), townland);
    await show('no-such-townland');
    await expect(page.locator('#tl-1659')).toBeEmpty();
    await show(id);
    await expect(page.getByRole('heading', { name: 'People returned about 1659' })).toBeVisible();
    await expect(page.getByRole('row', { name: `People ${down.places[at][4]}`, exact: true })).toBeVisible();
    await expect(page.locator('#tl-1659')).toContainText(down.places[at][7]);
    await expect(page.locator('#tl-1659')).toContainText('A Census of Ireland, circa 1659');
  });
});
