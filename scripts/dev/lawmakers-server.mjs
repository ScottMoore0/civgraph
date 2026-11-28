#!/usr/bin/env node
/**
 * The Lawmakers app, answered on this machine: the site's static files (as
 * scripts/dev/dev-server.mjs serves them, packages/served.json mapped by sourceOf), the /lawmakers/
 * rewrite site/_redirects makes, and the APIs the app reads through their real handlers:
 *
 *   /_api/speeches/*   SPEECHES_<BODY>_DB over LOCAL SQLite files (scripts/records/speeches/build-speeches-db.py)
 *   /_api/votes, /_api/persons, /_api/elections   ELECTIONS_DB over a LOCAL records build (npm run records:build), read-only
 *
 * The bindings are the D1 shape (toD1) over SQLite opened read-only (openSqlite). No Cloudflare
 * resource and no network.
 *
 *   node scripts/dev/lawmakers-server.mjs --speeches <folder of speeches-<body>.sqlite> [--records <civgraph-records.sqlite>] [--port 8801]
 *
 * prints "ready <port>" once listening.
 */
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { toD1 } from '@civgraph/storage/store.js';
import { openSqlite } from '@civgraph/storage/node';
import { onRequestGet as speechSearch } from '@civgraph/api/handlers/speeches/search.js';
import { onRequestGet as speechOne } from '@civgraph/api/handlers/speeches/speech.js';
import { onRequestGet as speechMeta } from '@civgraph/api/handlers/speeches/meta.js';
import { SPEECH_DATABASES } from '@civgraph/api/handlers/speeches/_query.js';
import { onRequestGet as votes } from '@civgraph/api/handlers/votes/index.js';
import { onRequestGet as persons } from '@civgraph/api/handlers/persons/index.js';
import { onRequestGet as elections } from '@civgraph/api/handlers/elections/index.js';
import { sourceOf } from '../build/site.mjs';

const args = process.argv.slice(2);
const opt = (/** @type {string} */ name, /** @type {string} */ fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? String(args[i + 1]) : fallback;
};
const PORT = Number(opt('--port', '8801'));
const SPEECHES_DIR = opt('--speeches', process.env['LAWMAKERS_SPEECHES_DIR'] || '');
const RECORDS = opt('--records', process.env['LAWMAKERS_RECORDS_DB'] || '');
const ROOT = process.cwd();

const records = RECORDS && existsSync(RECORDS) ? toD1(openSqlite(RECORDS, { readOnly: true })) : null;
/** @type {Record<string, unknown>} */
const env = { CIVGRAPH_VERBOSE_ERRORS: 'true', ...(records ? { ELECTIONS_DB: records } : {}) };
/** @type {string[]} */
const loaded = [];
if (SPEECHES_DIR && existsSync(SPEECHES_DIR)) {
  for (const [body, name] of Object.entries(SPEECH_DATABASES)) {
    const file = path.join(SPEECHES_DIR, `speeches-${body}.sqlite`);
    if (existsSync(file)) { env[name] = toD1(openSqlite(file, { readOnly: true })); loaded.push(body); }
  }
}

/** @type {Record<string, string>} */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webp': 'image/webp', '.jpg': 'image/jpeg' };

/** A static file of the site (a folder's index.html), or null. @param {string} pathname */
function staticFile(pathname) {
  let file = path.normalize(path.join(ROOT, sourceOf(pathname)));
  if (!file.startsWith(ROOT) || !existsSync(file)) return null;
  if (statSync(file).isDirectory()) file = path.join(file, 'index.html');
  return existsSync(file) && statSync(file).isFile() ? file : null;
}

/** @type {Record<string, (context: any) => Promise<Response>>} */
const API = {
  '/_api/speeches/search': speechSearch, '/_api/speeches/speech': speechOne, '/_api/speeches/meta': speechMeta,
  '/_api/votes': votes, '/_api/persons': persons, '/_api/elections': elections,
};

/** @param {http.ServerResponse} res @param {Response} response @param {string} method */
async function send(res, response, method) {
  /** @type {Record<string, string>} */
  const headers = {};
  response.headers.forEach((v, k) => { headers[k] = v; });
  headers['cache-control'] = 'no-store';
  res.writeHead(response.status, headers);
  if (method === 'HEAD' || !response.body) { res.end(); return; }
  for await (const chunk of /** @type {AsyncIterable<Uint8Array>} */ (/** @type {unknown} */ (response.body))) res.write(chunk);
  res.end();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') { res.writeHead(405).end('read-only'); return; }
  try {
    const handler = API[url.pathname];
    if (handler) {
      const context = { request: new Request(url), env, params: {}, waitUntil: () => {}, next: async () => new Response('not found', { status: 404 }) };
      return await send(res, await handler(context), method);
    }
    if (url.pathname.startsWith('/_api/')) { res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not answered locally"}'); return; }
    if (url.pathname === '/') { res.writeHead(302, { location: '/lawmakers/' }).end(); return; }
    // site/_redirects: /lawmakers and /lawmakers/* are the app shell (a 200 rewrite).
    const pathname = url.pathname === '/lawmakers' || url.pathname.startsWith('/lawmakers/') ? '/apps/lawmakers/' : decodeURIComponent(url.pathname);
    const file = staticFile(pathname);
    if (!file) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    if (method === 'HEAD') { res.end(); return; }
    createReadStream(file).pipe(res);
  } catch (error) {
    res.writeHead(500, { 'content-type': 'text/plain' }).end(String(/** @type {Error} */ (error)?.stack || error));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`ready ${PORT}  (Lawmakers on http://localhost:${PORT}/lawmakers/; speeches: ${loaded.join(', ') || 'none'}; records: ${records ? RECORDS : 'none'})`);
});
