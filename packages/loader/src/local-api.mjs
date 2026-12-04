#!/usr/bin/env node
/**
 * The records API answered on this machine: the real Pages Functions (functions/_api/elections,
 * parties, persons, sources, register-interests, graph, stats, votes) run against the records
 * build's database (tmp/records/civgraph-records.sqlite) through the storage adapter: the D1
 * binding shape (toD1) over the SQLite record store (openSqlite), as tests/unit/storage.test.mjs
 * runs the real handlers. Production is untouched: there the same Functions read D1.
 *
 * The local servers are static, so without this the map app's party and person pages
 * (packages/map/src/app/entity-bridge.js fetches /_api/parties and /_api/persons) found no record.
 *
 *   answerRecordApi(url, { method, headers })  a Response, or null when the URL is not a
 *                                              records route or there is no records build
 *   node packages/loader/src/local-api.mjs --port <n> [--exit-with-stdin]
 *                                              the same over HTTP, for scripts/dev/test-server.py;
 *                                              prints "ready <port>" once listening, and with
 *                                              --exit-with-stdin exits when its stdin closes
 *                                              (the parent server has gone)
 *
 * A record's own page (/browse/<type>/<slug>, and an entity type's list /browse/<type>/) is
 * answered the same way, by its Function (functions/browse/<type>/), with ASSETS reading the
 * site's own files (the Browse shell, the grouped years' JSON) and CIVGRAPH_SSR_RECORDS /
 * CIVGRAPH_SSR_PREVIEW taken from this process's environment (unset: the configured default).
 *
 * Nothing is proxied and nothing is written: the database is opened read-only.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { RECORDS_DB, REPO_ROOT } from './paths.mjs';
import { buildVar } from '@civgraph/config/node';
import { toD1 } from '@civgraph/storage/store.js';
import { openSqlite } from '@civgraph/storage/node';
import { fsBlobStore, r2FromDir } from '@civgraph/storage/blob-fs.mjs';

/** The /_api/ routes whose Functions read only the records database (binding ELECTIONS_DB). */
export const RECORD_API_ROUTES = ['elections', 'find', 'graph', 'lists', 'parties', 'persons', 'register-interests', 'sources', 'stats', 'votes'];
const ROUTE = new RegExp(`^/_api/(${RECORD_API_ROUTES.join('|')})/?$`);

/**
 * A records Function's handler, called with the Pages context answerRecordApi builds.
 * @typedef {(context: { request: Request, env: object, params: object, waitUntil: (p: Promise<unknown>) => void,
 *   next: () => Promise<Response> }) => Response | Promise<Response>} RecordHandler
 */

const RECORD_PAGE = /^\/browse\/([a-z-]+)\//;

/**
 * The Elections app's unreleased routes (owner, 29 Nov 2026), answered by their Functions with the
 * switches and identity this process is started with (CIVGRAPH_ELECTIONS_POLLS, CIVGRAPH_ELECTIONS_LIVE,
 * and for the operator's entry form CIVGRAPH_ALLOW_DEV_AUTH + CIVGRAPH_DEV_AUTH_EMAIL + CIVGRAPH_ADMINS
 * or CIVGRAPH_LIVE_OPERATORS), and the live counts in a local folder (tmp/live-counts/, ELECTIONS_LIVE,
 * a BlobStore over the folder that the handlers take as it is: packages/storage boundBlobStore).
 * The polls are private and outside the repository: ELECTIONS_POLLS is the CIVGRAPH_POLLS_DIR
 * folder (polls.json, sources.json); without it the polls route answers 503 when switched on.
 * Unset, they answer 404 as in production.
 */
export const PREVIEW_ROUTES = /** @type {const} */ ({
  '/_api/elections-preview/polls': 'functions/_api/elections-preview/polls.js',
  '/_api/elections-preview/live': 'functions/_api/elections-preview/live.js',
  '/_api/contributions/live-count': 'functions/_api/contributions/live-count.js',
});
const PREVIEW_ENV = ['CIVGRAPH_ELECTIONS_POLLS', 'CIVGRAPH_ELECTIONS_LIVE', 'CIVGRAPH_ALLOW_DEV_AUTH', 'CIVGRAPH_DEV_AUTH_EMAIL', 'CIVGRAPH_ADMINS', 'CIVGRAPH_CONTRIBUTORS', 'CIVGRAPH_LIVE_OPERATORS'];
/** Where the local live counts are kept (gitignored tmp/). */
export const LOCAL_LIVE_DIR = path.join(REPO_ROOT, 'tmp', 'live-counts');

