/**
 * Phelim Birch's page texts (owner approval, 18 Dec 2026; stream w59-pages): each rewritten page
 * shows his words, laid out as he asked, at a desktop width and at 375 px, with nothing wider
 * than the screen.
 *
 *   npx playwright test --config config/playwright.config.cjs phelim-pages.spec.cjs
 */
const { test, expect } = require('./helpers/no-tile-network.cjs');

const SIZES = [{ width: 1280, height: 900 }, { width: 375, height: 812 }];

/** @param {import('@playwright/test').Page} page */
async function noSidewaysScroll(page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'nothing is wider than the screen').toBeLessThanOrEqual(0);
}

for (const size of SIZES) {
  test.describe(`${size.width}px`, () => {
    test.use({ viewport: size });

    test('API: his text, laid out like Browse, no visible heading', async ({ page }) => {
      await page.goto('/pages/api.html');
      const h1 = page.locator('main h1');
      await expect(h1).toHaveText('Civgraph API');
      await expect(h1).toHaveClass(/visually-hidden/);
      await expect(page.locator('.hero')).toHaveCount(0);
      const main = page.locator('main');
      await expect(main).toContainText('Our API includes our map catalogue, elections, political parties/labels, registers of interests, parliamentary divisions/votes, our catalogued sources, our semantic graph, a map feature search and the Public Record Office of Northern Ireland eCatalogue.');
      await expect(main).toContainText('The API is currently in version 1, and will remain so unless a breaking change happens.');
      await expect(main.getByRole('link', { name: 'here' }).first()).toHaveAttribute('href', '/api/v1/');
      await expect(main.getByRole('link', { name: 'here' }).nth(1)).toHaveAttribute('href', '/api/v1/openapi.json');
      const row = page.locator('.plain-row', { has: page.getByRole('heading', { name: 'Fair use' }) });
      await expect(row).toContainText('When using, please identify your client via User-Agent.');
      // The row's name beside its text on a desktop, above it on a phone.
      const [name, text] = await Promise.all([row.locator('h2').boundingBox(), row.locator('div').boundingBox()]);
      if (size.width > 640) expect(text?.x).toBeGreaterThan((name?.x || 0) + 100);
      else expect(text?.y).toBeGreaterThan(name?.y || 0);
      await noSidewaysScroll(page);
    });

    test('Apps: his text, four short cards, no Census Explorer card, no Open app buttons', async ({ page }) => {
      await page.goto('/apps/');
      await expect(page.locator('.page-lead')).toHaveText('This is our collection of “apps”, tools that make the job of finding information and civic documents easier.');
      const cards = page.locator('.apps-list > a.app-card');
      await expect(cards.locator('h2')).toHaveText(['Independent PRONI Search', 'Independent QUB Library Search', 'Lawmakers', 'Civgraph Elections']);
      expect(await cards.evaluateAll((els) => els.map((a) => a.getAttribute('href')))).toEqual(['/proni', '/qub', '/lawmakers/', '/elections/']);
      await expect(cards.locator('.app-card__desc')).toHaveText([
        'A fast way to search the Public Record Office of Northern Ireland’s eCatalogue.',
        'A fast way to search for items relating to Irish civic history held in Queen’s University Belfast Library.',
        'The makeup, speeches and discussions of Irish and British legislatures.',
        'Detailed Irish election results.',
      ]);
      await expect(page.locator('main')).not.toContainText('Open app');
      await expect(page.locator('main a[href="/pages/census-explorer"]')).toHaveCount(0);
      // Short cards: none is taller than a few lines of text.
      for (const box of await cards.evaluateAll((els) => els.map((a) => a.getBoundingClientRect().height))) {
        expect(box).toBeLessThan(size.width > 640 ? 140 : 200);
      }
      await noSidewaysScroll(page);
    });

    test('Census Explorer keeps its own address', async ({ page }) => {
      const answer = await page.goto('/pages/census-explorer.html');
      expect(answer?.status()).toBe(200);
      await expect(page.locator('header.app-header')).toBeVisible();
    });
    test('Contact: a new page with his text, linked from the footer', async ({ page }) => {
      await page.goto('/pages/contact.html');
      await expect(page.locator('main h1')).toHaveText('Contact');
      const main = page.locator('main');
      await expect(main).toContainText('Any queries regarding the site or collaboration offers may be sent to site owner Scott Moore at scott@civgraph.net. Alternatively, he is available to contact on Twitter.');
      await expect(main).toContainText('Site writer and organiser Phelim Birch is available to contact on Bluesky or Twitter, and site designer Alessio Coci is available to contact via his website.');
      await expect(main.getByRole('link', { name: 'scott@civgraph.net' })).toHaveAttribute('href', 'mailto:scott@civgraph.net');
      await expect(main.getByRole('link', { name: 'Bluesky' })).toHaveAttribute('href', 'https://bsky.app/profile/phelimbirch.bsky.social');
      await expect(main.getByRole('link', { name: 'his website' })).toHaveAttribute('href', 'https://acoci.dev/');
      await expect(page.locator('footer .ftr__nav a[href="/pages/contact"]')).toHaveText('Contact');
      await noSidewaysScroll(page);
    });
    test('Support Us: the dialog shows his text', async ({ page }) => {
      await page.goto('/pages/api.html');
      const toggle = page.locator('.mobile-menu-toggle');
      if (await toggle.isVisible()) await toggle.click();
      await page.locator('#supportBtn').click();
      const dialog = page.locator('#supportModal');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.support-modal__message p')).toHaveText([
        'Support the work of myself and other contributors with a one-off tip, or a subscription of £5 a month, or £45 a year.',
        "I've gone out of pocket to put together Civgraph, through subscriptions to newspaper archives, buying a better computer to enable me to produce maps like the 1984 and 1972 council wards maps in digitised formats, and spending on tools to help me develop the website.",
        'With your support, I can cover the costs I incur month to month, work with volunteers to make a greater range of maps and data available and expand the features on the website.',
        "All support is appreciated, but if you can't help, don't worry - the content of the site will be free forever.",
      ]);
      await expect(dialog).toContainText('Tip me via Ko-fi');
      await expect(dialog).toContainText('Become a subscriber via Substack');
      await noSidewaysScroll(page);
    });
    test('Report a mistake: his form; the button opens an email written from the answers', async ({ page }) => {
      await page.goto('/pages/report.html');
      await expect(page.locator('main h1')).toHaveText('Report a mistake');
      await expect(page.locator('main .plain__lead')).toHaveText('Below is a form for reporting a mistake. Alternatively, you can directly reach out to the site owner at scott@civgraph.net.');
      const form = page.locator('form[data-mailto-form]');
      await expect(form.locator('label')).toHaveText(['Contact*', 'Mistake type*', 'Details*', 'Sources', 'Corrected file link']);
      await expect(form.locator('#report-type option')).toHaveText(['', 'Map', 'Demographic data', 'Election data', 'Other']);
      await expect(form.locator('.mailto-field__hint')).toHaveText('Describe the mistake, in as much or as little detail as you need');
      await expect(form.locator('.mailto-form__key')).toHaveText('*Required');
      const send = form.getByRole('link', { name: 'Report a correction' });
      // Nothing filled in: the click opens nothing and the browser points at the first empty field.
      await send.click();
      expect(await form.locator('#report-contact').evaluate((el) => el.matches(':invalid'))).toBe(true);
      expect(page.url()).toContain('/pages/report.html');
      await form.locator('#report-contact').fill('A reader');
      await form.locator('#report-type').selectOption('Map');
      await form.locator('#report-details').fill('The 1984 ward of X is drawn too far north.');
      const href = await send.getAttribute('href');
      expect(href).toBe('mailto:scott@civgraph.net?subject=Civgraph%20correction&body='
        + encodeURIComponent('Contact\nA reader\n\nMistake type\nMap\n\nDetails\nThe 1984 ward of X is drawn too far north.'));
      // No answer ever goes into the page's own address.
      expect(page.url()).not.toContain('reader');
      await noSidewaysScroll(page);
    });

    test('Submission: his form; the labelling and map(s) fields show only for their types', async ({ page }) => {
      await page.goto('/pages/submit.html');
      await expect(page.locator('main h1')).toHaveText('Submission');
      const form = page.locator('form[data-mailto-form]');
      const label = form.locator('.mailto-field', { has: page.locator('#submit-label') });
      const maps = form.locator('.mailto-field', { has: page.locator('#submit-maps') });
      await expect(label).toBeHidden();
      await expect(maps).toBeHidden();
      await form.locator('#submit-type').selectOption('Map');
      await expect(label).toBeVisible();
      await expect(label.locator('label')).toHaveText('What attribute should be used for labeling? Please give answers for English, Irish and Ulster-Scots if applicable.');
      await expect(maps).toBeHidden();
      await form.locator('#submit-type').selectOption('Election data');
      await expect(label).toBeHidden();
      await expect(maps).toBeVisible();
      await expect(maps.locator('label')).toHaveText('What map(s) should your submission use?*');
      await expect(form.locator('#submit-place option')).toHaveText(['', 'Republic of Ireland', 'Northern Ireland', 'Both']);
      const answers = { '#submit-contact': 'A reader', '#submit-title': 'Results', '#submit-description': 'Ward results', '#submit-sources': 'A newspaper', '#submit-date': '1973', '#submit-creator': 'A reader', '#submit-section': 'Elections', '#submit-maps': 'Wards 1973' };
      for (const [sel, value] of Object.entries(answers)) await form.locator(sel).fill(value);
      await form.locator('#submit-place').selectOption('Northern Ireland');
      const body = decodeURIComponent(String((await form.getByRole('link', { name: 'Submit a map' }).getAttribute('href')) || '').split('&body=')[1] || '');
      expect(body).toContain('Submission type\nElection data');
      expect(body).toContain('What map(s) should your submission use?\nWards 1973');
      expect(body).not.toContain('labeling');
      await noSidewaysScroll(page);
    });

    test('the footer and Contact lead to the two forms', async ({ page }) => {
      await page.goto('/pages/contact.html');
      await expect(page.locator('footer .ftr__nav').getByRole('link', { name: 'Submit a map' })).toHaveAttribute('href', '/pages/submit');
      // In place of How to cite (owner, 23 Dec 2026).
      await expect(page.locator('footer .ftr__nav').getByRole('link', { name: 'Report a mistake' })).toHaveAttribute('href', '/pages/report');
      await expect(page.locator('footer')).not.toContainText('How to cite');
      await expect(page.locator('main').getByRole('link', { name: 'submitting data/a map to the site' })).toHaveAttribute('href', '/pages/submit');
      await expect(page.locator('main').getByRole('link', { name: 'reporting mistakes' })).toHaveAttribute('href', '/pages/report');
    });
    test('Home: his text, three buttons, four figures, the byline', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('.hero h1')).toHaveText('Joining up the data on Ireland’s history, geography, politics and demographics.');
      await expect(page.locator('.hero .lede')).toHaveText('Our site features a vast collection of maps, election and demographic data, profiles for people and political parties, apps for finding information and more. Everything is free to view and download.');
      await expect(page.locator('.shot-hero figcaption')).toHaveText('A map of Northern Ireland’s 1984 electoral wards, one of over 100 maps our team has custom-made for this site. From here, you can view more information on the wards and how their boundaries were drawn, see changes made from earlier/later boundaries or overlay any other map from our collection.');
      await expect(page.locator('.stats .stat__l')).toHaveText(['maps', 'statistical tables', 'elections & referendums', 'election candidates']);
      expect(await page.locator('.stats .stat__n').evaluateAll((els) => els.map((el) => el.getAttribute('data-stat')))).toEqual(['publicMaps', 'statistics', 'elections', 'candidates']);
      const main = page.locator('main');
      await expect(main.locator('h2')).toHaveText(['Why Civgraph exists']);
      await expect(main).toContainText('Site founder and owner Scott Moore has been posting maps and graphics to Twitter for years');
      await expect(main).toContainText('Civgraph exists as a solution to these issues, and is firmly a cross-border project.');
      // The section fades in when it is scrolled to (09-animations.js), and is hidden until then: go to it as a reader does.
      await main.locator('section .cta-row').scrollIntoViewIfNeeded();
      await expect(main.getByRole('link', { name: 'Our about page' })).toHaveAttribute('href', '/pages/about');
      await expect(main.locator('.byline')).toHaveText('(Written by Phelim Birch, based on a May 2025 blog post by Scott Moore)');
      await expect(main.locator('.byline a')).toHaveAttribute('href', 'https://scottmoore.xyz/p/ive-made-100-historic-ni-maps-available');
      await main.locator('.byline').scrollIntoViewIfNeeded();
      await expect(main.locator('.byline')).toBeVisible();
      for (const gone of ['Start anywhere', 'Where it comes from', 'Contribute', 'Spotted something wrong?']) await expect(main.getByRole('heading', { name: gone })).toHaveCount(0);
      await noSidewaysScroll(page);
    });
    test('Browse: his line, his sections with their descriptions, no category lists', async ({ page }) => {
      await page.goto('/browse/');
      await expect(page.locator('.browse-portal-section').first()).toBeVisible({ timeout: 20000 });
      await expect(page.locator('.browse-hero .browse-description')).toHaveText('This is our entire collection of data and information. You can search it above or browse by category below.');
      await expect(page.locator('.browse-hero .browse-description')).toBeVisible();
      await expect(page.locator('h1.browse-title')).toHaveClass(/visually-hidden/);
      await expect(page.locator('.browse-portal-section h2 > a > span:first-child')).toHaveText(['Maps', 'Statistical Tables', 'Elections', 'Political parties', 'Persons', 'Offices', 'Register of Interests', 'Books and Documents', 'PRONI Records']);
      await expect(page.locator('.browse-portal-links')).toHaveCount(0);
      await expect(page.locator('#portal-features')).toHaveCount(0);
      await expect(page.locator('#portal-maps > p')).toBeVisible();
      await expect(page.locator('#portal-maps > p')).toHaveText('Our collection of maps. Alternatively, you can view this collection on our Maps page.');
      await expect(page.locator('#portal-proni a[href="/proni"]')).toHaveText('Independent PRONI Search app');
      // Each section once: the side list of sections stays hidden on this page.
      await expect(page.locator('#portal-elections')).toHaveCount(1);
      expect(await page.locator('.browse-group-link:visible').count()).toBe(0);
      await noSidewaysScroll(page);
    });
    test('About: his text, the logo for a heading, his sections, the numbered steps, the citation of the day', async ({ page }) => {
      await page.goto('/pages/about.html');
      await expect(page.locator('h1')).toHaveText('About Civgraph');
      await expect(page.locator('h1 img')).toBeVisible();
      await expect(page.locator('main h2')).toHaveText(['Custom maps', 'Place names', 'Contributing', 'Citation', 'Licensing', 'Credits']);
      await expect(page.locator('#about p').first()).toContainText('Civgraph is a hub for civic data concerning Ireland');
      await expect(page.locator('#about .cta-row a')).toHaveText(['View our maps/data', 'Browse our catalogue', 'Use our apps']);
      await expect(page.locator('#contributing a[href="/pages/submit"]')).toHaveText('here');
      await expect(page.locator('#contributing a[href="/pages/report"]')).toHaveText('here');
      await expect(page.locator('#credits li')).toHaveCount(4);
      await expect(page.locator('nav.info-toc a')).toHaveText(['About Civgraph', 'Custom maps', 'Place names', 'Contributing', 'Credits', 'Citation', 'Licensing']);
      for (const id of await page.locator('nav.info-toc a').evaluateAll((els) => els.map((a) => a.getAttribute('href')))) await expect(page.locator(id)).toHaveCount(1);
      await expect(page.locator('#custom-maps ol.method-steps > li')).toHaveCount(4);
      const now = new Date();
      await expect(page.locator('#citation .cite-block')).toHaveText(new RegExp(`^Civgraph contributors \\(${now.getFullYear()}\\)\\. Civgraph: the civic record of Ireland\\. https://civgraph\\.net \\(accessed \\d{1,2} [A-Z][a-z]+ ${now.getFullYear()}\\)\\.$`));
      await expect(page.locator('#licensing > p').first()).toContainText('meaning you may use them so long as you give credit and note if you made any changes.');
      // The licence of each source is folded; a map page's link to one opens it.
      await expect(page.locator('#sources')).not.toHaveAttribute('open', '');
      await page.goto('/pages/privacy.html');
      await page.goto('/pages/about.html#standing-osni');
      await expect(page.locator('#standing-osni')).toBeInViewport();
      await expect(page.locator('a[href="/pages/status"]')).toHaveCount(0);
      await expect(page.locator('.stat-table, [data-stat]')).toHaveCount(0);
      await expect(page.locator('footer a[href="/pages/about#licence"]')).toHaveCount(1);
      await noSidewaysScroll(page);
    });
    test('404: the text says what happened and leads to Maps, Browse, Home and Contact', async ({ page }) => {
      await page.goto('/404.html');
      await expect(page.locator('main h1')).toHaveText('Error 404: Page not found');
      await expect(page.locator('main p')).toHaveText(['The current URL does not match any page on Civgraph. The page you’re looking for may have been moved or renamed, or you may have mistyped the URL. To find it, try using the search features on our Maps or Browse pages or return to our homepage.', 'If you reached this page from a link somewhere else on the site, please contact us to report the error.']);
      expect(await page.locator('main a').evaluateAll((els) => els.map((a) => a.getAttribute('href')))).toEqual(['/maps/', '/browse/', '/', '/pages/contact']);
      await noSidewaysScroll(page);
    });
    test('Footer: the Licence link is as light as the footer’s other links, in both themes', async ({ page }) => {
      for (const theme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        for (const url of ['/', '/pages/about.html', '/browse/']) {
          await page.goto(url);
          await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
          const colour = (/** @type {string} */ sel) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).color);
          await expect.poll(() => colour('.ftr__meta a'), { message: `${theme} ${url}` }).toBe(await colour('.ftr__nav a'));
        }
      }
    });
    test('Status: its address works, hidden from search engines, linked from no menu or footer', async ({ page }) => {
      const res = await page.goto('/pages/status.html');
      expect(res.status()).toBe(200);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
      await expect(page.locator('header a[href^="/pages/status"], footer a[href^="/pages/status"]')).toHaveCount(0);
      for (const url of ['/', '/pages/about.html']) {
        await page.goto(url);
        await expect(page.locator('a[href^="/pages/status"]')).toHaveCount(0);
      }
    });
  });
}
