/**
 * Browse's source files: site/browse/browse.js, the entry script, and the modules refactor R8c
 * (5 Dec 2026) split out of it beside it in site/browse/. Checks that assert something about
 * Browse's source read all of them, so a rule holds wherever the code now lives.
 *
 * Not listed: browse-types.js (JSDoc types only), and the pure modules that were never part of
 * browse.js (browse-api, list-view, list-render, map-licence, record-model, state-machines).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BROWSE_ENTRY = 'site/browse/browse.js';

/**
 * The split modules, repository-relative, in the order the browser evaluates them (each one's
 * top-level statements read only what an earlier one, or the module itself, has defined), so
 * their statements may also be run one file after another.
 */
export const BROWSE_MODULES = Object.freeze([
  'context', 'util', 'contributor', 'data', 'printed-labels', 'technical', 'tables', 'graph', 'head', 'portal',
  'maps', 'register-interests', 'lists', 'server-list', 'elections', 'person', 'party', 'votes', 'detail',
  'entity', 'proni', 'search', 'router',
].map((name) => `site/browse/${name}.js`));

/**
 * The split modules, then the entry script.
 * @returns {string[]}
 */
export function browseSourceFiles() {
  return [...BROWSE_MODULES, BROWSE_ENTRY];
}

/**
 * All of Browse's source (browseSourceFiles), joined by newlines.
 * @param {string} [root]
 */
export function readBrowseSource(root = ROOT) {
  return browseSourceFiles().map((file) => readFileSync(path.join(root, file), 'utf8')).join('\n');
}
