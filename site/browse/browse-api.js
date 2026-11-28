/**
 * Browse's client for its search and list answers (/_api/find, /_api/lists; Browse review phase 1,
 * 28 Nov 2026): the one module the new views read them through (architecture rule R4). Each request
 * is asked once more after a moment when it fails with a 5xx or does not arrive, and takes the
 * view's AbortSignal, so a stale answer is never drawn (R8).
 *
 * The answers' shapes are the v1 contracts' (packages/api/src/v1/contracts/v1.js find and lists).
 */

/** How long a failed request waits before it is asked once more. */
const RETRY_DELAY_MS = 800;

/** A value of an answer: parsed JSON, read field by field. @typedef {ReturnType<JSON['parse']>} Json */
/**
 * A record found by /_api/find.
 * @typedef {{ type: string, slug: string, label: string, detail: string | null, yearFrom: number | null, yearTo: number | null }} FoundRecord
 */
/**
 * An answer of /_api/find.
 * @typedef {{ q: string, total: number, counts: Record<string, number>, type?: string | null, limit: number, offset: number, items: FoundRecord[] }} FindAnswer
 */
/**
 * A facet's option: its value, its label and how many rows have it under the other filters.
 * @typedef {{ value: string, label: string, count: number }} FacetOption
 */
/**
 * An answer of /_api/lists.
 * @typedef {{ type: string, total: number, limit: number, offset: number, items: Record<string, Json>[],
 *   applied: { filters: string[], sort: string | null }, facets?: Record<string, FacetOption[]>, years?: { min: number | null, max: number | null } }} ListAnswer
 */

/**
 * A JSON answer, asked once more on a 5xx or a failed request; a 4xx is final.
 * @param {string} url
 * @param {AbortSignal} [signal]
 * @returns {Promise<Json>}
 */
export async function requestJson(url, signal) {
  const once = async () => {
    const response = await fetch(url, signal ? { signal } : {});
    if (!response.ok) throw Object.assign(new Error(`${response.status} for ${url}`), { status: response.status });
    return response.json();
  };
  try {
    return await once();
  } catch (error) {
    const status = /** @type {{ status?: number }} */ (error).status;
    if (signal?.aborted || (status && status < 500)) throw error;
    await new Promise((resolve) => { setTimeout(resolve, RETRY_DELAY_MS); });
    if (signal?.aborted) throw error;
    return once();
  }
}

/**
 * Records of every type (or one, `type`) whose label or aliases have the words.
 * @param {{ q: string, type?: string, limit?: number, offset?: number }} request
 * @param {AbortSignal} [signal]
 * @returns {Promise<FindAnswer>}
 */
export function findRecords({ q, type = '', limit = 20, offset = 0 }, signal) {
  const params = new URLSearchParams({ q, limit: String(limit), offset: String(offset) });
  if (type) params.set('type', type);
  return requestJson(`/_api/find?${params}`, signal);
}

/**
 * The typeahead's records: the first of every type, with each type's count.
 * @param {string} q
 * @param {AbortSignal} [signal]
 * @returns {Promise<FindAnswer>}
 */
export function suggestRecords(q, signal) {
  return requestJson(`/_api/find?${new URLSearchParams({ q, view: 'suggest' })}`, signal);
}

/**
 * One page of the Elections or Maps list, with its facets.
 * @param {URLSearchParams} query  the list's parameters (list-view.js apiQuery)
 * @param {AbortSignal} [signal]
 * @returns {Promise<ListAnswer>}
 */
export function listPage(query, signal) {
  return requestJson(`/_api/lists?${query}`, signal);
}

/**
 * The address of the whole filtered list as CSV.
 * @param {URLSearchParams} query
 */
export function listCsvAddress(query) {
  const params = new URLSearchParams(query);
  for (const key of ['limit', 'offset', 'facets']) params.delete(key);
  params.set('format', 'csv');
  return `/_api/lists?${params}`;
}
