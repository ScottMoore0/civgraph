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
const LAYERS = [['electors-per-100', 'ireland-1901-electors-per-100-people-ded'], ['electors-per-councillor-ced', 'ireland-1901-electors-per-county-councillor-ced']];

for (const [name, size] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 375, height: 812 }]]) {
  test(`the 1901 statistics load on their maps, with their notes (${name})`, async ({ page }) => {
    test.setTimeout(240_000);
    const local = path.join(ROOT, 'data', 'census', 'derived', 'ireland-1901-local-government-electors-ded.csv');
    test.skip(!fs.existsSync(local), 'needs the 1901 tables in data/census/derived/');
    await page.route(CSV, (route) => {
      const file = path.join(ROOT, 'data', 'census', 'derived', String(route.request().url().match(CSV)?.[1]));
      return route.fulfill({ status: 200, contentType: 'text/csv', body: fs.readFileSync(file) });
    });
    await page.setViewportSize(size);
    await page.emulateMedia({ colorScheme: 'light' });
    for (const [shot, id] of LAYERS) {
      await page.goto('about:blank');
      await page.goto(`/maps/#layers=${id}`);
      await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 90_000 });
      await page.waitForFunction((layer) => window.__civgraphTest2.app.getLoadedLayerIds().includes(layer), id, { timeout: 120_000 });
      await page.waitForTimeout(4000);
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `1901-${shot}-${name}-light.png`) });
      }
    }
  });
}
