// The strict intake type check (scripts/intake/tsconfig.json, npm run check:types:intake) covers
// the ingest plugins and every ingest script typed so far (rf9-ingest, 12 Nov 2026). A script named
// here may not leave it. No file under scripts/ingest, scripts/intake or packages/intake carries a
// type-check suppression.
//
// Since 15 Dec 2026 (stream w55-rf-t2a) the config names whole folders, not files, so a new ingest
// or intake script is checked without being listed: every script there is checked but for the ones
// it excludes, each named in NOT_YET_TYPED below with its reason, and that list may only shrink.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const CONFIG_PATH = path.join('scripts', 'intake', 'tsconfig.json');
const config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));

/** The files the config checks (repository-relative, forward slashes), as tsc resolves include and exclude. */
function checkedFiles() {
  const abs = path.resolve(CONFIG_PATH);
  const read = ts.readConfigFile(abs, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(abs), undefined, abs);
  return parsed.fileNames.map((f) => path.relative(process.cwd(), f).split(path.sep).join('/'));
}
const CHECKED = new Set(checkedFiles());
/** A TYPED entry (relative to scripts/intake, as the config wrote them) as repository paths. */
const resolve = (/** @type {string} */ entry) => path.posix.normalize(path.posix.join('scripts/intake', entry));

// Ingest scripts the config excludes until they are typed, with the reason. The refactor audit of
// 15 Dec 2026 reserved them for stream T2b, which types them after the wave-55 data streams that
// work in their folders land.
const NOT_YET_TYPED = new Map([
  ['scripts/ingest/persons/verify-person-redirects.mjs', 'reserved for T2b until w55-persons lands'],
  ['scripts/ingest/census/island-stats-breaks.mjs', 'reserved for T2b until w55-nisra and w55-stats land'],
  ['scripts/ingest/census/ni-stats-breaks.mjs', 'reserved for T2b until w55-nisra and w55-stats land'],
  ['scripts/ingest/statistics/read-area-keys.mjs', 'reserved for T2b until w55-stats lands'],
]);

// Paths relative to scripts/intake, as the tsconfig names them.
const TYPED = [
  '../ingest/*/plugin.mjs',
  '../ingest/persons/rebuild-person-ids.mjs',
  '../ingest/census/build-census-cleaning-model.mjs',
  '../ingest/census/build-census-source-inventory.mjs',
  '../ingest/census/build-cso-failed-link-report.mjs',
  '../ingest/census/build-cso-historical-reports-ia-manifest.mjs',
  '../ingest/census/census-emit-cso-carveout-records.mjs',
  '../ingest/census/harvest-opendatani-catalogue.mjs',
  '../ingest/datagovie/harvest-datagovie-catalogue.mjs',
  '../ingest/census/census-emit-gate-records.mjs',
  '../ingest/census/crawl-nisra-publication-files.mjs',
  '../ingest/census/crawl-nisra-publications.mjs',
  '../ingest/census/cso-emit-pxstat-gap-records.mjs',
  '../ingest/census/emit-nisra-publication-records.mjs',
  '../ingest/census/enrich-nisra-records-with-files.mjs',
  '../ingest/census/enrich-nisra-records-with-r2-copies.mjs',
  '../ingest/census/emit-nisra-portal-table-records.mjs',
  '../ingest/census/emit-opendatani-catalogue-records.mjs',
  '../ingest/census/merge-census-pilot.mjs',
  '../ingest/census/mirror-nisra-files-to-ia.mjs',
  '../ingest/census/mirror-opendatani-to-ia.mjs',
  '../ingest/census/probe-nisra-throttle.mjs',
  '../ingest/census/scrape-cso-historical-reports.mjs',
  '../ingest/datagovie/emit-datagovie-catalogue-records.mjs',
  '../ingest/datagovie/harvest-datagovie-licences.mjs',
  '../ingest/dobih/build-dobih-assets.mjs',
  '../ingest/geoportal/build-peatland-geoportal-sources.mjs',
  '../ingest/hills/build-irish-hill-domain-metadata.mjs',
  '../ingest/idb-phelim/build-idb-20260525-lods.mjs',
  '../ingest/idb-phelim/parse-phelim-ed-notes.mjs',
  '../ingest/internet-archive/build-agency-ia-mirror.mjs',
  '../ingest/ni-assembly-opendata/harvest-niassembly-opendata.mjs',
  '../ingest/oireachtas/harvest-oireachtas-opendata.mjs',
  '../ingest/proni/proni-browse-async-fetch.mjs',
  '../ingest/proni/proni-direct-endpoint-probe.mjs',
];

