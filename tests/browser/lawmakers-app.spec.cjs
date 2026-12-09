// Lawmakers (site/apps/lawmakers/, at /lawmakers/; 28 Nov 2026). The page reads the speech search,
// the divisions, the People list and the elections through /_api; here every answer is a small
// fixture (page.route), so the spec runs the same with or without a records build or a speech
// database. Each view has a case (rule R12): the legislatures, a chamber, the speech search and a
// speech in its debate; plus a phone width.
const { test, expect } = require('./helpers/no-tile-network.cjs');

const CREDIT = { credit: 'Contains Oireachtas information licensed under the Oireachtas (Open Data) PSI Licence.', licence: 'Oireachtas (Open Data) PSI Licence', licenceUrl: 'https://www.oireachtas.ie/en/open-data/license/' };
const RESULT = (n, date) => ({
  id: `seanad/${date}/spk_${n}`, date, title: 'Neutrality: Motion', speaker: 'Alice-Mary Higgins', speakerKey: 'p108630', personId: 'p108630',
  personUrl: '/browse/#/persons/108630', party: 'Independent', constituency: 'National University of Ireland', lang: 'en', words: 12,
  snippet: `Permanent neutrality is part of our tradition (${n}).`, marks: [[10, 20]], url: `/lawmakers/seanad/speeches/${date}/spk_${n}`,
  sourceUrl: `https://www.oireachtas.ie/en/debates/debate/seanad/${date}/2/`,
});
const META = {
  body: 'seanad', first: '1922-12-11', last: '2026-10-22', speeches: 958034, words: 183805963, built: '2026-11-28',
  speakers: [{ key: 'p108630', name: 'Alice-Mary Higgins', personId: 'p108630', personUrl: '/browse/#/persons/108630', party: 'Independent', speeches: 1174, words: 261134, first: '2016-06-08', last: '2026-10-21' }],
  parties: [{ party: 'Independent', speeches: 1, words: 1, first: '1922-12-11', last: '2026-10-22' }],
  years: [{ year: 1922, speeches: 1, words: 1 }, { year: 2026, speeches: 1, words: 1 }], ...CREDIT,
};

async function routeApi(page) {
  const seen = [];
  await page.route('**/_api/**', async (route) => {
    const url = new URL(route.request().url());
    seen.push(url.pathname + url.search);
    const p = url.searchParams;
    /** @param {unknown} body */
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/_api/speeches/meta') return json(META);
    if (url.pathname === '/_api/speeches/search') {
      const offset = Number(p.get('offset') || 0);
      const rows = Array.from({ length: offset ? 5 : 21 }, (_, i) => RESULT(offset + i + 1, '2026-10-21'));
      return json({ body: 'seanad', query: p.get('q') || '', results: rows, count: rows.length, total: offset ? null : 25, totalCapped: false, limit: 20, offset, ...CREDIT });
    }
    if (url.pathname === '/_api/speeches/speech') {
      return json({ id: p.get('id'), body: 'seanad', date: '2026-10-21', title: 'Neutrality: Motion', sourceUrl: 'https://www.oireachtas.ie/en/debates/debate/seanad/2026-10-21/2/',
        speech: { ...RESULT(2, '2026-10-21'), role: '', text: 'Neutrality matters.' }, truncated: false, ...CREDIT,
        section: [1, 2, 3].map((n) => ({ ...RESULT(n, '2026-10-21'), role: '', text: n === 2 ? 'Permanent neutrality is part of our tradition.\nA second paragraph.' : `Speech ${n}.` })) });
    }
    if (url.pathname === '/_api/votes') {
      return json({ body: p.get('body'), year: p.get('year') ? Number(p.get('year')) : null, offset: Number(p.get('offset') || 0), limit: 50, total: 120,
        divisions: [{ id: 'oireachtas:seanad/27/2026-10-20/vote_1', date: '2026-10-20', number: 'vote_1', title: 'Employment Equality Bill 2026', question: 'Amendment put:', result: 'Lost', ayes: 8, noes: 24 }],
        years: [{ year: 2025, divisions: 111 }, { year: 2026, divisions: 112 }] });
    }
    if (url.pathname === '/_api/persons') {
      return json({ persons: [{ id: 'person:108630', slug: 'alice-mary-higgins-108630', type: 'person', title: 'Alice-Mary Higgins', name: 'Alice-Mary Higgins',
        browseUrl: '/browse/persons/alice-mary-higgins-108630', elections: [{ key: 'seanad-eireann__2025-01-29', date: '2025-01-29', elected: true, party: 'Independent', constituency: 'National University of Ireland' }] }],
      total: 60, count: 1, limit: 50, offset: Number(p.get('offset') || 0), applied: { filters: ['body', 'elected'], sort: 'lastYear' } });
    }
    if (url.pathname === '/_api/elections') {
      return json({ count: 2, elections: [
        { key: 'seanad-eireann__2020-03-30', body: 'Seanad Éireann', bodySlug: 'seanad-eireann', displayTitle: '2020 Seanad election', date: '2020-03-30', year: 2020, kind: 'general' },
        { key: 'seanad-eireann__2025-01-29', body: 'Seanad Éireann', bodySlug: 'seanad-eireann', displayTitle: '2025 Seanad election', date: '2025-01-29', year: 2025, kind: 'general' }] });
    }
    return json({ error: 'not mocked' }, 404);
  });
  return seen;
}

