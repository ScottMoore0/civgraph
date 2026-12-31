
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { INFO_PAGES, draftBanner, draftHead, fillLastUpdated, footerLinks, footerMeta, hasLastUpdatedPlaceholder, isLiveInfoPage, LICENCE_HREF, livePages } from '@civgraph/ui/templates/info-pages.js';
import { footer } from '@civgraph/ui/templates/shell.js';
import { toHtmlString } from '@civgraph/core/html.js';
import { TOP_LEVEL_PAGES } from '../../scripts/build/build-sitemap.mjs';

// The information pages (Privacy, Downloads) are drafts until the owner
// makes each public (Downloads: 27 Dec 2026): a page's `live` flag decides its noindex line, its banner, its footer link
// and its sitemap entry. Licence and How to cite, live from 24 Nov 2026, are sections of About now.

const NOINDEX = '<meta name="robots" content="noindex">';
/** A link to one information page, by its extensionless address (/pages/privacy) or with .html. */
const linkTo = (/** @type {string} */ p) => new RegExp(`href="${p.replace(/\//g, '\/')}(\.html)?(#[^"]*)?"`);

// Licence was one until 18 Dec 2026 and How to cite until 23 Dec 2026, when each became a section of About (owner approvals).
test('the two pages, each with both draft regions', () => {
  assert.deepEqual(INFO_PAGES.map((p) => p.file).sort(),
    ['site/pages/downloads.html', 'site/pages/privacy.html']);
  for (const p of INFO_PAGES) {
    const html = readFileSync(p.file, 'utf8');
    assert.match(html, /<!-- site:draft-head -->[\s\S]*?<!-- \/site:draft-head -->/, `${p.file}: no site:draft-head region`);
    assert.match(html, /<!-- site:draft-banner -->[\s\S]*?<!-- \/site:draft-banner -->/, `${p.file}: no site:draft-banner region`);
    assert.equal(p.path, `/${p.file.replace(/^site\//, '').replace(/\.html$/, '')}`);
    assert.equal(typeof p.live, 'boolean');
  }
});

test('Downloads is public (owner, 27 Dec 2026); Privacy is a draft', () => {
  assert.deepEqual(livePages().map((p) => p.path), ['/pages/downloads']);
  assert.ok(!isLiveInfoPage('site/pages/privacy.html'));
  assert.ok(!isLiveInfoPage('site/pages/about.html'), 'a page that is not an information page is not one');
});

test('live: no noindex, no banner; draft: both', () => {
  assert.equal(draftHead(true), '');
  assert.equal(draftBanner(true), '');
  assert.equal(draftHead(false), NOINDEX);
  assert.match(draftBanner(false), /class="draft-banner"/);
});

test('the footer links the live pages only, and names the licence once its page is live', () => {
  const pages = [
    { file: 'a.html', path: '/pages/a', label: 'A', live: true },
    { file: 'b.html', path: '/pages/b', label: 'B', live: false },
  ];
  assert.deepEqual(footerLinks(pages), ['<a href="/pages/a">A</a>']);
  assert.deepEqual(footerLinks(pages.map((p) => ({ ...p, live: false }))), []);
  assert.equal(footerMeta(), '© Civgraph contributors · <a href="/pages/about#licence">Licence</a>');
  assert.equal(LICENCE_HREF, '/pages/about#licence');
});

test('the committed pages, footer and sitemap agree with each page\'s flag', () => {
  const html = toHtmlString(footer());
  for (const p of INFO_PAGES) {
    const page = readFileSync(p.file, 'utf8');
    assert.equal(page.includes(NOINDEX), !p.live, `${p.file}: noindex should be ${p.live ? 'gone' : 'present'}`);
    assert.equal(page.includes('class="draft-banner"'), !p.live, `${p.file}: draft banner should be ${p.live ? 'gone' : 'present'}`);
    if (p.live) assert.ok(!page.includes('class="owner-note"'), `${p.file}: OWNER TODO notes left on a live page`);
    assert.equal(TOP_LEVEL_PAGES.includes(p.path), p.live, `${p.path}: sitemap should ${p.live ? '' : 'not '}list it`);
    assert.equal(linkTo(p.path).test(html), p.live, `${p.path}: the footer should ${p.live ? '' : 'not '}link it`);
  }
  assert.match(html, /© Civgraph contributors · <a href="\/pages\/about#licence">Licence<\/a>/);
});

test('About holds the Citation and Licensing sections; the old addresses of both pages lead there, and nothing links them', () => {
  const about = readFileSync('site/pages/about.html', 'utf8');
  assert.match(about, /<section id="citation"/);
  assert.match(about, /<section id="licensing"/);
  // The site's own links to the licence keep their anchor.
  assert.match(about, /<h2 id="licence">Licensing<\/h2>/);
  const redirects = readFileSync('site/_redirects', 'utf8');
  for (const [from, to] of [['cite', 'citation'], ['licence', 'licence']]) {
    for (const end of ['', '/', '.html']) assert.match(redirects, new RegExp(`^/pages/${from}${end.replace('.', '\\.')}\\s+/pages/about#${to}\\s+301$`, 'm'), `/pages/${from}${end}`);
  }
  const html = toHtmlString(footer());
  assert.match(html, /<a href="\/pages\/report">Report a mistake<\/a>/);
  assert.doesNotMatch(html, /How to cite|\/pages\/cite/);
});

test('no public page links a draft information page (the live ones included; drafts may link each other)', () => {
  const drafts = INFO_PAGES.filter((p) => !p.live);
  const draftFiles = new Set(drafts.map((p) => p.file));
  const offenders = [];
  const walk = (/** @type {string} */ dir) => {
    for (const name of readdirSync(dir)) {
      const file = path.posix.join(dir, name);
      if (statSync(file).isDirectory()) { if (!/^(app|build|data|sitemaps)$/.test(name)) walk(file); continue; }
      if (!/\.(html|js|mjs)$/.test(name) || draftFiles.has(file)) continue;
      const text = readFileSync(file, 'utf8');
      for (const d of drafts) if (linkTo(d.path).test(text)) offenders.push(`${file} -> ${d.path}`);
    }
  };
  walk('site');
  assert.deepEqual(offenders, []);
});

test('the Privacy page is dated the day it goes live (PG9)', () => {
  const privacy = readFileSync('site/pages/privacy.html', 'utf8');
  const live = isLiveInfoPage('site/pages/privacy.html');
  // A draft holds the named placeholder; the first live build of build-site-partials fills it.
  assert.equal(hasLastUpdatedPlaceholder(privacy), !live);
  if (!live) {
    const dated = fillLastUpdated(privacy, '2026-11-20');
    assert.ok(!hasLastUpdatedPlaceholder(dated));
    assert.match(dated, /Last updated: <time datetime="2026-11-20">20 November 2026<\/time>\./);
    assert.equal(fillLastUpdated(dated, '2027-01-01'), dated, 'a dated page keeps its date');
  }
  assert.throws(() => fillLastUpdated(privacy, 'today'), /not a date/);
});
