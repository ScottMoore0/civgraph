/**
 * Is the map app's bundle (site/app/build/, gitignored) made from the sources in this checkout?
 * app-bundle.mjs writes the content hash of every source it read and every file it wrote into
 * metafile.json (`built`); bundleProblem() compares them with the files now. Content, not dates:
 * a checkout or a merge gives an unchanged source a new date, and a copied bundle an old one.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const BUILD_DIR = 'site/app/build';
export const REBUILD_COMMAND = 'node scripts/build/app-bundle.mjs';

/** @typedef {{ sources: Record<string, string>, outputs: Record<string, string> }} BundleStamp  hashes by path from the repository root */

/** @param {string} root @param {string} file */
const hashOf = (root, file) => createHash('sha256').update(readFileSync(path.join(root, file))).digest('hex').slice(0, 16);

/**
 * @param {string} root
 * @param {{ sources: string[], outputs: string[] }} files  sources may hold esbuild's own names: its
 *   defines and files outside the repository (node_modules, joined to another checkout) are left out
 * @returns {BundleStamp}
 */
export function bundleStamp(root, { sources, outputs }) {
  const hashes = (/** @type {string[]} */ list) => Object.fromEntries([...new Set(list.map((f) => f.replaceAll('\\', '/')))].sort().map((f) => [f, hashOf(root, f)]));
  return { sources: hashes(sources.filter((f) => !/^<|^\.\.|(^|\/)node_modules\/|^[a-z]:|^\//i.test(f))), outputs: hashes(outputs) };
}

/**
 * What is wrong with the bundle, in plain words, or null when it matches its sources. A checkout
 * with no bundle at all (a clean one) has nothing stale in it: null.
 * @param {string} root
 * @returns {string | null}
 */
export function bundleProblem(root) {
  if (!existsSync(path.join(root, BUILD_DIR, 'app.bundle.js'))) return null;
  /** @type {BundleStamp | undefined} */
  let built;
  try { built = JSON.parse(readFileSync(path.join(root, BUILD_DIR, 'metafile.json'), 'utf8')).built; } catch { /* no metafile, or half of one */ }
  /** @type {string[]} */
  const found = [];
  if (!built?.sources || !built.outputs) found.push('it does not say which sources it was built from');
  else {
    const differ = (/** @type {Record<string, string>} */ hashes) => Object.keys(hashes).filter((f) => !existsSync(path.join(root, f)) || hashOf(root, f) !== hashes[f]);
    const some = (/** @type {string[]} */ list) => `${list.slice(0, 5).join(', ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}`;
    const sources = differ(built.sources);
    const outputs = differ(built.outputs);
    if (sources.length) found.push(`changed since it was built: ${some(sources)}`);
    if (outputs.length) found.push(`missing or not as built: ${some(outputs)}`);
  }
  return found.length ? `The map app's bundle (${BUILD_DIR}) is out of date: ${found.join('; ')}.\nThe tests would run against old code. Build it again: ${REBUILD_COMMAND}` : null;
}
