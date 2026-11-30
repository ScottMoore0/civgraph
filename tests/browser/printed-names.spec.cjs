const { test, expect } = require('./helpers/no-tile-network.cjs');

/**
 * The cleaned names of the pre-1973 Northern Ireland council candidates (owner approval of
 * 28 Nov 2026): a person and a contest show the cleaned name, with the name as printed beside it
 * where that differs. John Glasgow (person 139462) is printed "J. Glasgow" at Tyrone County
 * Council's Cookstown division in 1952 (his forename filled from his own 1949 return there), and
 * "Mrs. J. Glasgow" at Cookstown Urban District in 1949 (a woman's title: never filled). His
 * address keeps the slug the person ids made. The pages are the server-rendered record pages
 * (Browse phase 2). Run against the test server (scripts/dev/test-server.py) over the records
 * build; without one the tests are skipped.
 *
 *   npx playwright test --config config/playwright.config.cjs printed-names.spec.cjs
 */
const { BASE } = require('./helpers/base-url.cjs');

const PERSON = '/browse/persons/j-glasgow-139462';
const CONTEST = '/browse/elections/tyrone-county-council-1952-06-05-cookstown';

test.describe.configure({ timeout: 120_000 });

test.beforeAll(async ({ request }) => {
  test.setTimeout(150_000);
  const probe = await request.get(`${BASE}${PERSON}`, { timeout: 120_000 });
  test.skip(probe.status() !== 200 || !(await probe.text()).includes('cg-record'), 'no records build with the phase-2 tables here');
});

test('a person shows the cleaned name, and each name as printed where it differs', async ({ page }) => {
  await page.goto(`${BASE}${PERSON}`, { timeout: 120_000 });
  await expect(page.locator('main#main-content h1')).toHaveText(/John Glasgow/);
  const career = page.locator('#career');
  await expect(career).toContainText('(as printed: Cookstown, J. Glasgow (U.))');
  // "Mrs. J. Glasgow" was split off to her own person (owner decision of 29 Nov 2026; person_id_kept_apart.csv).
  await expect(career).not.toContainText('Mrs. J. Glasgow');
  await expect(career).not.toContainText('(as printed: John Glasgow)');
});

test('a contest names its candidates by the cleaned name, with the printed form beside it', async ({ page }) => {
  await page.goto(`${BASE}${CONTEST}`, { timeout: 120_000 });
  const candidates = page.locator('#candidates');
  await expect(candidates).toContainText('John Glasgow');
  await expect(candidates).toContainText('(as printed: Cookstown, J. Glasgow (U.))');
  // The party's label as printed keeps its own column: the name's note is not a second one.
  await expect(candidates.locator('thead th').filter({ hasText: /^As printed$/ })).toHaveCount(1);
});
