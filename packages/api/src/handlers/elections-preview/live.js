/**
 * Election night (owner decision O-D, 29 Nov 2026: built, not public). The live counts, kept in the
 * ELECTIONS_LIVE store (a KV namespace, not bound until the owner approves) as one document per
 * election (packages/core/src/live-count.mjs), with each accepted batch of events logged beside it:
 *
 *   live/<election key>                       the document (LiveElection)
 *   live-log/<election key>/<version, 6 digits>  { at, by, events } of the batch that made it
 *
 *   GET /_api/elections-preview/live            the elections in the store (key, title, state, updated)
 *   GET /_api/elections-preview/live?e=<key>    one election's document
 *
 * 404 unless CIVGRAPH_ELECTIONS_LIVE is '1' (./switch.js); 503 when the store is not bound. The
 * operator writes through /_api/contributions/live-count (../contributions/live-count.js).
 */
import { boundBlobStore } from '@civgraph/storage/blob-bindings.js';
import { previewJson, previewOff, previewOn } from './switch.js';

/** @typedef {import('../../types.js').ApiContext} ApiContext */
/** @typedef {import('@civgraph/core/live-count.mjs').LiveElection} LiveElection */

/** An election key the store accepts: lower case, digits, '-' and '_'. */
export const LIVE_KEY = /^[a-z0-9][a-z0-9_-]{2,120}$/;
/** The document's key. @param {string} key */
export const liveDocKey = (key) => `live/${key}`;
/** A logged batch's key. @param {string} key @param {number} version */
export const liveLogKey = (key, version) => `live-log/${key}/${String(version).padStart(6, '0')}`;

/** The live store, or null when ELECTIONS_LIVE is not bound. @param {object | null | undefined} env */
export const liveStore = (env) => boundBlobStore(env, 'ELECTIONS_LIVE');

/**
 * One election's document, or null.
 * @param {import('@civgraph/storage/blob.js').BlobStore} store @param {string} key
 * @returns {Promise<LiveElection | null>}
 */
export async function readLive(store, key) {
  return /** @type {LiveElection | null} */ (await store.json(liveDocKey(key)));
}

/** @param {ApiContext} context */
export async function onRequestGet(context) {
  if (!previewOn(context.env, 'live')) return previewOff();
  const store = liveStore(context.env);
  if (!store) return previewJson({ ok: false, error: 'The live store is not configured (ELECTIONS_LIVE).' }, 503);
  const e = new URL(context.request.url).searchParams.get('e') || '';
  if (e) {
    if (!LIVE_KEY.test(e)) return previewJson({ ok: false, error: 'not an election key' }, 400);
    const election = await readLive(store, e);
    return election ? previewJson({ ok: true, election }) : previewJson({ ok: false, error: 'Not found' }, 404);
  }
  /** @type {Array<{ key: string, title: string, state: string, updated: string }>} */
  const elections = [];
  let cursor;
  do {
    const page = await store.list({ prefix: 'live/', cursor });
    for (const entry of page.entries) {
      const doc = /** @type {LiveElection | null} */ (await store.json(entry.key));
      if (doc) elections.push({ key: doc.key, title: doc.title, state: doc.state, updated: doc.updated });
    }
    cursor = page.truncated ? page.cursor || undefined : undefined;
  } while (cursor);
  return previewJson({ ok: true, elections: elections.sort((a, b) => b.updated.localeCompare(a.updated)) });
}