/**
 * The records bindings for one database file, opened once: ELECTIONS_DB and, when
 * CIVGRAPH_LOCAL_BUCKET names a folder standing in for the public bucket, MAPS_BUCKET (the views
 * that read it: the open data release, the place lookup; unset, they answer 503 as without R2).
 * @param {string} dbFile
 */
function recordsEnv(dbFile) {
  if (!envs.has(dbFile)) {
    const bucketDir = buildVar('CIVGRAPH_LOCAL_BUCKET');
    envs.set(dbFile, { ELECTIONS_DB: toD1(openSqlite(dbFile, { readOnly: true })), ...(bucketDir ? { MAPS_BUCKET: r2FromDir(bucketDir) } : {}) });
  }
  return envs.get(dbFile);
}

/**
 * Answer one of the unreleased routes (PREVIEW_ROUTES), or null for any other URL.
 * @param {URL} requestUrl @param {{ method: string, headers: Record<string, string>, body?: string | null }} init
 * @returns {Promise<Response | null>}
 */
async function answerPreview(requestUrl, { method, headers, body = null }) {
  const pathname = requestUrl.pathname.replace(/\/+$/, '');
  const rel = /** @type {Record<string, string>} */ (PREVIEW_ROUTES)[pathname];
  if (!rel) return null;
  const key = `preview:${rel}`;
  if (!modules.has(key)) modules.set(key, import(pathToFileURL(path.join(REPO_ROOT, rel)).href));
  const mod = /** @type {Record<string, RecordHandler | undefined>} */ (/** @type {unknown} */ (await modules.get(key)));
  const handler = method === 'POST' ? mod['onRequestPost'] : mod['onRequestGet'] || mod['onRequest'];
  if (!handler) return new Response(JSON.stringify({ error: 'method not allowed' }), { status: 405 });
  /** @type {Promise<unknown>[]} */
  const pending = [];
  /** @type {Record<string, unknown>} */
  const env = Object.fromEntries(PREVIEW_ENV.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));
  if (env['CIVGRAPH_ELECTIONS_LIVE'] === '1') Object.assign(env, { ELECTIONS_LIVE: fsBlobStore(LOCAL_LIVE_DIR) });
  const pollsDir = buildVar('CIVGRAPH_POLLS_DIR');
  if (env['CIVGRAPH_ELECTIONS_POLLS'] === '1' && pollsDir) Object.assign(env, { ELECTIONS_POLLS: fsBlobStore(path.resolve(REPO_ROOT, pollsDir)) });
  if (existsSync(RECORDS_DB)) {
    Object.assign(env, recordsEnv(RECORDS_DB));
  }
  return handler({
    request: new Request(requestUrl.toString(), { method, headers, ...(body !== null && method === 'POST' ? { body } : {}) }),
    env,
    params: {},
    waitUntil: (/** @type {Promise<unknown>} */ p) => pending.push(p),
    next: async () => new Response('not found', { status: 404 }),
  });
}

/** A page type's Function file (functions/browse/<type>/), the one the deployment routes. @param {string} type */
const pageFunctionFile = (type) => path.join(REPO_ROOT, 'functions', 'browse', type, '[[path]].js');

/**
 * The page type whose Function answers this path (a record's page or an entity list), or null.
 * @param {string} pathname
 */
export function recordPageRoute(pathname) {
  const match = RECORD_PAGE.exec(String(pathname || ''));
  return match && existsSync(pageFunctionFile(/** @type {string} */ (match[1]))) ? /** @type {string} */ (match[1]) : null;
}

/**
 * The site's own file for a URL, as Pages' ASSETS serves it: /browse/ is site/browse/index.html.
 * @param {Request} request
 */
async function siteAsset(request) {
  const { pathname } = new URL(request.url);
  const rel = decodeURIComponent(pathname).replace(/^\/+/, '');
  for (const file of [path.join(REPO_ROOT, 'site', rel, rel.endsWith('/') || !rel ? 'index.html' : ''), path.join(REPO_ROOT, rel)]) {
    if (file && existsSync(file) && !file.endsWith(path.sep)) {
      try {
        const body = readFileSync(file);
        return new Response(body, { status: 200, headers: { 'Content-Type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/json' } });
      } catch { /* a directory */ }
    }
  }
  return new Response('not found', { status: 404 });
}

/** @param {string} type */
async function pageModule(type) {
  const key = `page:${type}`;
  if (!modules.has(key)) {
    modules.set(key, import(pathToFileURL(pageFunctionFile(type)).href));
  }
  return /** @type {Promise<{ onRequestGet?: RecordHandler, onRequest?: RecordHandler }>} */ (modules.get(key));
}

/**
 * The route name for a pathname (/_api/parties -> 'parties'), or null.
 * @param {string | null | undefined} pathname
 */
export function recordApiRoute(pathname) {
  const match = ROUTE.exec(String(pathname || ''));
  return match ? match[1] : null;
}

