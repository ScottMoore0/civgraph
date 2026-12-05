#!/usr/bin/env node
/**
 * The STV count viewer has one home (npm run check:viewer-parity).
 *
 * Until w41-r7-stv (5 Dec 2026) its classic scripts and stylesheets had two copies:
 * data/elections-source/js and css (the vendored origin, from the NI Votes export package) and
 * site/app/election-viewer-package/ (the copy production served, written from the origin by
 * scripts/build/app-bundle.mjs on every build). This check held them byte-identical. Neither was
 * regenerated from upstream any more (every change since August 2026 was made in this repository,
 * to both copies alike), so the repository is the source of truth, and the viewer became one unit:
 *
 *   packages/map/stv-viewer/   <- the only copy; packages/served.json serves each file at its
 *                                 old URL, /app/election-viewer-package/js/ and css/
 *
 * What this check now holds: every viewer URL is answered from the unit, the unit has each file,
 * and no second copy has come back (a copy edited instead of the unit would be served stale, or
 * would shadow it in a dev server that reads site/ first).
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const UNIT = 'packages/map/stv-viewer';

/** Each viewer file, by its path under /app/election-viewer-package/. */
const SERVED = [
  'css/election-viewer.css',
  'css/stages.css',
  'js/animation_preview.js',
  'js/animation_preview_manager.js',
  'js/election_viewer.js',
  'js/stages2.js'
];

const served = /** @type {Record<string, string>} */ (JSON.parse(readFileSync(path.join(ROOT, 'packages/served.json'), 'utf8')));
const problems = [];

for (const rel of SERVED) {
  const key = `app/election-viewer-package/${rel}`;
  const source = `${UNIT}/${path.posix.basename(rel)}`;
  if (served[key] !== source) problems.push(`packages/served.json must serve /${key} from ${source} (it gives ${served[key] ?? 'nothing'})`);
  if (!existsSync(path.join(ROOT, source))) problems.push(`missing: ${source}`);
  for (const copy of [`site/app/election-viewer-package/${rel}`, `data/elections-source/${rel}`]) {
    if (existsSync(path.join(ROOT, copy))) problems.push(`a second copy is back: ${copy} (edit ${source}, the only copy)`);
  }
}
const extra = Object.keys(served).filter((key) => key.startsWith('app/election-viewer-package/') && !SERVED.includes(key.slice('app/election-viewer-package/'.length)));
for (const key of extra) problems.push(`packages/served.json serves /${key}, which is not a viewer file this check knows`);

if (problems.length) {
  console.error('STV viewer one-home check FAILED:');
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}

console.log(`PASS: the STV viewer's ${SERVED.length} files are served from ${UNIT}/ only.`);
