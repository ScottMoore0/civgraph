/**
 * The 1901 and 1911 census returns on the map: a townland's panel and an electoral division's hold a closed box, filled
 * from the county's tables when it is opened (packages/map/src/ui/census-returns.js).
 *
 * Needs the app bundle. The tables are written here: the real ones are on R2.
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');

const BOOT_TIMEOUT = 45000;
const TULLY = { lng: -8.26605, lat: 54.34498, zoom: 13 };
const BALLINAMORE = { lng: -7.802, lat: 54.053, zoom: 11 };
const HEAD = 'Id,Kind,Name,Divisions,Shown_with,people,homes,people_in_homes,roman_catholic,cannot_read';
const FILES = {
  'returns-index.json': JSON.stringify({ counties: ['leitrim'], ni: {}, roi: { 37: 0 }, divisions: { connacht: Array(646).fill('LM01001:0') } }),
  'leitrim-returns-1901.csv': `${HEAD}\n37,townland,TULLY,LM04009,,48,8,48,48,3\n,place,High Street,LM01001,,238,50,238,182,38\n,division,Ballinamore,LM01001,,1369,300,1369,1210,93\n`,
  'leitrim-returns-1911.csv': `${HEAD}\n37,townland,TULLY,LM04009,,42,4,42,42,\n,division,Ballinamore,LM01001,,1389,270,1389,1212,41\n`,
};

/** Opens a map at a point and taps it. @returns the feature panel */
async function tap(page, layer, { lng, lat, zoom }) {
  await page.goto(`/maps/#layers=${layer}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__civgraphTest2?.whenIdle === 'function', null, { timeout: BOOT_TIMEOUT });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.evaluate(async ([center, zoomTo]) => {
    const { mapController } = window.__civgraphTest2;
    mapController.map.jumpTo({ center, zoom: zoomTo });
    await mapController.waitUntilSettled({ timeoutMs: 30000 });
  }, [[lng, lat], zoom]);
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const panel = page.locator('#featureInfo');
  await expect(panel).toBeVisible({ timeout: 15000 });
  return panel;
}

test.describe('census returns', () => {
  test.setTimeout(150000);

  test.beforeEach(async ({ page }) => {
    await page.route(/data\/census\/derived\/townlands\/returns-[\d-]+\/([^?]+)/, (route) => {
      const body = FILES[/returns-[\d-]+\/([^?]+)/.exec(route.request().url())[1]];
      return body ? route.fulfill({ body, contentType: 'text/plain' }) : route.fulfill({ status: 404 });
    });
  });

  test('a townland: nothing is fetched until its box is opened, then its figures and its page', async ({ page }) => {
    const asked = [];
    page.on('request', (request) => { if (request.url().includes('derived/townlands')) asked.push(request.url()); });
    const panel = await tap(page, 'leitrim-townlands', TULLY);
    const box = panel.locator('[data-census-returns]');
    await expect(box.locator('summary').first()).toHaveText('Census returns, 1901 and 1911');
    expect(asked).toEqual([]);
    await box.locator('summary').first().click();
    await expect(box.getByRole('row', { name: 'People 48 42' })).toBeVisible();
    await expect(box.getByRole('link', { name: 'Census figures from 1841 to 1911' })).toHaveAttribute('href', '/pages/townlands?t=tl-leitrim-37');
    await expect(box).toContainText('Totals calculated by Civgraph.');
  });

  test('a division: its figures, and its streets, each opened in turn', async ({ page }) => {
    const panel = await tap(page, 'eds-connacht-1911', BALLINAMORE);
    const box = panel.locator('[data-census-returns]');
    await box.locator('summary').first().click();
    await expect(box.locator('table').first()).toBeVisible();
    const street = box.locator('[data-census-place]').first();
    await street.locator('summary').click();
    await expect(street.locator('table')).toBeVisible();
  });

  test('the Townlands page: the townland it names is drawn into its place', async ({ page }) => {
    // A stand-in for site/pages/townlands.html, which sends this event each time it shows a townland.
    await page.route('**/stand-in', (route) => route.fulfill({ contentType: 'text/html', body: '<main id="townlands"><div id="tl-returns"></div></main><script type="module" src="/assets/pages/js/townland-returns.js"></script>' }));
    await page.goto('/stand-in');
    const show = (id) => page.evaluate((townland) => document.getElementById('townlands').dispatchEvent(new CustomEvent('townland', { detail: { key: `tl-leitrim-${townland}`, county: 'leitrim', id: townland } })), id);
    await show('37');
    await expect(page.getByRole('heading', { name: 'Census returns, 1901 and 1911' })).toBeVisible();
    await expect(page.getByRole('row', { name: 'People 48 42' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'What people in this county wrote' })).toHaveAttribute('href', '/pages/census-answers?county=leitrim');
  });
});
