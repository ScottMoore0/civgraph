/**
 * Playwright browser verification for HIG Wave 3:
 * - Full-Screen Map Focus Mode ('F' hotkey + toolbar toggle + input guard)
 * - Keyboard-operable `.split-drag` separator (arrows, Shift+arrows, Home/End, double-click reset)
 * - Keyboard-navigable "Features in view" accessible panel (filter, ArrowDown, Enter -> Feature Info)
 * - Mobile (375px) bottom sheet detents (medium ~45vh <-> full ~85vh via grabber click) + zero overflow
 * - @media (pointer: coarse) hit targets vs compact desktop sizing
 * - Chart takeaway caption, backing <details class="cg-chart__table">, cg-outline, and Share/Cite popover
 *
 *   npx playwright test --config config/playwright.config.cjs tests/browser/hig-wave3-maps-dataviz.spec.cjs
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');

async function waitForMapApp(page) {
  await page.waitForFunction(() => Boolean(window.__civgraphTest2?.app && document.getElementById('mapFullscreenToggle')), { timeout: 20000 });
}

test('Maps: F full-screen toggle, keyboard split-drag, and Features-in-View panel work cleanly on desktop (1440px)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/maps/', { waitUntil: 'load' });
  await waitForMapApp(page);

  // 1. Input hints on search box
  await expect(page.locator('#searchInput')).toHaveAttribute('enterkeyhint', 'search');

  // 2. Desktop ergonomics button stays compact (< 44px on pointer: fine)
  const desktopBtnBox = await page.locator('#mapFullscreenToggle').boundingBox();
  expect(desktopBtnBox).toBeTruthy();
  expect(desktopBtnBox.width).toBeLessThanOrEqual(34);
  expect(desktopBtnBox.height).toBeLessThanOrEqual(34);

  // 3. Typing 'f' in search input must NOT toggle fullscreen
  const searchInput = page.locator('#searchInput');
  await searchInput.focus();
  await page.keyboard.type('f');
  await expect(page.locator('#mapFullscreenToggle')).toHaveAttribute('aria-pressed', 'false');
  await searchInput.fill('');
  await searchInput.blur();

  // 4. Pressing 'F' outside an input toggles Full-Screen Focus Mode cleanly
  await page.keyboard.press('f');
  await expect(page.locator('#mapFullscreenToggle')).toHaveAttribute('aria-pressed', 'true');
  const fsActive = await page.evaluate(() => document.documentElement.classList.contains('map-fullscreen-active'));
  expect(fsActive).toBe(true);
  // Essential map controls stay visible in fullscreen
  await expect(page.locator('#mapControlsToggle')).toBeVisible();
  await expect(page.locator('#featuresInViewToggle')).toBeVisible();

  // Pressing 'F' again exits fullscreen
  await page.keyboard.press('f');
  await expect(page.locator('#mapFullscreenToggle')).toHaveAttribute('aria-pressed', 'false');
  const fsAfter = await page.evaluate(() => document.documentElement.classList.contains('map-fullscreen-active'));
  expect(fsAfter).toBe(false);

  // 5. Keyboard-operable .split-drag pane splitter
  const splitDrag = page.locator('#splitDrag');
  await expect(splitDrag).toHaveAttribute('tabindex', '0');
  await expect(splitDrag).toHaveAttribute('role', 'separator');
  await expect(splitDrag).toHaveAttribute('aria-orientation', 'vertical');
  await expect(splitDrag).toHaveAttribute('aria-label', 'Resize catalogue and map panes');
  const minVal = Number(await splitDrag.getAttribute('aria-valuemin'));
  const maxVal = Number(await splitDrag.getAttribute('aria-valuemax'));
  expect(Number.isFinite(minVal)).toBe(true);
  expect(Number.isFinite(maxVal)).toBe(true);
  expect(maxVal).toBeGreaterThan(minVal);

  await splitDrag.focus();
  const initialVal = Number(await splitDrag.getAttribute('aria-valuenow'));
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(50);
  const afterRight = Number(await splitDrag.getAttribute('aria-valuenow'));
  expect(afterRight).toBeGreaterThan(initialVal);

  await page.keyboard.press('Shift+ArrowRight');
  await page.waitForTimeout(50);
  const afterShiftRight = Number(await splitDrag.getAttribute('aria-valuenow'));
  expect(afterShiftRight).toBeGreaterThan(afterRight);

  await page.keyboard.press('Home');
  await expect(splitDrag).toHaveAttribute('aria-valuenow', String(minVal));

  await page.keyboard.press('End');
  await expect(splitDrag).toHaveAttribute('aria-valuenow', String(maxVal));

  // Double-click resets away from the max edge back to the default split
  await splitDrag.dblclick();
  await page.waitForTimeout(100);
  const afterReset = Number(await splitDrag.getAttribute('aria-valuenow'));
  expect(afterReset).toBeLessThan(maxVal);
  expect(afterReset).toBeGreaterThan(minVal);

  // 6. Keyboard-navigable "Features in view" panel
  // Seed a synthetic rendered feature query so the test works offline without fetching PMTiles
  await page.evaluate(() => {
    const app = window.__civgraphTest2?.app;
    const map = app?.mapController?.map;
    const renderer = app?.mapController?.renderer;
    if (map && renderer) {
      renderer.layers.set('synthetic-wards', {
        config: { id: 'synthetic-wards', name: 'Belfast Wards' },
        layerIds: ['synthetic-wards-fill'],
      });
      const origGetLayer = map.getLayer?.bind(map);
      map.getLayer = (id) => (id === 'synthetic-wards-fill' ? { id } : origGetLayer?.(id));
      map.queryRenderedFeatures = () => ([
        { id: 101, layer: { id: 'synthetic-wards-fill' }, properties: { Name: 'Botanic' }, geometry: { type: 'Polygon', coordinates: [] } },
        { id: 101, layer: { id: 'synthetic-wards-fill' }, properties: { Name: 'Botanic' }, geometry: { type: 'Polygon', coordinates: [] } },
        { id: 102, layer: { id: 'synthetic-wards-fill' }, properties: { Name: 'Falls' }, geometry: { type: 'Polygon', coordinates: [] } },
      ]);
    }
  });

  await page.locator('#featuresInViewToggle').click();
  const fivPanel = page.locator('#featuresInViewPanel');
  await expect(fivPanel).toBeVisible();
  await expect(page.locator('#featuresInViewSummary')).toContainText('2 visible features');

  const filterInput = page.locator('#featuresInViewFilter');
  await filterInput.fill('Bot');
  await expect(fivPanel.locator('.cg-features-in-view__pick')).toHaveCount(1);
  await expect(fivPanel.locator('.cg-features-in-view__pick').first()).toHaveText('Botanic');

  // ArrowDown from filter focuses first row; Enter opens Feature Info panel
  await page.keyboard.press('ArrowDown');
  await expect(fivPanel.locator('.cg-features-in-view__pick').first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#featureInfo')).toBeVisible();
  await expect(page.locator('#featureInfo')).toContainText('Botanic');

  // Escape closes Feature Info first, then Features in View
  await page.keyboard.press('Escape');
  await expect(page.locator('#featureInfo')).toBeHidden();
  await expect(fivPanel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fivPanel).toBeHidden();
});

test('Mobile (375px): feature inspector detent bottom sheet toggles medium (45vh) <-> full (85vh) with zero overflow', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await page.goto('/maps/', { waitUntil: 'load' });
  await waitForMapApp(page);

  // Trigger feature info panel directly via uiController / synthetic feature click
  await page.evaluate(() => {
    const app = window.__civgraphTest2?.app;
    if (app?.mapController?.options?.onFeatureClick) {
      app.mapController.options.onFeatureClick([{
        id: 'ward-1',
        mapId: 'synthetic-wards',
        layerName: 'Belfast Wards',
        properties: { Name: 'Botanic', County: 'Antrim', Area: 2.15 },
        geometry: null,
      }]);
    }
  });

  const featureInfo = page.locator('#featureInfo');
  await expect(featureInfo).toBeVisible();
  await expect(featureInfo).toHaveAttribute('data-detent', 'medium');

  const grabber = featureInfo.locator('.cg-sheet-grabber__btn');
  await expect(grabber).toBeVisible();
  await expect(grabber).toHaveAttribute('aria-expanded', 'false');

  const mediumBox = await featureInfo.boundingBox();
  expect(mediumBox).toBeTruthy();
  expect(mediumBox.height).toBeGreaterThanOrEqual(300);
  expect(mediumBox.height).toBeLessThanOrEqual(420);

  // Expand to full detent (~85vh)
  await grabber.click();
  await expect(featureInfo).toHaveAttribute('data-detent', 'full');
  await expect(grabber).toHaveAttribute('aria-expanded', 'true');
  // Wait for CSS height transition to settle
  await page.waitForTimeout(260);
  const fullBox = await featureInfo.boundingBox();
  expect(fullBox.height).toBeGreaterThan(mediumBox.height + 150);

  // Collapse back to medium detent
  await grabber.click();
  await expect(featureInfo).toHaveAttribute('data-detent', 'medium');
  await expect(grabber).toHaveAttribute('aria-expanded', 'false');

  // Verify zero horizontal overflow on 375px
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  await context.close();
});

test('Touch ergonomics (@media pointer: coarse) and Data Visualization specimens render cleanly', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/maps/', { waitUntil: 'load' });
  await waitForMapApp(page);

  // Verify @media (pointer: coarse) rules exist in loaded stylesheets for 44px touch targets
  const coarseRulesFound = await page.evaluate(() => {
    let hits = 0;
    for (const sheet of Array.from(document.styleSheets)) {
      let rules;
      try { rules = sheet.cssRules; } catch { continue; }
      for (const rule of Array.from(rules || [])) {
        if (rule.conditionText && rule.conditionText.includes('pointer: coarse') && rule.cssText.includes('44px')) {
          hits += 1;
        }
      }
    }
    return hits;
  });
  expect(coarseRulesFound).toBeGreaterThanOrEqual(1);

  // Verify chart takeaway, backing table, input hints, outline, and share/cite components on Elections page
  await page.route('**/_api/elections**', (route) => {
    const url = route.request().url();
    if (url.includes('view=detail')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          schemaVersion: 1,
          item: {
            key: 'northern-ireland-assembly__2022-05-05',
            title: '2022 Northern Ireland Assembly election',
            displayTitle: '2022 Northern Ireland Assembly election',
            body: 'Northern Ireland Assembly',
            bodySlug: 'northern-ireland-assembly',
            date: '2022-05-05',
            kind: 'general',
            votingSystem: 'stv',
            totals: { seats: 90, validPoll: 862703 },
            partySummary: [
              { party: 'Sinn Féin', partyId: 'sinn-fein', colour: '#326760', seats: 27, stood: 34, votes: 250388, share: 29.0 },
              { party: 'Democratic Unionist Party', partyId: 'dup', colour: '#D46A4C', seats: 25, stood: 30, votes: 184002, share: 21.3 },
              { party: 'Alliance Party', partyId: 'alliance', colour: '#F6CB2F', seats: 17, stood: 24, votes: 116681, share: 13.5 },
            ],
          },
        }),
      });
    }
    if (url.includes('view=summary')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          schemaVersion: 1,
          results: [
            { contestSlug: 'belfast-west', name: 'Belfast West', seats: 5, validPoll: 46000, turnoutPct: 67.2, winner: 'Sinn Féin', winnerParty: 'Sinn Féin', leadingParty: 'Sinn Féin' },
          ],
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        schemaVersion: 1,
        elections: [{
          key: 'northern-ireland-assembly__2022-05-05',
          slug: 'northern-ireland-assembly-2022-05-05',
          title: '2022 Northern Ireland Assembly election',
          displayTitle: '2022 Northern Ireland Assembly election',
          body: 'Northern Ireland Assembly',
          bodySlug: 'northern-ireland-assembly',
          date: '2022-05-05',
          kind: 'general',
          votingSystem: 'stv',
          seats: 90,
          contests: 18,
        }],
      }),
    });
  });

  await page.goto('/apps/elections/', { waitUntil: 'load' });
  await expect(page.locator('#el-q')).toHaveAttribute('enterkeyhint', 'search');

  // Navigate to mocked election detail page and verify rendered .cg-chart__takeaway + backing table
  await page.goto('/elections/northern-ireland-assembly-2022-05-05/', { waitUntil: 'load' });
  await expect(page.locator('.cg-chart__takeaway').first()).toContainText('Sinn Féin won the most seats (27 of 90)');
  await expect(page.locator('details.el-chart-data').first()).toBeVisible();

  // Verify component CSS assets load cleanly and define takeaway, table, outline, and share-popover rules
  const cssCheck = await page.evaluate(async () => {
    const [chartCss, outlineCss, shareCss, buttonCss] = await Promise.all([
      fetch('/assets/ui/components/chart.css').then((r) => r.text()),
      fetch('/assets/ui/components/outline.css').then((r) => r.text()),
      fetch('/assets/ui/components/share-popover.css').then((r) => r.text()),
      fetch('/assets/ui/components/button.css').then((r) => r.text()),
    ]);
    return {
      chartTakeaway: chartCss.includes('.cg-chart__takeaway') && chartCss.includes('.cg-chart__table'),
      outline: outlineCss.includes('.cg-outline') && outlineCss.includes('border-inline-start'),
      shareBadge: shareCss.includes('.cg-download-badge') && shareCss.includes('.cg-share-popover'),
      coarseButton: buttonCss.includes('@media (pointer: coarse)') && buttonCss.includes('44px'),
    };
  });
  expect(cssCheck).toEqual({
    chartTakeaway: true,
    outline: true,
    shareBadge: true,
    coarseButton: true,
  });
});
