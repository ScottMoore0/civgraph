const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// w88-elections-ui (owner-approved stages of 29 Dec 2026): the consolidated navigation, brand
// headers, chamber accents, density, accessibility and compactness of the Elections app.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));
const NI_2022 = 'northern-ireland-assembly-2022-05-05';
const DAIL_2024 = 'dail-eireann-2024-11-29';

test.describe('Civgraph Elections: w88 navigation and design', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('desktop navigation: four top-level choices, grouped menus, active group, Escape closes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/elections/');
    await expect(page.locator('#el-tools > a[data-tab="home"]')).toBeVisible();
    const summaries = page.locator('#el-tools details.el-navgroup > summary');
    await expect(summaries).toHaveCount(3);
    for (const label of ['Explore', 'Analyse', 'Data & methods']) await expect(page.locator('#el-tools summary', { hasText: label })).toBeVisible();
    // The individual tools are not on the bar until their group is opened.
    await expect(page.locator('#el-tools a[data-tab="swing"]')).toBeHidden();
    await page.locator('#el-tools details[data-nav-group="analyse"] > summary').click();
    await expect(page.locator('#el-tools a[data-tab="swing"]')).toBeVisible();
    await expect(page.locator('#el-tools a[data-tab="pivot"]')).toBeVisible();
    await page.locator('#el-tools a[data-tab="swing"]').click();
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('#el-tools a[data-tab="swing"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#el-tools details[data-nav-group="analyse"]')).toHaveAttribute('data-active', '');
    await expect(page.locator('#el-tools details[data-nav-group="analyse"]')).not.toHaveAttribute('open', '');
    // Opening one menu closes another; Escape closes the open one.
    await page.locator('#el-tools details[data-nav-group="explore"] > summary').click();
    await expect(page.locator('#el-tools a[data-tab="byelections"]')).toBeVisible();
    await page.locator('#el-tools details[data-nav-group="data"] > summary').click();
    await expect(page.locator('#el-tools details[data-nav-group="explore"]')).not.toHaveAttribute('open', '');
    await expect(page.locator('#el-tools details[data-nav-group="data"]')).toHaveAttribute('open', '');
    await page.keyboard.press('Escape');
    await expect(page.locator('#el-tools details[data-nav-group="data"]')).not.toHaveAttribute('open', '');
  });

  test('phone navigation: one sheet with every group and link, then closes on a choice', async ({ page }) => {
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 812 });
      await page.goto('/elections/methods/');
      const button = page.locator('.el-tools-toggle');
      await expect(button).toBeVisible();
      await expect(button).toContainText('Methods');
      await button.click();
      await expect(page.locator('#el-tools')).toBeVisible();
      for (const tab of ['lookup', 'byelections', 'pivot', 'swing', 'data', 'methods']) await expect(page.locator(`#el-tools a[data-tab="${tab}"]`)).toBeVisible();
      await page.locator('#el-tools a[data-tab="records"]').click();
      await expect(page.locator('h1')).toBeVisible();
      await expect(button).toHaveAttribute('aria-expanded', 'false');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  });

  test('brand header, chamber accent and density at 320, 375, 768 and 1280 px across key pages', async ({ page }) => {
    const urls = ['/elections/', `/elections/${DAIL_2024}/`, `/elections/${DAIL_2024}/dublin-central/`, `/elections/body/${NI_2022.split('-20')[0]}/`, '/elections/methods/', '/elections/records/'];
    for (const width of [320, 375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const url of urls) {
        await page.goto(url);
        await expect(page.locator('#el-view')).toHaveAttribute('data-route', 'rendered', { timeout: 45000 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${url} at ${width}`).toBeLessThanOrEqual(0);
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/elections/${DAIL_2024}/`);
    const head = page.locator('header.el-head');
    await expect(head).toBeVisible();
    const style = await head.evaluate((el) => ({ bg: getComputedStyle(el).backgroundImage, accent: getComputedStyle(el).borderLeftColor, glyph: el.querySelector('.el-head__glyph svg')?.getAttribute('height') }));
    expect(style.bg).toMatch(/gradient/);
    expect(style.accent).toBe('rgb(22, 155, 98)');
    expect(style.glyph).toBe('34');
    // The dense page uses the wider data column and a compact header band.
    expect(await page.locator('.el-main').evaluate((el) => parseFloat(getComputedStyle(el).maxWidth))).toBeGreaterThan(1200);
  });

  test('sources are collapsed by default and open with the summary', async ({ page }) => {
    await page.goto(`/elections/${NI_2022}/belfast-east/`);
    const details = page.locator('section[aria-labelledby="el-sources"] details.el-sources');
    await expect(details).not.toHaveAttribute('open', '');
    await expect(page.locator('ol.el-cites li').first()).toBeHidden();
    await page.locator('details.el-sources summary').click();
    await expect(details).toHaveAttribute('open', '');
    await expect(page.locator('ol.el-cites li').first()).toBeVisible();
  });

  test('light and dark: axe finds no serious or critical violations on the home, election and contest pages', async ({ page }) => {
    const { AxeBuilder } = require('@axe-core/playwright');
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      await page.addInitScript((mode) => { try { localStorage.setItem('theme', mode); } catch { /* ignore */ } }, theme);
      for (const url of ['/elections/', `/elections/${NI_2022}/`, `/elections/${NI_2022}/belfast-east/`]) {
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(url);
        await expect(page.locator('#el-view')).toHaveAttribute('data-route', 'rendered', { timeout: 45000 });
        const results = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
        const bad = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
        expect(bad, `${theme} ${url}: ${bad.map((v) => v.id).join(', ')}`).toEqual([]);
        const contrast = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
        const contrastBad = contrast.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
        expect(contrastBad, `${theme} ${url} contrast: ${contrastBad.flatMap((v) => v.nodes.map((n) => n.target.join(' '))).slice(0, 6).join(', ')}`).toEqual([]);
      }
    }
  });

  test('print hides the navigation and the header wash; a phone keeps the tools button off the printed page', async ({ page }) => {
    await page.goto(`/elections/${NI_2022}/belfast-east/`);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#el-tools')).toBeHidden();
    await expect(page.locator('.el-tools-toggle')).toBeHidden();
    const bg = await page.locator('header.el-head').evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(bg).toBe('none');
  });
});
