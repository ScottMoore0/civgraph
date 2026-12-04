/**
 * The site's runtime configuration in one place: origins, the API versions, the Pages bindings
 * and the environment variables the Functions read, and the cache policies.
 *
 * REFACTOR-PLAN.md item 7 (config). This is the half that runs in Pages Functions, so it has no
 * file system, no process.env and no Node imports. packages/config/src/node.mjs is the build-time half
 * (paths and the environment variables of the scripts) and re-exports everything here.
 *
 * NOTHING IS SWITCHED OVER YET. The constants below are still also written out where they are
 * used (shell.js SITE_ORIGIN, _records.js cache headers, wrangler.toml). tests/unit/config.test.mjs
 * holds this file equal to those copies, so the later switch-over is a mechanical import change.
 *
 * Never put a secret's VALUE here: SECRETS lists names only. The repository is public.
 */

/** Public origins and identity. */
export const SITE = /* @__PURE__ */ Object.freeze({
  name: 'Civgraph',
  origin: 'https://civgraph.net',
  /** R2 public bucket boundaries-data, behind the CDN: tiles, FGBs, thumbnails, downloads. */
  dataOrigin: 'https://data.civgraph.net',
  /**
   * The User-Agent of requests to Civgraph's own services (civgraph.net, data.civgraph.net, the
   * dev proxies to them), and of requests to the hosts in WIKIMEDIA_DOMAINS. Requests to other
   * services take their headers from crawlHeaders() in packages/config/src/node.mjs. The
   * crawl-headers unit test lists the files that read it.
   */
  userAgent: 'civgraph-research (+https://civgraph.net)',
});

/**
 * Portraits of persons (owner-approved 28 Nov 2026): the Wikimedia Commons image a person's
 * Wikidata item names (P18), copied at Commons' standard thumbnail widths to the public bucket
 * under `prefix` and served from dataOrigin with a credit line beside it, never hotlinked.
 * scripts/ingest/wikipedia/fetch-person-portraits.mjs fetches them; the Browse person record
 * carries the one it shows (scripts/lib/person-portraits.mjs).
 *
 * `showLiving` says whether a person with no death date is shown with a portrait: on (the owner,
 * 28 Nov 2026). Turning it off needs a records rebuild (the records drop living persons'
 * portraits) and the files under the prefix removed; turning it on, the fetch and a rebuild.
 */
export const PORTRAITS = /* @__PURE__ */ Object.freeze({
  showLiving: true,
  prefix: 'data/portraits',
  /** Commons standard widths (the API rounds a request up to one): the person page and lists. */
  widths: /* @__PURE__ */ Object.freeze({ page: 330, list: 120 }),
});

/**
 * Election data on the public bucket, served from dataOrigin (owner decisions O-A and O-B,
 * 29 Nov 2026). `openData`: the CC BY 4.0 downloads, one CSV and JSON per election and the bulk
 * files, with index.json (scripts/build/elections-app/open-data.mjs). `lookup`: the place lookup's
 * names and boundary shares (scripts/build/elections-app/place_lookup.py). Each is read by
 * /_api/elections (view=open-data, view=lookup) and uploaded only with the owner's approval.
 */
export const ELECTION_DATA = /* @__PURE__ */ Object.freeze({
  openData: 'data/elections-open-data/v1/',
  lookup: 'data/elections-lookup/v1/',
});

/**
 * The public API. `/_api/*` is the original, unversioned surface and stays an alias for good;
 * `/api/v1/*` is the versioned one (functions/api/v1/[[path]].js), which delegates to the same
 * handlers. A breaking change to a contract makes a v2; v1 keeps answering.
 */
export const API = /* @__PURE__ */ Object.freeze({
  current: 'v1',
  versions: /* @__PURE__ */ Object.freeze(['v1']),
  legacyPrefix: '/_api',
  prefix: (version = 'v1') => `/api/${version}`,
});

