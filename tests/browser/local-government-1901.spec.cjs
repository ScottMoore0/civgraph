const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The 1901 return of local government electors (w62-1901-cork, owner 22 Dec 2026), drawn on the
// divisions of 1910-11 (DED) and the county electoral divisions of 1911 (CED). Until their tables
// are uploaded to R2 (data/census/derived/ireland-1901-local-government-electors-*.csv, keys listed
// for the owner), this spec answers those two addresses with the files in the checkout; every
// other request goes where it would. LG1901_SHOTS=<folder> saves screenshots, desktop and phone.
const ROOT = path.join(__dirname, '..', '..');
const SHOTS = process.env.LG1901_SHOTS || '';
const CSV = /\/data\/census\/derived\/(ireland-1901-local-government-electors-(ded|ced)\.csv)$/;
const LAYERS = [['electors-per-100', 'ireland-1901-electors-per-100-people-ded'], ['electors-ced', 'ireland-1901-local-government-electors-ced']];

/** Loads one statistic on /maps/, with the two tables answered from the checkout. */
async function openStatistic(page, id) {
  await page.route(CSV, (route) => {
    const file = path.join(ROOT, 'data', 'census', 'derived', String(route.request().url().match(CSV)?.[1]));
    return route.fulfill({ status: 200, contentType: 'text/csv', body: fs.readFileSync(file) });
  });
  await page.goto('about:blank');
  await page.goto(`/maps/#layers=${id}`);
  // The statistic's key in the strip under the map shows once its figures are drawn.
  await expect(page.locator('#statisticStrip .test2-statistic-strip__scale')).toBeVisible({ timeout: 120_000 });
  await page.waitForFunction(() => window.__civgraphTest2?.mapController?.map?.loaded(), null, { timeout: 60_000 });
  // The suites answer the base map with a stand-in tile of one colour; for a picture it is hidden,
  // leaving the map's plain background (the base map is not part of what is shown).
  if (SHOTS) await page.evaluate(() => {
    const map = window.__civgraphTest2.mapController.map;
    if (map.getLayer('basemap-raster')) map.setLayoutProperty('basemap-raster', 'visibility', 'none');
  });
  await page.waitForTimeout(4000);
}
/** Moves the map to a place and clicks it, opening its details. */
async function clickPlace(page, [lng, lat], zoom) {
  await page.evaluate(([c, z]) => window.__civgraphTest2.mapController.map.jumpTo({ center: c, zoom: z }), [[lng, lat], zoom]);
  await page.waitForTimeout(5000);
  const at = await page.evaluate((c) => {
    const map = window.__civgraphTest2.mapController.map;
    const point = map.project(c);
    const rect = map.getContainer().getBoundingClientRect();
    return { x: rect.left + point.x, y: rect.top + point.y };
  }, [lng, lat]);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator('#featureInfo')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
}
const shot = async (page, file) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, file) });
};
const local = path.join(ROOT, 'data', 'census', 'derived', 'ireland-1901-local-government-electors-ded.csv');

for (const [name, size] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 375, height: 812 }]]) {
  test(`the 1901 statistics load on their maps (${name})`, async ({ page }) => {
    test.setTimeout(240_000);
    test.skip(!fs.existsSync(local), 'needs the 1901 tables in data/census/derived/');
    await page.setViewportSize(size);
    await page.emulateMedia({ colorScheme: 'light' });
    for (const [label, id] of LAYERS) {
      await openStatistic(page, id);
      await shot(page, `1901-${label}-${name}-light.png`);
    }
  });
}

test('a division shown as printed (Thurles rural district), and a 1901 division later split, with its join marked probable', async ({ page }) => {
  test.setTimeout(240_000);
  test.skip(!fs.existsSync(local), 'needs the 1901 tables in data/census/derived/');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  await openStatistic(page, 'ireland-1901-electors-per-100-people-ded');
  await clickPlace(page, [-7.875, 52.683], 10.5); // Ballycahill, Thurles rural district
  await expect(page.locator('#featureInfoContent')).toContainText('Figure as printed; unusually low');
  await expect(page.locator('#featureInfoContent')).toContainText('Division in 1901');
  await expect(page.locator('#featureInfoContent')).toContainText('Valuation (£)');
  await expect(page.locator('#featureInfoContent')).not.toContainText(/\bJoin\b|\bFlag\b|Valuation pounds/);
  await shot(page, '1901-electors-per-100-thurles-desktop-light.png');
  // The key and its notes, the warning among them.
  await page.locator('#featureInfoClose').click();
  await page.locator('#statisticStrip [data-statistic-key]').first().click();
  await expect(page.getByText('Thurles rural district, Newbrook, Kilbarry and Waterford Rural are shown as printed', { exact: false }).first()).toBeVisible();
  await shot(page, '1901-electors-per-100-key-and-notes-desktop-light.png');
  await page.keyboard.press('Escape');
  await clickPlace(page, [-6.284, 53.296], 12); // Rathfarnham, joined with Terenure (probable)
  await expect(page.locator('#featureInfoContent')).toContainText('This division and Terenure, joined (probable)');
  await shot(page, '1901-electors-per-100-rathfarnham-probable-desktop-light.png');
});

test('a county electoral division whose 1901 area was not that of 1911 (Lucan) says what it held in 1901', async ({ page }) => {
  test.setTimeout(240_000);
  test.skip(!fs.existsSync(local), 'needs the 1901 tables in data/census/derived/');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  await openStatistic(page, 'ireland-1901-local-government-electors-ced');
  await clickPlace(page, [-6.44, 53.355], 11); // Lucan, County Dublin
  await expect(page.locator('#featureInfoContent')).toContainText('1901 area');
  await expect(page.locator('#featureInfoContent')).toContainText('Not the same as this division: in 1901 it held Lucan, Clonsilla, Blanchardstown and Palmerstown');
  await expect(page.locator('#featureInfoContent')).not.toContainText(/Area_1901|Divisions_in_1901|\bchanged\b/);
  // The county councillors map is left out (owner, 23 Dec 2026, item 1a); the number still shows here.
  await expect(page.locator('#featureInfoContent')).toContainText('County councillors');
  await expect(page.locator('#featureInfoContent')).toContainText('Electors per councillor');
  await shot(page, '1901-electors-ced-lucan-changed-desktop-light.png');
});
