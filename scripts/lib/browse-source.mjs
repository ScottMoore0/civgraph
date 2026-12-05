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
import { fileURLToPath, pathToFileURL } from 'node:url';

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

/**
 * Browse as one classic script, for the tests that run it in a node:vm sandbox and replace one of
 * its functions (loadContestResult = ...): the modules in evaluation order, then the entry, with
 * their imports of each other dropped and `export` taken off. Each name they import from any other
 * module (the /pkg/ packages, state-machines.js, record-model.js and the rest) is declared once at
 * the top from `__imports[<specifier>]`, which the caller puts on the sandbox's global object.
 * @param {string} [root]
 * @returns {Promise<{ source: string, imports: Record<string, Record<string, unknown>> }>}
 */
export async function browseScript(root = ROOT) {
  const own = new Set(browseSourceFiles().map((file) => `./${path.basename(file)}`));
  /** @type {Record<string, Record<string, unknown>>} */
  const imports = {};
  /** @type {Map<string, string>} imported name -> the module it comes from */
  const names = new Map();
  let body = '';
  for (const file of browseSourceFiles()) {
    const text = readFileSync(path.join(root, file), 'utf8');
    for (const [, list = '', spec = ''] of text.matchAll(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)';/gm)) {
      if (own.has(spec)) continue;
      imports[spec] ??= await import(pathToFileURL(path.join(root, path.dirname(file), spec)).href);
      for (const name of list.split(',').map((n) => n.trim()).filter(Boolean)) names.set(name, spec);
    }
    body += `${text.replace(/^import\s*\{[^}]*\}\s*from\s*'[^']+';\n/gm, '').replace(/^export (?=(?:async )?function|const |let |class )/gm, '')}\n`;
  }
  const declarations = [...names].map(([name, spec]) => `const { ${name} } = __imports[${JSON.stringify(spec)}];`);
  return { source: `${declarations.join('\n')}\n${body}`, imports };
}