/**
 * Every binding a Function may read, with what it is. `environments` says where wrangler.toml
 * binds it; a binding with `retiring` is on its way out and may already be gone from
 * wrangler.toml. `optional` bindings are read when present and answered 503 (or a fallback)
 * when absent, by design.
 */
export const BINDINGS = /* @__PURE__ */ Object.freeze({
  ELECTIONS_DB: /* @__PURE__ */ Object.freeze({
    kind: 'd1', name: 'civgraph-records', environments: ['production'],
    purpose: 'the records database: elections, persons, parties, sources, votes, graph, maps, layers and the catalogue',
  }),
  PRONI_DB: /* @__PURE__ */ Object.freeze({
    kind: 'd1', name: 'proni-catalogue', environments: ['production', 'preview'],
    purpose: 'the PRONI eCatalogue with its FTS5 index (kept separate: FTS5 blocks D1 export)',
  }),
  QUB_DB: /* @__PURE__ */ Object.freeze({
    kind: 'd1', name: 'qub-catalogue', environments: ['production'], optional: true,
    purpose: 'the Independent QUB Catalogue (records within Civgraph scope) with its FTS5 index; bound in production (owner, 27 Nov 2026)',
  }),
  // The Irish University Libraries Search (/libraries): QUB, University of Galway, UL and DCU records within Civgraph
  // scope, one search over works with "Held by" lists (FTS5, so kept apart as QUB's), built by
  // scripts/records/library/build_app_db.py. Not bound anywhere yet: the owner approves the database (LANDING.md of w29-libraries).
  LIBRARY_DB: /* @__PURE__ */ Object.freeze({
    kind: 'd1', name: 'library-catalogue', environments: [], optional: true,
    purpose: 'the combined Irish university libraries catalogue (records within Civgraph scope, clustered into works) with its FTS5 index; not bound yet',
  }),
  // The Lawmakers app's speech search: one database per chamber (FTS5, so kept apart from the records,
  // as PRONI's and QUB's), built by scripts/records/speeches/build-speeches-db.py and loaded by
  // load-speeches-d1.mjs (owner approval of 28 Nov 2026). A chamber is bound once its database is fully
  // loaded; until then its endpoints answer 503.
  SPEECHES_SEANAD_DB: /* @__PURE__ */ Object.freeze({
    kind: 'd1', name: 'civgraph-speeches-seanad', environments: ['production'], optional: true,
    purpose: 'the Seanad debates 1922-2026 with their FTS5 index (Lawmakers speech search); bound in production (owner, 28 Nov 2026)',
  }),
  SPEECHES_DAIL_DB: /* @__PURE__ */ Object.freeze({
    kind: 'd1', name: 'civgraph-speeches-dail', environments: ['production'], optional: true,
    purpose: 'the Dáil debates 1919-2026 with their FTS5 index (Lawmakers speech search); bound in production (owner, 28 Nov 2026)',
  }),
  SPEECHES_COMMONS_DB: /* @__PURE__ */ Object.freeze({
    kind: 'd1', name: 'civgraph-speeches-commons', environments: ['production'], optional: true,
    purpose: 'the Commons speeches of Irish and NI members, 1803-2026 with their FTS5 index (Lawmakers speech search); bound in production (owner, 28 Nov 2026)',
  }),
  PRONI_KV: /* @__PURE__ */ Object.freeze({ kind: 'kv', environments: ['production', 'preview'], purpose: 'PRONI app cache' }),
  SPATIAL_INDEX: /* @__PURE__ */ Object.freeze({ kind: 'kv', environments: ['production'], purpose: 'names and spatial chunks for /_api/search and /_api/spatial' }),
  CIVGRAPH_CONTRIBUTION_QUEUE: /* @__PURE__ */ Object.freeze({ kind: 'kv', environments: ['production'], purpose: 'the contribution review queue' }),
  MAPS_BUCKET: /* @__PURE__ */ Object.freeze({ kind: 'r2', name: 'boundaries-data', environments: ['production'], purpose: 'the public data bucket (data.civgraph.net)' }),
  CIVGRAPH_SUBMISSIONS: /* @__PURE__ */ Object.freeze({ kind: 'r2', environments: [], optional: true, purpose: 'an alternative contribution store; not bound' }),
  CIVGRAPH_QUARANTINE: /* @__PURE__ */ Object.freeze({ kind: 'r2', environments: [], optional: true, purpose: 'private intake quarantine bucket; deliberately not bound' }),
  ELECTIONS_LIVE: /* @__PURE__ */ Object.freeze({ kind: 'kv', environments: [], optional: true, purpose: "election-night counts as declared (the Elections app's live mode); not bound until the owner approves (29 Nov 2026)" }),
  ELECTIONS_POLLS: /* @__PURE__ */ Object.freeze({ kind: 'kv', environments: [], optional: true, purpose: "the Elections app's opinion polls (polls.json, sources.json): private, kept off the repository (owner, 4 Dec 2026); locally the CIVGRAPH_POLLS_DIR folder; not bound" }),
  ASSETS: /* @__PURE__ */ Object.freeze({ kind: 'assets', environments: ['production', 'preview'], builtin: true, purpose: 'the Pages static assets' }),
});

