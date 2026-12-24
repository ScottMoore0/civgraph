/**
 * The two chapters of the Ulster Year Book the site gives in full (owner, 23 Dec 2026; stream
 * w64-yearbook-texts): their pages at a desktop width and at 375 px, and the pages that link to them.
 *
 *   npx playwright test --config config/playwright.config.cjs source-texts.spec.cjs
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');
const { BASE } = require('./helpers/base-url.cjs');
// SOURCE_TEXT_SHOTS=<dir> saves a picture of each page and link there.
const SHOTS = process.env.SOURCE_TEXT_SHOTS || '';
/** @param {import('@playwright/test').Page | import('@playwright/test').Locator} what @param {string} name */
const shot = async (what, name) => { if (SHOTS) await what.screenshot({ path: `${SHOTS}/${name}.png` }); };

const SIZES = [{ width: 1280, height: 900 }, { width: 375, height: 812 }];

for (const size of SIZES) {
  test.describe(`${size.width}px`, () => {
    test.use({ viewport: size });

    for (const [year, first, last, words] of [
      ['1962', 20, 41, 'by means of a unanimous address presented to the King by both Houses of Parliament. The United Kingdom Parliament by the Irish Free State (Agreement) Act, 1922'],
      ['1973', 20, 28, 'Each new District is based on a main town or centre and includes the supporting hinterland combining both former urban and rural areas.'],
    ]) {
      test(`the ${year} chapter: its credit, contents, page numbers and text`, async ({ page }) => {
        await page.goto(`/pages/ulster-year-book-${year}.html`);
        await expect(page.locator('main h1')).toHaveText(/^The Ulster Year Book, .*: Government$/);
        await expect(page.locator('.source-text__fields')).toContainText(`Year${year}`);
        await expect(page.locator('.source-text__fields')).toContainText('LicenceCrown copyright, expired');
        await expect(page.locator('.source-text')).toContainText(words);
        // The page numbers are in the margin, named for screen readers and never part of the copied text (owner, 24 Dec 2026, 82).
        const pages = Array.from({ length: Number(last) - Number(first) + 1 }, (_, i) => Number(first) + i);
        expect(await page.locator('.source-text .source-text__page').evaluateAll((as) => as.map((a) => a.getAttribute('aria-label')))).toEqual(pages.map((n) => `Page ${n}`));
        expect(await page.locator('.source-text').evaluate((el) => /\bp\. \d+\b/.test(el.textContent || '') && !el.textContent?.includes('on p. 26'))).toBe(false);
        await shot(page, `${year}-${size.width}`);
        await page.locator('.source-text__toc').getByRole('link', { name: 'Electoral divisions' }).click();
        await expect(page.locator('#electoral-divisions')).toBeInViewport();
        await shot(page, `${year}-${size.width}-electoral-divisions`);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(over, 'nothing is wider than the screen').toBeLessThanOrEqual(0);
      });
    }
  });
}

test('the pages that link to a chapter: elections of its time, its bodies and its councils, and no others', async ({ page, request }) => {
  test.setTimeout(420_000);
  const probe = await request.get(`${BASE}/browse/bodies/parliament-of-northern-ireland`, { timeout: 120_000 });
  test.skip(probe.status() !== 200 || !(await probe.text()).includes('cg-record'), 'no records build here');
  for (const [url, years] of [
    ['/browse/bodies/parliament-of-northern-ireland', ['1962']],
    ['/browse/bodies/antrim-county-council', ['1962', '1973']],
    ['/browse/bodies/local-government', ['1973']],
    ['/browse/elections/local-government-local-government-districts-1973-05-30', ['1973']],
    ['/browse/bodies/dail-eireann', []],
  ]) {
    await page.goto(url, { timeout: 120_000 });
    await expect(page.locator('main h1')).toBeVisible();
    const links = page.locator('#source-texts a[href^="/pages/ulster-year-book-"]');
    expect(await links.evaluateAll((els) => els.map((a) => a.getAttribute('href')?.slice(-4))), url).toEqual(years);
    if (years.length) await shot(page.locator('#source-texts'), `link${url.replace(/\//g, '-')}`);
  }
  await page.goto('/elections/local-government-local-government-districts-1973-05-30/');
  await expect(page.locator('[data-source-texts] a')).toHaveAttribute('href', '/pages/ulster-year-book-1973', { timeout: 90_000 });
  await shot(page.locator('[data-source-texts]'), 'link-elections-app-1973');
  await page.goto('/elections/northern-ireland-assembly-2022-05-05/');
  await expect(page.locator('#el-sources')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('[data-source-texts]')).toHaveCount(0);
});
