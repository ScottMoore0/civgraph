/**
 * GET /_api/elections-preview/polls[?j=ie-dail|ni-assembly]: the published polls of the Elections
 * app's polls page (owner decision O-C, 29 Nov 2026), with their citations, the pollsters' reuse
 * terms and each jurisdiction's base election. 404 unless CIVGRAPH_ELECTIONS_POLLS is '1'
 * (./switch.js); not in /api/v1 until the owner makes it public.
 *
 * The figures are private (owner, 4 Dec 2026: "Keep them off GitHub for now"): polls.json and
 * sources.json are kept outside the repository (CIVGRAPH_POLLS_DIR) and reach this Function only
 * through the ELECTIONS_POLLS store, so neither the repository nor the deployed bundle holds them.
 * 503 when the switch is on and the store is not bound or lacks a file. Locally
 * (packages/loader/src/local-api.mjs) the store is the CIVGRAPH_POLLS_DIR folder;
 * scripts/build/elections-app/polls-data.mjs checks the files: figures only where the pollster's
 * terms allow, the rest citations only. The average and the projections are worked out in the
 * browser (packages/core/src/poll-average.mjs, seat-projection.mjs), so the method is the
 * published code.
 */
import { boundBlobStore } from '@civgraph/storage/blob-bindings.js';
import { previewJson, previewOff, previewOn } from './switch.js';

/** @typedef {import('../../types.js').ApiContext} ApiContext */
/** @typedef {import('./polls-types.js').PollsFile} PollsFile */
/** @typedef {import('./polls-types.js').SourcesFile} SourcesFile */
/** @typedef {import('./polls-types.js').PollsAnswer} PollsAnswer */

/** The two files of the polls store (the CIVGRAPH_POLLS_DIR folder's names). */
export const POLLS_KEYS = Object.freeze(/** @type {const} */ ({ polls: 'polls.json', sources: 'sources.json' }));

/** The polls store, or null when ELECTIONS_POLLS is not bound. @param {object | null | undefined} env */
export const pollsStore = (env) => boundBlobStore(env, 'ELECTIONS_POLLS');

/**
 * The route's answer for one jurisdiction ('' for all), or null when the jurisdiction is unknown.
 * Pure.
 * @param {PollsFile} polls @param {SourcesFile} sources @param {string} j
 * @returns {PollsAnswer | null}
 */
export function pollsAnswer(polls, sources, j) {
  if (j && !Object.hasOwn(polls.jurisdictions, j)) return null;
  const rows = j ? polls.polls.filter((p) => p.jurisdiction === j) : polls.polls;
  const pollsters = new Set(rows.map((p) => p.pollster));
  return {
    ok: true,
    checked: polls.checked,
    jurisdictions: j ? { [j]: /** @type {PollsFile['jurisdictions'][string]} */ (polls.jurisdictions[j]) } : polls.jurisdictions,
    datasets: polls.datasets,
    // The pollsters of these polls first, then every aggregator and publisher (the terms table).
    sources: sources.sources.filter((s) => pollsters.has(s.id) || !polls.polls.some((p) => p.pollster === s.id)),
    polls: rows,
  };
}

/** @param {ApiContext} context */
export async function onRequestGet(context) {
  if (!previewOn(context.env, 'polls')) return previewOff();
  const store = pollsStore(context.env);
  if (!store) return previewJson({ ok: false, error: 'The polls store is not configured (ELECTIONS_POLLS).' }, 503);
  const [polls, sources] = await Promise.all([store.json(POLLS_KEYS.polls), store.json(POLLS_KEYS.sources)]);
  if (!polls || !sources) return previewJson({ ok: false, error: `The polls store lacks ${POLLS_KEYS.polls} or ${POLLS_KEYS.sources}.` }, 503);
  const j = new URL(context.request.url).searchParams.get('j') || '';
  const answer = pollsAnswer(/** @type {PollsFile} */ (polls), /** @type {SourcesFile} */ (sources), j);
  if (!answer) return previewJson({ ok: false, error: `unknown jurisdiction ${j}` }, 400);
  return previewJson(answer);
}