test('check:types:intake is strict and covers the typed ingest scripts', () => {
  const o = config.compilerOptions;
  for (const flag of ['strict', 'checkJs', 'noImplicitReturns', 'noUnusedLocals', 'noUnusedParameters', 'exactOptionalPropertyTypes']) {
    assert.equal(o[flag], true, `${flag} is off`);
  }
  assert.notEqual(o.noImplicitAny, false, 'noImplicitAny is off');
  // noPropertyAccessFromIndexSignature since 20 Nov 2026 (stream w20-refactor2); only add flags.
  assert.equal(o.noPropertyAccessFromIndexSignature, true, 'noPropertyAccessFromIndexSignature is off');
  const plugins = readdirSync('scripts/ingest', { withFileTypes: true }).filter((e) => e.isDirectory())
    .map((e) => `scripts/ingest/${e.name}/plugin.mjs`).filter((f) => existsSync(f));
  assert.ok(plugins.length > 0);
  const missing = [...TYPED.filter((p) => !p.includes('*')).map(resolve), ...plugins].filter((f) => !CHECKED.has(f));
  assert.deepEqual(missing, [], 'a typed ingest script left scripts/intake/tsconfig.json');
});

/** The .mjs scripts git tracks or would track (not gitignored) under a folder. */
function scripts(/** @type {string} */ dir) {
  const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', dir], { encoding: 'utf8' });
  return out.split(/\r?\n/).filter((f) => f.endsWith('.mjs') && existsSync(f));
}

test('every ingest and intake script is checked: the config names whole folders', () => {
  for (const glob of ['*.mjs', 'lib/*.mjs', 'checks/*.mjs', '../ingest/**/*.mjs', '../../packages/intake/src/*.mjs']) {
    assert.ok(config.include.includes(glob), `scripts/intake/tsconfig.json include names ${glob}`);
  }
  // packages/intake/src is its package project's to check (packages-typecheck.test.mjs); this config also checks its top level.
  const unchecked = [...scripts('scripts/ingest'), ...scripts('scripts/intake')]
    .filter((f) => !CHECKED.has(f) && !NOT_YET_TYPED.has(f));
  assert.deepEqual(unchecked, [], 'a script under scripts/ingest or scripts/intake is not type-checked');
  assert.deepEqual((config.exclude || []).map(resolve).sort(), [...NOT_YET_TYPED.keys()].sort(), 'the config excludes exactly NOT_YET_TYPED');
  for (const [rel, reason] of NOT_YET_TYPED) {
    assert.ok(existsSync(rel), `${rel} is gone: take it off NOT_YET_TYPED and the config's exclude`);
    assert.ok(reason.length > 10, `${rel} needs a reason`);
  }
  // The intake CLI and its two contribution scripts joined on 15 Dec 2026 (stream w55-rf-t2a).
  for (const rel of ['scripts/intake/intake.mjs', 'scripts/intake/contributions.mjs', 'scripts/intake/contribution-attachments.mjs']) assert.ok(CHECKED.has(rel), rel);
});

test('no type-check suppressions in the intake and ingest folders', () => {
  /** @type {string[]} */
  const found = [];
  /** @param {string} dir */
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(m|c)?js$/.test(e.name) && /@ts-(nocheck|ignore|expect-error)/.test(readFileSync(p, 'utf8'))) found.push(p);
    }
  };
  for (const dir of ['scripts/ingest', 'scripts/intake', 'packages/intake']) walk(dir);
  assert.deepEqual(found, []);
});
