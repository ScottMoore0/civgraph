/**
 * /libraries, /libraries/sources and /libraries/<library>/<mms_id>: the Irish University
 * Libraries Search app shell (site/apps/library-search/index.html), with a record's own <title>,
 * description, canonical link and share tags on its page, and 404 for a record the catalogue does
 * not hold (the app still loads and says so).
 *
 * Unlisted and not indexed until the owner says otherwise (as /qub was at first): every answer
 * carries X-Robots-Tag noindex, and the shell its robots meta. Where LIBRARY_DB is not bound (it is
 * not bound anywhere until the owner approves the D1 database) every /libraries address answers 404,
 * and so does the shell's own address (serveLibraryShell; owner, 27 Dec 2026).
 */
import { binding, SITE } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { reportError } from '../_error.js';
import { LIBRARIES } from '../../queries/libraries.js';
import { clip, renderShell } from '../qub/page.js';
import { isLibraryId, isMmsId, pageFromPath, recordPath } from './_query.js';

export const SHELL_PATH = '/apps/library-search/index.html';

/**
 * A record's head: "<title> – <library> catalogue record – Civgraph", and its canonical address.
 * @param {{ source?: unknown, mmsId?: unknown, title?: unknown, author?: unknown, imprint?: unknown }} item
 * @param {string} library  the library's name (lib_source.library)
 */
export function recordHead(item, library) {
  const name = clip(item.title || 'Untitled', 110);
  const facts = [item.author, item.imprint].map((v) => String(v || '').trim()).filter(Boolean).join('. ');
  return {
    title: `${name} – ${library} catalogue record – Civgraph`,
    description: clip(`${name}${facts ? `. ${facts}` : ''}. A record of ${library}’s catalogue, in Civgraph’s Irish University Libraries Search.`),
    url: `${SITE.origin}${recordPath(String(item.source ?? ''), String(item.mmsId ?? ''))}`,
  };
}

/** @param {FunctionContext} context @param {URL} url */
async function fetchShell(context, url) {
  const assets = binding(context.env, 'ASSETS');
  const req = new Request(new URL(SHELL_PATH, url.origin));
  return assets?.fetch ? assets.fetch(req) : fetch(req);
}

const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain', 'X-Robots-Tag': 'noindex' } });

/**
 * The shell at its own address, /apps/library-search/: the static page once the database is bound.
 * serveLibraries reads the shell through ASSETS, so it never comes through here.
 * @param {FunctionContext} context
 */
export const serveLibraryShell = (context) => (binding(context.env, 'LIBRARY_DB') ? context.next() : notFound());

/** @param {FunctionContext} context */
export async function serveLibraries(context) {
  const url = new URL(context.request.url);
  const page = pageFromPath(url.pathname);
  const bound = binding(context.env, 'LIBRARY_DB');
  if (!bound || !page) return notFound();
  const shell = await fetchShell(context, url);
  const html = await shell.text();
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex, nofollow' };
  if (page.view !== 'record') return new Response(html, { status: shell.status, headers });
  if (!isLibraryId(page.source) || !isMmsId(page.mmsId)) return new Response(html, { status: 404, headers });
  try {
    const db = fromD1(bound);
    const row = /** @type {Record<string, unknown> | null} */ (/** @type {unknown} */ (await db.first(LIBRARIES.item, [page.source, page.mmsId])));
    if (!row) return new Response(html, { status: 404, headers });
    const sources = /** @type {Array<{ id: unknown, library: unknown }>} */ (/** @type {unknown} */ (await db.all(LIBRARIES.sources, [])));
    const library = String(sources.find((s) => String(s.id) === page.source)?.library ?? page.source);
    return new Response(renderShell(html, recordHead({ ...row, source: page.source }, library)), { status: 200, headers });
  } catch (error) {
    reportError(context.env, 'libraries-page', error);
    return new Response(html, { status: 200, headers });
  }
}
