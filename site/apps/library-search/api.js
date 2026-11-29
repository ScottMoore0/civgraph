/**
 * The Irish University Libraries Search's one door to its API (architecture rule R4): the adapter
 * the shared search app (packages/ui/search-app/controller.js) is given. The answer types are
 * generated from the v1 contracts (packages/api/src/v1/contracts/v1.js ->
 * packages/types/generated/api-v1.d.ts), not written here.
 *
 * @typedef {import('../../../packages/types/index.js').ApiV1.LibrariesSearchResultsAnswer} SearchAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.LibrariesRecordRecordAnswer} RecordAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.LibrariesRecordStatsAnswer} StatsAnswer
 * @typedef {SearchAnswer['results'][number]} ResultRow
 * @typedef {SearchAnswer['libraryCounts'][number]} LibraryCount
 * @typedef {StatsAnswer['libraries'][number]} Library
 * @typedef {import('../../pkg/ui/search-app/controller.js').ResultsPage<ResultRow> & { counts: LibraryCount[] }} SearchPage
 */
import { API, PAGE_SIZE } from './config.js';
import { apiQuery } from './url-state.js';

/** @typedef {import('./url-state.js').SearchState} SearchState */

/**
 * GET a JSON answer; an HTTP error rejects with the answer's `error` text when there is one.
 * @param {string} url
 * @param {AbortSignal} [signal]
 * @returns {Promise<unknown>}
 */
async function getJson(url, signal) {
  const response = await fetch(url, signal ? { signal } : {});
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'error' in body ? String(body.error) : `HTTP ${response.status}`;
    throw Object.assign(new Error(message), { status: response.status });
  }
  return body;
}

/** The API's query for a search page. @param {SearchState} s @param {number} offset */
export function searchUrl(s, offset) {
  const base = apiQuery(s);
  const sep = base ? '&' : '?';
  return `${API.search}${base}${sep}limit=${PAGE_SIZE}&offset=${offset}`;
}

/**
 * A page of results, in the shape the shared paged-results runner takes (the rows, whether more
 * follow, on the first page the capped total), with the per-library counts of the first page.
 * @param {SearchState} s @param {number} offset @param {AbortSignal} [signal]
 * @returns {Promise<SearchPage>}
 */
export async function searchPage(s, offset, signal) {
  const answer = /** @type {SearchAnswer} */ (await getJson(searchUrl(s, offset), signal));
  return {
    rows: answer.results.slice(0, PAGE_SIZE),
    more: answer.results.length > PAGE_SIZE,
    total: answer.total ?? null,
    capped: Boolean(answer.totalCapped),
    counts: answer.libraryCounts ?? [],
  };
}

/** One library's record. @param {string} library @param {string} id @param {AbortSignal} [signal] */
export const record = async (library, id, signal) => /** @type {RecordAnswer} */ (
  await getJson(`${API.record}?lib=${encodeURIComponent(library)}&id=${encodeURIComponent(id)}`, signal));

/** @param {AbortSignal} [signal] */
export const stats = async (signal) => /** @type {StatsAnswer} */ (await getJson(API.record, signal));

/** The CSV export's address for a search. @param {SearchState} s */
export const exportUrl = (s) => `${API.export}${apiQuery(s)}`;
