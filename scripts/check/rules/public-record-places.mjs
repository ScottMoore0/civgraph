#!/usr/bin/env node
// @ts-check
/**
 * No public record names a local drive, a drive audit or a local folder (owner, 25 Dec 2026).
 * What counts is in scripts/lib/local-places.mjs. Reads, whole:
 *   - every tracked text file the records are built from or the site serves as data (ROOTS);
 *   - the records as built (Browse, the elections, their summaries and their sources), where a build
 *     is present: a phrase a build script writes itself is in no tracked data file. A worktree's link
 *     to the shared snapshot is another tree's build, so what it says is a warning here, not a fault.
 *
 *   node scripts/check/rules/public-record-places.mjs            check
 *   node scripts/check/rules/public-record-places.mjs --tracked  leave the build out
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT, recordPaths } from '@civgraph/config/node';
import { localPlacesIn } from '../../lib/local-places.mjs';

export const ROOTS = ['data', 'render/metadata', 'site', 'packages/registries/src/browser', 'tests/records/fixtures'];
const TEXT = /\.(?:json|jsonl|ndjson|geojson|csv|tsv|txt|md|html|xml|svg)$/;
const JSON_TEXT = /\.(?:json|jsonl|ndjson|geojson)$/;

/**
 * What a file says that it may not.
 * @param {string} file
 * @param {string} text
 * @returns {string[]}
 */
export function placeProblems(file, text) {
  return localPlacesIn(text, { json: JSON_TEXT.test(file) }).map((p) => {
    const line = text.slice(0, p.at).split('\n').length;
    return `${file}:${line}: names ${p.what} ("${p.text}")`;
  });
}

/** The tracked text files under ROOTS. @returns {string[]} */
function tracked() {
  return execFileSync('git', ['ls-files', '-z', '--', ...ROOTS], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 1 << 28 })
    .split('\0').filter((f) => TEXT.test(f) && existsSync(path.join(REPO_ROOT, f)));
}

/** The files of the records build that is present, and whether they are this tree's own. @returns {{ file: string, own: boolean }[]} */
function built() {
  const p = recordPaths();
  return [p.BROWSE_DIR, p.ELECTION_BUNDLE_DIR, p.ELECTION_SUMMARY_DIR, p.PROVENANCE_PART_DIR, p.PROVENANCE_SHARD_DIR]
    .filter((dir) => existsSync(dir))
    .flatMap((dir) => {
      const own = !lstatSync(dir).isSymbolicLink();
      return readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => TEXT.test(f)).map((f) => ({ file: path.join(dir, f), own }));
    });
}

function main() {
  const files = tracked();
  const build = process.argv.includes('--tracked') ? [] : built();
  const problems = files.flatMap((f) => placeProblems(f, readFileSync(path.join(REPO_ROOT, f), 'utf8')));
  let snapshot = 0;
  for (const { file, own } of build) {
    const hits = placeProblems(path.relative(REPO_ROOT, file).replace(/\\/g, '/'), readFileSync(file, 'utf8'));
    if (own) problems.push(...hits);
    else if (hits.length) snapshot += 1;
  }
  if (snapshot) console.warn(`WARN: ${snapshot} files of the shared records snapshot name a local place; the next records build replaces them.`);
  if (problems.length) {
    for (const p of problems.slice(0, 40)) console.error(`FAIL: ${p}`);
    if (problems.length > 40) console.error(`... and ${problems.length - 40} more`);
    console.error('A public record never names a local drive or folder: say what the source is, not where a copy is. If only built files are named, build them again.');
    process.exit(1);
  }
  console.log(`public-record-places OK: ${files.length} data files${build.some((b) => b.own) ? ` and ${build.filter((b) => b.own).length} built record files` : ' (no records build of this tree here)'} name no local drive or folder`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
