const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('./helpers/no-tile-network.cjs');
const { BASE } = require('./helpers/base-url.cjs');

// Portraits of persons (owner-approved 28 Nov 2026): Civgraph's own copy of a Wikimedia Commons
// file, never hotlinked, at the head of the person's page in Browse and in the map app's pane,
// lazy-loaded in a fixed 3:4 frame, with alt text and the credit line "Photo: <author>,
// <licence>, via Wikimedia Commons" (licence and Commons page linked); smaller on a phone.
//
// The person is the first in the committed index with a stored file whose record is in the
// records build; the bucket is answered here from the local thumbnail folder (or a blank image),
// so nothing is asked of data.civgraph.net or Wikimedia. Without the records database the
// person's answer comes from the same build's Browse record (what the database would hold);
// without the Browse records the spec skips.

const ROOT = path.join(__dirname, '..', '..');
const INDEX = path.join(ROOT, 'data', 'portraits', 'person-portraits.json');
const RECORDS = path.join(ROOT, 'tmp', 'records');
const SHARDS = path.join(RECORDS, 'browse', 'person-shards');
const HAS_DB = fs.existsSync(path.join(RECORDS, 'civgraph-records.sqlite'));
const THUMBS = path.resolve(ROOT, process.env.CIVGRAPH_PORTRAITS_DIR || path.join('tmp', 'portraits'));
const BLANK = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** The first person with a shown portrait: { slug, name, entry }, or null. */
function samplePerson() {
  if (!fs.existsSync(INDEX) || !fs.existsSync(SHARDS)) return null;
  const persons = JSON.parse(fs.readFileSync(INDEX, 'utf8')).persons || {};
  const records = new Map();
  for (const f of fs.readdirSync(SHARDS).filter((n) => n.endsWith('.json'))) {
    for (const p of JSON.parse(fs.readFileSync(path.join(SHARDS, f), 'utf8')).items || []) if (p.portrait) records.set(String(p.id), p);
  }
  // A historical person first (shown whatever the living switch says), with an author to credit.
  const ids = Object.keys(persons).filter((id) => records.has(id) && persons[id].author)
    .sort((a, b) => Number(persons[a].living) - Number(persons[b].living));
  if (!ids.length) return null;
  const record = records.get(ids[0]);
  return { slug: record.slug, name: record.name || record.title, entry: persons[ids[0]], record };
}

const SAMPLE = samplePerson();

/** Answer the bucket's portrait URLs from the local folder; record every image request. */
async function servePortraits(page) {
  const asked = [];
  page.on('request', (r) => { if (r.resourceType() === 'image') asked.push(r.url()); });
  if (!HAS_DB) {
    await page.route(/\/_api\/persons\?/, (route) => {
      const slug = new URL(route.request().url()).searchParams.get('slug');
      if (slug !== SAMPLE.slug) return route.continue();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ person: SAMPLE.record, record: SAMPLE.record }) });
    });
    // Browse's static fallback reads the same build's files.
    await page.route(/\/data\/browse\/([^?]+)/, (route) => {
      const [, rel] = /\/data\/browse\/([^?]+)/.exec(route.request().url()) || [];
      const file = path.join(RECORDS, 'browse', decodeURIComponent(String(rel)));
      return fs.existsSync(file) && fs.statSync(file).isFile()
        ? route.fulfill({ status: 200, contentType: 'application/json', body: fs.readFileSync(file) })
        : route.continue();
    });
  }
  await page.route(/\/data\/portraits\/(\d+)\/([0-9a-f]{16}\.(?:jpg|png|webp|gif))$/, (route) => {
    const [, width, file] = /\/data\/portraits\/(\d+)\/([^/]+)$/.exec(route.request().url()) || [];
    const local = path.join(THUMBS, String(width), String(file));
    const body = fs.existsSync(local) ? fs.readFileSync(local) : BLANK;
    return route.fulfill({ status: 200, contentType: local.endsWith('.png') || !fs.existsSync(local) ? 'image/png' : 'image/jpeg', body });
  });
  return asked;
}

/** The figure's checks, the same on both pages. */
async function expectPortrait(figure, name, entry) {
  await expect(figure).toBeVisible({ timeout: 60_000 });
  const img = figure.locator('img');
  await expect(img).toHaveAttribute('alt', `Photo of ${name}`);
  await expect(img).toHaveAttribute('loading', 'lazy');
  await expect(img).toHaveAttribute('src', new RegExp(`/data/portraits/330/${entry.file.replace('.', '\\.')}$`));
  expect(await img.getAttribute('src')).not.toMatch(/wikimedia\.org/);
  const credit = figure.locator('figcaption');
  await expect(credit).toHaveText(/^Photo: .+, .+, via Wikimedia Commons$/);
  await expect(credit).toContainText(entry.author);
  await expect(credit.locator('a', { hasText: 'Wikimedia Commons' })).toHaveAttribute('href', entry.source);
  if (entry.licenceUrl) await expect(credit.locator('a', { hasText: entry.licence })).toHaveAttribute('href', entry.licenceUrl);
  // The fixed 3:4 frame.
  const box = await figure.locator('.cg-portrait__frame').boundingBox();
  expect(box && Math.abs(box.width / box.height - 0.75)).toBeLessThan(0.02);
  return box;
}

test.describe('person portraits', () => {
  test.skip(!SAMPLE, 'needs data/portraits/person-portraits.json and the records build with a portrait');

  for (const [label, viewport, maxWidth] of [['desktop', { width: 1440, height: 900 }, 200], ['phone', { width: 375, height: 812 }, 110]]) {
    test(`Browse person page shows the portrait and its credit (${label})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const asked = await servePortraits(page);
      // The server-rendered record page (the default since Browse phase 2): the portrait heads its infobox.
      await page.goto(`${BASE}/browse/persons/${encodeURIComponent(SAMPLE.slug)}`, { waitUntil: 'domcontentloaded' });
      const box = await expectPortrait(page.locator('.cg-infobox .cg-portrait'), SAMPLE.name, SAMPLE.entry);
      expect(box.width).toBeLessThanOrEqual(maxWidth);
      expect(asked.filter((u) => /wikimedia\.org/.test(u))).toEqual([]);
    });
  }

  test('the map app\'s person pane shows the portrait and its credit', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const asked = await servePortraits(page);
    await page.goto(`${BASE}/maps/#page=person:${SAMPLE.slug}`);
    const card = page.locator('#catalogueDetailView .catalogue-detail__card--portrait');
    await expectPortrait(card.locator('.catalogue-detail__portrait'), SAMPLE.name, SAMPLE.entry);
    // Beside the heading, not over it; the credit one line across the card under it (the
    // figure is display: contents in a wide pane), and the headline figures below that.
    const heading = await card.locator('#catalogueDetailHeading').boundingBox();
    const frame = await card.locator('.catalogue-detail__portrait .cg-portrait__frame').boundingBox();
    const credit = await card.locator('.catalogue-detail__portrait figcaption').boundingBox();
    const figures = await card.locator('.catalogue-detail__figures').boundingBox();
    expect(heading && frame && heading.x + heading.width <= frame.x + 1).toBe(true);
    expect(frame && credit && credit.y >= frame.y + frame.height - 1 && credit.height < 24).toBe(true);
    if (figures) expect(credit && figures.y >= credit.y + credit.height - 1).toBe(true);
    expect(asked.filter((u) => /wikimedia\.org/.test(u))).toEqual([]);
  });
});
