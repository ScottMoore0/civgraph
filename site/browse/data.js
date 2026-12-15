// Browse's static readers: an index, a record's detail file or shard, JSON with one retry; moved
// verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { slugify } from '../pkg/core/src/format.js';
import { recordDetailUrl } from './browse-api.js';
import { DATA_ROOT, ENTITY_CONFIG, state } from './context.js';
/**
 * @typedef {import('./browse-types.js').HttpError} HttpError
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').EntityConfig} EntityConfig
 * @typedef {import('./browse-types.js').Json} Json
 */

// How long a failed request waits before it is asked once more (loadJsonRetry).
const RETRY_DELAY_MS = 800;

/**
 * A static index read whole (maps, features, parties, offices). Never the elections': their list
 * is /_api/lists and their records /_api/elections, and their whole index is 73 MB (Browse review
 * B1, G1: a transient 5xx of the list used to start that download).
 * @param {string} type
 */
export async function loadIndex(type) {
  const config = /** @type {EntityConfig} */ (ENTITY_CONFIG[type]);
  if (state.indexes.has(type)) return state.indexes.get(type);
  if (type === 'elections') throw Object.assign(new Error('elections: the whole index is not read'), { status: 0 });
  const data = await loadJsonRetry(config.indexApi || `${DATA_ROOT}/${config.index}`);
  if (data.indexLayout === 'sharded' && Array.isArray(data.shards)) {
    const shardData = await Promise.all(data.shards.map((/** @type {BrowseItem} */ shard) => loadJson(shard['url'])));
    data.items = shardData.flatMap((shard) => Array.isArray(shard.items) ? shard.items : []);
  }
  state.indexes.set(type, data);
  return data;
}

/**
 * @param {string} type
 * @param {BrowseItem} item
 */
export async function loadDetail(type, item) {
  const config = /** @type {EntityConfig} */ (ENTITY_CONFIG[type]);
  if (!config.detailDir) return { item };
  if (type === 'elections' && item['entryKind'] && item['entryKind'] !== 'election') return { item };
  const slug = item['slug'] || slugify(item['id'] || item['key'] || item['title']);
  const cacheKey = `${type}:${slug}`;
  if (state.details.has(cacheKey)) return state.details.get(cacheKey);
  let detail;
  try {
    if (item['detailUrl'] && config.recordApi) {
      // The record's detail, from D1 (was a shard file holding 200 of them).
      detail = await loadJson(recordDetailUrl(config.recordApi, slug));
      detail = { ...detail, item: { ...item, ...(detail?.item || {}) } };
    } else if (item['detailUrl']) {
      detail = await loadShardDetail(item, slug);
    } else if (config.detailApi) {
      detail = await loadJson(config.detailApi(slug));
    } else {
      detail = await loadJson(`${DATA_ROOT}/details/${config.detailDir}/${encodeURIComponent(slug)}.json`);
    }
  } catch (error) {
    if (type === 'elections' && /** @type {HttpError} */ (error).status === 404) {
      detail = { item };
    } else {
      throw error;
    }
  }
  state.details.set(cacheKey, detail);
  return detail;
}

/**
 * @param {BrowseItem} item
 * @param {string} slug
 */
async function loadShardDetail(item, slug) {
  const shardUrl = item['detailUrl'];
  const shardCacheKey = `source-shard:${shardUrl}`;
  let shard = state.details.get(shardCacheKey);
  if (!shard) {
    shard = await loadJson(shardUrl);
    state.details.set(shardCacheKey, shard);
  }
  const items = Array.isArray(shard?.items)
    ? shard.items
    : Array.isArray(shard?.interests)
      ? shard.interests
      : [];
  const match = items.find((/** @type {BrowseItem} */ candidate) => (
    String(candidate['slug'] || '').toLowerCase() === String(slug || '').toLowerCase() ||
    String(candidate['id'] || '').toLowerCase() === String(item['id'] || '').toLowerCase()
  ));
  if (!match) {
    const error = /** @type {HttpError} */ (new Error(`Source detail ${slug} was not found in ${shardUrl}`));
    error.status = 404;
    error.url = shardUrl;
    throw error;
  }
  return { schemaVersion: shard.schemaVersion || 1, generatedAt: shard.generatedAt, item: { ...item, ...match } };
}

/**
 * @param {string} url
 * @param {RequestInit} [init]
 * @param {{ url?: string }} [answered]  given, it is told the address that answered (after any redirect)
 * @returns {Promise<Json>}
 */
export async function loadJson(url, init = undefined, answered = undefined) {
  // No ?v= data token (data phase 4): /data/browse/ and /_api/ are answered from D1 with an ETag
  // of the dataset version, so a revisit asks whether the data changed and gets a 304, and a
  // publish is seen at once.
  const requestUrl = url;
  const response = await fetch(requestUrl, init);
  if (!response.ok) {
    const error = /** @type {HttpError} */ (new Error(`${response.status} ${response.statusText} for ${url}`));
    error.status = response.status;
    error.url = requestUrl;
    throw error;
  }
  if (answered) answered.url = response.url || url;
  return response.json();
}

/**
 * loadJson, asked once more after a short wait when the answer is a 5xx or the request fails (a
 * transient D1 or isolate failure clears in a moment); a 4xx is final. Throws the last error.
 * @param {string} url
 * @param {{ url?: string }} [answered]  given, it is told the address that answered
 * @returns {Promise<Json>}
 */
export async function loadJsonRetry(url, answered = undefined) {
  try {
    return await loadJson(url, undefined, answered);
  } catch (error) {
    const status = /** @type {HttpError} */ (error).status;
    if (status && status < 500) throw error;
    await new Promise((resolve) => { setTimeout(resolve, RETRY_DELAY_MS); });
    return loadJson(url, undefined, answered);
  }
}
