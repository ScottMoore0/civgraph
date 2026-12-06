/**
 * The place lookup (owner decision O-B, 29 Nov 2026):
 *
 *   GET /_api/elections?view=lookup&q=<postcode district or sector, townland or ED name>
 *   GET /_api/elections?view=lookup&place=<place id>
 *
 * A Northern Ireland postcode (only its district or sector is read) or a Republic townland or
 * electoral division name finds its places in the names index, and the constituencies and wards
 * of that name (`areas`); one place (or place=) is answered
 * with every election contest held on a boundary feature it lies in, with its share there and who
 * won. The names and each place's boundary shares are static files on the public bucket
 * (ELECTION_DATA.lookup, scripts/build/elections-app/place_lookup.py); the contests and winners
 * are the records (ELECTIONS_API.placeContests). No third-party service is asked anything.
 *
 * lookupAnswer() is also what the Pages Function serving /elections/lookup/ renders without
 * JavaScript (app-head.js).
 */
import { ELECTION_DATA } from '@civgraph/config';
import { blobStore } from '@civgraph/storage/blob-bindings.js';
import {
  contestsOf, foldPlaceName, layerParts, lookupQuery, matchNames, nameKey, readPostcode, postcodePlaceId, shardFile, shardOf,
} from '@civgraph/core/place-lookup.mjs';
import { slugify } from '@civgraph/core/format.js';
import { ELECTIONS_API } from '../../queries/elections.js';

/** @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore */
/** @typedef {import('@civgraph/storage/blob.js').BlobStore} BlobStore */
/** @typedef {import('@civgraph/core/place-lookup.mjs').LookupAnswer} LookupAnswer */
/** @typedef {import('@civgraph/core/place-lookup.mjs').PlaceMatch} PlaceMatch */
/** @typedef {import('@civgraph/core/place-lookup.mjs').LookupArea} LookupArea */
/**
 * @typedef {{ layers: Array<{ layerIds: string[] }>, shards: number, credits?: Record<string, string> }} LookupIndex
 * @typedef {{ name: string, kind: string, county: string, ed: string, district: string, parts: Array<[number, string, number]> }} PlaceRecord
 */

/** A place id as the build writes them: pc-, tl- or ed-, then letters, digits and hyphens. */
const PLACE_ID = /^(pc|tl|ed)-[A-Za-z0-9-]{1,60}$/;

/**
 * One place's record from its places file, or null.
 * @param {BlobStore} bucket @param {LookupIndex} index @param {string} id
 * @returns {Promise<PlaceRecord | null>}
 */
async function placeRecord(bucket, index, id) {
  if (!PLACE_ID.test(id)) return null;
  const file = /** @type {{ places?: Record<string, PlaceRecord> } | null} */ (await bucket.json(`${ELECTION_DATA.lookup}places/${shardFile(shardOf(id, index.shards))}`));
  return file?.places?.[id] || null;
}

/** @param {string} id @param {PlaceRecord} p @returns {PlaceMatch} */
const asMatch = (id, p) => ({ id, name: p.name, kind: p.kind, county: p.county || '', ed: p.ed || '', district: p.district || '' });

/**
 * The lookup's answer: the places the query names, and the contests of the one place shown.
 * @param {RecordStore} db  the records
 * @param {BlobStore} bucket  the public bucket
 * @param {{ q?: string | null, place?: string | null }} ask
 * @returns {Promise<LookupAnswer | null>}  null when the lookup's files are not on the bucket
 */
export async function lookupAnswer(db, bucket, ask) {
  const index = /** @type {LookupIndex | null} */ (await bucket.json(`${ELECTION_DATA.lookup}index.json`));
  if (!index || !Array.isArray(index.layers) || !index.shards) return null;
  const query = lookupQuery(ask.q || '');
  /** @type {PlaceMatch[]} */
  let matches = [];
  /** @type {LookupArea[]} */
  let areas = [];
  /** @type {{ id: string, record: PlaceRecord } | null} */
  let chosen = null;
  const wantId = String(ask.place || '').trim();
  if (wantId) {
    const record = await placeRecord(bucket, index, wantId);
    if (record) chosen = { id: wantId, record };
  } else if (query) {
    const pc = readPostcode(query);
    if (pc) {
      for (const code of [pc.sector, pc.district]) {
        if (!code) continue;
        const record = await placeRecord(bucket, index, postcodePlaceId(code));
        if (record) { chosen = { id: postcodePlaceId(code), record }; break; }
      }
    } else {
      const file = /** @type {{ entries?: import('@civgraph/core/place-lookup.mjs').NameEntry[] } | null} */ (await bucket.json(`${ELECTION_DATA.lookup}names/${nameKey(foldPlaceName(query))}.json`));
      matches = matchNames(file?.entries || [], query);
      // A name that constituencies or wards carry too ("Galway") is a choice: opening the one
      // townland of that name took a reader asking for the city to County Limerick.
      const slug = slugify(query);
      areas = slug ? /** @type {LookupArea[]} */ (/** @type {unknown} */ (await db.all(ELECTIONS_API.areasNamed, [slug]))) : [];
      if (matches.length === 1 && !areas.length) {
        const only = /** @type {PlaceMatch} */ (matches[0]);
        const record = await placeRecord(bucket, index, only.id);
        if (record) chosen = { id: only.id, record };
      }
    }
  }
  if (!chosen) return { schemaVersion: 1, query, matches, areas, place: null, contests: [], credits: index.credits || {} };
  const parts = layerParts(chosen.record.parts || [], index.layers);
  const rows = parts.length ? await db.all(ELECTIONS_API.placeContests, [JSON.stringify(parts)]) : [];
  const place = asMatch(chosen.id, chosen.record);
  return {
    schemaVersion: 1,
    query: query || place.name,
    matches: matches.length ? matches : [place],
    place,
    contests: contestsOf(/** @type {import('@civgraph/core/place-lookup.mjs').LookupRow[]} */ (/** @type {unknown} */ (rows))),
    credits: index.credits || {},
  };
}

/**
 * The view's Response.
 * @param {RecordStore} db
 * @param {import('../../types.js').ApiContext['env']} env
 * @param {URL} url
 * @param {(payload: unknown, status?: number) => Response} json
 */
export async function lookupView(db, env, url, json) {
  const bucket = blobStore(env, 'MAPS_BUCKET');
  if (!bucket) return json({ error: 'MAPS_BUCKET binding not configured' }, 503);
  const answer = await lookupAnswer(db, bucket, { q: url.searchParams.get('q'), place: url.searchParams.get('place') });
  return answer ? json(answer) : json({ error: 'the place lookup is not published' }, 404);
}
