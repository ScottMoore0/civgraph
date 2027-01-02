#!/usr/bin/env node
/**
 * Bundle the production main-shell + MapLibre adapter route.
 */

import * as esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { bundleStamp } from '../lib/app-bundle-stamp.mjs';

/** Every source this build reads, for the stamp in metafile.json (scripts/lib/app-bundle-stamp.mjs). */
const sources = ['scripts/build/app-bundle.mjs'];
const APP_BASE = '/app';
const BUILD_DIR = 'site/app/build';
const ENTRY_JS = `${BUILD_DIR}/app.bundle.js`;
const ENTRY_CSS = `${BUILD_DIR}/app.bundle.css`;
// The STV count viewer's classic scripts and stylesheets, by served path and source: one unit,
// packages/map/stv-viewer/, served at /app/election-viewer-package/ through packages/served.json
// (w41-r7-stv, 5 Dec 2026; until then a copy of data/elections-source/js and css made here).
const STV_VIEWER_ASSETS = /** @type {Array<[string, string]>} */ (Object.entries(
  /** @type {Record<string, string>} */ (JSON.parse(readFileSync('packages/served.json', 'utf8')))
).filter(([served]) => served.startsWith('app/election-viewer-package/')));
if (STV_VIEWER_ASSETS.length !== 6) throw new Error(`packages/served.json serves ${STV_VIEWER_ASSETS.length} STV viewer files, not 6`);

mkdirSync(BUILD_DIR, { recursive: true });
for (const staleEntry of [
  'test2.bundle.js',
  'test2.bundle.css',
  'test2.bundle.js.map',
  'test2.bundle.css.map'
]) {
  rmSync(`${BUILD_DIR}/${staleEntry}`, { force: true });
}
rmSync(`${BUILD_DIR}/chunks`, { recursive: true, force: true });
const emitSourceMaps = process.env['TEST2_SOURCEMAPS'] === '1' || process.argv.includes('--sourcemap');

// Content hash of the startup metadata index, injected as __METADATA_INDEX_VERSION__. Unused by the
// app since data design phase 3 (the index comes from /_api/layers?view=index, versioned by its
// ETag); kept defined so an older source that still names it builds.
//
// The index URL previously carried a hand-edited '?v=test-066'. That is safe
// only while the file is served must-revalidate: cache it immutably with a
// token nobody remembers to bump and every browser pins a stale copy of the
// entire layer catalogue permanently. There is already a commit in this repo
// titled "move off a poisoned chunk URL", so that failure mode is not
// hypothetical. Deriving the token from the bytes makes the URL change exactly
// when the content does, which is what immutable caching requires.
const metadataIndexVersion = createHash('sha256')
  .update(readFileSync('render/metadata/maps-test-index.json'))
  .digest('hex')
  .slice(0, 12);

// Content hashes of the election animation runtime, injected as __VIEWER_ASSET_VERSIONS__.
//
// The same failure as above, and it did happen: /app/election-viewer-package/* and
// /app/js/* are served immutable for a year, and the loader asked for stages2.js?v=2 and
// the rest with no token at all. The edge kept serving the old stages2.js hours after a
// deploy changed it, and a stages.css 43 days old. The /app/js/ files are copied first so
// their hashes exist when the bundle that requests them is built. The STV viewer's are not
// copied: packages/served.json serves them from their unit, packages/map/stv-viewer/
// (w41-r7-stv), so they are hashed where they are.
const viewerAssetVersions = Object.fromEntries([
  ...copyAnimationRuntimeAssets().map((target) => [`/${target.replace(/^site\//, '')}`, contentHash(target)]),
  ...STV_VIEWER_ASSETS.map(([served, source]) => [`/${served}`, contentHash(source)])
]);

// The lazy stylesheets, injected as __LAZY_STYLESHEETS__ (packages/map/src/lazy-stylesheet.mjs):
// the rules of views whose code is a lazily loaded chunk, kept out of the entry CSS (its budget is
// check:test2's "Entry CSS") and loaded with that code. Each is minified into chunks/ under a
// content hash, like the JS chunks, so it can be served immutable (_headers /app/build/chunks/*).
// Built before the bundle, which carries their URLs.
const lazyStylesheets = await buildLazyStylesheets(['election-pane', 'election-trends', 'stv-transfers', 'statistic-strip', 'census-returns', 'maplibre-gl']);

