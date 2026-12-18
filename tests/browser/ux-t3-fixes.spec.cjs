const { test, expect } = require('./helpers/no-tile-network.cjs');

// Guards for the UX-plan T3 items fixed on 2026-08-23. Each asserts the BEHAVIOUR the
// item described, not the presence of the code that implements it.

test('T3-01 · the map count is formatted and internal codes are gone', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 60000 });
  await page.waitForTimeout(2500);

  // The app's map total must equal the ONE stamped number, not a figure hard-coded here
  // -- a literal would just become a fourth answer to the same question. The rule
  // (visible, loadable, not a placeholder) lives in src/public-map.mjs and is stamped
  // into the render metadata by build-render-time-series-chains.mjs. The app writes it
  // to #filterStats (catalogue-list.js publicMapCount, ui-controller updateFilterStats).
  //
  // The rebuilt catalogue (src/catalogue/, at /maps since 2026-10-12) shows no grand total:
  // it counts the maps of the open section ("76 series, 324 maps in Boundaries."), the same
  // figure as that section's tab (QA 2026-11-11, M3). This spec used to read the first
  // "N maps" in the catalogue pane, which is now that section count, so it compared a
  // section with the whole (QA 11 Nov 2026). Both are checked, each against its own source.
  await page.waitForFunction(() => document.getElementById('catalogueFlatView')?.dataset.rendered === 'next', null, { timeout: 30000 });
  const stamped = await page.evaluate(() => window.__civgraphTest2.metadataService.metadata.publicMapCount);
  expect(stamped, 'publicMapCount should be stamped into the metadata').toBeGreaterThan(0);
  await expect(page.locator('#filterStats')).toHaveText(`${stamped.toLocaleString('en-GB')} maps`);

  const section = await page.evaluate(() => {
    const summary = document.querySelector('#catalogueFlatView .cn-summary--count')?.textContent || '';
    // Phelim Birch's count line since 18 Dec 2026: "76 series with 343 total maps".
    const match = summary.match(/series with ([\d,]+) total maps/);
    const tab = document.querySelector('#catalogueFlatView [data-cn-tab][aria-current="true"]');
    return {
      summary,
      shown: match?.[1] || null,
      label: match ? tab?.querySelector('.cn-tab__label')?.textContent?.trim() || null : null,
      tabLabel: tab?.querySelector('.cn-tab__label')?.textContent?.trim() || null,
      tabCount: tab?.querySelector('.cn-tab__count')?.textContent?.trim() || null,
      expected: (() => {
        const c = window.uiController._catalogueNext;
        return tab ? c.tabCounts()[tab.dataset.cnTab].toLocaleString('en-GB') : null;
      })()
    };
  });
  expect(section.shown, `a section count should be rendered: ${section.summary}`).toBeTruthy();
  expect(section.label).toBe(section.tabLabel);
  expect(section.shown).toBe(section.tabCount);
  expect(section.shown).toBe(section.expected);

  // Four figures unseparated read as a typo, which is what "1011 maps" did.
  const text = await page.locator('#catalogueFlatView').textContent();
  expect(text).not.toMatch(/\b\d{4,} maps/);

  // Bracketed internal codes leaked into the UI as literal text.
  const body = await page.locator('body').textContent();
  for (const code of ['[all]', '[com]', '[his]', '[gov]', '[svc]', '[geo]', '[built]', '[NI]', '[IE]', '[UK]', '[EU]']) {
    expect(body, `internal code ${code} is visible`).not.toContain(code);
  }
  // The facet groups PROVIDERS BY JURISDICTION -- its values are Northern Ireland,
  // Ireland, United Kingdom, European Union -- so "Filter by Provider" named it wrongly.
  expect(body).not.toContain('Filter by Provider');
  // The only Americanism, and the accent that was missing from Dail Eireann.
  expect(body).not.toContain('Organizations');
  expect(body).not.toContain('Dáil Eireann');
});

test('T3-06 · the support modal traps focus, inerts the background, and restores focus', async ({ page }) => {
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.app, null, { timeout: 60000 });
  await page.waitForTimeout(2000);

  const opener = page.locator('#supportBtn');
  if (!(await opener.count()) || !(await opener.isVisible())) test.skip(true, 'support button not present on this viewport');

  await opener.click();
  await expect(page.locator('#supportModal')).not.toHaveClass(/hidden/);

  const state = await page.evaluate(() => {
    const modal = document.getElementById('supportModal');
    return {
      focusInside: modal.contains(document.activeElement),
      // aria-modal="true" PROMISES the background is inert. Before this fix nothing
      // implemented that, so the promise was simply false.
      backgroundInert: [...document.body.children]
        .filter((el) => el !== modal)
        .every((el) => el.getAttribute('aria-hidden') === 'true'),
    };
  });
  expect(state.focusInside, 'focus should move into the dialog on open').toBe(true);
  expect(state.backgroundInert, 'background should be aria-hidden while the modal is open').toBe(true);

  // Tab must wrap inside the dialog rather than walking out into the page behind.
  for (let i = 0; i < 12; i += 1) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.getElementById('supportModal').contains(document.activeElement))).toBe(true);

  await page.keyboard.press('Escape');
  await expect(page.locator('#supportModal')).toHaveClass(/hidden/);

  const after = await page.evaluate(() => ({
    restored: document.activeElement?.id || document.activeElement?.tagName,
    backgroundRestored: [...document.body.children]
      .filter((el) => el.id !== 'supportModal')
      .every((el) => !el.hasAttribute('aria-hidden')),
  }));
  expect(after.restored, 'focus should return to the opener, not <body>').toBe('supportBtn');
  expect(after.backgroundRestored).toBe(true);
});

