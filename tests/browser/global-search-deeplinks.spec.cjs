/**
 * Browser verification for Global Search Command Palette, Citation Source Drawer,
 * and Cross-App Deep Links across Homepage, Browse, Maps and Elections:
 *   (a) Default OFF (no `?preview=search`): all three w96 surfaces stay completely hidden/disabled.
 *   (b) Opt-in ON (`?preview=search` or `localStorage['civgraph.preview.search'] === '1'`):
 *       all three w96 surfaces activate cleanly and work 100%; `?preview=0` disables & clears storage.
 *
 *   npx playwright test --config config/playwright.config.cjs tests/browser/global-search-deeplinks.spec.cjs
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');

const MOCK_FIND_RESPONSE = {
  q: 'Belfast',
  total: 6,
  counts: { persons: 2, elections: 1, maps: 1, constituencies: 1, parties: 1, sources: 1 },
  limit: 24,
  offset: 0,
  items: [
    { type: 'persons', slug: 'gerry-adams-27771', label: 'Gerry Adams', detail: 'Belfast West', yearFrom: 1982, yearTo: 2020 },
    { type: 'elections', slug: 'ni-assembly-2022', label: '2022 Northern Ireland Assembly election', detail: 'NI Assembly', yearFrom: 2022, yearTo: 2022 },
    { type: 'maps', slug: 'pc-2023', label: 'Parliamentary Constituencies 2023', detail: 'Northern Ireland', yearFrom: 2023, yearTo: null },
    { type: 'constituencies', slug: 'belfast-west', label: 'Belfast West', detail: 'Constituency', yearFrom: 1885, yearTo: 2024 },
    { type: 'parties', slug: 'alliance-party', label: 'Alliance Party', detail: 'Northern Ireland', yearFrom: 1970, yearTo: null },
    { type: 'sources', slug: 'eoni-2022', label: 'Electoral Office 2022 Return', detail: 'Official return', yearFrom: 2022, yearTo: 2022 },
  ],
};

const MOCK_SOURCE_DETAIL = {
  schemaVersion: 1,
  item: {
    slug: 'eoni-2022',
    title: 'Electoral Office 2022 Return',
    provider: ['Electoral Office for Northern Ireland'],
    dateDisplay: 'May 2022',
    category: 'Official returns',
    shortCitation: 'EONI, Assembly Election Results 2022.',
    originalUrl: 'https://www.eoni.org.uk/results-2022',
    archiveItemUrl: 'https://archive.org/details/eoni-2022',
    license: { name: 'OGL v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/' },
    referenceCount: 18,
  },
};

const PAGES = [
  { name: 'Homepage', url: '/' },
  { name: 'Browse', url: '/browse/' },
  { name: 'Maps', url: '/maps/' },
  { name: 'Elections', url: '/apps/elections/' },
];

function withPreview(url, value = 'search') {
  return `${url}${url.includes('?') ? '&' : '?'}preview=${value}`;
}

/* ==========================================================================
 * (a) DEFAULT OFF: all three w96 surfaces stay hidden and unbound
 * ========================================================================== */

for (const pageDef of PAGES) {
  test(`Default OFF: #headerSearchBtn is hidden and Ctrl+K does NOT open palette on ${pageDef.name}`, async ({ page }) => {
    await page.goto(pageDef.url, { waitUntil: 'load' });
    await expect(page.locator('#headerSearchBtn')).toBeHidden();

    await page.keyboard.press('Control+k');
    await expect(page.locator('#cgCommandPalette')).toHaveCount(0);
  });
}