/**
 * Environment variables the Functions read. Secrets are set with `wrangler pages secret put`
 * and never appear in the repository; flags are plain switches.
 */
export const RUNTIME_VARS = /* @__PURE__ */ Object.freeze({
  CIVGRAPH_ADMINS: { secret: true, purpose: 'contribution admins (email addresses; fail-closed when unset)' },
  CIVGRAPH_CONTRIBUTORS: { secret: true, purpose: 'contributors (email addresses; fail-closed when unset)' },
  CIVGRAPH_ACCESS_AUD: { secret: true, purpose: 'Cloudflare Access application audience' },
  CIVGRAPH_ACCESS_TEAM_DOMAIN: { secret: true, purpose: 'Cloudflare Access team domain' },
  CIVGRAPH_ALLOW_DEV_AUTH: { secret: true, purpose: 'local auth bypass; must stay unset in production' },
  CIVGRAPH_DEV_AUTH_EMAIL: { secret: true, purpose: 'local auth bypass identity; must stay unset in production' },
  CIVGRAPH_TEST_TRUST_EMAIL_HEADER: { secret: true, purpose: 'tests only; must stay unset in production' },
  CIVGRAPH_VERBOSE_ERRORS: { flag: true, purpose: 'return error detail to the caller (local debugging only)' },
  // Unset means `default`: every record page is server-rendered (Browse review phase 2, 28 Nov 2026);
  // 'none' (or any list without the type) serves the Browse shell with the record's head instead.
  CIVGRAPH_SSR_RECORDS: { flag: true, default: 'all', purpose: "record types rendered on the server (comma list, 'all' or 'none'; unset = all)" },
  CIVGRAPH_SSR_PREVIEW: { flag: true, purpose: 'allow ?ssr=1 previews of server-rendered record pages' },
  // The Elections app's unreleased features (owner, 29 Nov 2026: "Build it, but do not put it
  // public"). Unset or anything but '1' answers 404 at their pages and routes; not set in production.
  CIVGRAPH_ELECTIONS_POLLS: { flag: true, purpose: "'1' turns on the Elections app's polls and projections (/elections/polls/); unset in production" },
  CIVGRAPH_ELECTIONS_LIVE: { flag: true, purpose: "'1' turns on the Elections app's election-night mode (/elections/live/); unset in production" },
  CIVGRAPH_LIVE_OPERATORS: { secret: true, purpose: 'who may enter election-night counts, besides the contribution admins (email addresses; fail-closed when unset)' },
});

/** Names only. A tool that prints the configuration says whether these are set, never what to. */
export const SECRETS = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.entries(RUNTIME_VARS).filter(([, spec]) => /** @type {{ secret?: boolean }} */ (spec).secret).map(([k]) => k));

