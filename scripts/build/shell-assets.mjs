#!/usr/bin/env node
/**
 * Build shared static shell assets for the promoted MapLibre root.
 *
 * This intentionally does not bundle the archived Leaflet app: it emits only the
 * shared CSS and thumbnail assets, and the MapLibre runtime is built under /app.
 * The Leaflet runtime's build script retired on 9 Aug 2026 (59c9fc1fa1); the app
 * as it last served the root is the git tag leaflet-main-before-maplibre-root-20260612.
 * removeLegacyLeafletBuildOutputs below still clears what that build used to write.
 */

import * as esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { thumbnailMapId, thumbnailShown } from '@civgraph/core/thumbnail-shown.mjs';

// maps/index.html is the map app since the landing page took the root. It was left off
// this list, so its inlined critical CSS froze -- and kept header rules that have since
// moved to assets/site/site-chrome.css. index.html has no markers and is skipped.
const HTML_TARGETS = ['site/index.html', 'site/maps/index.html'];
// 230_000 until 12 Nov 2026: moving main.css's colours onto tokens (rf8-styling) spelled each as
// var(--token), +8.9 KB minified but +250 bytes gzipped (31,394 -> 31,644), so the budget rose with it
// (the owner approved 240,000 in chat on 12 Nov 2026, wave10-colours).
const CSS_BUDGET_BYTES = 240_000;

/** @param {string} filePath */
export function hashFile(filePath, length = 12, salt = '') {
  const hash = createHash('sha256').update(readFileSync(filePath));
  if (salt) hash.update(salt);
  return hash.digest('hex').slice(0, length);
}

/**
 * The service worker's CACHE POLICY, with its derived version stamp removed.
 *
 * WHY THE STRIPPING, AND WHY IT IS NOT OPTIONAL
 *
 * `npm run build` runs this script and then build-test2-app.mjs, which ends by
 * rewriting sw.js's `const VERSION = 'root-maplibre-sw-<jsVersion>'` line with the
 * hash of the app bundle it just built. Salting on the whole of sw.js therefore made
 * the CSS token depend on a file that this same build had not finished writing:
 *
 *   pass 1   salt over the OLD sw.js -> stamp index.html -> rewrite sw.js
 *   pass 2   salt over the NEW sw.js -> different token   -> restamp index.html
 *
 * So `npm run build` was not a fixed point. Any commit touching packages/map/app shipped an
 * index.html whose /build/main.css token was one build behind, and returning visitors
 * kept the old stylesheet. It converged only on a second consecutive build, which is
 * not something anyone knows to do. Caught 2026-08-20 by check:app-shell-cache, which
 * is the only reason it was not already live.
 *
 * Stripping the VERSION line keeps the salt's actual intent -- a real change to how
 * the stylesheet is delivered busts its token -- while removing the part that is a
 * derived echo of the bundle hash rather than a policy decision. The bundle hash
 * already busts the bundle's own token; it has no business busting the CSS.
 */
export function stripDerivedServiceWorkerVersion(/** @type {string} */ source) {
  return String(source).replace(
    /const VERSION = 'root-maplibre-sw-[^']*';/,
    "const VERSION = '<derived>';"
  );
}

function serviceWorkerPolicyHash(/** @type {string} */ filePath) {
  const source = stripDerivedServiceWorkerVersion(readFileSync(filePath, 'utf8'));
  return createHash('sha256').update(source).digest('hex').slice(0, 12);
}

/**
 * The token written for /build/main.css.
 *
 * SALTED, which is why it cannot be reproduced by hashing the referenced file.
 * The salt folds in `site/_headers` and the service worker's cache policy, so a change to
 * how the stylesheet is delivered busts it too -- either can change that without
 * changing a byte of the stylesheet.
 *
 * Exported because scripts/check/rules/app-shell-cache-tokens.mjs has to check this
 * token and must not re-implement the derivation. Two functions computing one
 * value is how the value drifts, which is the bug that check exists to catch;
 * writing it twice to guard against writing it wrong would be self-defeating.
 */
/**
 * Record WHICH COMMIT produced this build, into the deployed output.
 *
 * Verifying a deploy by comparing built artefacts does not work, and two days were
 * spent learning why. Cloudflare Pages runs its own build; this repository stores CRLF
 * locally and Pages checks out LF; esbuild derives chunk FILENAMES from content hashes.
 * So the same commit produces genuinely different bytes on the two machines, and a
 * byte comparison reports a healthy deploy as stale forever. Cache tokens fail for the
 * same reason one level up -- they are salted with files the runner also rebuilds.
 *
 * A commit sha does not have that problem. It is not derived from the build; it is an
 * input to it, identical on every machine, and it answers the question actually being
 * asked: is the code the public is running the code in this checkout.
 *
 * CF_PAGES_COMMIT_SHA is set by Pages. Locally it falls back to git, and records which
 * it used, so a local build cannot be mistaken for a deployed one.
 */
