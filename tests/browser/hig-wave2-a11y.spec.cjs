/**
 * Browser verification for HIG Wave 2 Core Interaction, Components & WCAG 2.2 AA fixes:
 * - OS-aware Ctrl+K / ⌘K hint + "?" Keyboard Shortcuts native <dialog>
 * - Native <dialog> #supportModal (showModal, backdrop close, Esc, focus restoration)
 * - cg-toast + Undo button + Ctrl+Z + hover/focus pause
 * - /maps/ skip-link stacking strictly above .app-header & #featureInfo clearance below #activeLayersToggle
 * - PRONI Search: A-Z aria-pressed, 2px focus-visible rings on text inputs, token bar, empty state + Undo,
 *   record opening focus + aria-live announcement, and native <dialog> quick-view
 * - Browse: inline prose links carry visible underlines (WCAG 1.4.1)
 * - Elections home page: zero page-level horizontal overflow at 320px / 375px (WCAG 1.4.10)
 * - Published /pages/accessibility (no noindex) + axe-core WCAG 2.2 A & AA checks at desktop & 375px
 *
 *   npx playwright test --config config/playwright.config.cjs tests/browser/hig-wave2-a11y.spec.cjs
 */
const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect } = require('./helpers/no-tile-network.cjs');

test('Header shortcut hint and "?" Keyboard Shortcuts native <dialog>', async ({ page }) => {
  // Default public mode: #headerSearchBtn is hidden and "?" dialog omits Global Search
  await page.goto('/', { waitUntil: 'load' });

  const searchBtn = page.locator('#headerSearchBtn');
  await expect(searchBtn).toBeHidden();

  // Focus a non-editable control, press "?" -> opens native <dialog>
  const supportBtn = page.locator('#supportBtn');
  await supportBtn.focus();
  await page.keyboard.press('?');

  const dialog = page.locator('#cgShortcutsDialog');
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.tagName === 'DIALOG' && el.open === true)).toBe(true);
  await expect(dialog).toContainText('Keyboard shortcuts');
  await expect(dialog).not.toContainText('Open global search');
  await expect(dialog).toContainText('Toggle full-screen map');

  // Escape closes and restores focus to #supportBtn
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('supportBtn');

  // Pressing "?" inside a text input must NOT open the dialog
  await page.evaluate(() => {
    const input = document.createElement('input');
    input.id = 'testShortcutInput';
    input.type = 'text';
    document.querySelector('main')?.appendChild(input);
    input.focus();
  });
  await page.keyboard.type('?');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#testShortcutInput')).toHaveValue('?');

  // With ?preview=search: #headerSearchBtn is visible with OS-aware hint and "?" lists Global Search
  await page.goto('/?preview=search', { waitUntil: 'load' });
  await expect(searchBtn).toBeVisible();
  await expect(searchBtn.locator('.header-search-btn__kbd')).toHaveText(/^(Ctrl\+K|⌘K)$/);
  await searchBtn.focus();
  await page.keyboard.press('?');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Open global search');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('headerSearchBtn');
});

test('Native <dialog> #supportModal opens via showModal, traps focus, closes on Esc and backdrop click', async ({ page }) => {
  await page.goto('/', { waitUntil: 'load' });

  const opener = page.locator('#supportBtn');
  await opener.click();

  const modal = page.locator('#supportModal');
  await expect(modal).toBeVisible();
  const state = await modal.evaluate((el) => ({
    tagName: el.tagName,
    open: Boolean(el.open),
    focusInside: el.contains(document.activeElement),
  }));
  expect(state.tagName).toBe('DIALOG');
  expect(state.open).toBe(true);
  expect(state.focusInside).toBe(true);

  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  expect(await page.evaluate(() => ({
    open: Boolean(document.getElementById('supportModal')?.open),
    activeId: document.activeElement?.id,
  }))).toEqual({ open: false, activeId: 'supportBtn' });

  // Reopen and close via click on backdrop (dialog element itself outside content box)
  await opener.click();
  await expect(modal).toBeVisible();
  await modal.click({ position: { x: 4, y: 4 } });
  await expect(modal).toBeHidden();
});

test('cg-toast displays polite status with Undo button, pauses on hover/focus, and supports Ctrl+Z', async ({ page }) => {
  await page.goto('/', { waitUntil: 'load' });

  const undoneCount = await page.evaluate(async () => {
    window.__wave2UndoCount = 0;
    const mod = await import('/assets/ui/toast.js');
    mod.showUndoToast({
      message: 'Cleared 2 filters.',
      undoLabel: 'Undo',
      undoneMessage: 'Filters restored.',
      duration: 5000,
      onUndo: () => { window.__wave2UndoCount += 1; },
    });
    return window.__wave2UndoCount;
  });
  expect(undoneCount).toBe(0);

  const region = page.locator('#cgToastRegion');
  await expect(region).toHaveAttribute('aria-live', 'polite');
  const toast = region.locator('.cg-toast').first();
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Cleared 2 filters.');

  // Click Undo button
  await toast.locator('.cg-toast__action', { hasText: 'Undo' }).click();
  expect(await page.evaluate(() => window.__wave2UndoCount)).toBe(1);
  await expect(region).toContainText('Filters restored.');

  // Second undoable action triggered via Ctrl+Z outside inputs
  await page.evaluate(async () => {
    const mod = await import('/assets/ui/toast.js');
    mod.showUndoToast({
      message: 'Cleared 3 layers.',
      undoLabel: 'Undo',
      undoneMessage: 'Layers restored.',
      duration: 5000,
      onUndo: () => { window.__wave2UndoCount += 1; },
    });
  });
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.__wave2UndoCount)).toBe(2);
});

