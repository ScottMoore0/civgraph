/**
 * The import maps of the module pages: which modules a page's entry script reaches, and the map
 * that versions each of them by content hash.
 *
 * Each page loads its entry script with a ?v= token (browse-cache-tokens.mjs keeps those). The
 * modules the entry imports, statically and transitively, are imported by plain paths, which the
 * page's <script type="importmap"> maps to the same path with ?v=<first 12 hex of the file's
 * SHA-256>. So a deploy that changes a module changes its URL, and the service worker's
 * stale-while-revalidate cache never pairs a new entry script with an old module.
 *
 * Read by the ui-module-tokens unit test (which holds every page to its map) and by
 * scripts/build/stamp-import-maps.mjs (npm run build:import-maps, which writes the maps).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceOf } from '../build/site.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The pages that carry an import map, as served paths. */
export const IMPORT_MAP_PAGES = Object.freeze([
  'browse/index.html',
  'catalogue/index.html',
  'records/index.html',
  'apps/proni-search/index.html',
  'apps/qub-catalogue/index.html',
  'apps/library-search/index.html',
  'apps/words/index.html',
  'apps/elections/index.html',
  'apps/lawmakers/index.html',
]);

/**
 * A served file's bytes (a path a package provides is read from the package, packages/served.json).
 * @param {string} rel served path, no leading slash
 */
export const readServed = (rel) => readFileSync(path.join(ROOT, sourceOf(rel)));

/**
 * The token of a served file: the first 12 hex of its SHA-256.
 * @param {string} rel served path, no leading slash
 */
export const token = (rel) => createHash('sha256').update(readServed(rel)).digest('hex').slice(0, 12);

/**
 * Import specifiers of a module: the static ones (import ... from '...'; export ... from '...';
 * import '...') and the dynamic ones with a literal specifier (import('./views/election.js')).
 * The dynamic ones count: the Elections app loads each view on demand, and a view left out of the
 * map kept its plain URL, so after a deploy a cached old view met a new shared module ("does not
 * provide an export named UNDER_REVIEW_TEXT", Elections benchmark of 29 Nov 2026, fix 3). A type
 * in a JSDoc comment ({import('./api.js').Row}) is not an import: comment lines and an import( after
 * a brace, bar, ampersand or angle bracket are skipped.
 * @param {string} source
 * @returns {string[]}
 */
export function importsOf(source) {
  const out = staticImportsOf(source);
  for (const line of source.split('\n')) {
    if (/^\s*(?:\*|\/\/|\/\*)/.test(line)) continue;
    for (const match of line.matchAll(/(?<![{|&<]\s*)(?<![\w.$])import\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(/** @type {string} the pattern's one group */ (match[1]));
  }
  return out;
}

/**
 * The static import specifiers of a module alone: what a browser must load before it runs.
 * @param {string} source
 * @returns {string[]}
 */
export function staticImportsOf(source) {
  const out = [];
  for (const match of source.matchAll(/^\s*(?:import|export)\s[^;'"]*?\sfrom\s+['"]([^'"]+)['"]/gm)) out.push(/** @type {string} the pattern's one group */ (match[1]));
  for (const match of source.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) out.push(/** @type {string} the pattern's one group */ (match[1]));
  return out;
}

/** Every module an entry reaches by static imports alone, as site paths. @param {string} entry */
export const staticGraph = (entry) => moduleGraph(entry, staticImportsOf);

/**
 * Every module an entry reaches by relative or root-relative imports (static, and dynamic with a
 * literal specifier, unless `imports` says otherwise), as site paths.
 * @param {string} entry site path of the entry script, with its leading slash
 * @param {(source: string) => string[]} [imports]
 * @returns {Set<string>}
 */
export function moduleGraph(entry, imports = importsOf) {
  /** @type {Set<string>} */
  const seen = new Set();
  /** @param {string} sitePath */
  const visit = (sitePath) => {
    for (const spec of imports(readServed(sitePath.slice(1)).toString('utf8'))) {
      if (!spec.startsWith('.') && !spec.startsWith('/')) continue;
      const resolved = new URL(spec, `https://site.invalid${sitePath}`).pathname;
      if (seen.has(resolved)) continue;
      seen.add(resolved);
      visit(resolved);
    }
  };
  visit(entry);
  return seen;
}

/** The import-map block of a page's HTML. */
export const IMPORT_MAP_BLOCK = /<script type="importmap">([\s\S]*?)<\/script>/;

/**
 * A page's entry script and its import map's entries (null when it has no map).
 * @param {string} html
 * @returns {{ entry: string | undefined, map: Record<string, string> | null }}
 */
export function pageParts(html) {
  const entry = html.match(/<script type="module" src="([^"?]+)(?:\?[^"]*)?"/)?.[1];
  const mapText = html.match(IMPORT_MAP_BLOCK)?.[1];
  return { entry, map: mapText ? JSON.parse(mapText).imports || {} : null };
}

/**
 * The entries an entry script's import map should hold: each module it reaches, at its token.
 * @param {string} entry
 * @returns {Record<string, string>}
 */
export function expectedImports(entry) {
  return Object.fromEntries([...moduleGraph(entry)].sort().map((p) => [p, `${p}?v=${token(p.slice(1))}`]));
}

/**
 * The import-map block a page should carry.
 * @param {string} entry
 */
export function expectedImportMap(entry) {
  return `<script type="importmap">${JSON.stringify({ imports: expectedImports(entry) })}</script>`;
}
