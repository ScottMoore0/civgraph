const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('./helpers/no-tile-network.cjs');

// The person page redesign (owner, 28 Nov 2026): the heading as a map's Details page has it, the
// four figures on one line, Party and Constituencies as a two-column list, a tighter Election
// history (votes and share in one column, dates as "05 Jun 2009", shorter election names, a sticky
// first column) and the record's ids in a footer, about half the height at the same text size; on
// a phone each election is a card. Party pages share the renderer. And the shared helper that flows
// a long, narrow list or table into side-by-side blocks (packages/ui/src/columns.mjs, cg-columns).
//
// Heights measured on 28 Nov 2026 before the redesign, at 1440x900 (pane 564px) and 375x812:
// Sorca Clarke 1,055px / 1,155px, Fidelma Bennett 747 / 784, Gerry Adams 2,328 / 2,470,
// Sinn Féin 11,776 / 11,940, Belfast West 5,743 / 5,852.
//
// Follow-up the same day: the history fits a 564px pane without scrolling sideways (Contest and
// Win became the Result's title and screen-reader text, a person's several parties are named in
// the Constituency cell, the votes column was "Votes · %"); a person's summary is in the heading's
// card, their latest party a link there; a party's and an area's cards keep the key figures
// (the rest stay in the row for a screen reader) and the party's candidates are cards too.
//
// Second follow-up the same day: the tables are drawn as the election pane's results tables, each
// header cell the trigger of its column's sort-and-filter menu (no separate buttons); votes and
// share are two columns again; a Party column with the party's colour in each row; dates in
// monospaced figures, every month three letters ("12 Sep 2002"); and the dates' source said by
// which dates there are ("Date of birth: ...", not "Born and died" for someone alive), citing
// the reference Wikidata gives.

const PERSON = (slug) => `/maps/#page=person:${slug}`;
const HISTORY = '[data-entity-table-id="catalogue-candidate-history-table"]';

/** Open a person page and wait for its history; skips without the records build. */
async function openPerson(page, slug) {
  await page.goto(PERSON(slug));
  const history = page.locator(HISTORY);
  await history.locator('tbody tr').first().waitFor({ timeout: 60000 }).catch(() => {});
  test.skip((await history.locator('tbody tr').count()) < 2, 'needs the records build for the person page');
  return history;
}

/** The page's height: the detail view's top to its last child's bottom. */
const pageHeight = (page) => page.evaluate(() => {
  const view = /** @type {HTMLElement} */ (document.getElementById('catalogueDetailView'));
  const top = view.getBoundingClientRect().top;
  return Math.round(Math.max(...[...view.children].map((child) => child.getBoundingClientRect().bottom)) - top);
});

/**
 * What a portrait adds to that height (w28-portraits, owner-approved 28 Nov 2026, landed after
 * the measurements below): its frame and credit line reach below the heading's own lines (name,
 * party and years, life dates), and the figures run under the credit (person-portraits.spec.cjs
 * holds that layout). 0 without a portrait. The height ceilings are the redesign's, held without it.
 */
const portraitAdds = (page) => page.evaluate(() => {
  const card = document.querySelector('#catalogueDetailView .catalogue-detail__card--portrait');
  if (!card) return 0;
  const bottom = (selector) => Math.max(0, ...[...card.querySelectorAll(selector)].map((el) => el.getBoundingClientRect().bottom));
  return Math.max(0, Math.round(bottom('.catalogue-detail__portrait .cg-portrait__frame, .catalogue-detail__portrait .cg-portrait__credit')
    - bottom('#catalogueDetailHeading, .catalogue-detail__date, .catalogue-detail__life')));
});