test('Default OFF: citation links do NOT open cg-source-drawer and Map feature info omits w96 cross-app deep links', async ({ page }) => {
  await page.goto('/', { waitUntil: 'load' });

  // Inject a citation link & trigger; clicking when preview is OFF must NOT open cg-source-drawer
  await page.evaluate(() => {
    const a = document.createElement('a');
    a.id = 'testCitationLink';
    a.href = '#citation-target';
    a.setAttribute('data-source-slug', 'eoni-2022');
    a.setAttribute('data-source-title', 'Electoral Office 2022 Return');
    a.textContent = 'Electoral Office 2022 Return';
    document.querySelector('main')?.appendChild(a);
  });

  await page.locator('#testCitationLink').click();
  await expect(page.locator('#cgSourceDrawer')).toHaveCount(0);
  expect(page.url()).toContain('#citation-target');

  // Map feature inspection must NOT render .feature-info__cross-links or .cg-source-trigger by default
  await page.goto('/maps/', { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.uiController && typeof window.uiController.showFeatureInfo === 'function'));

  await page.evaluate(() => {
    window.uiController.showFeatureInfo(
      [
        {
          id: 'belfast-west',
          mapId: 'pc-2023',
          properties: { Name: 'Belfast West' },
          geometry: null,
        },
      ],
      [
        {
          id: 'pc-2023',
          name: 'Parliamentary Constituencies 2023',
          category: 'Constituencies',
          labelProperty: 'Name',
        },
      ],
    );
  });

  const panel = page.locator('#featureInfo');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.feature-info__cross-links')).toHaveCount(0);
  await expect(panel.locator('.cg-source-trigger')).toHaveCount(0);
});

/* ==========================================================================
 * (b) OPT-IN ON (?preview=search and localStorage['civgraph.preview.search'])
 * ========================================================================== */

for (const pageDef of PAGES) {
  test(`Opt-in ON (?preview=search): Global Search palette opens via Ctrl+K and header button on ${pageDef.name}`, async ({ page }) => {
    await page.route('**/_api/find**', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(MOCK_FIND_RESPONSE),
    }));

    await page.goto(withPreview(pageDef.url), { waitUntil: 'load' });
    await expect(page.locator('#headerSearchBtn')).toBeVisible();

    // Open via Ctrl+K
    await page.keyboard.press('Control+k');
    const dialog = page.locator('#cgCommandPalette');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'dialog');

    const input = page.locator('#cgCommandPaletteInput');
    await expect(input).toBeFocused();
    await input.fill('Belfast');

    // Grouped results render across categories
    await expect(dialog.locator('.cg-cmdk__group-heading')).toContainText([
      'People',
      'Elections',
      'Maps & Statistics',
      'Places & Areas',
      'Offices & Parties',
      'Sources & Archives',
      'Search across Civgraph & Archives',
    ]);

    // Direct jump links to PRONI, QUB, University Libraries and Maps
    await expect(dialog.locator('a[href="/apps/proni-search/?q=Belfast"]')).toBeVisible();
    await expect(dialog.locator('a[href="/apps/qub-catalogue/?q=Belfast"]')).toBeVisible();
    await expect(dialog.locator('a[href="/apps/library-search/?q=Belfast"]')).toBeVisible();
    await expect(dialog.locator('a[href="/maps/#q=Belfast"]')).toBeVisible();

    // Keyboard navigation updates aria-selected & aria-activedescendant
    const beforeId = await input.getAttribute('aria-activedescendant');
    await page.keyboard.press('ArrowDown');
    const afterId = await input.getAttribute('aria-activedescendant');
    expect(afterId).toBeTruthy();
    expect(afterId).not.toBe(beforeId);

    // Escape closes cleanly
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Header button also opens the palette
    await page.locator('#headerSearchBtn').click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
}

test('Opt-in ON via localStorage activates surfaces and ?preview=0 clears opt-in', async ({ page }) => {
  await page.goto('/', { waitUntil: 'load' });
  await page.evaluate(() => {
    localStorage.setItem('civgraph.preview.search', '1');
  });
  await page.reload({ waitUntil: 'load' });
  await expect(page.locator('#headerSearchBtn')).toBeVisible();

  // ?preview=0 disables immediately and clears localStorage
  await page.goto('/?preview=0', { waitUntil: 'load' });
  await expect(page.locator('#headerSearchBtn')).toBeHidden();
  const stored = await page.evaluate(() => localStorage.getItem('civgraph.preview.search'));
  expect(stored).toBeNull();
});

