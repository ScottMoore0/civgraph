/**
 * Playwright browser verification for HIG Wave 4:
 * - Plain-language glossary popover (`cg-glossary`): click/Enter open, single-active switching,
 *   viewport clamping on desktop (1440px) & mobile (375px), Escape close + focus return, outside click close
 * - Non-blocking dismissible contextual tip strip on `/maps/` + `civgraph.maps.tipDismissed` persistence
 * - Zero horizontal overflow on desktop (1440px) & mobile (375px) across `/pages/about`, `/maps/`, `/pages/accessibility`
 *
 *   npx playwright test --config config/playwright.config.cjs tests/browser/hig-wave4-editorial.spec.cjs
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');

async function waitForMapApp(page) {
  await page.waitForFunction(
    () => Boolean(window.__civgraphTest2?.app && document.getElementById('mapFullscreenToggle')),
    { timeout: 20000 }
  );
}

test('Glossary popover opens, switches cleanly (single-active), clamps inside viewport, and restores focus on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/pages/about.html', { waitUntil: 'load' });

  const triggers = page.locator('[data-glossary-term]');
  const count = await triggers.count();
  expect(count).toBeGreaterThanOrEqual(2);

  const first = triggers.nth(0);
  const second = triggers.nth(1);

  // Open first glossary popover
  await first.click();
  const popover = page.locator('#cgGlossaryPopover');
  await expect(popover).toBeVisible();
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  await expect(popover.locator('#cgGlossaryTitle')).not.toBeEmpty();
  await expect(popover.locator('#cgGlossaryBody')).not.toBeEmpty();

  // Viewport clamping on desktop
  const desktopBox = await popover.boundingBox();
  expect(desktopBox).toBeTruthy();
  expect(desktopBox.x).toBeGreaterThanOrEqual(0);
  expect(desktopBox.x + desktopBox.width).toBeLessThanOrEqual(1440);

  // Single-active: clicking a second trigger closes the first and opens the second
  await second.click();
  await expect(first).toHaveAttribute('aria-expanded', 'false');
  await expect(second).toHaveAttribute('aria-expanded', 'true');
  await expect(popover).toBeVisible();

  // Escape closes popover and restores focus to active trigger
  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();
  await expect(second).toHaveAttribute('aria-expanded', 'false');
  const focusedTerm = await page.evaluate(() => document.activeElement?.getAttribute('data-glossary-term') || '');
  const secondTerm = await second.getAttribute('data-glossary-term');
  expect(focusedTerm).toBe(secondTerm);

  // Reopen via keyboard (Enter) and dismiss via outside click
  await page.keyboard.press('Enter');
  await expect(popover).toBeVisible();
  await page.locator('h1').click({ force: true });
  await expect(popover).toBeHidden();
  await expect(second).toHaveAttribute('aria-expanded', 'false');

  // Mobile 375px clamping and zero horizontal overflow
  await page.setViewportSize({ width: 375, height: 667 });
  await first.scrollIntoViewIfNeeded();
  await first.click();
  await expect(popover).toBeVisible();
  const mobileBox = await popover.boundingBox();
  expect(mobileBox).toBeTruthy();
  expect(mobileBox.x).toBeGreaterThanOrEqual(0);
  expect(mobileBox.x + mobileBox.width).toBeLessThanOrEqual(375);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('/maps/ non-blocking contextual tip strip renders compactly, dismisses cleanly, and persists dismissal', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/maps/', { waitUntil: 'load' });
  await page.evaluate(() => {
    try { localStorage.removeItem('civgraph.maps.tipDismissed'); } catch { /* ignore */ }
  });
  await page.reload({ waitUntil: 'load' });
  await waitForMapApp(page);

  const tip = page.locator('#mapsContextualTip');
  await expect(tip).toBeVisible();
  await expect(tip).not.toContainText('search');
  await expect(tip).toContainText('full-screen');
  await expect(tip).toContainText('shortcuts');
  await expect(tip).toContainText('Click any boundary to inspect');

  // Compact single-line height on desktop
  const tipBox = await tip.boundingBox();
  expect(tipBox).toBeTruthy();
  expect(tipBox.height).toBeLessThanOrEqual(52);

  // Zero horizontal overflow on desktop
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(desktopOverflow).toBeLessThanOrEqual(1);

  // Dismiss and verify persistence across reload
  await page.locator('#mapsContextualTipDismiss').click();
  await expect(tip).toHaveCount(0);
  const stored = await page.evaluate(() => localStorage.getItem('civgraph.maps.tipDismissed'));
  expect(stored).toBe('1');

  await page.reload({ waitUntil: 'load' });
  await waitForMapApp(page);
  await expect(page.locator('#mapsContextualTip')).toHaveCount(0);
});

test('Mobile 375px layout has zero horizontal overflow on /maps/ and /pages/accessibility', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });

  await page.goto('/pages/accessibility.html', { waitUntil: 'load' });
  await expect(page.locator('main')).toContainText('Features in view');
  await expect(page.locator('main')).toContainText('44×44px');
  const a11yOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(a11yOverflow).toBeLessThanOrEqual(1);

  await page.goto('/maps/', { waitUntil: 'load' });
  await waitForMapApp(page);
  const mapsOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(mapsOverflow).toBeLessThanOrEqual(1);
});
