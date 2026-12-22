// The catalogue pane's first load (?view=pane-core) is asked for again when it fails for a reason
// that may pass, and a load that still fails shows a plain sentence and a "Try again" button that
// loads it. One failed request used to leave the pane blank until the page was reloaded (owner,
// 22 Dec 2026: "Fix the blank catalogue panel").
const { test, expect } = require('../browser/helpers/no-tile-network.cjs');

const CORE = /\/_api\/catalogue\?view=pane-core/;
const pane = (page) => page.locator('#catalogueFlatView [data-cn-root]');
const results = (page) => pane(page).locator('[data-cn-results]');

test('R01 a first load that fails once is asked for again, and the pane is drawn', async ({ page }) => {
  let calls = 0;
  await page.route(CORE, (route) => {
    calls += 1;
    return calls === 1 ? route.fulfill({ status: 503, body: 'unavailable' }) : route.continue();
  });
  await page.goto('/maps/');
  await expect(results(page)).toBeVisible({ timeout: 45000 });
  expect(calls).toBe(2);
  await expect(pane(page).locator('[data-cn-load-retry]')).toHaveCount(0);
});

test('R02 a first load that never arrives says so; "Try again" loads the pane', async ({ page }) => {
  let failing = true;
  let calls = 0;
  await page.route(CORE, (route) => {
    calls += 1;
    return failing ? route.abort('failed') : route.continue();
  });
  await page.goto('/maps/');
  const retry = pane(page).locator('[data-cn-load-retry]');
  await expect(retry).toBeVisible({ timeout: 45000 });
  // The first try and three more (fetch-retry.mjs), then the sentence.
  expect(calls).toBe(4);
  await expect(pane(page).locator('.cn-load-failed')).toContainText('The catalogue could not be loaded. Check the connection and try again.');
  await expect(results(page)).toHaveCount(0);
  failing = false;
  await retry.click();
  await expect(results(page)).toBeVisible({ timeout: 45000 });
  await expect(retry).toHaveCount(0);
});

test('R03 a final answer (404) is not asked for again', async ({ page }) => {
  let calls = 0;
  await page.route(CORE, (route) => {
    calls += 1;
    return route.fulfill({ status: 404, body: 'not found' });
  });
  await page.goto('/maps/');
  await expect(pane(page).locator('[data-cn-load-retry]')).toBeVisible({ timeout: 45000 });
  expect(calls).toBe(1);
});
