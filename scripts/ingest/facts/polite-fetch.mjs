/**
 * One polite HTTP client for the facts plugin's fetchers: one request at a time, a pause before
 * each, Retry-After honoured on 429 and 5xx, and Wikidata's maxlag answer waited out. Headers come
 * from crawlHeaders(): the site's Wikimedia User-Agent on a Wikimedia host, the library's own
 * default everywhere else, and never a personal identifier.
 */
import { crawlHeaders } from '@civgraph/config/node';

/** @param {number} ms */
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @typedef {{ pauseMs?: number, attempts?: number, accept?: string, method?: 'GET' | 'POST', body?: string, contentType?: string }} FetchOptions
 */

/**
 * The response text of `url`, retried with back-off. Throws on a 4xx other than 429.
 * @param {string} url
 * @param {FetchOptions} [options]
 * @returns {Promise<string>}
 */
export async function politeText(url, options = {}) {
  const { pauseMs = 500, attempts = 10, accept = 'application/json', method = 'GET', body, contentType } = options;
  /** @type {Record<string, string>} */
  const extra = { Accept: accept };
  if (contentType) extra['Content-Type'] = contentType;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await sleep(pauseMs * Math.min(attempt + 1, 4));
    /** @type {Response} */
    let response;
    try {
      response = await fetch(url, { method, headers: crawlHeaders(extra, { url }), ...(body === undefined ? {} : { body }) });
    } catch {
      await sleep(5000);
      continue;
    }
    if (response.status === 429 || response.status >= 500) {
      await sleep((Number(response.headers.get('retry-after')) || 5) * 1000);
      continue;
    }
    if (!response.ok) throw new Error(`${response.status} ${url.slice(0, 160)}`);
    return response.text();
  }
  throw new Error(`gave up: ${url.slice(0, 160)}`);
}

/**
 * The parsed JSON of a Wikidata API call (maxlag=5), waiting out a maxlag answer.
 * @param {string} api  the api.php URL
 * @param {Record<string, string>} params
 * @returns {Promise<any>}
 */
export async function wikidataApi(api, params) {
  const url = `${api}?${new URLSearchParams({ format: 'json', maxlag: '5', ...params })}`;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const body = JSON.parse(await politeText(url, { pauseMs: 400 }));
    if (body?.error?.code === 'maxlag') { await sleep(10000); continue; }
    if (body?.error) throw new Error(`${body.error.code}: ${body.error.info}`);
    return body;
  }
  throw new Error(`maxlag persisted: ${url.slice(0, 160)}`);
}
