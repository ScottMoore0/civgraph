#!/usr/bin/env node
/**
 * The Elections app's one stylesheet, build/elections.css (served at /build/elections.css): the
 * design-system components (packages/ui/assets/components.css, which is a list of @imports, so a
 * browser asked for each of its files only after reading it) and the app's own sheet, in that
 * order, minified. A step of npm run build, like build/main.css (scripts/build/shell-assets.mjs);
 * the output is not committed. The page versions it by content (browse-cache-tokens.mjs).
 *
 *   node scripts/build/elections-app/styles.mjs
 */
import * as esbuild from 'esbuild';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const OUT_FILE = 'build/elections.css';
// Only the design-system component sheets the Elections app actually renders (in the exact order
// of packages/ui/assets/components.css). Site-chrome overlays (command palette, toast) lazy-inject
// their own stylesheets on first activation, and map/record/catalogue components are unused here.
export const COMPONENT_FILES = Object.freeze([
  'packages/ui/assets/components/button.css',
  'packages/ui/assets/components/badge.css',
  'packages/ui/assets/components/card.css',
  'packages/ui/assets/components/facts.css',
  'packages/ui/assets/components/table.css',
  'packages/ui/assets/components/notice.css',
  'packages/ui/assets/components/tabs.css',
  'packages/ui/assets/components/party-chip.css',
  'packages/ui/assets/components/citations.css',
  'packages/ui/assets/components/legend.css',
  'packages/ui/assets/components/chart.css',
  'packages/ui/assets/components/source-drawer.css',
  'packages/ui/assets/components/a11y-polish.css',
  'packages/ui/assets/components/glossary.css',
]);
export const SOURCES = Object.freeze([...COMPONENT_FILES, 'site/apps/elections/elections.css']);

export async function buildElectionsStyles() {
  mkdirSync('build', { recursive: true });
  await esbuild.build({
    stdin: { contents: SOURCES.map((file) => `@import './${file}';`).join('\n'), resolveDir: process.cwd(), loader: 'css' },
    // Site-absolute addresses (fonts, images) are served as they are, not bundled.
    external: ['/assets/*'],
    outfile: OUT_FILE,
    bundle: true,
    minify: true,
    logLevel: 'warning',
  });
  console.log(`Elections stylesheet: ${(statSync(OUT_FILE).size / 1024).toFixed(1)} KB`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildElectionsStyles();
}