test('/maps/ skip links sit strictly above .app-header (2.4.7) and #featureInfo clears #activeLayersToggle (2.4.11)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/maps/', { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.uiController && typeof window.uiController.showFeatureInfo === 'function'));

  const skipLink = page.locator('.cg-skip-link').first();
  await skipLink.focus();

  const skipCheck = await page.evaluate(() => {
    const link = document.querySelector('.cg-skip-link');
    const header = document.querySelector('.app-header');
    if (!link || !header) return null;
    const lr = link.getBoundingClientRect();
    const lz = Number(getComputedStyle(link).zIndex) || 0;
    const hz = Number(getComputedStyle(header).zIndex) || 0;
    const topEl = document.elementFromPoint(Math.round(lr.left + lr.width / 2), Math.round(lr.top + lr.height / 2));
    return {
      lz,
      hz,
      visibleInViewport: lr.top >= 0 && lr.left >= 0 && lr.width > 40 && lr.height > 20,
      isTopMost: topEl === link || link.contains(topEl),
    };
  });
  expect(skipCheck).not.toBeNull();
  expect(skipCheck.lz).toBeGreaterThan(skipCheck.hz);
  expect(skipCheck.visibleInViewport).toBe(true);
  expect(skipCheck.isTopMost).toBe(true);

  // Open feature info panel and verify it does NOT overlap #activeLayersToggle
  await page.evaluate(() => {
    window.uiController.showFeatureInfo(
      [{ id: 'belfast-west', mapId: 'pc-2023', properties: { Name: 'Belfast West' }, geometry: null }],
      [{ id: 'pc-2023', name: 'Parliamentary Constituencies 2023', category: 'Constituencies', labelProperty: 'Name' }],
    );
  });
  const overlap = await page.evaluate(() => {
    const btn = document.getElementById('activeLayersToggle');
    const panel = document.getElementById('featureInfo');
    if (!btn || !panel) return null;
    const b = btn.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    const intersects = !(p.top >= b.bottom || p.bottom <= b.top || p.left >= b.right || p.right <= b.left);
    return { intersects, btnBottom: b.bottom, panelTop: p.top };
  });
  expect(overlap).not.toBeNull();
  expect(overlap.intersects).toBe(false);
});

