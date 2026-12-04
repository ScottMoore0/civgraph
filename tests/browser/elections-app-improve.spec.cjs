const { test, expect } = require('./helpers/no-tile-network.cjs');
const fs = require('fs');
const path = require('path');

// The Elections app's benchmark improvements (approved 29 Nov 2026; tmp/reviews/elections-benchmark-2026-11-29.md
// §4a), against the local records build (no outside network). Skipped without the records build.
const ROOT = path.join(__dirname, '..', '..');
const RECORDS = fs.existsSync(path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite'));
const EXTRACTS = fs.existsSync(path.join(ROOT, 'site', 'apps', 'elections', 'extracts', 'index.json'));
const ASSEMBLY_2022 = '/elections/northern-ireland-assembly-2022-05-05/';
const COMMONS_2024 = '/elections/house-of-commons-of-the-united-kingdom-2024-07-04/';

test.describe('Civgraph Elections: benchmark improvements', () => {
  test.skip(!RECORDS, 'needs the records build (npm run records:build)');

  test('I-1 an election: the ± seats bar, the designation blocks with their basis, and the seats that changed hands', async ({ page }) => {
    await page.goto(ASSEMBLY_2022);
    await expect(page.locator('[data-seat-change] svg')).toBeVisible();
    await expect(page.locator('[data-seat-change] svg')).toHaveAttribute('aria-label', /Change in seats by party since/);
    const blocks = page.locator('[data-designations] tbody tr');
    await expect(blocks.filter({ has: page.locator('th', { hasText: 'Unionist' }) }).locator('td').first()).toHaveText('37');
    await expect(blocks.filter({ has: page.locator('th', { hasText: 'Nationalist' }) }).locator('td').first()).toHaveText('35');
    await expect(blocks.filter({ has: page.locator('th', { hasText: 'Other' }) }).locator('td').first()).toHaveText('18');
    await expect(page.locator('[data-designations] .el-basis a')).toHaveAttribute('href', /legislation\.gov\.uk/);
    const hands = page.locator('[data-seat-hands]');
    await expect(hands).toBeVisible();
    await expect(hands).toContainText('Each contest whose seats by party differ');
    await expect(hands.locator('li').first()).toBeVisible();
    // Each changed contest links to its page.
    await expect(hands.locator('li a').first()).toHaveAttribute('href', /\/elections\/northern-ireland-assembly-2022-05-05\//);
  });

  test('I-1 a change of boundaries: seats against the notional result, labelled; none before 1998 for designations', async ({ page }) => {
    await page.goto(COMMONS_2024);
    const hands = page.locator('[data-seat-hands]');
    await expect(hands).toContainText('notional result');
    await expect(page.locator('[data-designations]')).toHaveCount(0);
    await page.goto('/elections/northern-ireland-assembly-1982-10-20/');
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('[data-designations]')).toHaveCount(0);
  });

  test('I-1 a contest: each party\'s share against the same contest last time, or the notional figure', async ({ page }) => {
    await page.goto(`${ASSEMBLY_2022}belfast-east/`);
    const change = page.locator('[data-contest-change]');
    await expect(change).toBeVisible();
    await expect(change.locator('table tbody tr').first()).toBeVisible();
    await expect(change).toContainText('against the same contest at');
    await page.goto(`${COMMONS_2024}belfast-south-and-mid-down/`);
    await expect(page.locator('[data-contest-change] table[data-notional]')).toBeVisible();
    await expect(page.locator('[data-contest-change]')).toContainText('an estimate');
  });

  test('I-2 a contest: where each candidate\'s votes went, by candidate and by party; pooled counts said so', async ({ page }) => {
    await page.goto(`${ASSEMBLY_2022}belfast-east/`);
    const went = page.locator('[data-votes-went]');
    await expect(went).toBeVisible();
    await expect(went.locator('details.el-went').first()).toHaveAttribute('open', '');
    await expect(went.locator('details.el-went summary').first()).toContainText("Naomi Long's surplus");
    await expect(went.locator('details.el-went').first().locator('tbody tr').first()).toBeVisible();
    // Closed entries open by their summary, with no script needed (native details).
    const second = went.locator('details.el-went').nth(1);
    await second.locator('summary').click();
    await expect(second.locator('table')).toBeVisible();
  });

  test('I-2 an election: the modelled transfers between parties, labelled as modelled, read when opened', async ({ page }) => {
    test.skip(!EXTRACTS, 'needs the extracts (npm run build:elections-app)');
    await page.goto(ASSEMBLY_2022);
    const model = page.locator('[data-model-transfers]');
    await expect(model).toBeVisible();
    await model.locator('summary').click();
    await expect(model.locator('table[data-modelled] tbody tr').first()).toBeVisible();
    await expect(model).toContainText('derived, not counted');
  });

  test('I-3 a body page: seats and turnout over time with their tables, and the governments formed, each sourced', async ({ page }) => {
    test.skip(!EXTRACTS, 'needs the extracts (npm run build:elections-app)');
    await page.goto('/elections/body/dail-eireann/');
    const seats = page.locator('[data-story-seats]');
    test.skip(!(await page.evaluate(async () => { const i = await (await fetch('/apps/elections/extracts/index.json')).json(); return Boolean(i.tables && i.tables.story); })), 'extracts built before the story table');
    await expect(seats.locator('svg.el-columns')).toBeVisible();
    await expect(seats.locator('.el-legend .cg-party').first()).toBeVisible();
    await expect(page.locator('[data-story-turnout] svg.el-line')).toBeVisible();
    const govs = page.locator('[data-story-governments] tbody tr');
    await expect(govs.filter({ hasText: '32nd Government' })).toContainText('Micheál Martin');
    await expect(govs.filter({ hasText: '32nd Government' }).locator('a[href*="oireachtas.ie"]').first()).toBeVisible();
    await expect(govs.filter({ hasText: '32nd Government' })).toContainText('2020 Irish general election');
    // The list of every election still follows.
    await expect(page.locator('ul.el-list li').first()).toBeVisible();
  });

  test('I-4 a contest on a phone: the header figures in two rows, and each candidate\'s party in the count a count at a time', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/elections/dail-eireann-2024-11-29/dublin-central/');
    const tiles = page.locator('dl.el-stats > div:not(.el-stats__wide)');
    await expect(tiles.first()).toBeVisible();
    const tops = await tiles.evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().top)))]);
    expect(tops.length).toBeLessThanOrEqual(2);
    await expect(page.locator('.el-stacked .el-stack-count').first().locator('.el-party-line .cg-party').first()).toBeVisible();
    // On a wide screen the same list reads as label and value, one a line.
    await page.setViewportSize({ width: 1280, height: 900 });
    // display: contents: each label and value are the grid's own cells, as before.
    await expect(tiles.first()).toHaveCSS('display', 'contents');
  });

  test('I-6 the records page: every list, each figure linked to its contest with its first source', async ({ page }) => {
    test.skip(!EXTRACTS, 'needs the extracts (npm run build:elections-app)');
    await page.goto('/elections/records/');
    await expect(page.locator('h1')).toHaveText('Closest results and records');
    await expect(page).toHaveTitle(/Closest results and records/);
    test.skip(await page.locator('.cg-notice--warning').count() > 0, 'extracts built before the records table');
    for (const key of ['closestLastSeats', 'narrowestMajorities', 'largestQuotas', 'smallestQuotas', 'mostCounts', 'mostCandidates', 'highestTurnout', 'lowestTurnout', 'longestCareers']) {
      await expect(page.locator(`[data-record="${key}"] tbody tr`).first()).toBeVisible();
    }
    await expect(page.locator('[data-record="closestLastSeats"] tbody tr').first().locator('th a').first()).toHaveAttribute('href', /^\/elections\/[^/]+\/[^/]+\/$/);
    await expect(page.locator('a[data-tab="records"]')).toHaveAttribute('aria-current', 'page');
  });

  test('I-5 links out: the official result volume on the election and contest pages, and the election literature of a contest (w40-leaflets)', async ({ page }) => {
    await page.goto('/elections/dail-eireann-1997-06-06/');
    await expect(page.locator('[data-result-volume] a')).toHaveAttribute('href', /^https:\/\/opac\.oireachtas\.ie\//);
    await page.goto('/elections/dail-eireann-1943-06-22/louth/');
    await expect(page.locator('.el-literature a').first()).toHaveAttribute('href', /irishelectionliterature\.com/);
    await expect(page.locator('.el-literature')).toContainText('Eoin O Coigligh');
    await expect(page.locator('h3:has-text("Election literature") + p')).toContainText('Irish Election Literature');
  });
});