// Use MapLibre's official CSP worker-split build (`maplibre-gl-csp.js` + `maplibre-gl-csp-worker.js`)
// so the worker bundle is emitted as its own immutable chunk rather than inlined into the main-thread
// MapLibre chunk. Reduces the largest lazy JS chunk and avoids parsing worker JS on the main thread.
const maplibreWorkerUrl = copyMapLibreCspWorker();

const result = await esbuild.build({
  entryPoints: ['packages/map/app/boot.js'],
  bundle: true,
  minify: true,
  alias: {
    'maplibre-gl': 'maplibre-gl/dist/maplibre-gl-csp.js'
  },
  define: {
    __METADATA_INDEX_VERSION__: JSON.stringify(metadataIndexVersion),
    __VIEWER_ASSET_VERSIONS__: JSON.stringify(viewerAssetVersions),
    __LAZY_STYLESHEETS__: JSON.stringify(lazyStylesheets),
    __MAPLIBRE_WORKER_URL__: JSON.stringify(maplibreWorkerUrl)
  },
  // Keep inline @license banners that packages ship in their source. Only
  // maplibre-gl has one; the rest declare a licence but carry no comment, which
  // is why build-third-party-notices.mjs assembles the full set from their
  // LICENSE files instead.
  legalComments: 'eof',
  sourcemap: emitSourceMaps,
  format: 'esm',
  splitting: true,
  outdir: BUILD_DIR,
  entryNames: 'app.bundle',
  chunkNames: 'chunks/[name]-[hash]',
  assetNames: 'assets/[name]-[hash]',
  target: ['es2020'],
  logLevel: 'info',
  metafile: true,
  loader: {
    '.png': 'dataurl',
    '.svg': 'dataurl',
    '.woff2': 'file'
  }
});

if (result.errors.length) process.exit(1);

if (!emitSourceMaps) {
  for (const outputPath of outputFiles(BUILD_DIR)) {
    if (/\.map$/.test(outputPath)) rmSync(outputPath, { force: true });
  }
}

for (const outputPath of outputFiles(BUILD_DIR)) {
  if (!/\.(js|css|map)$/.test(outputPath)) continue;
  const content = readFileSync(outputPath, 'utf8').replace(/[ \t]+$/gm, '');
  writeFileSync(outputPath, content);
}

// Persist the metafile: build-third-party-notices.mjs reads it to determine what
// actually landed in the bundle, which is not the same as the dependency list.
// Output paths are written as served (app/build/...): site/ is the served root (8 Nov 2026).
// `built` is what the browser suites compare with the files (scripts/lib/app-bundle-stamp.mjs), its
// paths from the repository root; written last, so a build that stopped halfway does not match.
sources.push(...Object.keys(result.metafile.inputs), ...STV_VIEWER_ASSETS.map(([, source]) => source));
const outputs = outputFiles(BUILD_DIR).filter((file) => /\.(js|css|woff2)$/.test(file));
writeFileSync(`${BUILD_DIR}/metafile.json`, JSON.stringify({
  ...JSON.parse(JSON.stringify(result.metafile).replaceAll('"site/app/build/', '"app/build/')),
  built: bundleStamp(process.cwd(), { sources, outputs }),
}, null, 2));

const jsBytes = statSync(ENTRY_JS).size;
const cssBytes = existsSync(ENTRY_CSS)
  ? statSync(ENTRY_CSS).size
  : 0;
const jsVersion = contentHash(ENTRY_JS);
const cssVersion = existsSync(ENTRY_CSS)
  ? contentHash(ENTRY_CSS)
  : jsVersion;
updateHtmlVersions(jsVersion, cssVersion, viewerAssetVersions);
writeCatalogueTestPage();
updateServiceWorkerVersion(jsVersion);

console.log(`MapLibre bundle: ${(jsBytes / 1024).toFixed(1)} KB`);
console.log(`MapLibre CSS: ${(cssBytes / 1024).toFixed(1)} KB`);
console.log(`MapLibre entry versions: js=${jsVersion} css=${cssVersion}`);
console.log(`MapLibre source maps: ${emitSourceMaps ? 'enabled' : 'disabled'}`);