function writeDeployStamp() {
  const fromPages = process.env['CF_PAGES_COMMIT_SHA'] || '';
  let commit = fromPages;
  if (!commit) {
    try {
      commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    } catch {
      commit = '';
    }
  }
  const stamp = {
    commit,
    builtBy: fromPages ? 'pages' : 'local',
    branch: process.env['CF_PAGES_BRANCH'] || null
  };
  writeTextIfChanged('build/deploy-stamp.json', `${JSON.stringify(stamp, null, 2)}
`);
  console.log(`Deploy stamp: ${stamp.commit ? stamp.commit.slice(0, 12) : '(unknown)'} (${stamp.builtBy})`);
}

export function sharedCssVersion() {
  const entryPolicyVersion = [
    existsSync('site/_headers') ? hashFile('site/_headers') : null,
    existsSync('site/sw.source.js') ? serviceWorkerPolicyHash('site/sw.source.js') : null
  ].filter(Boolean).join(':');
  return hashFile('build/main.css', 12, entryPolicyVersion);
}

/**
 * @param {string} filePath
 * @param {string} content
 */
function writeTextIfChanged(filePath, content) {
  if (existsSync(filePath) && readFileSync(filePath, 'utf8') === content) return false;
  writeFileSync(filePath, content);
  return true;
}

/**
 * @param {string} html
 * @param {string} assetPath
 * @param {string} version
 */
function updateAssetVersion(html, assetPath, version) {
  const normalized = assetPath.replace(/^\/+/, '');
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`/?${escaped}(?:\\?v=[^"'>\\s]+)?`, 'g');
  return html.replace(pattern, `/${normalized}?v=${version}`);
}

function removeLegacyLeafletBuildOutputs() {
  const staleFiles = [
    'build/app.js',
    'build/app.js.map',
    'build/app.bundle.js',
    'build/app.bundle.js.map'
  ];
  for (const filePath of staleFiles) {
    if (existsSync(filePath)) rmSync(filePath, { force: true });
  }
  rmSync('build/chunks/v116', { recursive: true, force: true });
}

function buildThumbnailManifest() {
  const thumbnailDir = 'site/assets/thumbnails';
  if (!existsSync(thumbnailDir)) return;

  let excludedTransparent = new Set();
  const excludedTransparentPath = `${thumbnailDir}/excluded-transparent.json`;
  if (existsSync(excludedTransparentPath)) {
    try {
      const rawExcluded = JSON.parse(readFileSync(excludedTransparentPath, 'utf8'));
      excludedTransparent = new Set(Array.isArray(rawExcluded) ? rawExcluded.map(String) : []);
    } catch (error) {
      console.warn(`Could not read ${excludedTransparentPath}: ${/** @type {Error} */ (error).message}`);
    }
  }

  // Only the thumbnails of maps the site can show (packages/core/src/thumbnail-shown.mjs): a map to be
  // added, or hidden with no render layer, has none, so no card shows its image. The files stay.
  /** @type {Map<string, { placeholder?: boolean, hidden?: boolean }>} */
  const records = new Map();
  for (const m of JSON.parse(readFileSync('data/database/maps.json', 'utf8')).maps || []) records.set(String(m.id), m);
  /** @type {Set<string>} */
  const layerIds = new Set();
  for (const l of JSON.parse(readFileSync('render/metadata/maps-test-index.json', 'utf8')).layers || []) {
    for (const k of [l.id, l.sourceMapId]) if (k) layerIds.add(String(k));
  }
  const ids = readdirSync(thumbnailDir)
    .filter((name) => name.toLowerCase().endsWith('.webp'))
    .map((name) => name.replace(/\.webp$/i, ''))
    .filter((id) => !excludedTransparent.has(thumbnailMapId(id)))
    .filter((id) => thumbnailShown(records.get(thumbnailMapId(id)), layerIds.has(thumbnailMapId(id))))
    .sort();

  writeTextIfChanged(`${thumbnailDir}/manifest.json`, JSON.stringify(ids));
  console.log(`Thumbnail manifest: ${ids.length} webp assets`);
}

