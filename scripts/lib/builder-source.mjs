/**
 * The source of the three record builders split into folders of stages (refactor plan R9, 5 Dec
 * 2026): each entry script stays at its path and its stages live in a folder beside it. Checks and
 * tests that assert something about a builder's code read the entry and all of its stage modules,
 * so a rule holds wherever the code now lives (the pattern of scripts/lib/map-app-source.mjs).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Entry script -> the folder of its stage modules (repository-relative, forward slashes). */
export const BUILDER_STAGE_DIRS = /** @type {const} */ ({
  'scripts/build/build-browse-indexes.mjs': 'scripts/build/browse-indexes',
  'scripts/build/build-test2-election-manifest.mjs': 'scripts/build/election-manifest',
  'scripts/build/graph/build-semantic-graph.mjs': 'scripts/build/graph/semantic-graph'
});

/** @typedef {keyof typeof BUILDER_STAGE_DIRS} BuilderEntry */

/**
 * A builder's files, repository-relative: the entry first, then its stage modules in name order.
 * @param {BuilderEntry} entry
 * @param {string} [root]
 * @returns {string[]}
 */
export function builderSourceFiles(entry, root = ROOT) {
  const dir = BUILDER_STAGE_DIRS[entry];
  if (!existsSync(path.join(root, dir))) return [entry];
  const modules = readdirSync(path.join(root, dir)).filter((name) => name.endsWith('.mjs')).sort().map((name) => `${dir}/${name}`);
  return [entry, ...modules];
}

/**
 * All of a builder's source, joined by newlines.
 * @param {BuilderEntry} entry
 * @param {string} [root]
 */
export function readBuilderSource(entry, root = ROOT) {
  return builderSourceFiles(entry, root).map((file) => readFileSync(path.join(root, file), 'utf8')).join('\n');
}
