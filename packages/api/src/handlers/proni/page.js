/**
 * The body of a PRONI record page (/proni/<reference>), rendered on the server.
 *
 * The app shell (./shell.js) is the same HTML for every address, so a record's
 * page used to arrive empty: a crawler, a link preview or a reader without JavaScript saw no
 * record, and every address answered 200, real or not (QA 2026-11-11, M7). This renders the
 * record into the shell's #viewRecord with the app's own markup (site/apps/proni-search/
 * record-view.js) and answers 404 for a reference the catalogue does not hold. The app keeps the
 * server's page on load (data-ssr-ref) and goes on as before from there.
 *
 * The record's <head> (title, description, canonical, share tags) is written by shell.js
 * (renderProniShell, passed in as withHead) from the same record this reads. A record that cannot
 * be looked up (no binding, a failed query) gets the shell as serveShell gives it, so an outage
 * never turns real records into 404s.
 */
import { binding } from '@civgraph/config';
import { siteNumber } from '@civgraph/core/format.js';
import { reportError } from '../_error.js';
import { markEdgeHit } from '../../rate-limit.js';
import { PRONI_DATASET, proniReader } from './_read.js';
import { stamp, stopwatch } from './_timing.js';
import { loadNode } from './node.js';
import { CHILD_CAP, esc, recordHtml, recordNotFound } from '@civgraph/ui/templates/proni/record-view.js';

/**
 * The reference a /proni/... address names, read as the app reads it (app.js currentRef), or null
 * for the search page and for an address that does not decode.
 * @param {string} pathname
 * @returns {string | null}
 */
export function refFromPath(pathname) {
  let path;
  try { path = decodeURIComponent(pathname); } catch { return null; }
  if (!path.startsWith('/proni/')) return null;
  return path.slice('/proni/'.length).replace(/\/+$/, '') || null;
}

/**
 * Put a rendered body into the shell: #viewRecord shown and filled, the search view hidden. A
 * shell that no longer has the expected markup comes back unchanged (the app still renders).
 * @param {string} html the shell
 * @param {string} body #viewRecord's content
 * @param {string} ref
 */
export function fillRecordView(html, body, ref) {
  const record = '<div id="viewRecord" hidden></div>';
  const search = '<div id="viewSearch">';
  if (!html.includes(record) || !html.includes(search)) return html;
  return html
    .replace(search, '<div id="viewSearch" hidden>')
    .replace(record, () => `<div id="viewRecord" data-ssr-ref="${esc(ref)}">${body}</div>`);
}

/**
 * The record with its first CHILD_CAP children; null when it is not in the catalogue, undefined
 * when that cannot be told.
 * @param {CivgraphEnv} env
 * @param {string} ref
 */
export async function lookupRecord(env, ref) {
  const bound = binding(env, 'PRONI_DB');
  if (!bound) return undefined;
  try {
    return await loadNode(proniReader(/** @type {D1Database} */ (bound)), ref, { childLimit: CHILD_CAP });
  } catch (error) {
    reportError(env, 'proni-page', error);
    return undefined;
  }
}

/**
 * Bump when the rendered record page changes in a way a cached copy must not outlive (its markup,
 * record-view.js, the head). The catalogue's own version (PRONI_DATASET) and the shell's content
 * are in the cache key already, so a reload or a new shell needs no bump.
 */
export const PAGE_VERSION = 'p1';

/** A short FNV-1a hash of a text, as hex: the shell's part of the cache key and ETag. @param {string} text */
export function hashText(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * The edge-cache key and the ETag of a record page: the address, the page and catalogue versions
 * and the shell it was drawn into.
 * @param {URL} url @param {string} shell the shell's HTML
 */
export function pageCacheKey(url, shell) {
  const version = `${PAGE_VERSION}-${PRONI_DATASET}-${hashText(shell)}`;
  return { key: `https://proni-page.invalid/${version}${url.pathname}${url.search}`, etag: `W/"proni-${version}"` };
}

// The catalogue changes only when the owner reloads it (and PRONI_DATASET then retires every
// copy), so a page is kept at the edge for 30 days and a missing reference for a day.
const FOUND_CACHE = 'public, max-age=300, s-maxage=2592000';
const MISSING_CACHE = 'public, max-age=60, s-maxage=86400';

/**
 * 304 when the request already holds this version, else the answer.
 * @param {Request} request @param {Response} response @param {string} etag
 */
function conditional(request, response, etag) {
  const held = request.headers.get('If-None-Match');
  if (!held || !held.split(',').map((t) => t.trim()).includes(etag)) return response;
  const headers = new Headers(response.headers);
  headers.delete('Content-Type');
  return new Response(null, { status: 304, headers });
}

/**
 * What a record page is drawn from: the plain shell answer (serveShell, for the addresses this does
 * not render and for an outage), the shell's HTML (from the edge cache when it is there), and the
 * record's head written into it (shell.js renderProniShell).
 * @typedef {object} RecordPageDeps
 * @property {(context: FunctionContext) => Promise<Response>} serveShell
 * @property {(context: FunctionContext) => Promise<{ ok: boolean, html: string }>} shellHtml
 * @property {(html: string, item: Record<string, unknown>) => string} withHead
 */

/**
 * A /proni/<reference> answer: the shell with the record's head and the record rendered into its
 * body, or the "not found" body and status 404. Other addresses get the shell untouched.
 *
 * Kept at the edge (caches.default) under pageCacheKey, so a page asked for again (crawlers walk
 * the child links; 54% of civgraph.net requests in the December crawler analysis) costs no D1
 * query; an edge answer is marked so the rate limiter does not count it. A miss costs one query
 * (node.js PRONI.node), where the page used to run eleven: the head's item lookup and the node's
 * batch of ten. A record that cannot be looked up (no binding, a failed query) gets serveShell's
 * answer, uncached, so an outage never turns real records into 404s.
 * @param {FunctionContext} context
 * @param {RecordPageDeps} deps
 * @returns {Promise<Response>}
 */
export async function serveRecordPage(context, { serveShell, shellHtml, withHead }) {
  const url = new URL(context.request.url);
  const ref = refFromPath(url.pathname);
  // ?ecat= is the "view on the PRONI eCatalogue" guide, drawn by the app over any address
  if (!ref || url.searchParams.has('ecat')) return serveShell(context);

  const watch = stopwatch();
  const shell = await watch.time('shell', () => shellHtml(context));
  if (!shell.ok) return serveShell(context);
  const { key, etag } = pageCacheKey(url, shell.html);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(key, { method: 'GET' });
  const hit = cache ? await watch.time('edge', () => cache.match(cacheKey)) : undefined;
  if (hit) {
    markEdgeHit(context);
    return conditional(context.request, stamp(hit, 'edge', watch.entries()), etag);
  }

  const node = await watch.time('d1', () => lookupRecord(context.env, ref));
  if (node === undefined) return serveShell(context);
  /** @type {Response} */
  let page;
  if (node === null) {
    page = new Response(fillRecordView(shell.html, recordNotFound(ref), ref), {
      status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': MISSING_CACHE, ETag: etag },
    });
  } else {
    const body = recordHtml(/** @type {Parameters<typeof recordHtml>[0]} */ (/** @type {unknown} */ (node)), { fmt: (n) => siteNumber(n) });
    page = new Response(fillRecordView(withHead(shell.html, node.item), body, ref), {
      status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': FOUND_CACHE, ETag: etag },
    });
  }
  if (cache) context.waitUntil(cache.put(cacheKey, page.clone()));
  return conditional(context.request, stamp(page, 'd1', watch.entries()), etag);
}