async function buildMainCss() {
  const sourcePath = 'site/assets/css/main.css';
  const source = readFileSync(sourcePath, 'utf8');
  const marker = '/* ===CRITICAL-END===';
  const markerIndex = source.indexOf(marker);
  if (markerIndex < 0) {
    throw new Error('build-shared-shell-assets.mjs: critical-CSS marker not found in assets/css/main.css');
  }

  mkdirSync('build', { recursive: true });
  mkdirSync('_tmp_css', { recursive: true });
  writeFileSync('_tmp_css/shared-critical.css', source.slice(0, markerIndex));
  writeFileSync('_tmp_css/shared-rest.css', source.slice(markerIndex));

  await esbuild.build({
    entryPoints: ['_tmp_css/shared-critical.css'],
    // Site-absolute font URLs are served as they are, not bundled: esbuild would try to
    // resolve /assets/fonts/... on disk relative to the CSS and fail the build.
    external: ['/assets/fonts/*'],
    outfile: 'build/main.critical.css',
    minify: true,
    bundle: true,
    logLevel: 'silent'
  });
  await esbuild.build({
    entryPoints: ['_tmp_css/shared-rest.css'],
    // Site-absolute font URLs are served as they are, not bundled: esbuild would try to
    // resolve /assets/fonts/... on disk relative to the CSS and fail the build.
    external: ['/assets/fonts/*'],
    outfile: 'build/main.css',
    minify: true,
    bundle: true,
    logLevel: 'silent'
  });

  try { unlinkSync('_tmp_css/shared-critical.css'); } catch {}
  try { unlinkSync('_tmp_css/shared-rest.css'); } catch {}

  const criticalBytes = statSync('build/main.critical.css').size;
  const cssBytes = statSync('build/main.css').size;
  console.log(`CSS split: critical ${(criticalBytes / 1024).toFixed(1)} KB, deferred ${(cssBytes / 1024).toFixed(1)} KB`);
}

function inlineCriticalCss(/** @type {string} */ htmlPath) {
  if (!existsSync(htmlPath)) return;

  const html = readFileSync(htmlPath, 'utf8');
  const startMarker = 'INLINE-CRITICAL-CSS:START';
  const endMarker = 'INLINE-CRITICAL-CSS:END';
  const startIndex = html.indexOf(startMarker);
  const endIndex = html.indexOf(endMarker);
  if (startIndex < 0 || endIndex < 0 || endIndex <= startIndex) {
    console.warn(`  (skip) INLINE-CRITICAL-CSS markers not found in ${htmlPath}`);
    return;
  }

  const openCommentStart = html.lastIndexOf('<!--', startIndex);
  const closeCommentEnd = html.indexOf('-->', endIndex) + 3;
  if (openCommentStart < 0 || closeCommentEnd <= 0) {
    console.warn(`  (skip) could not locate marker comment boundaries in ${htmlPath}`);
    return;
  }

  const css = readFileSync('build/main.critical.css', 'utf8');
  const replacement =
    '<!-- INLINE-CRITICAL-CSS:START - inlined by scripts/build/shell-assets.mjs. -->\n' +
    `  <style>${css}</style>\n` +
    '  <!-- INLINE-CRITICAL-CSS:END -->';
  const nextHtml = html.slice(0, openCommentStart) + replacement + html.slice(closeCommentEnd);
  writeTextIfChanged(htmlPath, nextHtml);
  console.log(`Inlined critical CSS into ${htmlPath} (${(css.length / 1024).toFixed(1)} KB)`);
}

function versionSharedCss() {
  const cssVersion = sharedCssVersion();

  for (const htmlPath of HTML_TARGETS) {
    if (!existsSync(htmlPath)) continue;
    const html = readFileSync(htmlPath, 'utf8');
    writeTextIfChanged(htmlPath, updateAssetVersion(html, '/build/main.css', cssVersion));
  }

  console.log(`Shared CSS version: ${cssVersion}`);
  writeDeployStamp();
}

function enforceBudgets() {
  const cssBytes = statSync('build/main.css').size;
  const status = cssBytes > CSS_BUDGET_BYTES ? 'OVER BUDGET' : 'ok';
  console.log(`  CSS: ${(cssBytes / 1024).toFixed(1)} KB / ${(CSS_BUDGET_BYTES / 1024).toFixed(0)} KB ${status}`);
  if (cssBytes > CSS_BUDGET_BYTES) {
    console.error('\nBuild failed: shared CSS performance budget exceeded.');
    process.exit(1);
  }
}

// Guarded so the cache-token validator can import sharedCssVersion() without
// running a build. Everything above is a pure function or a declaration; only
// this block has effects.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  removeLegacyLeafletBuildOutputs();
  buildThumbnailManifest();
  await buildMainCss();
  for (const htmlPath of HTML_TARGETS) inlineCriticalCss(htmlPath);
  versionSharedCss();
  enforceBudgets();
}
