const { test, expect } = require('./helpers/no-tile-network.cjs');

/**
 * The cleaned names of the pre-1973 Northern Ireland council candidates (owner approval of
 * 28 Nov 2026): a person and a contest show the cleaned name, with the name as printed beside it
 * where that differs. John Glasgow (person 139462) is printed "J. Glasgow" at Tyrone County
 * Council's Cookstown division in 1952 (his forename filled from his own 1949 return there), and
 * "Mrs. J. Glasgow" at Cookstown Urban District in 1949 (a woman's title: never filled). His
 * address keeps the slug the person ids made. Run against the test server
 * (scripts/dev/test-server.py) over the records build; without one the routes answer 404 and the
 * tests are skipped.
 *
 *   npx playwright test --config config/playwright.config.cjs <this file>
 */
const { BASE } = require('./helpers/base-url.cjs');

const PERSON = '/browse/persons/j-glasgow-139462';

test('a person shows the cleaned name, and each name as printed where it differs', async ({ page, request }) => {
  const probe = await request.get(`${BASE}/_api/persons?slug=j-glasgow-139462`);
  test.skip(!probe.ok(), 'no records build behind the test server');
  await page.goto(`${BASE}${PERSON}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/John Glasgow/, { timeout: 20_000 });
  const contests = page.locator('#browseResults');
  await expect(contests).toContainText('(as printed: Mrs. J. Glasgow)');
  await expect(contests).not.toContainText('(as printed: John Glasgow)');
});

test('a contest names its candidates by the cleaned name, with the printed form beside it', async ({ page, request }) => {
  const probe = await request.get(`${BASE}/_api/persons?slug=j-glasgow-139462`);
  test.skip(!probe.ok(), 'no records build behind the test server');
  await page.goto(`${BASE}/browse/#/elections/tyrone-county-council-1952-06-05-cookstown`);
  const result = page.locator('.browse-contest, #browseResults');
  await expect(result.first()).toContainText('John Glasgow', { timeout: 20_000 });
  await expect(result.first()).toContainText('(as printed:');
});
