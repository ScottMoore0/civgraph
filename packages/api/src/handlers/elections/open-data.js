/**
 * GET /_api/elections?view=open-data[&key=<key|slug>] (and /api/v1/elections): Civgraph's open
 * election data (owner decision O-A, 29 Nov 2026), read from the release on the public bucket
 * (ELECTION_DATA.openData, written by scripts/build/elections-app/open-data.mjs):
 *
 *   no key   the release: licence, attribution, the sources left out, totals, the bulk files and
 *            every election with its file names (index.json, less its full file list)
 *   key=     one election: its contests with their sources, candidacies and counts, as the
 *            election's JSON download
 *
 * The CSV files are on the bucket itself, at the addresses the release names (baseUrl + files).
 * 503 when the bucket is not bound; 404 when the release is not there (not uploaded yet) or has
 * no such election.
 */
import { ELECTION_DATA } from '@civgraph/config';
import { blobStore } from '@civgraph/storage/blob-bindings.js';

/**
 * @typedef {{ key: string, slug: string | null, files: Record<string, string> }} IndexElection
 * @typedef {{ elections: IndexElection[], files?: unknown[] } & Record<string, unknown>} ReleaseIndex
 */

/**
 * The release's index without its full file list (the static index.json keeps it).
 * @param {ReleaseIndex} index
 */
export function releaseSummary(index) {
  const { files: _files, ...rest } = index;
  return rest;
}

/**
 * The election a key or a slug names, in the release's index, or null.
 * @param {ReleaseIndex} index @param {string} wanted
 * @returns {IndexElection | null}
 */
export function releaseElection(index, wanted) {
  const w = String(wanted || '').trim();
  if (!w) return null;
  return index.elections.find((e) => e.key === w) || index.elections.find((e) => e.slug === w) || null;
}

/**
 * @param {import('../../types.js').ApiContext['env']} env
 * @param {URL} url
 * @param {(payload: unknown, status?: number) => Response} json
 */
export async function openDataView(env, url, json) {
  const bucket = blobStore(env, 'MAPS_BUCKET');
  if (!bucket) return json({ error: 'MAPS_BUCKET binding not configured' }, 503);
  const index = /** @type {ReleaseIndex | null} */ (await bucket.json(`${ELECTION_DATA.openData}index.json`));
  if (!index || !Array.isArray(index.elections)) return json({ error: 'the open data release is not published' }, 404);
  const key = (url.searchParams.get('key') || '').trim();
  if (!key) return json(releaseSummary(index));
  const election = releaseElection(index, key);
  const file = election?.files['json'];
  if (!file) return json({ error: 'election not in the open data release' }, 404);
  const doc = await bucket.text(`${ELECTION_DATA.openData}${file}`);
  return doc ? json(doc) : json({ error: 'election not in the open data release' }, 404);
}