test.describe('person page, desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the heading, figures, facts, footer and a tighter history', async ({ page }) => {
    test.setTimeout(120000);
    const history = await openPerson(page, 'sorca-clarke-103707');
    const view = page.locator('#catalogueDetailView');
    const card = view.locator('.catalogue-detail__card');
    await expect(card.locator('#catalogueDetailHeading')).toHaveText('Sorca Clarke');
    await expect(card.locator('.catalogue-detail__date a[data-election-entity-detail-kind="party"]')).toHaveText('Sinn Féin');
    // The four figures, one line, in the heading; no big cards.
    await expect(card.locator('.catalogue-detail__figures dt')).toHaveText(['Contests', 'Won', 'Votes (1st pref.)', 'Constituencies']);
    const figureTops = await card.locator('.catalogue-detail__figure').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    expect(new Set(figureTops).size).toBe(1);
    await expect(view.locator('.catalogue-detail__metric-card')).toHaveCount(0);
    // Constituencies, Gender and Official records as a two-column list in the card (one party: the
    // heading's link says it, so no Party row). The gender is shown only with its sources, which
    // the footer names (owner, 28 Nov 2026: the official results and Wikidata for her).
    await expect(card.locator('.catalogue-detail__facts > dt')).toHaveText(['Constituencies', 'Gender', 'Official records']);
    await expect(card.locator('.catalogue-detail__facts > dd').nth(1)).toHaveText('Female');
    await expect(view.locator('.catalogue-detail__footer .catalogue-detail__note', { hasText: 'Gender:' })).toContainText('Wikidata, Q84729304');
    expect(await card.locator('.catalogue-detail__facts').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(2);
    // The ids in a small footer, folded.
    const footer = view.locator('.catalogue-detail__footer');
    await expect(footer.locator('details > summary')).toHaveText('Technical details');
    await expect(footer.locator('details')).not.toHaveAttribute('open', '');
    await expect(footer.locator('dt')).toHaveText(['Person ID', 'Record']);
    await expect(view.locator('.catalogue-detail__browse-link')).toHaveAttribute('href', /\/browse\/persons?\//);

    // The history: a Party column, votes and share in two, dates as shown, shorter names with the full one as title.
    const labels = await history.locator('thead th .election-th-label').allTextContents();
    expect(labels).toEqual(['Date', 'Election', 'Constituency', 'Party', 'Result', 'Votes', '%']);
    // The header cells are the menus' triggers: no buttons, each focusable, the share named in full.
    await expect(history.locator('thead button')).toHaveCount(0);
    for (const th of await history.locator('thead th').all()) {
      await expect(th).toHaveAttribute('tabindex', '0');
      await expect(th).toHaveAttribute('aria-haspopup', 'dialog');
    }
    await expect(history.locator('thead th[data-col="firstPrefPct"]')).toHaveAttribute('aria-label', 'Share (%). Sort and filter');
    // Contest and Win are the result's title, and read to a screen reader.
    // The source's own word comes first where the page's differs from it (entity-detail-data.mjs
    // normaliseStatus, M4): her 2009 row reads "Not elected", and has said "Excluded" in its count
    // since the Department's count sheets of the 2004-2019 local elections were imported (6 Dec 2026).
    await expect(history.locator('tbody td[data-col="status"] > span[title]').first()).toHaveAttribute('title', 'As the source puts it: Excluded. 1st contest (1st Local)');
    await expect(history.locator('tbody td[data-col="status"] .visually-hidden').nth(1)).toHaveText(': 2nd contest (2nd Local), 1st win (1st Local)');
    for (const text of await history.locator('tbody td[data-col="firstPref"]').allTextContents()) expect(text.trim()).toMatch(/^[\d,]+$/);
    for (const text of await history.locator('tbody td[data-col="firstPrefPct"]').allTextContents()) expect(text.trim()).toMatch(/^\d+\.\d%$/);
    // Three-letter months, in monospaced figures (the header too).
    for (const text of await history.locator('tbody td[data-col="date"]').allTextContents()) expect(text.trim()).toMatch(/^\d{2} [A-Z][a-z]{2} \d{4}$/);
    for (const cell of [history.locator('tbody td[data-col="date"]').first(), history.locator('thead th[data-col="date"]')]) {
      expect(await cell.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/mono/i);
    }
    expect(await history.locator('tbody td[data-col="electionDisplayName"]').first().evaluate((el) => getComputedStyle(el).fontFamily)).not.toMatch(/mono/i);
    // The party in each row: its short name with the full one as its title, a link to its page,
    // and its colour as a tab down the cell's edge, as in the results pane.
    const party = history.locator('tbody td[data-col="party"]').first();
    await expect(party.locator('a[data-election-entity-detail-kind="party"] abbr')).toHaveAttribute('title', 'Sinn Féin');
    await expect(party.locator('abbr')).toHaveText('SF');
    const tab = await party.evaluate((el) => getComputedStyle(el, '::before').backgroundColor);
    expect(tab).not.toBe('rgba(0, 0, 0, 0)');
    const elections = history.locator('tbody td[data-col="electionDisplayName"] a');
    for (const text of await elections.allTextContents()) expect(text.trim()).not.toMatch(/^\d{4} /);
    await expect(elections.first()).toHaveAttribute('title', /^2009 Irish local elections/);
    expect(await history.locator('tbody td').first().evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
    // The results pane's text size (0.76rem).
    expect(await history.locator('tbody td[data-col="constituency"]').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('12.16px');
    // The dates' source, said by which dates the record has: Sorca Clarke has a date of birth only.
    const lifeSource = view.locator('.catalogue-detail__footer [data-life-source]');
    await expect(lifeSource).toHaveCount(1);
    await expect(lifeSource).toHaveText(/^Date of birth: /);
    await expect(lifeSource).not.toContainText('death');

    // About half the height: 1,055px before (the portrait's own height apart).
    expect(await pageHeight(page) - await portraitAdds(page)).toBeLessThan(720);
  });

  test('the history fits the pane without scrolling sideways, several parties and all', async ({ page }) => {
    test.setTimeout(180000);
    for (const slug of ['sorca-clarke-103707', 'gerry-adams-27771', 'eamon-de-valera-112666', 'ian-paisley-48601']) {
      const history = await openPerson(page, slug);
      const sizes = await history.evaluate((table) => {
        const wrap = /** @type {HTMLElement} */ (table.closest('.catalogue-detail__table-wrap'));
        return { over: wrap.scrollWidth - wrap.clientWidth, width: wrap.clientWidth };
      });
      expect(sizes.width, slug).toBeLessThan(600);
      expect(sizes.over, slug).toBeLessThanOrEqual(1);
    }
    // Ian Paisley stood for more than one party: the Party column names each.
    const paisley = page.locator(HISTORY);
    const parties = new Set((await paisley.locator('tbody td[data-col="party"] abbr').allTextContents()).map((text) => text.trim()));
    expect(parties.size).toBeGreaterThan(1);
    // He has both dates: each is said with its source, or both on one line when they share one.
    const notes = await page.locator('#catalogueDetailView .catalogue-detail__footer [data-life-source]').allTextContents();
    expect(notes.length).toBeGreaterThan(0);
    if (notes.length === 1) expect(notes[0]).toMatch(/^Date of birth and date of death: /);
    else expect(notes.map((text) => text.split(':')[0])).toEqual(['Date of birth', 'Date of death']);
    // A Wikidata date names the work Wikidata cites, linked, and links the statement.
    await expect(page.locator('#catalogueDetailView [data-life-source] a[href*="wikidata.org/wiki/Q296597#P569"]')).toHaveCount(1);
  });

  test('a header cell opens its menu by click and by keyboard, and says how its column is sorted', async ({ page }) => {
    test.setTimeout(120000);
    const history = await openPerson(page, 'gerry-adams-27771');
    const votes = history.locator('thead th[data-col="firstPref"]');
    await votes.focus();
    await page.keyboard.press('Enter');
    const menu = page.locator('.election-filter-menu');
    await expect(menu.locator('.election-filter-menu__action')).toHaveText(['Sort Smallest to Largest', 'Sort Largest to Smallest', 'Reset Sort']);
    await menu.locator('[data-action="sort-desc"]').click();
    await expect(votes).toHaveAttribute('aria-sort', 'descending');
    await expect(votes.locator('[data-table-filter-sort-indicator]')).toHaveText('↓');
    await expect(votes).toHaveAttribute('aria-label', 'Votes, sorted descending. Sort and filter');
    // The Party column filters by the party's full name.
    await history.locator('thead th[data-col="party"]').click();
    await expect(page.locator('.election-filter-menu .election-filter-menu__value span').first()).toHaveText('Sinn Féin');
    // Escape closes it and gives the focus back to the header, as in the election pane.
    await page.keyboard.press('Escape');
    await expect(page.locator('.election-filter-menu')).toHaveCount(0);
    await expect(history.locator('thead th[data-col="party"]')).toBeFocused();
    // A click elsewhere closes it too.
    await history.locator('thead th[data-col="status"]').click();
    await expect(page.locator('.election-filter-menu')).toHaveCount(1);
    await page.locator('#catalogueDetailHeading').click();
    await expect(page.locator('.election-filter-menu')).toHaveCount(0);
  });

  test('a long career is less than half its old height, and the menus still sort', async ({ page }) => {
    test.setTimeout(120000);
    const history = await openPerson(page, 'gerry-adams-27771');
    expect(await history.locator('tbody tr').count()).toBe(15);
    // 2,328px before (the portrait's own height apart).
    expect(await pageHeight(page) - await portraitAdds(page)).toBeLessThan(1000);
    await history.locator('thead th[data-col="firstPref"]').click();
    await page.locator('.election-filter-menu [data-action="sort-desc"]').click();
    const shown = (await history.locator('tbody td[data-col="firstPref"]').allTextContents())
      .map((text) => Number(text.replace(/[^\d]/g, '')) || -1);
    expect(shown).toEqual([...shown].sort((a, b) => b - a));
  });

  test('a party page has the same heading and history treatment', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto('/maps/#page=party:sinn-fein');
    const history = page.locator('[data-entity-table-id="catalogue-party-history-table"]');
    await history.locator('tbody tr').first().waitFor({ timeout: 60000 }).catch(() => {});
    test.skip((await history.locator('tbody tr').count()) < 2, 'needs the records build for the party page');
    const view = page.locator('#catalogueDetailView');
    await expect(view.locator('#catalogueDetailHeading')).toHaveText('Sinn Féin');
    expect(await view.locator('.catalogue-detail__card .catalogue-detail__figure').count()).toBeGreaterThan(1);
    await expect(view.locator('.catalogue-detail__metric-card')).toHaveCount(0);
    const partyLabels = await history.locator('thead th .election-th-label').allTextContents();
    expect(partyLabels).toContain('Votes');
    expect(partyLabels).toContain('%');
    for (const text of (await history.locator('tbody td[data-col="electionDisplayName"] a').allTextContents()).slice(0, 20)) expect(text.trim()).not.toMatch(/^\d{4} /);
    await expect(page.locator('[data-entity-table-id="catalogue-party-candidates-table"] tbody tr').first()).toBeVisible({ timeout: 60000 });
  });
});

for (const theme of ['light', 'dark']) {
  test.describe(`person page, phone (${theme})`, () => {
    test.use({ viewport: { width: 375, height: 812 }, colorScheme: theme });

    test(`each election is a compact card (${theme})`, async ({ page }) => {
      test.setTimeout(120000);
      await page.addInitScript((value) => { try { localStorage.setItem('theme', value); } catch { /* private window */ } }, theme);
      const history = await openPerson(page, 'gerry-adams-27771');
      const rows = history.locator('tbody tr');
      expect(await rows.first().evaluate((el) => getComputedStyle(el).display)).toBe('flex');
      const heights = await rows.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
      for (const height of heights) expect(height).toBeLessThan(70);
      // Nothing runs off the side.
      const overflow = await history.evaluate((table) => {
        const wrap = /** @type {HTMLElement} */ (table.closest('.catalogue-detail__table-wrap'));
        return wrap.scrollWidth - wrap.clientWidth;
      });
      expect(overflow).toBeLessThanOrEqual(1);
      // The card: the date and result on its first line, the votes beside the election.
      const first = rows.first();
      const date = await first.locator('td[data-col="date"]').boundingBox();
      const status = await first.locator('td[data-col="status"]').boundingBox();
      expect(Math.abs((date?.y ?? 0) - (status?.y ?? 99))).toBeLessThan(6);
      expect(status?.x ?? 0).toBeGreaterThan((date?.x ?? 0) + 100);
      // Card text is not the card's background colour.
      const colours = await first.evaluate((tr) => [getComputedStyle(tr).backgroundColor, getComputedStyle(tr.cells[0]).color]);
      expect(colours[0]).not.toBe(colours[1]);
      // The party, with its colour, and the votes and share are on the card.
      for (const col of ['party', 'firstPref', 'firstPrefPct']) expect(await first.locator(`td[data-col="${col}"]`).evaluate((el) => el.getBoundingClientRect().width > 2), col).toBe(true);
      expect(await first.locator('td[data-col="party"]').evaluate((el) => getComputedStyle(el, '::before').backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
      // The header cells, a line above the cards, open the menus. With the header cell mid-screen
      // the menu fits on neither side of it: it stays in view and never under the site header
      // (its first rows had opened under the header).
      await history.locator('thead th[data-col="date"]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await history.locator('thead th[data-col="date"]').click();
      await expect(page.locator('.election-filter-menu [data-action="sort-desc"]')).toBeVisible();
      const [menuBox, siteHeaderBox] = await Promise.all([page.locator('.election-filter-menu').boundingBox(), page.locator('header.app-header').boundingBox()]);
      expect(menuBox && siteHeaderBox && menuBox.y >= siteHeaderBox.y + siteHeaderBox.height).toBe(true);
      expect(menuBox && menuBox.y + menuBox.height).toBeLessThanOrEqual(812);
      await page.locator('.election-filter-menu [data-action="sort-desc"]').click();
      await expect(rows.first().locator('td[data-col="date"]')).toHaveText('26 Feb 2016');
      // 2,470px before.
      expect(await pageHeight(page)).toBeLessThan(1400);
    });

    test(`a party's and an area's cards keep the key figures (${theme})`, async ({ page }) => {
      test.setTimeout(180000);
      await page.addInitScript((value) => { try { localStorage.setItem('theme', value); } catch { /* private window */ } }, theme);
      await page.goto('/maps/#page=party:sinn-fein');
      const party = page.locator('[data-entity-table-id="catalogue-party-history-table"]');
      await party.locator('tbody tr').first().waitFor({ timeout: 60000 }).catch(() => {});
      test.skip((await party.locator('tbody tr').count()) < 2, 'needs the records build for the party page');
      const candidates = page.locator('[data-entity-table-id="catalogue-party-candidates-table"] tbody tr');
      await candidates.first().waitFor({ timeout: 60000 });
      const card = party.locator('tbody tr').first();
      for (const col of ['date', 'electionType', 'electionDisplayName', 'firstPrefs', 'elected']) expect(await card.locator(`td[data-col="${col}"]`).evaluate((el) => el.getBoundingClientRect().width > 2), col).toBe(true);
      // The rest stay in the row, out of sight.
      expect(await card.locator('td[data-col="stood"]').evaluate((el) => el.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
      for (const height of await party.locator('tbody tr').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))) expect(height).toBeLessThan(70);
      expect(await candidates.first().evaluate((el) => getComputedStyle(el).display)).toBe('flex');
      // 11,940px before.
      expect(await pageHeight(page)).toBeLessThan(8000);

      await page.goto('/maps/#page=constituency:Belfast%20West');
      const area = page.locator('[data-entity-table-id="catalogue-constituency-history-table"]');
      await area.locator('tbody tr').first().waitFor({ timeout: 60000 });
      expect(await area.locator('tbody tr').first().evaluate((el) => getComputedStyle(el).display)).toBe('flex');
      // 5,852px before.
      expect(await pageHeight(page)).toBeLessThan(4500);
    });
  });
}

// The helper itself, in the page: packages/ui/src/columns.mjs has no imports, so its source is
// loaded as a script; its stylesheet is in the map app's bundle.
test.describe('cg-columns helper', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a long, narrow table flows into blocks with their own headers, and flows again after a sort and a resize', async ({ page }) => {
    test.setTimeout(90000);
    await page.goto('/maps/');
    await page.waitForFunction(() => [...document.styleSheets].some((sheet) => { try { return [...sheet.cssRules].some((rule) => String(/** @type {CSSStyleRule} */ (rule).selectorText || '').includes('.cg-columns')); } catch { return false; } }), null, { timeout: 60000 });
    const source = fs.readFileSync(path.join(__dirname, '..', '..', 'packages', 'ui', 'src', 'columns.mjs'), 'utf8').replace(/^export /gm, '');
    await page.addScriptTag({ content: `(() => {${source}\nwindow.__cgColumns = { planColumns, createTableFlow, takeProxyAnchor };})();` });
    const result = await page.evaluate(async () => {
      const { createTableFlow, takeProxyAnchor } = /** @type {any} */ (window).__cgColumns;
      const holder = document.createElement('div');
      holder.style.cssText = 'position:fixed;left:0;top:0;width:1000px;background:white;z-index:99999';
      holder.innerHTML = `<div class="block"><table><caption>Wards</caption><thead><tr><th>Ward <button type="button">sort</button></th></tr></thead><tbody>${Array.from({ length: 45 }, (_, i) => `<tr><td>Row ${i + 1}</td></tr>`).join('')}</tbody></table></div>`;
      document.body.appendChild(holder);
      const block = /** @type {HTMLElement} */ (holder.querySelector('.block'));
      const table = /** @type {HTMLTableElement} */ (holder.querySelector('table'));
      let anchor = null;
      const real = /** @type {HTMLButtonElement} */ (table.querySelector('thead button'));
      real.addEventListener('click', () => { anchor = takeProxyAnchor(real) || real; });
      const flow = createTableFlow(block, { table });
      const blocks = flow.update();
      const tables = [...holder.querySelectorAll('table')];
      const firsts = () => [...holder.querySelectorAll('table')].map((t) => t.tBodies[0]?.rows[0]?.textContent);
      const out = {
        blocks,
        grid: getComputedStyle(/** @type {HTMLElement} */ (holder.firstElementChild)).display,
        lefts: tables.map((t) => Math.round(t.getBoundingClientRect().left)),
        captions: tables.map((t) => t.caption?.textContent),
        heads: tables.map((t) => t.tHead?.textContent?.includes('Ward')),
        firsts: firsts(),
        counts: tables.map((t) => t.tBodies[0]?.rows.length),
        proxied: false,
        sorted: /** @type {Array<string | undefined>} */ ([]),
        narrow: 0,
        narrowRows: 0
      };
      /** @type {HTMLButtonElement} */ (tables[2]?.querySelector('thead button')).click();
      out.proxied = anchor !== null && anchor !== real && tables[2]?.contains(anchor) === true;
      // A sort rewrites the first table's rows; update() flows the new ones.
      table.tBodies[0].innerHTML = Array.from({ length: 45 }, (_, i) => `<tr><td>Row ${45 - i}</td></tr>`).join('');
      flow.update();
      out.sorted = firsts();
      // A narrow space: one block again, every row back in the one table.
      holder.style.width = '160px';
      await new Promise((resolve) => setTimeout(resolve, 300));
      out.narrow = holder.querySelectorAll('table').length;
      out.narrowRows = table.tBodies[0].rows.length;
      flow.destroy();
      holder.remove();
      return out;
    });
    expect(result.blocks).toBe(3);
    expect(result.grid).toBe('grid');
    expect(result.lefts[0]).toBeLessThan(result.lefts[1]);
    expect(result.lefts[1]).toBeLessThan(result.lefts[2]);
    expect(result.captions).toEqual(['Wards (rows 1 to 15 of 45)', 'Wards (rows 16 to 30 of 45)', 'Wards (rows 31 to 45 of 45)']);
    expect(result.heads).toEqual([true, true, true]);
    expect(result.firsts).toEqual(['Row 1', 'Row 16', 'Row 31']);
    expect(result.counts).toEqual([15, 15, 15]);
    expect(result.proxied).toBe(true);
    expect(result.sorted).toEqual(['Row 45', 'Row 30', 'Row 15']);
    expect(result.narrow).toBe(1);
    expect(result.narrowRows).toBe(45);
  });

  test('a header cell that is its own trigger passes clicks and Enter from a flowed copy', async ({ page }) => {
    test.setTimeout(90000);
    await page.goto('/maps/');
    await page.waitForFunction(() => [...document.styleSheets].some((sheet) => { try { return [...sheet.cssRules].some((rule) => String(/** @type {CSSStyleRule} */ (rule).selectorText || '').includes('.cg-columns')); } catch { return false; } }), null, { timeout: 60000 });
    const source = fs.readFileSync(path.join(__dirname, '..', '..', 'packages', 'ui', 'src', 'columns.mjs'), 'utf8').replace(/^export /gm, '');
    await page.addScriptTag({ content: `(() => {${source}
window.__cgColumns2 = { createTableFlow, takeProxyAnchor };})();` });
    const result = await page.evaluate(() => {
      const { createTableFlow, takeProxyAnchor } = /** @type {any} */ (window).__cgColumns2;
      const holder = document.createElement('div');
      holder.style.cssText = 'position:fixed;left:0;top:0;width:1000px;background:white;z-index:99999';
      holder.innerHTML = `<div class="block"><table><thead><tr><th data-table-menu-trigger="1" tabindex="0">Ward</th></tr></thead><tbody>${Array.from({ length: 45 }, (_, i) => `<tr><td>Row ${i + 1}</td></tr>`).join('')}</tbody></table></div>`;
      document.body.appendChild(holder);
      const table = /** @type {HTMLTableElement} */ (holder.querySelector('table'));
      const real = /** @type {HTMLElement} */ (table.querySelector('th'));
      /** @type {Array<boolean>} */
      const fromCopy = [];
      real.addEventListener('click', () => { const anchor = takeProxyAnchor(real); fromCopy.push(Boolean(anchor && anchor !== real)); });
      const flow = createTableFlow(/** @type {HTMLElement} */ (holder.querySelector('.block')), { table });
      flow.update();
      const copy = /** @type {HTMLElement} */ ([...holder.querySelectorAll('table')][1]?.querySelector('th'));
      copy.click();
      copy.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      flow.destroy();
      holder.remove();
      return fromCopy;
    });
    expect(result).toEqual([true, true]);
  });

  test('a long list flows into columns only when it is long and its box wide', async ({ page }) => {
    test.setTimeout(90000);
    await page.goto('/maps/');
    await page.waitForFunction(() => [...document.styleSheets].some((sheet) => { try { return [...sheet.cssRules].some((rule) => String(/** @type {CSSStyleRule} */ (rule).selectorText || '').includes('.cg-columns-list')); } catch { return false; } }), null, { timeout: 60000 });
    const lefts = await page.evaluate(() => {
      const make = (width, count) => {
        const list = document.createElement('ol');
        list.className = 'cg-columns-list';
        list.style.cssText = `position:fixed;left:0;top:0;width:${width}px;margin:0;padding:0;list-style:none;--cg-columns-width:10rem`;
        list.innerHTML = Array.from({ length: count }, (_, i) => `<li>Ward ${i + 1}</li>`).join('');
        document.body.appendChild(list);
        const xs = [...list.children].map((li) => Math.round(li.getBoundingClientRect().left));
        list.remove();
        return new Set(xs).size;
      };
      return { wideLong: make(900, 30), narrowLong: make(250, 30), wideShort: make(900, 20) };
    });
    expect(lefts).toEqual({ wideLong: 3, narrowLong: 1, wideShort: 1 });
  });
});
