const { test, expect } = require('./helpers/no-tile-network.cjs');

// The map pane's results for one area, on a phone (29 Dec 2026): the By Party table's last column
// was cut at the right edge where a party's name is long (379 px in 363), and the Nationalist Party
// was lilac here and green in Browse. Needs the records build; skips without it.

for (const width of [320, 375]) {
  test(`Derry Area A, 1973, at ${width} px: every column in the pane, the parties in their own colours`, async ({ page }) => {
    test.setTimeout(150000);
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/maps/');
    const ok = await page.evaluate(async () => (await fetch('/_api/elections?view=citations&key=local-government-local-government-districts__1973-05-30')).ok);
    test.skip(!ok, 'needs the records build for the elections API');
    await page.goto(`/maps/#${new URLSearchParams({ electionBody: 'Local Government Districts', electionDate: '1973-05-30', electionSelected: 'derry area a' })}`);
    const table = page.locator('#electionPaneContent .election-results-table--constituency-party').first();
    await expect(table).toBeAttached({ timeout: 90000 });
    await expect.poll(() => table.evaluate((t) => {
      const pane = /** @type {HTMLElement} */ (document.getElementById('electionPaneContent')).getBoundingClientRect();
      return Math.max(...[...t.querySelectorAll('th, td')].map((cell) => Math.round(cell.getBoundingClientRect().right - pane.right)));
    }), { message: 'px past the pane\'s right edge' }).toBeLessThanOrEqual(0);
    const party = table.locator('tbody tr', { hasText: /\bNat\b/ }).first();
    await expect(party).toBeAttached();
    expect(await party.innerHTML()).toMatch(/#32cd32|rgb\(50, 205, 50\)/i);
  });
}
