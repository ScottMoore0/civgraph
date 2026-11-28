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
 * Nothing is proxied and nothing is written: the database is opened read-only.
 */
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { RECORDS_DB, REPO_ROOT } from './paths.mjs';
import { toD1 } from '@civgraph/storage/store.js';
import { openSqlite } from '@civgraph/storage/node';

/** The /_api/ routes whose Functions read only the records database (binding ELECTIONS_DB). */
export const RECORD_API_ROUTES = ['elections', 'find', 'graph', 'lists', 'parties', 'persons', 'register-interests', 'sources', 'stats', 'votes'];
const ROUTE = new RegExp(`^/_api/(${RECORD_API_ROUTES.join('|')})/?$`);

/**
 * A records Function's handler, called with the Pages context answerRecordApi builds.
 * @typedef {(context: { request: Request, env: object, params: object, waitUntil: (p: Promise<unknown>) => void,
 *   next: () => Promise<Response> }) => Response | Promise<Response>} RecordHandler
 */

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
 * @param {{ method?: string | undefined, headers?: Record<string, string>, dbFile?: string }} [options]
 * @returns {Promise<Response | null>}
 */
export async function answerRecordApi(url, { method = 'GET', headers = {}, dbFile = RECORDS_DB } = {}) {
  const requestUrl = new URL(url, 'http://127.0.0.1');
  const route = recordApiRoute(requestUrl.pathname);
  if (!route || !existsSync(dbFile)) return null;
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'method not allowed' }), { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  if (!envs.has(dbFile)) envs.set(dbFile, { ELECTIONS_DB: toD1(openSqlite(dbFile, { readOnly: true })) });
  const mod = await functionModule(route);
  const handler = /** @type {RecordHandler} */ (mod.onRequestGet || mod.onRequest);
  /** @type {Promise<unknown>[]} */
  const pending = [];
  const context = {
    request: new Request(requestUrl.toString(), { method: 'GET', headers }),
    env: /** @type {{ ELECTIONS_DB: ReturnType<typeof toD1> }} */ (envs.get(dbFile)),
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
      for (const h of /** @type {const} */ (['accept', 'if-none-match'])) if (req.headers[h]) headers[h] = /** @type {string} */ (req.headers[h]);
      const response = await answerRecordApi(/** @type {string} */ (req.url), { method: req.method, headers });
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