test('T3-07 · a hidden layer looks hidden, and reorder works from the keyboard', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/maps/');
  await page.waitForFunction(() => window.__civgraphTest2?.metadataService?.layers?.length, null, { timeout: 60000 });

  await page.evaluate(async () => {
    const app = window.__civgraphTest2.app;
    await app.loadMap('provinces-1955');
    await app.loadMap('counties-ireland-1955');
    app.updateActiveLayers();
  });
  // The Active Layers panel must be OPEN for its rows to exist -- the same thing that
  // made an earlier drag test look like a broken feature.
  await page.locator('#activeLayersToggle').click({ timeout: 20000 }).catch(() => {});
  await page.waitForSelector('#activeLayersList .active-layer-item[data-map-id]', { timeout: 30000 });

  // Opacity inputs had a <label> beside them with no `for`, so it named nothing and each
  // control reached a screen reader as an unlabelled edit box.
  const unnamedInputs = await page.evaluate(() =>
    [...document.querySelectorAll('#activeLayersList input[type="range"], #activeLayersList input[type="number"]')]
      .filter((el) => !el.getAttribute('aria-label'))
      .length);
  expect(unnamedInputs).toBe(0);

  // Hidden and visible rows were identical apart from a `title` nobody sees.
  const before = await page.evaluate(() => {
    const row = document.querySelector('#activeLayersList .active-layer-item[data-map-id]');
    return { id: row.dataset.mapId, badge: !!row.querySelector('.active-layer-item__hidden-badge') };
  });
  expect(before.badge).toBe(false);
  await page.locator(`#activeLayersList .active-layer-item[data-map-id="${before.id}"] .visibility-btn`).click();
  await expect(page.locator(`#activeLayersList .active-layer-item[data-map-id="${before.id}"] .active-layer-item__hidden-badge`)).toHaveCount(1);
  await expect(page.locator(`#activeLayersList .active-layer-item[data-map-id="${before.id}"] .visibility-btn`)).toHaveAttribute('aria-pressed', 'true');

  // WCAG 2.1.1: reordering was reachable only by dragging a 16px handle.
  const order = () => page.evaluate(() =>
    [...document.querySelectorAll('#activeLayersList .active-layer-item[data-map-id]')].map((r) => r.dataset.mapId));
  const start = await order();
  await page.locator(`#activeLayersList .active-layer-item[data-map-id="${start[0]}"]`).focus();
  await page.keyboard.press('ArrowDown');
  // The move re-renders the panel after the map reorders its layers, which is not instant.
  // A fixed 600 ms wait read the old order whenever the machine was busy (it failed under a
  // full suite run and passed alone), so this retries until the rows have swapped. A reorder
  // that never happens still fails, at the 10 s timeout.
  await expect.poll(async () => (await order()).slice(0, 2), { timeout: 10000 }).toEqual([start[1], start[0]]);
});

test('T3-08 · duplicate election column names are disambiguated for assistive tech', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/#layers=election-dil-ireann-2024-11-29&lng=-8.12&lat=53.48&zoom=7.00');
  await page.waitForFunction(() => window.__civgraphTest2?.restorePromise, null, { timeout: 60000 });
  await page.evaluate(() => window.__civgraphTest2.restorePromise);
  await page.waitForSelector('#electionPaneContent th[data-leaf-col-idx]');

  const headers = await page.evaluate(() =>
    [...document.querySelectorAll('#electionPaneContent th[data-leaf-col-idx]')]
      .map((th) => ({ text: th.textContent.trim(), name: th.getAttribute('aria-label'), scope: th.getAttribute('scope') })));

  // The changes sit beneath their values now, so no column is a bare "+/-" any more; the
  // visible leaves are still the compact "No." and "%", which repeat across groups.
  expect(headers.filter((h) => h.text.startsWith('+/-')).length).toBe(0);
  expect(headers.filter((h) => h.text.startsWith('No.')).length).toBeGreaterThan(1);
  // The ANNOUNCED name must be unique: three columns reading "No." told a screen-reader
  // user nothing about which was candidates, seats or votes.
  // Only the LEAF columns are group-qualified; # and Party are already unique and are
  // rendered by a different path, so assert on the ones this fix covers.
  const leaves = headers.filter((h) => h.name);
  expect(leaves.length).toBeGreaterThanOrEqual(5);
  expect(new Set(leaves.map((h) => h.name)).size).toBe(leaves.length);
  expect(leaves.every((h) => h.scope === 'col')).toBe(true);
});
