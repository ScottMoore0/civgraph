#!/usr/bin/env node
/**
 * The build-time configuration: repository paths, the record build's locations, and every
 * environment variable the scripts read, resolved in one place from one environment.
 *
 * REFACTOR-PLAN.md item 7 (config). The runtime half, which Pages Functions can bundle, is
 * packages/config/src/config.js; this module re-exports it, so a script needs one import.
 *
 * It replaces the constants scattered through scripts/ (the data origin, the User-Agent,
 * CIVGRAPH_* defaults). Switched over so far: packages/loader/src/paths.mjs re-exports recordPaths()
 * from here (CFG-2; paths.py stays the Python twin, held equal by paths.test.mjs),
 * and scripts/records and scripts/lib take the origins, the User-Agent and their CIVGRAPH_*
 * variables from here (CFG-4 for those folders). Requests to other services take crawlHeaders()
 * below.
 *
 *   node packages/config/src/node.mjs            the resolved configuration, as JSON
 *   node packages/config/src/node.mjs --env      the environment variables it knows, and which are set
 *   node packages/config/src/node.mjs --check    the preflight (packages/config/src/check.mjs; npm run config:check)
 *
 * Neither prints a secret's value: a secret is reported as set or unset. The Python scripts can
 * read the same values with `node packages/config/src/node.mjs` until paths.py is retired.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { API, BINDINGS, CACHE, ELECTION_DATA, PORTRAITS, RUNTIME_VARS, SECRETS, SITE, binding, environmentFor, runtimeVar } from './config.js';

export { API, BINDINGS, CACHE, ELECTION_DATA, PORTRAITS, RUNTIME_VARS, SECRETS, SITE, binding, environmentFor, runtimeVar };

/**
 * The Wikimedia projects, by registrable domain: a host is one of them when it is the domain or a
 * subdomain of it (en.wikipedia.org, www.wikidata.org, query.wikidata.org, commons.wikimedia.org,
 * upload.wikimedia.org). scripts/ingest/wikimedia_headers.py is the Python twin, held equal by
 * the crawl-headers unit test.
 */
export const WIKIMEDIA_DOMAINS = Object.freeze(['wikipedia.org', 'wikidata.org', 'wikimedia.org']);

