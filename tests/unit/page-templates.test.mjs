// The pages built from tracked templates (scripts/lib/page-templates.mjs, w44-untrack-generated):
// the banner is dropped, stamps never count as a difference, anything else does, every page with
// an import map or Browse cache tokens is built from a template, and no template is published.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { API_ADDRESSES, BANNER, TEMPLATE_PAGES, isTemplate, normalisePage, pageFromTemplate, planPage, templateFromPage, templateOf } from '../../scripts/lib/page-templates.mjs';
import { IMPORT_MAP_PAGES } from '../../scripts/lib/import-map.mjs';
import { GENERATED_FILES, isSiteFile } from '../../scripts/build/site.mjs';

const PAGE = [
  '<!DOCTYPE html>',
  '<html><head>',
  '  <!-- INLINE-CRITICAL-CSS:START - inlined. -->',
  '  <style>a{color:red}</style>',
  '  <!-- INLINE-CRITICAL-CSS:END -->',
  '<!-- site:head -->',
  '  <link rel="stylesheet" href="/assets/ui/tokens.css?v=aaaaaaaaaaaa">',
  '<!-- /site:head -->',
  '<script type="importmap">',
  '{ "imports": { "/a.js": "/a.js?v=111111111111" } }',
  '</script>',
  '<script type="module" src="app.js?v=222222222222"></script>',
  '</head><body><!-- site:header active="apps" --><header>old</header><!-- /site:header --><p>Text</p></body></html>',
  '',
].join('\n');

test('a template is the banner line, then the page; the build drops the banner', () => {
  assert.equal(pageFromTemplate(templateFromPage(PAGE)), PAGE);
  assert.equal(pageFromTemplate(`${BANNER}\r\n${PAGE}`), PAGE);
  assert.throws(() => pageFromTemplate(PAGE), /banner/);
});

test('a template names an API address as {{NAME}}; the build writes the app client\'s address, and an unknown name fails', () => {
  assert.deepEqual(API_ADDRESSES, { RUM_URL: '/_api/rum', ELECTIONS_URL: '/_api/elections' });
  assert.equal(pageFromTemplate(`${BANNER}\n<script>f('{{RUM_URL}}', '{{ELECTIONS_URL}}')</script>`), "<script>f('/_api/rum', '/_api/elections')</script>");
  assert.throws(() => pageFromTemplate(`${BANNER}\n{{NO_SUCH_URL}}`), /NO_SUCH_URL/);
  for (const page of TEMPLATE_PAGES) assert.doesNotThrow(() => pageFromTemplate(readFileSync(new URL(`../../site/${templateOf(page)}`, import.meta.url), 'utf8')), page);
});

test('stamps are not differences: tokens, import maps, partial contents, critical CSS', () => {
  const stamped = PAGE
    .replace('?v=aaaaaaaaaaaa', '?v=bbbbbbbbbbbb')
    .replace('?v=222222222222', '?v=333333333333')
    .replace('"/a.js": "/a.js?v=111111111111"', '"/a.js": "/a.js?v=4", "/b.js": "/b.js?v=5"')
    .replace('<header>old</header>', '<header>new</header>')
    .replace('a{color:red}', 'a{color:blue}');
  assert.equal(normalisePage(stamped), normalisePage(PAGE));
  assert.equal(normalisePage(stamped.replace(/\n/g, '\r\n')), normalisePage(PAGE));
});

test('anything else is a difference: text, attributes of a partial, a new asset', () => {
  assert.notEqual(normalisePage(PAGE.replace('<p>Text</p>', '<p>Other</p>')), normalisePage(PAGE));
  assert.notEqual(normalisePage(PAGE.replace('active="apps"', 'active="maps"')), normalisePage(PAGE));
  assert.notEqual(normalisePage(PAGE.replace('app.js?v=', 'other.js?v=')), normalisePage(PAGE));
});

test('planPage keeps a page that differs only in stamps, writes one that is missing or edited', () => {
  const template = templateFromPage(PAGE);
  const stamped = PAGE.replace('?v=222222222222', '?v=999999999999');
  assert.deepEqual(planPage(template, stamped), { write: false, text: stamped });
  assert.deepEqual(planPage(template, null), { write: true, text: PAGE });
  assert.deepEqual(planPage(template, stamped.replace('<p>Text</p>', '<p>Edited</p>')), { write: true, text: PAGE });
});

test('every import-map page is built from a template, each template exists with its banner, none is published', () => {
  for (const page of IMPORT_MAP_PAGES) assert.ok(TEMPLATE_PAGES.includes(page), `${page} has no template`);
  for (const page of TEMPLATE_PAGES) {
    const file = `site/${templateOf(page)}`;
    assert.ok(existsSync(file), `${file} is missing`);
    assert.ok(readFileSync(file, 'utf8').startsWith(`${BANNER}\n`), `${file} does not start with the banner`);
    assert.ok(isTemplate(templateOf(page)));
    assert.equal(isSiteFile(templateOf(page)), false, `${templateOf(page)} would be published`);
    assert.ok(GENERATED_FILES.includes(page), `${page} is not in site.mjs GENERATED_FILES`);
  }
});
