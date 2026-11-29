/**
 * POST /_api/contributions/live-count: the election-night operator's entries (owner decision O-D,
 * 29 Nov 2026: built, not public). Under /_api/contributions/ so that the Cloudflare Access
 * application that already guards the contribution routes signs the operator in; then only the
 * contribution admins (CIVGRAPH_ADMINS) and the addresses in CIVGRAPH_LIVE_OPERATORS may write
 * (fail-closed: both unset, nobody may). 404 unless CIVGRAPH_ELECTIONS_LIVE is '1'.
 *
 *   body: { election: <key>, events: LiveEvent[], version?: <the version the operator last read> }
 *
 * The events are applied in order by packages/core/src/live-count.mjs applyLiveEvent; one that is
 * refused refuses the batch (422, with its reason), and a stale `version` answers 409 so two
 * operators never overwrite each other. The accepted batch is logged with who entered it.
 */
import { getContributorAuth, jsonNotAllowed } from '../_auth.js';
import { methodGuard } from '../_method.js';
import { runtimeVar } from '@civgraph/config';
import { LiveEventError, applyLiveEvent } from '@civgraph/core/live-count.mjs';
import { LIVE_KEY, liveDocKey, liveLogKey, liveStore, readLive } from '../elections-preview/live.js';
import { previewJson, previewOff, previewOn } from '../elections-preview/switch.js';

/** @typedef {import('../../types.js').ApiContext} ApiContext */
/** @typedef {import('@civgraph/core/live-count.mjs').LiveEvent} LiveEvent */

/** A night's batch is small; a set-up of a whole election with its candidates is the largest. */
const MAX_BYTES = 512 * 1024;

/** @param {unknown} value */
const emails = (value) => String(value || '').split(/[,\s;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/**
 * Whether the signed-in caller may enter counts: an admin, or a named operator.
 * @param {ApiContext} context
 * @returns {Promise<{ ok: true, email: string } | { ok: false, response: Response }>}
 */
export async function requireOperator(context) {
  const auth = await getContributorAuth(context);
  if (!auth.authenticated || !auth.email) return { ok: false, response: previewJson({ ok: false, error: 'Authentication required', loginUrl: auth.loginUrl }, 401) };
  if (auth.isAdmin || emails(runtimeVar(context.env, 'CIVGRAPH_LIVE_OPERATORS')).includes(auth.email)) return { ok: true, email: auth.email };
  return { ok: false, response: previewJson({ ok: false, error: 'Only the election-night operators may enter counts', assertedEmail: auth.email }, 403) };
}

/** @param {ApiContext} context */
export async function onRequestPost(context) {
  if (!previewOn(context.env, 'live')) return previewOff();
  const who = await requireOperator(context);
  if (!who.ok) return who.response;
  if (!(context.request.headers.get('Content-Type') || '').includes('application/json')) return previewJson({ ok: false, error: 'Expected application/json body' }, 415);
  const raw = await context.request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BYTES) return previewJson({ ok: false, error: 'Body is too large' }, 413);
  /** @type {{ election?: unknown, events?: unknown, version?: unknown }} */
  let body;
  try { body = JSON.parse(raw); } catch { return previewJson({ ok: false, error: 'Invalid JSON body' }, 400); }
  const key = String(body?.election || '');
  if (!LIVE_KEY.test(key)) return previewJson({ ok: false, error: 'election: not an election key' }, 400);
  if (!Array.isArray(body.events) || !body.events.length) return previewJson({ ok: false, error: 'events: a list of at least one event' }, 400);
  const store = liveStore(context.env);
  if (!store) return previewJson({ ok: false, error: 'The live store is not configured (ELECTIONS_LIVE).' }, 503);
  const before = await readLive(store, key);
  if (body.version !== undefined && body.version !== (before?.version ?? 0)) {
    return previewJson({ ok: false, error: `Stale: the election is at version ${before?.version ?? 0}, not ${String(body.version)}. Reload and enter again.`, version: before?.version ?? 0 }, 409);
  }
  const now = new Date().toISOString();
  let doc = before;
  try {
    for (const event of /** @type {LiveEvent[]} */ (body.events)) {
      doc = applyLiveEvent(doc, event, now);
      if (doc.key !== key) throw new LiveEventError(`the set-up is for ${doc.key}, not ${key}`);
    }
  } catch (err) {
    if (err instanceof LiveEventError || /is not a transition/.test(String(/** @type {Error} */ (err)?.message))) {
      return previewJson({ ok: false, error: /** @type {Error} */ (err).message }, 422);
    }
    throw err;
  }
  const saved = /** @type {import('@civgraph/core/live-count.mjs').LiveElection} */ (doc);
  await store.put(liveLogKey(key, saved.version), JSON.stringify({ at: now, by: who.email, from: before?.version ?? 0, events: body.events }), { contentType: 'application/json' });
  await store.put(liveDocKey(key), JSON.stringify(saved), { contentType: 'application/json' });
  return previewJson({ ok: true, election: key, version: saved.version, state: saved.state });
}

export const onRequest = methodGuard('POST', onRequestPost, jsonNotAllowed);