/**
 * @param {string} dir
 * @returns {string[]}
 */
function outputFiles(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...outputFiles(fullPath));
    else files.push(fullPath);
  }
  return files;
}

/**
 * Minify each lazy stylesheet (packages/map/app/<name>.css) into chunks/<name>-<hash>.css.
 * @param {string[]} names
 * @returns {Promise<Record<string, string>>} each sheet's served URL by name
 */
async function buildLazyStylesheets(names) {
  mkdirSync(`${BUILD_DIR}/chunks`, { recursive: true });
  /** @type {Record<string, string>} */
  const urls = {};
  const builtAll = await Promise.all(names.map(async (name) => {
    const built = await esbuild.build({
      entryPoints: [`packages/map/app/${name}.css`],
      external: ['/assets/fonts/*'],
      bundle: true,
      minify: true,
      write: false,
      metafile: true,
      outdir: BUILD_DIR,
      legalComments: 'eof',
      logLevel: 'warning'
    });
    return { name, built };
  }));
  for (const { name, built } of builtAll) {
    sources.push(...Object.keys(built.metafile.inputs));
    const css = built.outputFiles.map((file) => file.text).join('').replace(/[ \t]+$/gm, '');
    const hash = createHash('sha256').update(css).digest('hex').slice(0, 12);
    const file = `chunks/${name}-${hash}.css`;
    writeFileSync(`${BUILD_DIR}/${file}`, css);
    urls[name] = `${APP_BASE}/build/${file}`;
  }
  return urls;
}

/**
 * Copy MapLibre's official pre-minified CSP worker script into chunks/ under a content hash
 * (immutable caching under /app/build/chunks/*), stripping the trailing sourceMappingURL comment.
 * @returns {string} served URL of the worker chunk
 */
function copyMapLibreCspWorker() {
  const source = 'node_modules/maplibre-gl/dist/maplibre-gl-csp-worker.js';
  if (!existsSync(source)) {
    throw new Error(`Missing MapLibre CSP worker asset: ${source}`);
  }
  sources.push(source);
  mkdirSync(`${BUILD_DIR}/chunks`, { recursive: true });
  const workerJs = readFileSync(source, 'utf8')
    .replace(/\r?\n\/\/# sourceMappingURL=[^\r\n]*\s*$/, '\n')
    .replace(/[ \t]+$/gm, '');
  const hash = createHash('sha256').update(workerJs).digest('hex').slice(0, 12);
  const file = `chunks/maplibre-gl-csp-worker-${hash}.js`;
  writeFileSync(`${BUILD_DIR}/${file}`, workerJs);
  return `${APP_BASE}/build/${file}`;
}

function contentHash(/** @type {string} */ file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 12);
}

/**
 * @param {string} jsVersion
 * @param {string} cssVersion
 * @param {Record<string, string>} viewerAssetVersions
 */
