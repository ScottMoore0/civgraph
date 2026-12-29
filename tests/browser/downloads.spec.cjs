// The Downloads page: a table for each group, the maps folded by licence, no sideways scroll on a phone, and the records
// database's size and checksum read again from the manifest beside it.
const { test, expect } = require('./helpers/no-tile-network.cjs');

const SHA = 'a'.repeat(64);

test.beforeEach(async ({ page }) => {
  await page.route(/\/data\/downloads\/manifest\.json$/, (route) => route.fulfill({ json: { files: [{ name: 'civgraph-records-latest.sqlite.gz', bytes: 777e6, sha256: SHA }] } }));
});

for (const width of [390, 1280]) {
  test(`every group is listed and a licence opens its maps, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/pages/downloads.html');
    await expect(page.locator('main h2')).toHaveText(['Combined files', 'Elections', 'People and offices', 'Statistics', 'Maps', 'Catalogues and records']);
    await expect(page.getByRole('link', { name: 'All election data' })).toHaveAttribute('href', /\/data\/downloads\/bundles\/civgraph-elections-[\d-]+\.zip$/);
    const group = page.locator('#maps details').filter({ has: page.locator('h3', { hasText: /^CC BY-SA 4\.0$/ }) });
    await expect(group.getByRole('link', { name: 'FlatGeobuf' }).first()).toBeHidden();
    await group.locator('summary').click();
    await expect(group.getByRole('link', { name: 'FlatGeobuf' }).first()).toBeVisible();
    const records = page.locator('tr[data-file="civgraph-records-latest.sqlite.gz"]');
    await expect(records).toContainText('777 MB');
    await expect(records).toContainText(SHA);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expect(page.locator('footer').getByRole('link', { name: 'Downloads' })).toHaveAttribute('href', '/pages/downloads');
  });
}