test.describe('Lawmakers', () => {
  test('the legislatures, each with its page', async ({ page }) => {
    await routeApi(page);
    await page.goto('/lawmakers/');
    await expect(page.locator('h1')).toHaveText('Lawmakers');
    await expect(page.locator('.lm-chambers > li')).toHaveCount(6);
    await page.locator('.lm-chambers a', { hasText: 'Seanad Éireann' }).click();
    await expect(page).toHaveURL(/\/lawmakers\/seanad\/$/);
    await expect(page.locator('h1')).toHaveText('Seanad Éireann');
  });

  test('a chamber: holdings and rights, terms, members, divisions paged and by year, words', async ({ page }) => {
    const seen = await routeApi(page);
    await page.goto('/lawmakers/seanad/');
    await expect(page.locator('#lm-holdings')).toContainText('Oireachtas (Open Data) PSI Licence');
    await expect(page.locator('[data-lm-slot="terms"] tbody tr')).toHaveCount(2);
    await expect(page.locator('[data-lm-slot="terms"] tbody tr').first()).toContainText('sitting');
    await expect(page.locator('[data-lm-slot="members"] a[href="/browse/persons/alice-mary-higgins-108630"]')).toBeVisible();
    await expect(page.locator('[data-lm-slot="divisions"] tbody tr')).toHaveCount(1);
    await expect(page.locator('[data-lm-slot="divisions"] a[href^="/browse/#/divisions/"]')).toBeVisible();
    await page.locator('[data-lm-page="divisions"]', { hasText: 'Next' }).click();
    await expect.poll(() => seen.some((u) => u.includes('/_api/votes') && u.includes('offset=50'))).toBe(true);
    await page.selectOption('[data-lm-year]', '2025');
    await expect(page).toHaveURL(/year=2025/);
    await expect.poll(() => seen.some((u) => u.includes('/_api/votes') && u.includes('year=2025'))).toBe(true);
    await expect(page.locator('#lm-words form')).toHaveAttribute('action', '/lawmakers/seanad/words');
    await expect(page.locator('#lm-words a', { hasText: 'Open the word counts' })).toHaveAttribute('href', '/lawmakers/seanad/words');
  });

  test('a chamber without published text says so, and has no speech search', async ({ page }) => {
    await routeApi(page);
    await page.goto('/lawmakers/ni-assembly/');
    await expect(page.locator('#lm-holdings .cg-notice')).toContainText('Parliamentary copyright');
    await expect(page.locator('[data-lm-search]')).toHaveCount(0);
  });

  test('the speech search: results with marked snippets, filters in the address, more results', async ({ page }) => {
    const seen = await routeApi(page);
    await page.goto('/lawmakers/seanad/');
    await page.fill('#lm-speech-q', 'neutrality');
    await page.locator('[data-lm-search] button').click();
    await expect(page).toHaveURL(/\/lawmakers\/seanad\/speeches\?q=neutrality$/);
    await expect(page.locator('[data-lm-status]')).toHaveText('25 speeches match.');
    await expect(page.locator('.lm-result')).toHaveCount(20);
    await expect(page.locator('.lm-result mark').first()).toHaveText('neutrality');
    await expect(page.locator('.lm-credit')).toContainText('Contains Oireachtas information');
    await page.locator('[data-lm-more-button]').click();
    await expect(page.locator('.lm-result')).toHaveCount(25);
    await expect(page.locator('[data-lm-more-button]')).toHaveCount(0);
    await page.selectOption('select[name="speaker"]', 'p108630');
    await expect(page).toHaveURL(/speaker=p108630/);
    await expect.poll(() => seen.some((u) => u.startsWith('/_api/speeches/search') && u.includes('speaker=p108630'))).toBe(true);
    await page.selectOption('select[name="sort"]', 'relevance');
    await expect(page).toHaveURL(/sort=relevance/);
  });

  test('the speeches\' language is ?speech= in the address (the API keeps lang=); an old ?lang= link is read and rewritten', async ({ page }) => {
    const seen = await routeApi(page);
    await page.goto('/lawmakers/seanad/speeches?q=neutrality');
    await page.selectOption('select[name="speech"]', 'ga');
    await expect(page).toHaveURL(/\/lawmakers\/seanad\/speeches\?q=neutrality&speech=ga$/);
    await expect.poll(() => seen.some((u) => u.startsWith('/_api/speeches/search') && u.includes('lang=ga'))).toBe(true);
    // A link written before 29 Nov 2026: ?lang=ga meant the speeches' language.
    await page.goto('/lawmakers/seanad/speeches?q=neutrality&lang=ga');
    await expect(page).toHaveURL(/\/lawmakers\/seanad\/speeches\?q=neutrality&speech=ga$/);
    await expect(page.locator('select[name="speech"]')).toHaveValue('ga');
    await expect(page.locator('.lm-result')).toHaveCount(20);
  });

  test('a speech in its debate, marked, with the way back and the Official Report', async ({ page }) => {
    await routeApi(page);
    await page.goto('/lawmakers/seanad/speeches?q=neutrality');
    await page.locator('.lm-result__title').nth(1).click();
    await expect(page).toHaveURL(/\/lawmakers\/seanad\/speeches\/2026-10-21\/spk_2\?q=neutrality$/);
    await expect(page.locator('.lm-speech')).toHaveCount(3);
    const mine = page.locator('.lm-speech--this');
    await expect(mine).toBeFocused();
    await expect(mine.locator('mark')).toHaveText('neutrality');
    await expect(page.locator('a', { hasText: 'This debate in the Official Report' })).toHaveAttribute('href', /oireachtas\.ie/);
    await page.locator('a', { hasText: '← Back to the search' }).click();
    await expect(page).toHaveURL(/\/lawmakers\/seanad\/speeches\?q=neutrality$/);
  });

  test('an unknown address is not found', async ({ page }) => {
    await routeApi(page);
    await page.goto('/lawmakers/westminster/');
    await expect(page.locator('h1')).toHaveText('Not found');
  });

  test('at phone width the chamber page and the search fit without sideways scrolling', async ({ page }) => {
    await routeApi(page);
    await page.setViewportSize({ width: 375, height: 812 });
    for (const url of ['/lawmakers/', '/lawmakers/seanad/', '/lawmakers/seanad/speeches?q=neutrality']) {
      await page.goto(url);
      await expect(page.locator('h1')).toBeVisible();
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, url).toBeLessThanOrEqual(1);
    }
  });
});
