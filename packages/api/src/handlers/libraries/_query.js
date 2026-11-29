/**
 * The combined Irish university libraries catalogue's shared request logic (search, export,
 * record, page): pure, so the unit tests run it without a database. The search language, the
 * topics, the format groups, the year range and the order are the Independent QUB Catalogue's
 * (../qub/_query.js), reused, not copied; this module adds the libraries:
 *
 *   lib    one or more library ids (comma-separated: qub, galway, ul, dcu): works any of them holds
 *
 * Every work answer lists its holders ("Held by"), each with its link to the library's own record
 * (lib_rec.holding_url): QUB's reuse condition, and the courtesy for the others (owner, 28 Nov 2026).
 * The libraries themselves (names, order, credits) are data: lib_source in the database.
 */
import { buildFilters, buildMatch, isMmsId, LIMITS, readParams as readQubParams, sortKey as qubSortKey, tagList } from '../qub/_query.js';

export { buildFilters, isMmsId, LIMITS, tagList };

/** The app's base path: /libraries, /libraries/<library>/<mms_id>, /libraries/sources. */
export const BASE = '/libraries';

/** A library id as lib_source holds them (institutions.py's keys). @param {unknown} id */
export const isLibraryId = (id) => /^[a-z]{2,16}$/.test(String(id ?? ''));

/** @typedef {import('../qub/_query.js').QubParams & { libs: string[] }} LibraryParams */

/**
 * Read a request's search parameters, clamped to what the endpoints allow. The combined catalogue
 * holds only records within Civgraph's scope, so there is no scope parameter.
 * @param {URLSearchParams} params
 * @returns {LibraryParams}
 */
export function readParams(params) {
  const libs = [...new Set((params.get('lib') || '').toLowerCase().split(/[\s,]+/).filter(isLibraryId))].sort();
  return { ...readQubParams(params), scope: 'in', libs };
}

/**
 * The FTS5 MATCH text: the free text and the topics (as QUB's), and the libraries (any of them).
 * Never null: every work carries 'scopein'.
 * @param {Pick<LibraryParams, 'q' | 'tags' | 'libs'>} p
 * @returns {string}
 */
export function buildLibraryMatch({ q, tags, libs }) {
  const base = /** @type {string} */ (buildMatch({ q, scope: 'in', tags }));
  return libs.length ? `${base} AND (${libs.map((l) => `facets:src${l}`).join(' OR ')})` : base;
}

/**
 * The sort key: relevance over the works' index, the first holder's title, or QUB's year key
 * (records with no year last either way).
 * @param {LibraryParams['sort']} sort @param {'ASC' | 'DESC'} [dir]
 */
export const sortKey = (sort, dir = 'ASC') => (sort === 'relevance' ? 'bm25(lib_work_fts, 10.0, 4.0, 3.0, 1.0, 0.0)'
  : sort === 'title' ? 'q.sort_title' : qubSortKey('year', dir));

/** A library record's page in the app. @param {string} source @param {string} mmsId */
export const recordPath = (source, mmsId) => `${BASE}/${encodeURIComponent(source)}/${encodeURIComponent(mmsId)}`;

/**
 * What a /libraries address names: the search (''), the sources page, a record, or null for
 * anything else.
 * @param {string} pathname
 * @returns {{ view: 'search' } | { view: 'sources' } | { view: 'record', source: string, mmsId: string } | null}
 */
export function pageFromPath(pathname) {
  if (/^\/libraries\/?$/.test(pathname)) return { view: 'search' };
  if (/^\/libraries\/sources\/?$/.test(pathname)) return { view: 'sources' };
  const m = /^\/libraries\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
  if (!m) return null;
  return { view: 'record', source: decodeURIComponent(m[1] ?? '').trim(), mmsId: decodeURIComponent(m[2] ?? '').trim() };
}

/**
 * A holding row of a search or export page (queries/libraries.js).
 * @typedef {{ work: number, workKey: string, workTags: string | null, source: string, mmsId: string, title: string | null,
 *   author: string | null, imprint: string | null, year: number | null, format: string | null, holdingUrl: string }} HoldingRow
 */
/**
 * One work of the answer: the record shown (the first holder, or the first of the chosen
 * libraries), and every holder.
 * @typedef {{ workKey: string, library: string, mmsId: string, title: string, author: string, imprint: string,
 *   year: number | null, format: string, tags: string[], url: string, holdingUrl: string,
 *   heldBy: Array<{ library: string, mmsId: string, url: string, holdingUrl: string }> }} WorkRow
 */

/**
 * Group a page's holding rows into works, in order; each work shows the record of its first
 * holder among `prefer` (the library filter), else its first holder. The shown record's fields
 * are that library's own, never another's.
 * @param {HoldingRow[]} rows
 * @param {string[]} [prefer]
 * @returns {WorkRow[]}
 */
export function groupWorks(rows, prefer = []) {
  /** @type {Map<number, HoldingRow[]>} */
  const works = new Map();
  for (const r of rows) {
    const list = works.get(r.work);
    if (list) list.push(r); else works.set(r.work, [r]);
  }
  return [...works.values()].map((holders) => {
    const shown = /** @type {HoldingRow} */ (holders.find((h) => prefer.includes(h.source)) ?? holders[0]);
    return {
      workKey: String(shown.workKey), library: String(shown.source), mmsId: String(shown.mmsId),
      title: shown.title || '(untitled)', author: shown.author || '', imprint: shown.imprint || '', year: shown.year ?? null,
      format: shown.format || '', tags: tagList(shown.workTags), url: recordPath(String(shown.source), String(shown.mmsId)),
      holdingUrl: String(shown.holdingUrl),
      heldBy: holders.map((h) => ({ library: String(h.source), mmsId: String(h.mmsId), url: recordPath(String(h.source), String(h.mmsId)), holdingUrl: String(h.holdingUrl) })),
    };
  });
}