for (const theme of ['light', 'dark']) {
  test(`Opt-in ON (?preview=search): Global Search palette works in ${theme} mode on 375px mobile with zero overflow`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: theme });
    await context.addInitScript((t) => {
      try { localStorage.setItem('theme', t); } catch { /* ignore */ }
    }, theme);
    const page = await context.newPage();
    await page.route('**/_api/find**', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(MOCK_FIND_RESPONSE),
    }));

    await page.goto('/?preview=search', { waitUntil: 'load' });
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);

    const overflowBefore = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflowBefore).toBeLessThanOrEqual(1);

    await page.locator('#headerSearchBtn').click();
    const dialog = page.locator('#cgCommandPalette');
    await expect(dialog).toBeVisible();
    await page.locator('#cgCommandPaletteInput').fill('Belfast');
    await expect(dialog.locator('.cg-cmdk__option').first()).toBeVisible();

    const overflowOpen = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflowOpen).toBeLessThanOrEqual(1);

    const panelFits = await page.evaluate(() => {
      const panel = document.querySelector('.cg-cmdk__panel');
      if (!panel) return false;
      const rect = panel.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= window.innerWidth + 1;
    });
    expect(panelFits).toBe(true);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await context.close();
  });
}

test('Opt-in ON (?preview=search): Citation Source Drawer opens on citation click with licence, links and Browse source CTA', async ({ page }) => {
  await page.route('**/_api/sources**', (route) => {
    const url = route.request().url();
    if (url.includes('view=detail')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_SOURCE_DETAIL) });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sources: [MOCK_SOURCE_DETAIL.item], total: 1 }),
    });
  });

  await page.goto('/?preview=search', { waitUntil: 'load' });

  // Inject a representative citation trigger (same markup rendered in Browse, Elections and Maps)
  await page.evaluate(() => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'testCitationTrigger';
    btn.className = 'cg-source-trigger';
    btn.setAttribute('data-source-drawer', '');
    btn.setAttribute('data-source-slug', 'eoni-2022');
    btn.setAttribute('data-source-title', 'Electoral Office 2022 Return');
    btn.setAttribute('data-source-url', 'https://www.eoni.org.uk/results-2022');
    btn.textContent = 'Details';
    document.querySelector('main')?.appendChild(btn);
  });

  await page.locator('#testCitationTrigger').click();

  const drawer = page.locator('#cgSourceDrawer');
  await expect(drawer).toBeVisible();
  await expect(drawer).toHaveAttribute('role', 'dialog');
  await expect(drawer.locator('#cgSourceDrawerTitle')).toHaveText('Electoral Office 2022 Return');
  await expect(drawer.locator('.cg-source-drawer__licence')).toHaveText('OGL v3.0');
  await expect(drawer.locator('a[href="https://archive.org/details/eoni-2022"]')).toBeVisible();
  await expect(drawer.locator('a[href="/browse/sources/eoni-2022"]')).toContainText('View all records citing this source');

  // Closing with Esc keeps the reader on the same page
  const beforeUrl = page.url();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  expect(page.url()).toBe(beforeUrl);
});

test('Opt-in ON (?preview=search): Map feature inspection renders valid cross-app links to PRONI Search, Browse and Elections', async ({ page }) => {
  await page.goto('/maps/?preview=search', { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.uiController && typeof window.uiController.showFeatureInfo === 'function'));

  await page.evaluate(() => {
    window.uiController.showFeatureInfo(
      [
        {
          id: 'belfast-west',
          mapId: 'pc-2023',
          properties: { Name: 'Belfast West' },
          geometry: null,
        },
      ],
      [
        {
          id: 'pc-2023',
          name: 'Parliamentary Constituencies 2023',
          category: 'Constituencies',
          labelProperty: 'Name',
        },
      ],
    );
  });

  const panel = page.locator('#featureInfo');
  await expect(panel).toBeVisible();
  const hrefs = await panel.locator('.feature-info__cross-links a').evaluateAll((els) =>
    els.map((a) => ({ text: a.textContent, href: a.getAttribute('href') })),
  );

  expect(hrefs).toEqual([
    { text: 'Elections for Belfast West', href: '/elections/area/belfast-west/' },
    { text: 'Browse records', href: '/browse/?q=Belfast%20West' },
    { text: 'Search PRONI for Belfast West', href: '/apps/proni-search/?q=Belfast%20West' },
  ]);
});
