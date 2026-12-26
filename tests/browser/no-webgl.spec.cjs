const { test, expect } = require('./helpers/no-tile-network.cjs');

// A browser with no WebGL (Phelim Birch, 8 Dec 2026): the map's pane says what to do, and the rest
// of the page works (packages/map/src/app/map-unavailable.js).
test.use({ serviceWorkers: 'block' });

const TITLE = 'The map can’t be drawn in this browser';

/** WebGL refused: every context, or only one asked for with powerPreference 'high-performance'. */
async function refuseWebGL(page, only = null) {
  await page.addInitScript((preference) => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function getContext(type, attributes) {
      if (/webgl/.test(type) && (!preference || attributes?.powerPreference === preference)) return null;
      return real.call(this, type, attributes);
    };
  }, only);
}

const settled = (page) => page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 })
  .then(() => page.evaluate(() => window.__civgraphTest2.restorePromise.then(() => null)));

test('without WebGL the catalogue, search and Details work, and the address keeps its maps', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await refuseWebGL(page);
  await page.goto('/maps/#layers=counties-ireland-1957&lng=-7&lat=54&zoom=8');
  await settled(page);

  const panel = page.locator('#mapUnavailable');
  await expect(panel).toContainText(TITLE);
  await expect(panel.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('requestedAttributes');
  await expect(page.locator('#map .maplibregl-canvas-container')).toHaveCount(0);

  // The catalogue draws, searches, refuses to add a map (its button goes back to Add) and opens Details.
  await page.locator('#searchInput').fill('catholic dioceses');
  const row = page.locator('[data-cn-series]').filter({ hasText: 'Catholic Dioceses' }).first();
  const add = row.locator('.cn-add[data-cn-toggle]').first();
  await add.click();
  await expect(add).not.toHaveAttribute('aria-busy', 'true');
  await expect(add).toContainText('Add');
  await row.getByRole('button', { name: /details|information|about/i }).first().click();
  await expect(page).toHaveURL(/detail=catholic-dioceses/);
  await expect(page.locator('#catalogueDetailView')).toBeVisible();

  // So does an election.
  const refused = await page.evaluate(async () => {
    const { app } = window.__civgraphTest2;
    await app.openElection('Dáil Éireann', '2020-02-08');
    app.updateURLState();
    return window.location.hash;
  });
  expect(refused).toContain('layers=counties-ireland-1957');
  expect(refused).toContain('zoom=8');
  await expect(panel).toBeVisible();
  expect(errors).toEqual([]);
});

test('a browser that refuses the fast graphics processor is asked for the other', async ({ page }) => {
  test.setTimeout(90000);
  await refuseWebGL(page, 'high-performance');
  await page.goto('/maps/');
  await settled(page);
  await expect(page.locator('#mapUnavailable')).toHaveCount(0);
  await expect(page.locator('#map canvas.maplibregl-canvas')).toHaveCount(1);
});

test('WebGL lost while the page is open: the reader is told, and the message goes when it returns', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/maps/');
  await settled(page);
  await page.evaluate(() => {
    const canvas = document.querySelector('#map canvas.maplibregl-canvas');
    window.lose = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    window.lose.loseContext();
  });
  await expect(page.locator('#mapUnavailable')).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => window.lose.restoreContext());
  await expect(page.locator('#mapUnavailable')).toBeHidden();
});
