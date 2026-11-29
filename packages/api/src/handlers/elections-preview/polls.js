/**
 * GET /_api/elections-preview/polls[?j=ie-dail|ni-assembly]: the published polls of the Elections
 * app's polls page (owner decision O-C, 29 Nov 2026), with their citations, the pollsters' reuse
 * terms and each jurisdiction's base election. 404 unless CIVGRAPH_ELECTIONS_POLLS is '1'
 * (./switch.js); not in /api/v1 until the owner makes it public.
 *
 * The data are data/elections/polls/*.json, built into ./polls.data.js
 * (scripts/build/elections-app/polls-data.mjs): figures only where the pollster's terms allow, the
 * rest citations only. The average and the projections are worked out in the browser
 * (packages/core/src/poll-average.mjs, seat-projection.mjs), so the method is the published code.
 */
import POLLS from './polls.data.js';
import { previewJson, previewOff, previewOn } from './switch.js';

/** @typedef {import('../../types.js').ApiContext} ApiContext */

/** @param {ApiContext} context */
export async function onRequestGet(context) {
  if (!previewOn(context.env, 'polls')) return previewOff();
  const j = new URL(context.request.url).searchParams.get('j') || '';
  if (j && !Object.hasOwn(POLLS.jurisdictions, j)) return previewJson({ ok: false, error: `unknown jurisdiction ${j}` }, 400);
  const polls = j ? POLLS.polls.filter((p) => p.jurisdiction === j) : POLLS.polls;
  const pollsters = new Set(polls.map((p) => p.pollster));
  return previewJson({
    ok: true,
    checked: POLLS.checked,
    jurisdictions: j ? { [j]: POLLS.jurisdictions[/** @type {keyof typeof POLLS.jurisdictions} */ (j)] } : POLLS.jurisdictions,
    datasets: POLLS.datasets,
    // The pollsters of these polls first, then every aggregator and publisher (the terms table).
    sources: POLLS.sources.filter((s) => pollsters.has(s.id) || !POLLS.polls.some((p) => p.pollster === s.id)),
    polls,
  });
}
