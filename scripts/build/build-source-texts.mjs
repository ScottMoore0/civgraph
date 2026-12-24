#!/usr/bin/env node
// @ts-check
/**
 * npm run build:source-texts -- write the pages of the book sections the site gives in full
 * (the election-context registry's sourceTexts; owner, 23 Dec 2026: two of the Ulster Year Book).
 *
 * Each page (site/pages/<name>.html) carries a region
 *
 *   <!-- source-text:body -->
 *   ...generated...
 *   <!-- /source-text:body -->
 *
 * which this fills: the title, the book's facts as fields (book, publisher, year, section, pages and
 * licence; owner, 24 Dec 2026, the structured-labels table, 80-81), a list of its headings and the
 * text itself, from data/texts/<name>.md (scripts/lib/source-text-html.mjs), its page numbers in the
 * margin (82). The page's own words are keyed lines of data/i18n/strings/pages.txt.
 *
 *   node scripts/build/build-source-texts.mjs           rewrite the regions
 *   node scripts/build/build-source-texts.mjs --check   fail if a page is out of date
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { parseStringFile } from '../i18n/string-files.mjs';
import { inlineHtml, sourceTextHtml } from '../lib/source-text-html.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REGION = /(<!-- source-text:body -->)[\s\S]*?(<!-- \/source-text:body -->)/;
const STRINGS = 'data/i18n/strings/pages.txt';

/** @typedef {import('@civgraph/types').ElectionContextRegistry['sourceTexts'][number]} SourceText */

/** The page's words, by the last part of their key (pages.source_text.<name>). */
export function pageWords() {
  const { rows } = parseStringFile(readFileSync(path.join(ROOT, STRINGS), 'utf8'), { where: STRINGS, languages: ['en', 'ga', 'sco'], source: 'en' });
  /** @type {Record<string, string>} */
  const words = {};
  for (const row of rows) if (row.key?.startsWith('pages.source_text.')) words[row.key.slice('pages.source_text.'.length)] = row.text['en'] || '';
  return words;
}

/** @param {string} text @param {Record<string, string>} values */
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');

/**
 * The region's HTML.
 * @param {SourceText} text
 * @param {string} markdown
 * @param {Record<string, string>} words
 */
export function renderSourceText(text, markdown, words) {
  const w = (/** @type {string} */ k) => { if (!words[k]) throw new Error(`${STRINGS}: no pages.source_text.${k}`); return fill(words[k], { book: text.book, publisher: text.publisher, year: text.published, section: text.section, pages: text.pages }); };
  const marks = { page: words['page'] || w('page'), sic: w('sic') };
  const { html, headings } = sourceTextHtml(markdown, marks);
  const toc = headings.map((h) => `<li${h.level === 3 ? ' class="source-text__toc-sub"' : ''}><a href="#${h.id}">${inlineHtml(h.text, marks)}</a></li>`).join('\n');
  /** @type {[string, string][]} */
  const fields = [['book', text.book], ['publisher', text.publisher], ['year', text.published], ['section', text.section], ['pages', text.pages], ['licence', w('licence_value')]];
  return [
    `<h1>${inlineHtml(text.title)}</h1>`,
    '<div class="source-text__about">',
    `<dl class="source-text__fields">${fields.map(([k, v]) => `<div><dt>${inlineHtml(w(k), marks)}</dt><dd>${inlineHtml(v, marks)}</dd></div>`).join('')}</dl>`,
    '</div>',
    `<nav class="source-text__toc" aria-label="${w('contents')}"><ul>\n${toc}\n</ul></nav>`,
    '<article class="source-text">',
    html,
    '</article>',
  ].join('\n');
}

/** @param {SourceText} text */
export const pageFile = (text) => `site${text.path}.html`;

/** Every page as it should be: [file, html now, html fresh]. @returns {[string, string, string][]} */
export function builtPages() {
  const words = pageWords();
  return loadRegistry('election-context', { root: ROOT }).sourceTexts.map((text) => {
    const file = pageFile(text);
    const page = readFileSync(path.join(ROOT, file), 'utf8');
    if (!REGION.test(page)) throw new Error(`${file} has no <!-- source-text:body --> region`);
    const eol = page.includes('\r\n') ? '\r\n' : '\n';
    const body = renderSourceText(text, readFileSync(path.join(ROOT, text.text), 'utf8'), words);
    return [file, page, page.replace(REGION, (_, open, close) => `${open}\n${body}\n${close}`.replace(/\n/g, eol))];
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const stale = builtPages().filter(([, now, fresh]) => now !== fresh);
  if (check) {
    for (const [file] of stale) console.error(`source-texts: ${file} is out of date: run npm run build:source-texts`);
    if (stale.length) process.exit(1);
  } else for (const [file, , fresh] of stale) writeFileSync(path.join(ROOT, file), fresh);
  console.log(check ? 'source-texts: every page is up to date' : `source-texts: wrote ${stale.length} page(s)`);
}
