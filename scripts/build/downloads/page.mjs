#!/usr/bin/env node
// @ts-check
/**
 * npm run build:downloads -- write the Downloads page's body and description (site/pages/downloads.html), between
 *
 *   <!-- downloads:body --> ... <!-- /downloads:body -->
 *
 * from the catalogue, the snapshot of what is published (build:download-files) and the combined
 * files made last (build:download-bundles). Nothing in the region is typed by hand.
 *
 *   node scripts/build/downloads/page.mjs           rewrite the page
 *   node scripts/build/downloads/page.mjs --check   fail if it is out of date
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '@civgraph/config/node';
import { readBundles, readCatalogue, readFiles } from '../../lib/downloads/inputs.mjs';
import { downloadsBody } from '../../lib/downloads/page-html.mjs';
import { downloadWords } from '../../lib/downloads/words.mjs';

const PAGE = 'site/pages/downloads.html';
const REGION = /(<!-- downloads:body -->)[\s\S]*?(<!-- \/downloads:body -->)/;
const DESCRIPTION = /(<meta name="description" content=")[^"]*(">)/;

/** Each map's category, by the map's id. @returns {Map<string, string>} */
function categories() {
  const file = JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/database/maps.json'), 'utf8'));
  const names = new Map(/** @type {{ id: string, name: string }[]} */ (file.categories).map((c) => [c.id, c.name]));
  return new Map(/** @type {{ id: string, category?: string }[]} */ (file.maps).map((m) => [m.id, names.get(m.category || '') || '']));
}

/** The page as it is and as it should be. @returns {{ now: string, fresh: string }} */
export function builtPage() {
  const w = downloadWords();
  const now = readFileSync(path.join(REPO_ROOT, PAGE), 'utf8');
  if (!REGION.test(now) || !DESCRIPTION.test(now)) throw new Error(`${PAGE} has no <!-- downloads:body --> region or no description`);
  const eol = now.includes('\r\n') ? '\r\n' : '\n';
  const body = downloadsBody({ catalogue: readCatalogue(), files: readFiles(), bundles: readBundles(), categories: categories(), w });
  const fresh = now
    .replace(DESCRIPTION, (_, open, close) => `${open}${w('description')}${close}`)
    .replace(REGION, (_, open, close) => `${open}\n${body}\n${close}`.replace(/\r?\n/g, eol));
  return { now, fresh };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { now, fresh } = builtPage();
  if (process.argv.includes('--check')) {
    if (now !== fresh) { console.error(`downloads: ${PAGE} is out of date: run npm run build:downloads`); process.exit(1); }
    console.log('downloads: the page is up to date');
  } else {
    writeFileSync(path.join(REPO_ROOT, PAGE), fresh);
    console.log(`downloads: ${now === fresh ? 'no change' : 'page written'}`);
  }
}