/** Cache-Control policies, by what is being served. */
export const CACHE = /* @__PURE__ */ Object.freeze({
  /** records answers (packages/api/src/handlers/_records.js cachedJson): invalidated by the dataset version */
  records: 'public, max-age=300, stale-while-revalidate=86400',
  /** a records answer while a delta load is running */
  loading: 'no-store',
  /** an answer served from the last-good copy because D1 failed */
  lastGood: 'public, max-age=60',
  /** permanent redirects of renamed URLs */
  redirect: 'public, max-age=86400',
  /** any error */
  error: 'no-store',
});

/**
 * Per-client request limits on the Functions that do backend work per request (launch audit of
 * 29 Nov 2026, finding 5, decision D4; owner approval 3 Dec 2026). A fixed window per address
 * (CF-Connecting-IP), counted in the isolate's memory (packages/api/src/rate-limit.js): answers
 * from the edge cache are not counted. `general` covers every path under `paths` (functions/
 * _middleware.js); `speechSearch` is the tighter limit the Lawmakers speech search keeps on its
 * D1 requests on top of it (packages/api/src/handlers/speeches/_edge.js). `tracked` caps the
 * addresses one limiter holds. `apiPaths` answer a 429 in JSON; the others in plain text.
 */
export const RATE_LIMITS = /* @__PURE__ */ Object.freeze({
  general: /* @__PURE__ */ Object.freeze({ windowMs: 60_000, max: 300, tracked: 20_000 }),
  speechSearch: /* @__PURE__ */ Object.freeze({ windowMs: 60_000, max: 40, tracked: 5000 }),
  /** path roots (the root itself and everything under it) whose requests are counted */
  paths: /* @__PURE__ */ Object.freeze(['/api', '/_api', '/browse', '/data', '/render/metadata', '/id', '/agent',
    '/elections', '/proni', '/qub', '/libraries']),
  /** path roots whose 429 is JSON */
  apiPaths: /* @__PURE__ */ Object.freeze(['/api', '/_api']),
});

/**
 * Which deployment a request is on, from its host: production (civgraph.net), preview (a Pages
 * preview, *.pages.dev) or local (localhost, 127.0.0.1, wrangler pages dev). Pages exposes no
 * branch name to a Function at request time, so the host is the reliable signal.
 * @param {string | URL | null | undefined} url
 * @returns {'production' | 'preview' | 'local' | 'unknown'}
 */
export function environmentFor(url) {
  let host = '';
  try { host = new URL(String(url)).hostname.toLowerCase(); } catch { return 'unknown'; }
  if (host === 'civgraph.net' || host === 'www.civgraph.net') return 'production';
  if (host.endsWith('.pages.dev')) return 'preview';
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost')) return 'local';
  return 'unknown';
}

/**
 * A binding from a Function's env, by a name this file knows. A misspelt name throws instead of
 * reading undefined and answering 503 forever; an absent binding is null.
 * @template {object} E
 * @template {keyof typeof BINDINGS} K
 * @param {E | null | undefined} env  the Function's env
 * @param {K} name
 * @returns {(K extends keyof E ? NonNullable<E[K]> : never) | null}
 */
export function binding(env, name) {
  if (!Object.hasOwn(BINDINGS, name)) throw new Error(`config.binding(): unknown binding ${name}`);
  return /** @type {(K extends keyof E ? NonNullable<E[K]> : never) | null} */ (/** @type {Partial<Record<string, unknown>> | null | undefined} */ (env)?.[name] ?? null);
}

/**
 * A runtime variable's value as a trimmed string ('' when unset), by a name this file knows.
 * @param {object | null | undefined} env  the Function's env
 * @param {keyof typeof RUNTIME_VARS} name
 * @returns {string}
 */
export function runtimeVar(env, name) {
  if (!Object.hasOwn(RUNTIME_VARS, name)) throw new Error(`config.runtimeVar(): unknown variable ${name}`);
  return String(/** @type {Partial<Record<string, unknown>> | null | undefined} */ (env)?.[name] ?? '').trim();
}
