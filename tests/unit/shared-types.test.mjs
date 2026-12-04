// The shared modules' Node check. config/tsconfig.shared.json (npm run check:types:shared: packages/core's
// .mjs modules and the registries package under full strict with noImplicitAny, as Node runs them) retired
// on 4 Dec 2026 (refactor R3): its files are root files of package projects in the tsc -b solution with
// the same flags and the same environment (nodenext resolution, the Node types, no DOM):
//   packages/core/tsconfig.project.node.json              core's .mjs modules (and format.js, html.js they import)
//   packages/registries/tsconfig.project.browser-node.json the generated browser slices
//   packages/registries/tsconfig.project.json             the registries code, the seed and the slices' generator
// This test holds every entry the retired config had to that check, with no suppressions.
//
//   node --test tests/unit/shared-types.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = (/** @type {string} */ abs) => path.relative(ROOT, path.resolve(abs)).split(path.sep).join('/');

// The retired config's include list (8 Nov 2026, never shrunk). Every file each entry names stays checked.
const RETIRED_INCLUDE = [
  'packages/core/src/*.mjs',
  'packages/registries/src/*.mjs',
  'packages/registries/src/browser/*.mjs',
  'packages/registries/src/seed/*.mjs',
];
// The flags it set, each still on where its files are checked. It also spelled noImplicitAny out beside strict;
// that one may come from strict (it must not be turned off), as in every package project.
const FLAGS = ['strict', 'noImplicitReturns', 'noFallthroughCasesInSwitch', 'noImplicitOverride', 'noUnusedLocals',
  'noUnusedParameters', 'exactOptionalPropertyTypes', 'noUncheckedIndexedAccess', 'noPropertyAccessFromIndexSignature', 'checkJs', 'resolveJsonModule'];
const STRICT_FAMILY = ['noImplicitAny', 'strictNullChecks', 'strictFunctionTypes', 'strictBindCallApply', 'noImplicitThis', 'useUnknownInCatchVariables', 'alwaysStrict'];

/** The files an include entry names (dir/*.ext). @param {string} pattern */
function expand(pattern) {
  const dir = path.posix.dirname(pattern);
  const ext = path.posix.basename(pattern).replace('*', '');
  return readdirSync(path.join(ROOT, dir)).filter((name) => name.endsWith(ext)).map((name) => `${dir}/${name}`);
}

/** @param {string} file repository-relative */
function parse(file) {
  const abs = path.join(ROOT, file);
  const read = ts.readConfigFile(abs, ts.sys.readFile);
  return ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(abs), undefined, abs);
}

const solution = ts.readConfigFile(path.join(ROOT, 'config', 'tsconfig.packages.json'), ts.sys.readFile).config;
const projects = solution.references.map((/** @type {{ path: string }} */ r) => rel(path.join(ROOT, 'config', r.path)));

/** Whether a parsed project checks its files as Node runs them, with every flag the retired config set. */
function nodeCheck(/** @type {ts.ParsedCommandLine} */ p) {
  const o = p.options;
  return o.module === ts.ModuleKind.NodeNext && o.moduleResolution === ts.ModuleResolutionKind.NodeNext
    && (o.types ?? []).includes('node') && !(o.lib ?? []).some((l) => /dom/i.test(l))
    && FLAGS.every((f) => o[f] === true) && STRICT_FAMILY.every((f) => o[f] !== false);
}

test('config/tsconfig.shared.json and check:types:shared are retired', () => {
  assert.equal(existsSync(path.join(ROOT, 'config', 'tsconfig.shared.json')), false);
  const scripts = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
  assert.equal(scripts['check:types:shared'], undefined);
  assert.doesNotMatch(scripts.check, /check:types:shared/);
  assert.match(scripts.check, /npm run check:types:packages/);
});

test('every file the retired config named is a root of a Node-environment project with its flags, in the solution', () => {
  /** @type {Map<string, string>} */
  const checkedBy = new Map();
  for (const p of projects) {
    const parsed = parse(p);
    if (!nodeCheck(parsed)) continue;
    for (const f of parsed.fileNames) checkedBy.set(rel(f), p);
  }
  for (const entry of RETIRED_INCLUDE) {
    const files = expand(entry);
    assert.ok(files.length, `${entry} names no file`);
    for (const file of files) {
      assert.ok(checkedBy.has(file), `${file} (${entry}) is checked by no package project under nodenext with the Node types and the retired flags`);
      const text = readFileSync(path.join(ROOT, file), 'utf8');
      assert.doesNotMatch(text, /@ts-(nocheck|ignore|expect-error)/, `${file} silences the type check`);
      assert.doesNotMatch(text, /\{\s*any(\[\])?\s*\}/, `${file} declares an any`);
    }
  }
  for (const twin of ['packages/core/tsconfig.project.node.json', 'packages/registries/tsconfig.project.browser-node.json']) {
    assert.ok(projects.includes(twin), `${twin} is not in config/tsconfig.packages.json`);
  }
});