function updateHtmlVersions(jsVersion, cssVersion, viewerAssetVersions) {
  // maps/index.html is the MapLibre app since the landing page took the root. Only
  // index.html was stamped, and it loads none of these, so the app's tokens had frozen.
  for (const htmlPath of ['site/index.html', 'site/maps/index.html']) {
    if (!existsSync(htmlPath)) continue;
    let html = readFileSync(htmlPath, 'utf8')
      .replace(/\/(?:test2\/)?build\/test2\.bundle\.js\?v=[^"']+/g, `${APP_BASE}/build/app.bundle.js?v=${jsVersion}`)
      .replace(/\/app\/build\/app\.bundle\.js\?v=[^"']+/g, `${APP_BASE}/build/app.bundle.js?v=${jsVersion}`)
      .replace(/\/(?:test2\/)?build\/test2\.bundle\.css\?v=[^"']+/g, `${APP_BASE}/build/app.bundle.css?v=${cssVersion}`)
      .replace(/\/app\/build\/app\.bundle\.css\?v=[^"']+/g, `${APP_BASE}/build/app.bundle.css?v=${cssVersion}`);
    for (const assetPath of ['/app/election-viewer-package/css/stages.css', '/app/election-viewer-package/css/election-viewer.css']) {
      const escaped = assetPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      html = html.replace(new RegExp(`${escaped}(?:\\?v=[^"'>\\s]+)?`, 'g'), `${assetPath}?v=${viewerAssetVersions[assetPath]}`);
    }
    writeFileSync(htmlPath, html);
  }
}

// The rebuilt catalogue (packages/map/src/catalogue/) became civgraph.net/maps on 2026-10-12. One more page is
// written from maps/index.html on every build, so it never drifts from it, and kept out of search
// engines (maps/test, where the catalogue was reviewed, was written here too until 7 Nov 2026; its
// address answers 301 to /maps/ in _redirects):
//   maps/classic  -- the archived classic pane, kept in case anything is needed from it or the
//                    switch is reverted (git tag maps-classic-2026-10-12 is the last commit that
//                    served it at /maps).
function writeCatalogueTestPage() {
  const source = 'site/maps/index.html';
  if (!existsSync(source)) return;
  const base = readFileSync(source, 'utf8');
  const page = (/** @type {string} */ dir, /** @type {string} */ flag) => {
    const html = base
      .replace(/<head>/i, `<head>\n  <meta name="robots" content="noindex, nofollow">\n  <script>window.CIVGRAPH_CATALOGUE = '${flag}';</script>`)
      .replace('<meta property="og:url" content="https://civgraph.net/maps/">', `<meta property="og:url" content="https://civgraph.net/maps/${dir}/">`)
      .replace('<link rel="canonical" href="https://civgraph.net/maps/">', `<link rel="canonical" href="https://civgraph.net/maps/${dir}/">`);
    if (!html.includes(`window.CIVGRAPH_CATALOGUE = '${flag}'`)) throw new Error(`site/maps/${dir}: could not set the catalogue switch`);
    mkdirSync(`site/maps/${dir}`, { recursive: true });
    writeFileSync(`site/maps/${dir}/index.html`, html);
  };
  page('classic', 'classic');
}

// The root service worker: site/sw.source.js is the tracked source, site/sw.js (served at /sw.js,
// gitignored since w44-untrack-generated) is written from it here with its VERSION stamped.
function updateServiceWorkerVersion(/** @type {string} */ jsVersion) {
  const SW_SOURCE = 'site/sw.source.js';
  const SW_OUTPUT = 'site/sw.js';
  const nextVersion = `root-maplibre-sw-${jsVersion}`;
  const source = readFileSync(SW_SOURCE, 'utf8');
  const nextSource = source.replace(/const VERSION = 'root-maplibre-sw-[^']+';/, `const VERSION = '${nextVersion}';`);
  if (!nextSource.includes(`const VERSION = '${nextVersion}';`)) {
    throw new Error(`Could not stamp the root service worker's VERSION (${SW_SOURCE})`);
  }
  if (!existsSync(SW_OUTPUT) || readFileSync(SW_OUTPUT, 'utf8') !== nextSource) writeFileSync(SW_OUTPUT, nextSource);
}

function copyAnimationRuntimeAssets() {
  const assets = [
    ['packages/map/src/jquery-shim.js', 'site/app/js/jquery-shim.js'],
    // packages/map/app/app.js loads this at runtime via
    // loadClassicScript('/app/js/libs/flatgeobuf-geojson.min.js', 'flatgeobuf'),
    // but it was never copied here, so that path did not exist in the deploy.
    // Pages' SPA fallback then answered the request with index.html at HTTP 200,
    // and `x-content-type-options: nosniff` made the browser refuse to execute
    // the HTML as a script -- so every FlatGeobuf layer load failed while the
    // URL still looked healthy to anything checking status codes.
    ['src/libs/flatgeobuf-geojson.min.js', 'site/app/js/libs/flatgeobuf-geojson.min.js']
  ];
  for (const [source, target] of /** @type {Array<[string, string]>} */ (assets)) {
    if (!existsSync(source)) {
      throw new Error(`Missing election animation runtime source asset: ${source}`);
    }
    sources.push(source);
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(source, target);
    const content = readFileSync(target, 'utf8').replace(/[ \t]+$/gm, '');
    writeFileSync(target, content);
  }
  return /** @type {Array<[string, string]>} */ (assets).map(([, target]) => target);
}
