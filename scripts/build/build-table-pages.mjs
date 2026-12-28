#!/usr/bin/env node
// @ts-check
/**
 * npm run build:table-pages -- write the pages that give one work's facts as tables (owner, 23 Dec
 * 2026: the town councils since 1700 and the figures of the Boundary Commission of 1925).
 *
 * Each page (site/pages/<name>.html) carries a region
 *
 *   <!-- table-page:body -->
 *   ...generated...
 *   <!-- /table-page:body -->
 *
 * which this fills from data/tables/<name>.json (scripts/lib/table-pages-html.mjs). The page's own
 * words, its description among them, are keyed lines of data/i18n/strings/pages.txt (pages.<page>.*), drafts in
 * data/owner-wording.json until the owner approves them.
 *
 *   node scripts/build/build-table-pages.mjs           rewrite the regions
 *   node scripts/build/build-table-pages.mjs --check   fail if a page is out of date
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseStringFile } from '../i18n/string-files.mjs';
import { boundaryCommissionHtml, townCouncilsHtml } from '../lib/table-pages-html.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REGION = /(<!-- table-page:body -->)[\s\S]*?(<!-- \/table-page:body -->)/;
const STRINGS = 'data/i18n/strings/pages.txt';

/** @typedef {import('../lib/table-pages-html.mjs').Words} Words */

/** The pages: their name, the prefix of their words and the function that draws them. */
export const TABLE_PAGES = [
  { name: 'town-councils', words: 'pages.town_councils.', html: townCouncilsHtml },
  { name: 'boundary-commission-1925', words: 'pages.boundary_commission.', html: boundaryCommissionHtml },
];

/** The words under a prefix, with {values} filled; a missing key stops the build. @param {string} prefix @returns {Words} */
export function pageWords(prefix) {
  const { rows } = parseStringFile(readFileSync(path.join(ROOT, STRINGS), 'utf8'), { where: STRINGS, languages: ['en', 'ga', 'sco'], source: 'en' });
  /** @type {Map<string, string>} */
  const words = new Map();
  for (const row of rows) if (row.key?.startsWith(prefix)) words.set(row.key.slice(prefix.length), row.text['en'] || '');
  return (key, values = {}) => {
    const text = words.get(key);
    if (!text) throw new Error(`${STRINGS}: no ${prefix}${key}`);
    return text.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''));
  };
}

/** Every page as it should be: [file, html now, html fresh]. @returns {[string, string, string][]} */
export function builtPages() {
  return TABLE_PAGES.map(({ name, words, html }) => {
    const file = `site/pages/${name}.html`;
    const page = readFileSync(path.join(ROOT, file), 'utf8');
    if (!REGION.test(page)) throw new Error(`${file} has no <!-- table-page:body --> region`);
    const eol = page.includes('\r\n') ? '\r\n' : '\n';
    const data = JSON.parse(readFileSync(path.join(ROOT, 'data/tables', `${name}.json`), 'utf8'));
    const word = pageWords(words);
    // The head's description, for search engines and shared links, is a keyed line too.
    const about = word('description', { n: data.towns?.length ?? '' }).replace(/"/g, '&quot;');
    const head = page.replace(/(<meta (?:name|property)=\S*description\S* content=.)[^"]*/g, (_, open) => `${open}${about}`);
    return [file, page, head.replace(REGION, (_, open, close) => `${open}\n${html(data, word)}\n${close}`.replace(/\n/g, eol))];
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const stale = builtPages().filter(([, now, fresh]) => now !== fresh);
  if (check) {
    for (const [file] of stale) console.error(`table-pages: ${file} is out of date: run npm run build:table-pages`);
    if (stale.length) process.exit(1);
  } else for (const [file, , fresh] of stale) writeFileSync(path.join(ROOT, file), fresh);
  console.log(check ? 'table-pages: every page is up to date' : `table-pages: wrote ${stale.length} page(s)`);
}