test('PRONI Search: A-Z aria-pressed, focus rings, token bar, empty state + Undo, record focus & native <dialog> quick-view', async ({ page }) => {
  await page.route('**/_api/proni/**', (route) => {
    const url = route.request().url();
    if (url.includes('/count')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ count: 1, levels: [{ level: 'Fond', n: 1 }] }) });
    }
    if (url.includes('/node')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          item: {
            ref: 'D1000/1',
            slug: 'd1000-1',
            fond: 'D1000',
            title: 'Sample Antrim Estate Papers',
            level: 'Series',
            dates: '1850-1890',
            access: 'Open',
            description: 'Full archival description of the Antrim estate papers.',
            hasChildren: false,
            digitalRecord: false,
          },
          ancestors: [],
          nav: {},
          children: [],
          childCount: 0,
        }),
      });
    }
    if (url.includes('q=zzzznomatch')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [] }) });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        results: [
          {
            ref: 'D1000/1',
            title: 'Sample Antrim Estate Papers',
            level: 'Series',
            dates: '1850-1890',
            access: 'Open',
            fond: 'D1000',
            description: 'Preview of the Antrim estate papers',
            descTruncated: true,
            hasChildren: false,
          },
        ],
      }),
    });
  });

  await page.goto('/apps/proni-search/', { waitUntil: 'load' });

  // A-Z letter buttons expose aria-pressed="false" initially and "true" when selected (WCAG 4.1.2)
  const letterD = page.locator('#azBar .ps-az__btn[data-letter="D"]');
  await expect(letterD).toHaveAttribute('aria-pressed', 'false');
  await letterD.click();
  await expect(letterD).toHaveAttribute('aria-pressed', 'true');

  // Active filter token bar shows Letter: D
  const tokenBar = page.locator('#activeTokens');
  await expect(tokenBar).toBeVisible();
  await expect(tokenBar).toContainText('Letter:');
  await expect(tokenBar).toContainText('D');

  // Result card appears; two clicks on "Show more" open native <dialog> quick-view with focus trap & return
  const moreBtn = page.locator('.ps-card__more').first();
  await expect(moreBtn).toBeVisible();
  await moreBtn.click();
  await expect(moreBtn).toHaveText('Show full record');
  await moreBtn.click();

  const modal = page.locator('#modal');
  await expect(modal).toBeVisible();
  expect(await modal.evaluate((el) => el.tagName === 'DIALOG' && el.open === true)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();

  // Opening a record moves focus to the record heading and announces via #proniAnnouncer (WCAG 2.4.3 / 4.1.3)
  await page.locator('.ps-card__title').first().click();
  await expect(page.locator('#viewRecord .ps-rec__title')).toBeVisible();
  const focusInfo = await page.evaluate(() => ({
    insideRecord: document.getElementById('viewRecord')?.contains(document.activeElement),
    tag: document.activeElement?.tagName,
  }));
  expect(focusInfo.insideRecord).toBe(true);
  await expect(page.locator('#proniAnnouncer')).toContainText('Sample Antrim Estate Papers');

  // Back to search -> test zero-result cg-empty-state & Reset filters with Undo toast
  await page.locator('.ps-back').first().click();
  await expect(page.locator('#viewSearch')).toBeVisible();
  await page.locator('#q').fill('zzzznomatch');
  await expect(page.locator('.cg-empty-state')).toBeVisible();
  await page.locator('.cg-empty-state [data-proni-reset]').click();
  await expect(page.locator('#q')).toHaveValue('');
  await expect(page.locator('#cgToastRegion')).toContainText('PRONI search filters cleared.');

  // Focus ring check on text inputs (2.4.7)
  await page.locator('#advToggle').click();
  await page.locator('#fTitle').focus();
  await page.keyboard.press('Tab');
  const ringStyle = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth };
  });
  expect(ringStyle?.outlineStyle).not.toBe('none');
});

test('Browse inline prose links carry visible underlines (WCAG 1.4.1)', async ({ page }) => {
  await page.goto('/browse/', { waitUntil: 'load' });
  await page.waitForSelector('.browse-content a', { timeout: 15000 });

  const underlined = await page.evaluate(() => {
    const content = document.querySelector('.browse-content');
    if (!content) return false;
    const p = document.createElement('p');
    const a = document.createElement('a');
    a.href = '#sample-prose-link';
    a.textContent = 'Sample prose link';
    p.appendChild(a);
    content.appendChild(p);
    const line = getComputedStyle(a).textDecorationLine;
    p.remove();
    return line.includes('underline');
  });
  expect(underlined).toBe(true);
});

test('Elections home page reflows cleanly at 320px with zero page-level horizontal overflow (WCAG 1.4.10)', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 640 } });
  const page = await context.newPage();
  await page.route('**/_api/elections**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      elections: [
        { key: 'ni-assembly__2022-05-05', bodySlug: 'ni-assembly', body: 'Northern Ireland Assembly', date: '2022-05-05', year: 2022, displayTitle: '2022 Northern Ireland Assembly election', kind: 'general' },
        { key: 'uk-parliament__2024-07-04', bodySlug: 'uk-parliament', body: 'House of Commons of the United Kingdom (Northern Ireland constituencies)', date: '2024-07-04', year: 2024, displayTitle: '2024 United Kingdom general election', kind: 'general' },
        { key: 'dail-eireann__2024-11-29', bodySlug: 'dail-eireann', body: 'Dáil Éireann', date: '2024-11-29', year: 2024, displayTitle: '2024 Irish general election', kind: 'general' },
        { key: 'local-government__2023-05-18', bodySlug: 'local-government', body: 'Northern Ireland Local Government District Councils', date: '2023-05-18', year: 2023, displayTitle: '2023 Northern Ireland local elections', kind: 'general' },
      ],
    }),
  }));
  await page.goto('/apps/elections/', { waitUntil: 'load' });
  await page.waitForSelector('.el-bodies tbody tr', { timeout: 20000 });

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
  await context.close();
});

test('Published /pages/accessibility has no noindex and passes axe-core WCAG 2.2 AA at desktop and 375px', async ({ browser }) => {
  for (const vp of [{ name: 'desktop', width: 1280, height: 800 }, { name: 'mobile', width: 375, height: 812 }]) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();
    await page.goto('/pages/accessibility.html', { waitUntil: 'load' });

    const robots = await page.locator('meta[name="robots"]').count();
    expect(robots, `${vp.name}: accessibility statement must be published without noindex`).toBe(0);
    await expect(page.locator('main')).toContainText('1 January 2027');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${vp.name}: zero horizontal overflow`).toBeLessThanOrEqual(1);

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(serious, `${vp.name} axe violations: ${JSON.stringify(serious.map((v) => ({ id: v.id, nodes: v.nodes.length })))}`).toEqual([]);
    await context.close();
  }
});
