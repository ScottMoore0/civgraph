// The pure parts of npm run audit:live (scripts/check/live-site.mjs), the live checks of
// docs/launch-readiness.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ERRORS, LISTING, linksOf, locs, pageFacts, sample, SECURITY_HEADERS } from '../../scripts/check/live-site.mjs';

const HOSTS = ['civgraph.net', 'data.civgraph.net'];

test('links: same-site hrefs and srcs, without fragments, resource hints or other hosts', () => {
  const html = `<link rel="preconnect" href="https://data.civgraph.net" crossorigin>
    <link rel="stylesheet" href="/build/main.css?v=1">
    <script src="/assets/site/site-chrome.js"></script><script>var x = "<a href='/not-a-link'>";</script>
    <a href="/browse/persons/x#top">x</a><a href="#main">skip</a><a href="mailto:a@b">m</a>
    <a href="https://example.org/">out</a><img src="https://data.civgraph.net/data/thumbnails/a.png" alt="">
    <a href="/q?a=1&amp;b=2">q</a>`;
  assert.deepEqual(linksOf(html, 'https://civgraph.net/maps/', HOSTS), [
    'https://civgraph.net/build/main.css?v=1',
    'https://civgraph.net/assets/site/site-chrome.js',
    'https://civgraph.net/browse/persons/x',
    'https://data.civgraph.net/data/thumbnails/a.png',
    'https://civgraph.net/q?a=1&b=2'
  ]);
});

test('page facts: noindex from the meta tag or the header, landmarks, alt text, missing headers', () => {
  const page = '<html lang="en-GB"><title>About - Civgraph</title><meta name="robots" content="noindex"><main><h1>About</h1><img src="a.png"><img src="b.png" alt=""></main></html>';
  const facts = pageFacts(page, { 'strict-transport-security': 'max-age=1' });
  assert.equal(facts.title, 'About - Civgraph');
  assert.equal(facts.lang, 'en-GB');
  assert.equal(facts.noindex, true);
  assert.equal(facts.main, true);
  assert.equal(facts.h1, 1);
  assert.equal(facts.imgNoAlt, 1);
  assert.deepEqual(facts.missingHeaders, SECURITY_HEADERS.slice(1));
  assert.equal(pageFacts('<p>x</p>', { 'x-robots-tag': 'noindex, nofollow' }).noindex, true);
  assert.equal(pageFacts('<p>x</p>', {}).noindex, false);
});

test('sitemaps: <loc> values, and the first, middle and last of a list', () => {
  assert.deepEqual(locs('<urlset><url><loc> https://civgraph.net/ </loc></url><url><loc>https://civgraph.net/maps/</loc></url></urlset>'),
    ['https://civgraph.net/', 'https://civgraph.net/maps/']);
  assert.deepEqual(sample([1, 2, 3, 4, 5]), [1, 3, 5]);
  assert.deepEqual(sample([1]), [1]);
  assert.deepEqual(sample([]), []);
});

test('the listing table matches the checklist, and its error addresses are not real pages', () => {
  const doc = readFileSync('docs/launch-readiness.md', 'utf8');
  for (const item of LISTING) {
    const first = item.path.split('?')[0].replace(/\/$/, '').split('/').filter(Boolean)[0] ?? '';
    assert.ok(doc.includes(`/${first}`), `${item.path} is in the checklist's section 3`);
  }
  assert.ok(LISTING.some((i) => i.path === '/elections/' && !i.indexed), 'the Elections app stays unlisted until the owner says');
  for (const path of ERRORS) assert.match(path, /no-such|\/123$/);
});
