#!/usr/bin/env node
// @ts-check
/**
 * Write the built pages from their tracked templates (scripts/lib/page-templates.mjs says which
 * and why). The first step of `npm run build`: the stampers after it (site partials, shell
 * assets, app bundle, import maps, Browse cache tokens) then stamp the written pages in place.
 *
 *   node scripts/build/page-templates.mjs           write each page that is missing, or differs
 *                                                   from its template in more than stamps
 *   node scripts/build/page-templates.mjs --check   write nothing; fail when a page is missing or
 *                                                   differs from its template in more than stamps
 *                                                   (an unbuilt template edit, or an edit made to
 *                                                   the built page instead of the template)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEMPLATE_PAGES, planPage, templateOf } from '../lib/page-templates.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHECK = process.argv.includes('--check');

/** @type {string[]} */
const problems = [];
let written = 0;
for (const served of TEMPLATE_PAGES) {
  const pageFile = path.join(ROOT, 'site', served);
  const templateFile = path.join(ROOT, 'site', templateOf(served));
  const shown = `site/${served}`;
  if (!existsSync(templateFile)) { problems.push(`site/${templateOf(served)} is missing`); continue; }
  const page = existsSync(pageFile) ? readFileSync(pageFile, 'utf8') : null;
  let plan;
  try {
    plan = planPage(readFileSync(templateFile, 'utf8'), page);
  } catch (e) {
    problems.push(`site/${templateOf(served)}: ${/** @type {Error} */ (e).message}`);
    continue;
  }
  if (!plan.write) continue;
  if (CHECK) {
    problems.push(page === null
      ? `${shown} is missing: run npm run build`
      : `${shown} differs from site/${templateOf(served)} beyond its stamps: edit the template, then run npm run build`);
  } else {
    writeFileSync(pageFile, plan.text);
    written += 1;
  }
}
if (problems.length) {
  console.error(`FAIL: ${problems.length} page template problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(CHECK
  ? `PASS: ${TEMPLATE_PAGES.length} pages match their templates apart from stamps.`
  : `Pages from templates: ${written} written, ${TEMPLATE_PAGES.length - written} already current apart from stamps.`);