/** @type {Map<string, Promise<{ onRequestGet?: RecordHandler, onRequest?: RecordHandler }>>} */
const modules = new Map();
/** @type {Map<string, { ELECTIONS_DB: ReturnType<typeof toD1> }>} */
const envs = new Map();

/** @param {string} route */
async function functionModule(route) {
  if (!modules.has(route)) {
    modules.set(route, import(pathToFileURL(path.join(REPO_ROOT, 'functions', '_api', route, 'index.js')).href));
  }
  return /** @type {Promise<{ onRequestGet?: RecordHandler, onRequest?: RecordHandler }>} */ (modules.get(route));
}

/**
 * Answer a records API request from the local build. `url` is absolute or a path; `dbFile`
 * defaults to the records build. GET and HEAD only, as the app uses them.
 * @param {string | URL} url
 * @param {{ method?: string | undefined, headers?: Record<string, string>, dbFile?: string, body?: string | null }} [options]
 * @returns {Promise<Response | null>}
 */
export async function answerRecordApi(url, { method = 'GET', headers = {}, dbFile = RECORDS_DB, body = null } = {}) {
  const requestUrl = new URL(url, 'http://127.0.0.1');
  const preview = await answerPreview(requestUrl, { method, headers, body });
  if (preview) return preview;
  const route = recordApiRoute(requestUrl.pathname);
  const pageType = route ? null : recordPageRoute(requestUrl.pathname);
  if ((!route && !pageType) || !existsSync(dbFile)) return null;
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'method not allowed' }), { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  recordsEnv(dbFile);
  const mod = route ? await functionModule(route) : await pageModule(/** @type {string} */ (pageType));
  const handler = /** @type {RecordHandler} */ (mod.onRequestGet || mod.onRequest);
  /** @type {Promise<unknown>[]} */
  const pending = [];
  const context = {
    request: new Request(requestUrl.toString(), { method: 'GET', headers }),
    env: pageType
      ? {
        .../** @type {{ ELECTIONS_DB: ReturnType<typeof toD1> }} */ (envs.get(dbFile)),
        ASSETS: { fetch: siteAsset },
        ...Object.fromEntries(['CIVGRAPH_SSR_RECORDS', 'CIVGRAPH_SSR_PREVIEW'].filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]])),
      }
      : /** @type {{ ELECTIONS_DB: ReturnType<typeof toD1> }} */ (envs.get(dbFile)),
    params: {},
    waitUntil: (/** @type {Promise<unknown>} */ p) => pending.push(p),
    next: async () => new Response('not found', { status: 404 }),
  };
  return handler(context);
}

/**
 * Write a fetch Response to a node:http ServerResponse.
 * @param {import('node:http').ServerResponse} res
 * @param {Response} response
 * @param {{ head?: boolean }} [options]
 */
export async function sendResponse(res, response, { head = false } = {}) {
  const body = Buffer.from(await response.arrayBuffer());
  /** @type {Record<string, string | number>} */
  const out = {};
  response.headers.forEach((value, key) => { out[key] = value; });
  out['content-length'] = body.length;
  res.writeHead(response.status, out);
  res.end(head ? undefined : body);
}

/**
 * @param {number} port
 * @param {boolean} exitWithStdin
 */
async function serve(port, exitWithStdin) {
  const server = createServer(async (req, res) => {
    try {
      /** @type {Record<string, string>} */
      const headers = {};
      for (const h of /** @type {const} */ (['accept', 'if-none-match', 'content-type'])) if (req.headers[h]) headers[h] = /** @type {string} */ (req.headers[h]);
      /** @type {Buffer[]} */
      const chunks = [];
      if (req.method === 'POST') for await (const chunk of req) chunks.push(/** @type {Buffer} */ (chunk));
      // The page's own origin (the test server passes it on), so a redirect's Location is on it.
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '127.0.0.1');
      const response = await answerRecordApi(new URL(/** @type {string} */ (req.url), `http://${host}`), { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks).toString('utf8') : null });
      if (!response) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('not found');
        return;
      }
      await sendResponse(res, response, { head: req.method === 'HEAD' });
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(String(/** @type {Error | null | undefined} */ (error)?.stack || error));
    }
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`ready ${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`);
  });
  if (exitWithStdin) {
    process.stdin.on('end', () => process.exit(0));
    process.stdin.on('close', () => process.exit(0));
    process.stdin.resume();
  }
}

if (process.argv[1] && path.basename(process.argv[1]) === 'local-api.mjs') {
  const i = process.argv.indexOf('--port');
  serve(i > 0 ? Number(process.argv[i + 1]) : 0, process.argv.includes('--exit-with-stdin'));
}
