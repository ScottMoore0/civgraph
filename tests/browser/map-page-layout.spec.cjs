const { test, expect } = require('./helpers/no-tile-network.cjs');

// The map page's layout: the site's header, then the catalogue pane, the divider and the map side
// by side. Until 27 Dec 2026 this was `npm run test:visual:test2`, a script that compared /test2/
// with the Leaflet home page; both are gone (/ is the home page, /test2/ redirects to /maps/), so
// it could not pass. The same five things are held here against the page as it is now.

const WIDE = { width: 1366, height: 768 };

async function brand(page) {
  await expect(page.locator('.app-header__brand')).toBeVisible();
  return page.evaluate(() => {
    const header = document.querySelector('.app-header').getBoundingClientRect();
    const mark = document.querySelector('.app-header__brand').getBoundingClientRect();
    return { header: header.height, height: mark.height, left: mark.left, inside: mark.top >= header.top && mark.bottom <= header.bottom };
  });
}

test('the map page: header, catalogue pane, divider and map fill the window, with the catalogue listed and the map drawn', async ({ page }) => {
  await page.setViewportSize(WIDE);
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 60000 });
  await expect(page.locator('body.app-shell .app-main .pane--info + .split-drag + .pane--map')).toHaveCount(1);
  await expect(page.locator('#map canvas').first()).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#catalogueFlatView [data-cn-results]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => page.locator('#catalogueFlatView li.cn-row').count(), { timeout: 60000 }).toBeGreaterThan(10);

  const at = await page.evaluate(() => {
    const rect = (sel) => document.querySelector(sel).getBoundingClientRect().toJSON();
    return { header: rect('.app-header'), info: rect('.pane--info'), drag: rect('.split-drag'), map: rect('.pane--map'), canvas: rect('#map canvas'), scrolls: document.documentElement.scrollWidth > innerWidth };
  });
  const near = (a, b, what, by = 2) => expect(Math.abs(a - b), `${what}: ${a} and ${b}`).toBeLessThanOrEqual(by);
  near(at.header.top, 0, 'the header starts at the top');
  near(at.header.width, WIDE.width, 'the header is as wide as the window');
  near(at.info.left, 0, 'the pane starts at the left');
  near(at.info.top, at.header.bottom, 'the pane starts under the header');
  near(at.map.top, at.info.top, 'the map starts level with the pane');
  near(at.map.left, at.drag.right, 'the map starts where the divider ends', 8);
  near(at.map.right, WIDE.width, 'the map reaches the right edge');
  near(at.canvas.width, at.map.width, 'the drawing fills the map pane');
  expect(at.info.width, 'the pane is wide enough to read').toBeGreaterThan(300);
  expect(at.map.width, 'the map is wide enough to use').toBeGreaterThan(300);
  expect(at.scrolls, 'the page does not slide sideways').toBe(false);
});

test('the map page: its header is 64 px, with the brand the size and in the place it has on the other pages', async ({ page }) => {
  await page.setViewportSize(WIDE);
  await page.goto('/pages/about.html');
  const site = await brand(page);
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 60000 });
  const maps = await brand(page);
  expect(maps.header, 'packages/map/app/test2.css --header-height').toBe(64);
  expect(maps.inside, 'the brand fits inside the header').toBe(true);
  expect(Math.abs(maps.height - site.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(maps.left - site.left)).toBeLessThanOrEqual(1);
});