/** @param {string} host @returns {boolean} */
export function isWikimediaHost(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  return WIKIMEDIA_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`));
}

/**
 * The headers of a request to another service. They set a User-Agent only when `url` is on a host
 * in WIKIMEDIA_DOMAINS, and then it is SITE.userAgent; otherwise the client library's default
 * applies (undici's for Node fetch).
 *
 * `extra` is copied as given (Accept, Range, an API key header), less any User-Agent key in any
 * letter case, which is dropped.
 *
 * @param {Record<string, string>} [extra]
 * @param {{ url?: string | URL }} [to] the URL the request goes to
 * @returns {Record<string, string>}
 */
export function crawlHeaders(extra = {}, { url } = {}) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [name, value] of Object.entries(extra)) {
    if (name.toLowerCase() !== 'user-agent') out[name] = value;
  }
  if (url !== undefined) {
    let host = '';
    try { host = new URL(String(url)).hostname; } catch { /* not a URL: no User-Agent */ }
    if (isWikimediaHost(host)) out['User-Agent'] = SITE.userAgent;
  }
  return out;
}

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Where records:build writes unless CIVGRAPH_BUILD_DIR says otherwise. */
export const DEFAULT_BUILD_DIR = 'tmp/records';

/**
 * The environment variables of the build, ingest and publish scripts. `default` is what an unset
 * variable means; `secret` ones are read from .env.local by the scripts that need them and are
 * never printed. Dev and test knobs (TEST_*, PORT, PW_*) stay with their scripts.
 */
/** @typedef {{ default?: string, secret?: boolean, purpose: string }} VarSpec */
/** @type {Readonly<Record<string, VarSpec>>} */
export const BUILD_VARS = Object.freeze({
  CIVGRAPH_BUILD_DIR: { default: DEFAULT_BUILD_DIR, purpose: "the record build's output tree ('legacy' = the old in-tree locations)" },
  CIVGRAPH_RECORDS_DB: { default: 'tmp/records/civgraph-records.sqlite', purpose: 'the local records database the tests and tools open' },
  CIVGRAPH_VOTES_DIR: { default: '', purpose: 'the parliamentary votes dataset, kept outside the repository and pinned by checksum' },
  CIVGRAPH_RECORDS_ORDER_CHECK: { default: 'on', purpose: "records:check's reversed-order copy of the records database (order.test.mjs, about 3.4 GB and minutes): 'skip' leaves it out, which only a stream's npm run rebuild sets; a landing rebuild (--landing), the main checkout's pre-publish rebuild and a direct records:check run it" },
  CIVGRAPH_POLLS_DIR: { default: '', purpose: "the Elections app's opinion polls (polls.json, sources.json): private, kept outside the repository and off GitHub (owner, 4 Dec 2026)" },
  CIVGRAPH_GAZETTE_DIR: { default: '', purpose: 'the Belfast Gazette working folder (outside the repository)' },
  CIVGRAPH_NI_INTAKE: { default: '', purpose: 'the NI council elections intake folder' },
  CIVGRAPH_INTAKE_ROOT: { default: '', purpose: 'where intake batches live (outside the repository; the intake CLI takes the batch folder as an argument)' },
  CIVGRAPH_ARCHIVE_DIR: { default: 'archive', purpose: 'the offline copy of the retired archive/ tree' },
  CIVGRAPH_I18N_CACHE: { default: 'tmp/i18n-cache', purpose: 'the place-name crosswalk download cache' },
  CIVGRAPH_PYTHON: { default: '', purpose: 'a Python with pypdf, for the register PDFs' },
  CIVGRAPH_WRANGLER_JS: { default: '', purpose: "wrangler's entry script, when it is not the project's" },
  CIVGRAPH_SITE_URL: { default: SITE.origin, purpose: 'the deployment verify-live checks' },
  CIVGRAPH_LOCAL_BUCKET: { default: '', purpose: 'a folder standing in for the public bucket (MAPS_BUCKET) on the local servers: the open data release and the place lookup files' },
  CIVGRAPH_HOLDINGS_DIR: { default: '', purpose: 'a folder with a made-up holdings list, for a trial of the holdings tools; else the main checkout\'s private one' },
  CIVGRAPH_PRIVATE_WORDS: { default: '', purpose: 'the list of words that may not appear in the public repository (scripts/lib/private-words.mjs), kept out of it; else beside the main checkout\'s private central index' },
  CIVGRAPH_PORTRAITS_DIR: { default: 'tmp/portraits', purpose: 'where the person-portrait fetch writes its thumbnails for the R2 upload (gitignored)' },
  WALKER_DIR: { default: '', purpose: 'the Walker results working folder' },
  HOP_ARCHIVE: { default: '', purpose: 'the local History of Parliament archive (archive.sqlite)' },
  R2_ACCOUNT_ID: { secret: true, purpose: 'R2 S3 endpoint account (.env.local)' },
  R2_ACCESS_KEY_ID: { secret: true, purpose: 'R2 S3 key (.env.local)' },
  R2_SECRET_ACCESS_KEY: { secret: true, purpose: 'R2 S3 secret (.env.local)' },
  CLOUDFLARE_API_TOKEN: { secret: true, purpose: 'wrangler and the Pages API' },
});

/** The record build's file locations (the contract of packages/loader/src/paths.mjs recordPaths). */
export function recordPaths(env = process.env) {
  const value = String(/** @type {{ CIVGRAPH_BUILD_DIR?: string }} */ (env).CIVGRAPH_BUILD_DIR || '').trim() || DEFAULT_BUILD_DIR;
  const BUILD = value === 'legacy' ? null : path.resolve(REPO_ROOT, value);
  const at = (/** @type {string} */ built, /** @type {string} */ legacy) => (BUILD ? path.join(BUILD, built) : path.join(REPO_ROOT, legacy));
  return {
    BUILD_DIR: BUILD,
    ELECTION_BUNDLE_DIR: at('elections', 'render/metadata/elections-test2'),
    ELECTION_MANIFEST: at('elections-test2.json', 'render/metadata/elections-test2.json'),
    ELECTION_REPORT: at('elections-test2-report.json', 'render/metadata/elections-test2-report.json'),
    ELECTION_SUMMARY_DIR: at('elections-summaries', 'render/metadata/elections-test2-summaries'),
    PROVENANCE_FILE: at('election-provenance.json', 'data/database/election-provenance.json'),
    PROVENANCE_PART_DIR: at('election-provenance-parts', 'data/database/election-provenance-parts'),
    PROVENANCE_SHARD_DIR: at('election-provenance', 'render/metadata/election-provenance'),
    BROWSE_DIR: at('browse', 'data/browse'),
    GRAPH_DIR: at('graph', 'data/graph'),
    // CIVGRAPH_RECORDS_DB (a copy of a build elsewhere, e.g. on another drive) or the build's own.
    RECORDS_DB: path.resolve(REPO_ROOT, String(/** @type {{ CIVGRAPH_RECORDS_DB?: string }} */ (env).CIVGRAPH_RECORDS_DB || '').trim() || 'tmp/records/civgraph-records.sqlite'),
  };
}

/** Fixed repository locations (relative to REPO_ROOT, forward slashes). */
export const REPO_PATHS = Object.freeze({
  functions: 'functions',
  migrations: 'packages/schema/migrations',
  routesManifest: 'site/_routes.json',
  wranglerToml: 'wrangler.toml',
  tmp: 'tmp',
  appBuild: 'site/app/build',
  uiTokens: 'packages/ui/assets', // served at /assets/ui/ (packages/served.json)
  electionsSource: 'data/elections-source/data/elections',
  electionsData: 'data/elections',
  mapsCatalogue: 'data/database/maps.json',
  layerMetadata: 'render/metadata/maps-test.json',
  catalogueSource: 'data/catalogue/catalogue.source.json',
  intakeReceipts: 'data/intake',
  intakeSchema: 'scripts/intake/batch.schema.json',
  envFile: '.env.local',
});

/**
 * Absolute path of a REPO_PATHS entry or of any repository-relative path.
 * @param {keyof typeof REPO_PATHS | string} nameOrRelative
 */
export function repoPath(nameOrRelative) {
  const rel = Object.hasOwn(REPO_PATHS, nameOrRelative) ? REPO_PATHS[/** @type {keyof typeof REPO_PATHS} */ (nameOrRelative)] : nameOrRelative;
  return path.join(REPO_ROOT, ...String(rel).split('/'));
}

/**
 * One BUILD_VARS variable as set, or its default when it is unset or blank. A name BUILD_VARS
 * does not list throws, so a misspelt variable fails where it is read instead of reading as unset.
 * @param {string} name
 * @param {NodeJS.ProcessEnv | Record<string, string|undefined>} [env]
 * @returns {string}
 */
export function buildVar(name, env = process.env) {
  if (!Object.hasOwn(BUILD_VARS, name)) throw new Error(`unknown build variable ${name} (packages/config/src/node.mjs BUILD_VARS)`);
  return String(env[name] ?? '').trim() || /** @type {VarSpec} the name is listed (checked above) */ (BUILD_VARS[name]).default || '';
}

// RUNTIME_VARS (config.js) is read by any name here: an unknown name reads as undefined.
const isSecret = (/** @type {string} */ name) => Boolean(BUILD_VARS[name]?.secret || /** @type {Readonly<Record<string, { secret?: boolean } | undefined>>} */ (RUNTIME_VARS)[name]?.secret);

/**
 * The whole configuration for one environment. Pure: everything comes from `env`, so a test can
 * resolve any combination without touching process.env.
 */
export function loadConfig(env = process.env) {
  const get = (/** @type {string} */ name) => buildVar(name, env);
  const abs = (/** @type {string} */ p) => (p ? path.resolve(REPO_ROOT, p) : null);
  return {
    site: SITE,
    api: { current: API.current, versions: [...API.versions], legacyPrefix: API.legacyPrefix, prefix: API.prefix(API.current) },
    bindings: BINDINGS,
    cache: CACHE,
    repoRoot: REPO_ROOT,
    records: recordPaths(env),
    recordsDb: abs(get('CIVGRAPH_RECORDS_DB')),
    votesDir: abs(get('CIVGRAPH_VOTES_DIR')),
    pollsDir: abs(get('CIVGRAPH_POLLS_DIR')),
    gazetteDir: abs(get('CIVGRAPH_GAZETTE_DIR')),
    niIntakeDir: abs(get('CIVGRAPH_NI_INTAKE')),
    intakeRoot: abs(get('CIVGRAPH_INTAKE_ROOT')),
    archiveDir: abs(get('CIVGRAPH_ARCHIVE_DIR')),
    i18nCache: abs(get('CIVGRAPH_I18N_CACHE')),
    verifySite: get('CIVGRAPH_SITE_URL').replace(/\/+$/, ''),
    paths: Object.fromEntries(Object.keys(REPO_PATHS).map((k) => [k, repoPath(k)])),
  };
}

/** Every known variable with whether it is set; values only for non-secrets. */
export function describeEnv(env = process.env) {
  const rows = [];
  for (const [name, spec] of [...Object.entries(BUILD_VARS), ...Object.entries(RUNTIME_VARS)]) {
    const set = String(env[name] ?? '').trim() !== '';
    rows.push({
      name,
      scope: Object.hasOwn(BUILD_VARS, name) ? 'build' : 'runtime',
      set,
      value: isSecret(name) ? (set ? '(set)' : '') : (set ? String(env[name]) : ''),
      default: /** @type {VarSpec} */ (spec).default ?? '',
      purpose: spec.purpose,
    });
  }
  return rows;
}

// Run directly: node packages/config/src/node.mjs (the pattern also matches the old scripts/lib/config.mjs path).
const invokedDirectly = process.argv[1] && /[\\/](scripts[\\/]lib[\\/]config|packages[\\/]config[\\/]src[\\/]node)\.mjs$/.test(path.resolve(process.argv[1]));
if (invokedDirectly) {
  if (process.argv.includes('--check')) {
    // not awaited: check.mjs imports this module, which must finish evaluating first
    void import('./check.mjs').then(({ main }) => { process.exitCode = main(process.argv.slice(2).filter((a) => a !== '--check')); });
  } else if (process.argv.includes('--env')) {
    for (const r of describeEnv()) console.log(`${r.set ? '*' : ' '} ${r.name.padEnd(32)} ${r.scope.padEnd(8)} ${r.value || (r.default ? `(default ${r.default})` : '')}`);
  } else {
    const { bindings: _b, ...rest } = loadConfig();
    console.log(JSON.stringify(rest, null, 2));
  }
}
