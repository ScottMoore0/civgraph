/**
 * Parliamentary divisions and votes from D1 (records tables; data design phase 2).
 *
 *   GET /_api/votes?view=index              -> data/browse/votes/index.json
 *   GET /_api/votes?division=<id>           -> one division with its votes, in their order
 *   GET /_api/votes?shard=<nnn>             -> data/browse/votes/divisions/<nnn>.json
 *   GET /_api/votes?person=<id>             -> data/browse/votes/persons/<id>.json
 *   GET /_api/votes?party=<slug>[&body=&term=] -> data/browse/votes/parties/<slug>.json (cohesion by
 *                                              body and term, as built; body/term narrow its terms)
 *   GET /_api/votes?view=list&body=<body>[&year=YYYY&limit=&offset=] -> a page of one body's divisions,
 *                                              newest first, with the total and the divisions per year
 *                                              (the Lawmakers app, 28 Nov 2026)
 */
import { cachedJson, documentBody, isMarker, jsonResponse, parseJson } from '../_records.js';
import { reportError } from '../_error.js';
import { binding } from '@civgraph/config';
import { asStore } from '@civgraph/storage/d1.js';
import { VOTES } from '../../queries/votes.js';

/** @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore */
/** @typedef {import('@civgraph/types').ApiV1.VotesShardAnswer} VotesShardAnswer */

const VERSION = 'votes-1';
/** The bodies the divisions are filed under (data/browse/votes/index.json bodies). */
const LIST_BODY = /^[a-z][a-z-]{1,30}$/;
const LIST_PAGE = Object.freeze({ page: 50, max: 200 });

/**
 * A page of one body's divisions (view=list), as the answer gives it.
 * @param {RecordStore} db
 * @param {{ body: string, year: number | null, limit: number, offset: number }} q
 */
export async function divisionList(db, { body, year, limit, offset }) {
  const from = year ? `${year}-01-01` : '0000';
  const to = year ? `${year}-12-31` : '9999';
  const [rows, count, years] = await Promise.all([
    db.all(VOTES.list, [body, from, to, limit, offset]),
    db.first(VOTES.listCount, [body, from, to]),
    db.all(VOTES.listYears, [body]),
  ]);
  return {
    body, year, offset, limit, total: Number(count?.['n'] ?? 0),
    divisions: rows.map((r) => ({
      id: String(r['id']), date: String(r['date'] || ''), number: String(r['number'] ?? ''), title: String(r['title'] || ''),
      question: String(r['question'] || ''), result: String(r['result'] || ''), ayes: Number(r['ayes'] ?? 0) || 0, noes: Number(r['noes'] ?? 0) || 0,
    })),
    years: years.map((r) => ({ year: Number(r['year']), divisions: Number(r['n']) })),
  };
}

/** @param {import('../../types.js').ApiContext} context */
export async function onRequestGet(context) {
  return cachedJson(context, VERSION, () => handle(context));
}

/**
 * A stored division record with its `$votes` marker replaced by the votes.
 * @param {string} recordText
 * @param {unknown[]} votes
 */
function fillVotes(recordText, votes) {
  const record = /** @type {Record<string, unknown>} */ (parseJson(recordText, {}));
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [k, v] of Object.entries(record)) out[k] = isMarker(v) && v === '$votes' ? votes : v;
  return out;
}

/**
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source a store or a D1 binding
 * @param {number} shard
 * @returns {Promise<VotesShardAnswer | null>}
 */
export async function divisionShard(source, shard) {
  const db = asStore(source);
  const [divs, votes] = /** @type {[Array<{ division_id: string, record: string }>, Array<{ division_id: string, entry: string }>]} */ (await Promise.all([
    db.all(VOTES.shardDivisions, [shard]),
    db.all(VOTES.shardVotes, [shard]),
  ]));
  if (!divs.length) return null;
  /** @type {Map<string, unknown[]>} */
  const byDivision = new Map();
  for (const r of votes) {
    if (!byDivision.has(r.division_id)) byDivision.set(r.division_id, []);
    /** @type {unknown[]} */ (byDivision.get(r.division_id)).push(parseJson(r.entry));
  }
  /** @type {Record<string, Record<string, unknown>>} */
  const divisions = {};
  for (const d of divs) divisions[d.division_id] = fillVotes(d.record, byDivision.get(d.division_id) || []);
  return { schemaVersion: 1, shard: Number(shard), divisions };
}

/** @param {import('../../types.js').ApiContext} context */
async function handle(context) {
  const bound = binding(context.env, 'ELECTIONS_DB');
  // through the storage adapter (packages/storage/); the SQL is named in queries/votes.js
  // (cachedJson calls this only when the binding is there)
  const db = /** @type {RecordStore} */ (bound && asStore(bound));
  const url = new URL(context.request.url);
  const p = (/** @type {string} */ name) => (url.searchParams.get(name) || '').trim();
  try {
    if (p('view') === 'list') {
      if (!LIST_BODY.test(p('body'))) return jsonResponse({ error: 'give body (dail, seanad, commons, niassembly or stormont)' }, 400);
      const year = /^\d{4}$/.test(p('year')) ? Number(p('year')) : null;
      const limit = Math.min(Math.max(parseInt(p('limit'), 10) || LIST_PAGE.page, 1), LIST_PAGE.max);
      const offset = Math.max(parseInt(p('offset'), 10) || 0, 0);
      return jsonResponse(await divisionList(db, { body: p('body'), year, limit, offset }));
    }
    if (p('view') === 'index') {
      const doc = await documentBody(db, 'votes/index.json');
      return doc ? jsonResponse(doc) : jsonResponse({ error: 'no votes loaded' }, 404);
    }
    if (p('division')) {
      const row = /** @type {{ division_id: string, record: string } | null} */ (await db.first(VOTES.division, [p('division')]));
      if (!row) return jsonResponse({ error: 'division not found' }, 404);
      const results = /** @type {Array<{ entry: string }>} */ (await db.all(VOTES.divisionVotes, [row.division_id]));
      return jsonResponse({ id: row.division_id, ...fillVotes(row.record, results.map((r) => parseJson(r.entry))) });
    }
    if (p('shard') !== '') {
      if (!/^\d{1,4}$/.test(p('shard'))) return jsonResponse({ error: 'shard must be a number' }, 400);
      const shard = await divisionShard(db, Number(p('shard')));
      return shard ? jsonResponse(shard) : jsonResponse({ error: 'shard not found' }, 404);
    }
    if (p('person')) {
      const row = /** @type {{ record: string } | null} */ (await db.first(VOTES.person, [p('person')]));
      return row ? jsonResponse(row.record) : jsonResponse({ error: 'no votes', person: p('person') }, 404);
    }
    if (p('party')) {
      const row = /** @type {{ record: string } | null} */ (await db.first(VOTES.party, [p('party')]));
      if (!row) return jsonResponse({ error: 'no votes', party: p('party') }, 404);
      if (!p('body') && !p('term')) return jsonResponse(row.record);
      const record = /** @type {{ terms?: Array<{ body?: unknown, term?: unknown }> }} */ (parseJson(row.record, {}));
      record.terms = (record.terms || []).filter((/** @type {{ body?: unknown, term?: unknown }} */ t) => (!p('body') || t.body === p('body')) && (!p('term') || t.term === p('term')));
      return jsonResponse(record);
    }
    return jsonResponse({ error: 'give view=index, division, shard, person or party' }, 400);
  } catch (error) {
    return jsonResponse({ error: 'votes query failed', ...reportError(context.env, 'votes', error) }, 500);
  }
}
