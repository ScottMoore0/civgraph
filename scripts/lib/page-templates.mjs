/**
 * The pages built from tracked templates (w44-untrack-generated, owner approval of 6 Dec 2026:
 * build outputs out of git). Each page below is hand-written, but the build stamps parts of it
 * in place: cache tokens (?v=), import maps, the site partials and the map app's critical CSS.
 * Committing those stamps made every stream conflict on them. So the hand-written page is
 * tracked as <name>.template.html, and `npm run build` writes <name>.html from it
 * (scripts/build/page-templates.mjs) before the stampers run. The .html is gitignored; dist/
 * takes it from disk (scripts/build/site.mjs GENERATED_FILES) and never publishes a template.
 *
 * A template's inline script that asks the API names the address as {{NAME}}; the build writes it in
 * from the app's API client (API_ADDRESSES), so no page spells one out (rule R4).
 *
 * Pure: no file access. scripts/build/page-templates.mjs does the reading and writing.
 */
import { RUM_URL } from '@civgraph/map/api-client.mjs';
import { ELECTIONS_URL } from '../../site/apps/elections/lib/api.js';

/** The API addresses a template may name as {{NAME}}, each from its app's API client. @type {Readonly<Record<string, string>>} */
export const API_ADDRESSES = Object.freeze({ RUM_URL, ELECTIONS_URL });

/** The built pages, by served path (site/<path> on disk). */
export const TEMPLATE_PAGES = Object.freeze([
  'maps/index.html',
  'browse/index.html',
  'catalogue/index.html',
  'records/index.html',
  'apps/proni-search/index.html',
  'apps/qub-catalogue/index.html',
  'apps/library-search/index.html',
  'apps/elections/index.html',
  'apps/lawmakers/index.html',
]);

/** The template of a page: x/index.html -> x/index.template.html. */
export const templateOf = (/** @type {string} */ page) => page.replace(/\.html$/, '.template.html');

/** Whether a path is a page template (never published). */
export const isTemplate = (/** @type {string} */ file) => file.endsWith('.template.html');

/** The template's first line, which the build drops: the page itself starts at line 2. */
export const BANNER = '<!-- TEMPLATE: edit this file, not index.html beside it. npm run build writes index.html from it (scripts/build/page-templates.mjs) and stamps its tokens, import map, partials and critical CSS; index.html is not committed. -->';

/**
 * The page a template gives, before any stamping: the template less its banner line, with each
 * {{NAME}} as its address.
 * @param {string} template
 */
export function pageFromTemplate(template) {
  const text = template.replace(/^﻿/, '');
  const nl = text.indexOf('\n');
  const first = (nl < 0 ? text : text.slice(0, nl)).replace(/\r$/, '');
  if (first !== BANNER) throw new Error('the template does not start with the TEMPLATE banner line');
  return (nl < 0 ? '' : text.slice(nl + 1)).replace(/\{\{([A-Z_]+)\}\}/g, (_, /** @type {string} */ name) => {
    const address = API_ADDRESSES[name];
    if (address === undefined) throw new Error(`the template names {{${name}}}, which is no API address (API_ADDRESSES)`);
    return address;
  });
}

/** A template for a page: the banner line, then the page. @param {string} page */
export const templateFromPage = (page) => `${BANNER}\n${page}`;

/**
 * A page with everything the build stamps blanked out, so a template and its built page compare
 * equal exactly when they differ only in stamps:
 *   - the inlined critical CSS (INLINE-CRITICAL-CSS:START ... END, scripts/build/shell-assets.mjs);
 *   - each partial's content between <!-- ns:name attrs --> and <!-- /ns:name -->
 *     (scripts/build/build-site-partials.mjs; the opening comment and its attributes are kept);
 *   - each import map (scripts/build/stamp-import-maps.mjs);
 *   - every ?v= cache token (app-bundle.mjs, shell-assets.mjs, browse-cache-tokens.mjs).
 * @param {string} html
 */
export function normalisePage(html) {
  return html
    .replace(/\r\n/g, '\n')
    .replace(/<!--\s*INLINE-CRITICAL-CSS:START[\s\S]*?INLINE-CRITICAL-CSS:END\s*-->/g, '<!-- INLINE-CRITICAL-CSS -->')
    .replace(/(<!--\s*([a-z]+):([a-z-]+)\b[^>]*-->)[\s\S]*?(<!--\s*\/\2:\3\s*-->)/g, '$1$4')
    .replace(/(<script type="importmap">)[\s\S]*?(<\/script>)/g, '$1$2')
    .replace(/\?v=[^"'\s<>)&]+/g, '?v=');
}

/**
 * What to do with a built page, given its template: write the template's page when the page is
 * missing or differs from it in more than stamps; keep it (stamps and all) otherwise.
 * @param {string} template
 * @param {string | null} page  the built page, or null when it is missing
 * @returns {{ write: boolean, text: string }}
 */
export function planPage(template, page) {
  const fresh = pageFromTemplate(template);
  if (page === null || normalisePage(page) !== normalisePage(fresh)) return { write: true, text: fresh };
  return { write: false, text: page };
}
