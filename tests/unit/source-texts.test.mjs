// The book sections the site gives in full (owner, 23 Dec 2026: two of the Ulster Year Book):
// data/texts/*.md, the pages build-source-texts.mjs writes, and the pages that link to them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { sourceTexts, sourceTextsFor } from '@civgraph/registries/browser/election-context-facts.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { toHtmlString } from '@civgraph/core/html.js';
import { bodyBody } from '@civgraph/ui/templates/records/body.js';
import { builtPages } from '../../scripts/build/build-source-texts.mjs';
import { inlineHtml, sourceTextHtml } from '../../scripts/lib/source-text-html.mjs';
import { LINKS_TEXT, sourceTextsHtml } from '../../site/apps/elections/lib/links-out.js';

const registry = loadRegistry('election-context').sourceTexts;
const ids = (/** @type {Parameters<typeof sourceTextsFor>[0]} */ s) => sourceTextsFor(s).map((t) => t.id);

test('source texts: every page number is marked, in order, and every page is as built', () => {
  for (const t of registry) {
    const { pages, html } = sourceTextHtml(readFileSync(t.text, 'utf8'));
    const [first = 0, last = 0] = t.pages.split('–').map(Number);
    assert.deepEqual(pages, Array.from({ length: last - first + 1 }, (_, i) => first + i), t.id);
    assert.equal(new Set(html.match(/ id="[^"]+"/g)).size, html.match(/ id="[^"]+"/g)?.length, `${t.id}: ids are unique`);
  }
  for (const [file, now, fresh] of builtPages()) assert.ok(now === fresh, `${file}: run npm run build:source-texts`);
});

test('source texts: the printed tables add up', () => {
  for (const t of registry) {
    const text = readFileSync(t.text, 'utf8');
    for (const block of text.split('\n\n').filter((b) => b.startsWith('|'))) {
      const rows = block.split('\n').slice(2).map((r) => r.split('|').slice(1, -1).map((c) => c.trim()));
      const total = rows.at(-1);
      if (total?.[0] !== 'Total') continue;
      const n = (/** @type {string | undefined} */ s) => Number(String(s).replace(/[^\d]/g, '')) || 0;
      for (let c = 1; c < total.length; c += 1) {
        // The 1973 book's electors by county add to 1,030,077 and it prints 1,030,084 (read again on the page image).
        const slip = t.id === 'ulster-year-book-1973' && total[c] === '1,030,084' ? 7 : 0;
        assert.equal(rows.slice(0, -1).reduce((a, r) => a + n(r[c]), 0) + slip, n(total[c]), `${t.id}: ${rows[0]?.[0]}, column ${c}`);
      }
    }
  }
});

test('source texts: the marks of the text', () => {
  // Owner, 24 Dec 2026 (the structured-labels table, 82-87): "[sic]" explained for screen readers and on hover or focus;
  // the page number in the margin, drawn from data-page so that copying never runs it into the sentence.
  assert.equal(inlineHtml('1972\\* & *Staff numbers*—[line missing]'), '1972* &amp; <em>Staff numbers</em>—<span class="source-text__note">[line missing]</span>');
  assert.equal(inlineHtml('Rural Distict [sic] Councils'), 'Rural Distict <span class="source-text__note source-text__sic" tabindex="0">[sic]<span class="source-text__explain">As printed in the book</span></span> Councils');
  assert.equal(inlineHtml('the [p. 23] town'), 'the <a class="source-text__page" id="p23" href="#p23" data-page="23" aria-label="Page 23"></a> town');
  for (const t of registry) {
    const { html, notes } = sourceTextHtml(readFileSync(t.text, 'utf8'));
    assert.doesNotMatch(html.replace(/<[^>]+>/g, ''), /\[p\. \d+\]/, `${t.id}: no page number in the text itself`);
    for (const n of notes) assert.ok(['list of books omitted', 'sic', 'line missing', 'sic: 235,209 on p. 26'].includes(n), `${t.id}: [${n}]`);
  }
  const out = sourceTextHtml('### Registration\n\n(a) one\n\n### Registration\n\n| A | B |\n|---|---:|\n| x | 1 |');
  assert.deepEqual(out.headings.map((h) => h.id), ['registration', 'registration-2']);
  assert.match(out.html, /<p class="source-text__item">\(a\) one<\/p>/);
  assert.match(out.html, /<th scope="row">x<\/th><td class="cg-num">1<\/td>/);
  assert.throws(() => sourceTextHtml('two\nlines'), /several lines/);
});

test('source texts: which pages link to them', () => {
  const day = (/** @type {string} */ bodySlug, /** @type {string} */ d) => ids({ bodySlug, from: d, to: d });
  assert.deepEqual(day('parliament-of-northern-ireland', '1949-02-10'), ['ulster-year-book-1962']);
  assert.deepEqual(day('local-government', '1973-05-30'), ['ulster-year-book-1973']);
  assert.deepEqual(day('local-government', '1977-05-18'), []);
  assert.deepEqual(day('antrim-county-council', '1961-05-31'), ['ulster-year-book-1962']);
  assert.deepEqual(day('antrim-county-council', '1967-05-31'), ['ulster-year-book-1962', 'ulster-year-book-1973']);
  assert.deepEqual(day('antrim-county-council', '1924-06-05'), []);
  assert.deepEqual(day('dail-eireann', '1961-10-04'), []);
  assert.deepEqual(ids({ bodySlug: 'antrim-county-council', from: 1920, to: 1971 }), ['ulster-year-book-1962', 'ulster-year-book-1973']);
  assert.deepEqual(ids({ bodySlug: 'aghalee-rural-district-council', from: 1899, to: 1899 }), []);
  assert.deepEqual(ids({ bodySlug: '', from: '', to: '' }), []);
});

test('source texts: the links on a body page and in the Elections app', () => {
  const page = toHtmlString(bodyBody({ slug: 'parliament-of-northern-ireland', title: 'Parliament of Northern Ireland', firstYear: 1921, lastYear: 1970 }).body);
  assert.match(page, /href="\/pages\/ulster-year-book-1962"/);
  assert.doesNotMatch(toHtmlString(bodyBody({ slug: 'dail-eireann', title: 'Dáil Éireann', firstYear: 1918, lastYear: 2024 }).body), /ulster-year-book/);
  const html = sourceTextsHtml(sourceTexts);
  assert.ok(html.includes(LINKS_TEXT.sourceTexts) && html.includes('pages 20–28'));
  assert.equal(sourceTextsHtml([]), '');
});
