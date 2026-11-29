/**
 * GET /_api/libraries/record?lib=<library>&id=<mms_id>: one library's record, as that library
 * catalogued it (the Independent QUB Catalogue's record shape, ../qub/record.js readDetail), its
 * Civgraph scope label, its link to the library's own record, the library's credit, and every
 * library that holds the same work ("Held by"), each with its own links. 404 for a record the
 * catalogue does not hold, 400 for an id that is not a library id and an MMS ID.
 *
 * GET /_api/libraries/record (no id): the figures (records, works, works held by more than one
 * library), the libraries with their credits and counts, and the topics with their counts.
 */
import { binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { reportError } from '../_error.js';
import { LIBRARIES } from '../../queries/libraries.js';
import { QUB_TAGS } from '../qub/_query.js';
import { readDetail, sharedSource } from '../qub/record.js';
import { isLibraryId, isMmsId, recordPath, tagList } from './_query.js';

/** @typedef {import('@civgraph/types').ApiV1.LibrariesRecordRecordAnswer} LibrariesRecordAnswer */
/** @typedef {import('@civgraph/types').ApiV1.LibrariesRecordStatsAnswer} LibrariesStatsAnswer */
/** @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore */
/**
 * A library as lib_source holds it.
 * @typedef {{ id: string, name: string, short: string, library: string, catalogueUrl: string, snapshot: string, credit: string,
 *   records: number, catalogueTotal: number | null }} LibrarySource
 */

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' };
const str = (/** @type {unknown} */ v) => (v == null ? '' : String(v));

/**
 * The libraries, in "Held by" order.
 * @param {RecordStore} db
 * @returns {Promise<LibrarySource[]>}
 */
async function loadSources(db) {
  const rows = /** @type {Array<Record<string, unknown>>} */ (/** @type {unknown} */ (await db.all(LIBRARIES.sources, [])));
  return rows.map((r) => ({
    id: str(r['id']), name: str(r['name']), short: str(r['short']), library: str(r['library']), catalogueUrl: str(r['catalogueUrl']),
    snapshot: str(r['snapshot']), credit: str(r['credit']), records: Number(r['records'] ?? 0),
    catalogueTotal: r['catalogueTotal'] == null ? null : Number(r['catalogueTotal']),
  }));
}

/**
 * The record answer, or null when the catalogue does not hold it.
 * @param {RecordStore} db
 * @param {string} source
 * @param {string} mmsId
 * @returns {Promise<LibrariesRecordAnswer | null>}
 */
export async function loadRecord(db, source, mmsId) {
  const row = /** @type {Record<string, unknown> | null} */ (/** @type {unknown} */ (await db.first(LIBRARIES.item, [source, mmsId])));
  if (!row) return null;
  const [sources, holders] = await Promise.all([
    loadSources(db),
    /** @type {Promise<Array<Record<string, unknown>>>} */ (/** @type {unknown} */ (db.all(LIBRARIES.holders, [row['work']]))),
  ]);
  const lib = sources.find((s) => s.id === source);
  const detail = readDetail(row['detail']);
  return {
    item: {
      mmsId: str(row['mmsId']), title: str(row['title']) || '(untitled)', author: str(row['author']), imprint: str(row['imprint']),
      year: row['year'] == null ? null : Number(row['year']), dateText: str(row['dateText']), format: str(row['format']),
      language: str(row['language']), shelfMark: str(row['shelf']), subjects: str(row['subjects']).split(' | ').filter(Boolean),
      inScope: Number(row['scope']) === 1, tags: tagList(row['tags']), scopeReason: str(row['scopeReason']), scopeMethod: str(row['scopeMethod']),
      ...detail,
    },
    library: { id: source, name: lib?.name ?? source, short: lib?.short ?? source, library: lib?.library ?? source, snapshot: lib?.snapshot ?? '', catalogueUrl: lib?.catalogueUrl ?? '' },
    holdingUrl: str(row['holdingUrl']),
    credit: lib?.credit ?? '',
    sharedSource: sharedSource(detail),
    heldBy: holders.map((h) => {
      const s = sources.find((x) => x.id === str(h['source']));
      return { library: str(h['source']), short: s?.short ?? str(h['source']), name: s?.library ?? str(h['source']), mmsId: str(h['mmsId']),
        title: str(h['title']), imprint: str(h['imprint']), url: recordPath(str(h['source']), str(h['mmsId'])), holdingUrl: str(h['holdingUrl']) };
    }),
  };
}

/**
 * The figures, the libraries and the topics.
 * @param {RecordStore} db
 * @returns {Promise<LibrariesStatsAnswer>}
 */
export async function loadStats(db) {
  const [rows, sources] = await Promise.all([
    /** @type {Promise<Array<{ key: unknown, n: unknown }>>} */ (/** @type {unknown} */ (db.all(LIBRARIES.stats, []))),
    loadSources(db),
  ]);
  /** @type {Map<string, number>} */
  const n = new Map(rows.map((r) => [String(r.key), Number(r.n)]));
  return {
    records: n.get('records') ?? 0, works: n.get('works') ?? 0, multiHeld: n.get('works:multi') ?? 0,
    libraries: sources.map((s) => ({ ...s, works: n.get(`works:${s.id}`) ?? 0 })),
    tags: Object.entries(QUB_TAGS).map(([tag, name]) => ({ tag, name, count: n.get(`tag:${tag}`) ?? 0 })),
  };
}

/** @param {import('../../types.js').ApiContext} context */
export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const id = (url.searchParams.get('id') || '').trim();
  const lib = (url.searchParams.get('lib') || '').trim().toLowerCase();
  const json = (/** @type {unknown} */ body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
  const bound = binding(context.env, 'LIBRARY_DB');
  if (!bound) return json({ error: 'LIBRARY_DB binding not configured' }, 503);
  if (id && (!isMmsId(id) || !isLibraryId(lib))) return json({ error: 'Not a library record (lib=<library>&id=<MMS ID: 99…>)' }, 400);
  try {
    const db = fromD1(bound);
    if (!id) return json(await loadStats(db));
    const answer = await loadRecord(db, lib, id);
    return answer ? json(answer) : json({ error: 'No such record in the libraries catalogue snapshot' }, 404);
  } catch (error) {
    return json({ error: 'Record lookup failed', ...reportError(context.env, 'libraries-record', error) }, 500);
  }
}
