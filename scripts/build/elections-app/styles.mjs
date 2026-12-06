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

export const OUT_FILE = 'build/elections.css';
export const SOURCES = Object.freeze(['packages/ui/assets/components.css', 'site/apps/elections/elections.css']);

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
