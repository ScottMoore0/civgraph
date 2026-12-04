/**
 * The server-side switches of the Elections app's unreleased features (owner, 29 Nov 2026, for
 * both: "Build it, but do not put it public"):
 *
 *   polls  /elections/polls/ and /_api/elections-preview/polls      CIVGRAPH_ELECTIONS_POLLS
 *   live   /elections/live/… , /_api/elections-preview/live and      CIVGRAPH_ELECTIONS_LIVE
 *          the operator's /_api/contributions/live-count
 *
 * A feature is on only where its variable is exactly '1'. Production does not set them, so there
 * every page and route of both answers 404, with noindex. Locally:
 *   npx wrangler pages dev . --binding CIVGRAPH_ELECTIONS_POLLS=1 --binding CIVGRAPH_ELECTIONS_LIVE=1 --kv ELECTIONS_LIVE --kv ELECTIONS_POLLS
 * (the polls store holds the private polls.json and sources.json of CIVGRAPH_POLLS_DIR; the local
 * servers, packages/loader/src/local-api.mjs, read that folder directly).
 * Turning one on in production is the owner's decision, with its v1 contract, a link and a sitemap entry.
 */
import { runtimeVar } from '@civgraph/config';

/** @typedef {'polls' | 'live'} PreviewFeature */

/** Each feature's variable. */
export const PREVIEW_SWITCHES = Object.freeze(/** @type {const} */ ({ polls: 'CIVGRAPH_ELECTIONS_POLLS', live: 'CIVGRAPH_ELECTIONS_LIVE' }));

/**
 * Whether a feature is on for this deployment.
 * @param {object | null | undefined} env @param {PreviewFeature} feature
 */
export const previewOn = (env, feature) => runtimeVar(env, PREVIEW_SWITCHES[feature]) === '1';

/**
 * The feature an Elections app view belongs to, or null for a released view.
 * @param {string} view  the route's view (core elections-app-routes parseElectionsRoute)
 * @returns {PreviewFeature | null}
 */
export const previewFeatureOf = (view) => (view === 'polls' ? 'polls' : view === 'live' ? 'live' : null);

/** The answer of a feature that is off: 404, never cached, never indexed. */
export function previewOff() {
  return new Response(JSON.stringify({ ok: false, error: 'Not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}

/**
 * A JSON answer of a feature that is on: not cached at the edge (the data change on the night),
 * never indexed.
 * @param {unknown} body @param {number} [status]
 */
export function previewJson(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}
