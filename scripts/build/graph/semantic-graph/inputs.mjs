// Reading the Browse indexes the graph is built from.
import path from 'node:path';
import { registerEntryWithoutAddresses } from '@civgraph/core/register-addresses.mjs';
import { BROWSE_DIR } from './context.mjs';
import { siteUrlToPath, requireArray, sameText } from './records.mjs';
import { readJson } from './output.mjs';
/** @typedef {import('./types.mjs').SourceRecord} SourceRecord */
/** @typedef {import('./types.mjs').RegisterRecord} RegisterRecord */

/**
 * What each browse index said when the graph was built.
 *
 * The graph is derived from the browse indexes and nothing tied the two together, so a
 * graph built before an index changed still validated: validate-semantic-graph.mjs checks
 * internal consistency, which a stale graph has perfectly. Measured 2026-09-11, the graph
 * was 1,020 entities behind the persons index and passed anyway.
 *
 * Recording each input's generatedAt lets the validator answer the question the internal
 * checks cannot: was this built from what is on disk now?
 */
/** @type {Record<string, string>} */
export const inputStamps = {};

/** @param {string} fileName */
export async function loadBrowseItems(fileName) {
  const data = await readJson(path.join(BROWSE_DIR, fileName));
  if (data && !Array.isArray(data) && data.generatedAt) inputStamps[fileName] = data.generatedAt;
  if (data.indexLayout === 'sharded' && Array.isArray(data.shards)) {
    const items = [];
    for (const shard of requireArray(data.shards, `${fileName} shards`)) {
      const shardData = await readJson(siteUrlToPath(shard.url));
      items.push(...requireArray(shardData.items, shard.name || shard.url));
    }
    return items;
  }
  return Array.isArray(data) ? data : requireArray(data.items || [], fileName);
}

/** Ballot label -> Browse party slug (party-names.json). @returns {Promise<Record<string, string>>} */
export async function loadPartyNames() {
  return (await readJson(path.join(BROWSE_DIR, 'party-names.json'))).items || {};
}

async function loadSourceIndexItems() {
  const index = await readJson(path.join(BROWSE_DIR, 'sources.json'));
  if (index.indexLayout === 'sharded' && Array.isArray(index.shards)) {
    const items = [];
    for (const shard of requireArray(index.shards, 'sources index shards')) {
      const shardData = await readJson(siteUrlToPath(shard.url));
      items.push(...requireArray(shardData.items, shard.name || shard.url));
    }
    return items;
  }
  return requireArray(index.items || [], 'sources index items');
}

/** @returns {Promise<SourceRecord[]>} */
export async function loadSourceRecordsWithDetails() {
  const items = await loadSourceIndexItems();
  const detailCache = new Map();
  const enriched = [];
  for (const item of items) {
    if (!item.detailUrl) {
      enriched.push(item);
      continue;
    }
    let shard = detailCache.get(item.detailUrl);
    if (!shard) {
      shard = await readJson(siteUrlToPath(item.detailUrl));
      detailCache.set(item.detailUrl, shard);
    }
    /** @type {SourceRecord[]} */
    const detailItems = Array.isArray(shard.items) ? shard.items : [];
    const match = detailItems.find((candidate) => (
      sameText(candidate.slug, item.slug) ||
      sameText(candidate.id, item.id)
    ));
    enriched.push(match ? { ...item, ...match, slug: item.slug || match.slug, browseUrl: item.browseUrl || match.browseUrl } : item);
  }
  return enriched;
}

/** @returns {Promise<RegisterRecord[]>} */
export async function loadRegisterInterestRecords() {
  const index = await readJson(path.join(BROWSE_DIR, 'register-interests.json'));
  const items = [];
  if (index.indexLayout === 'sharded') {
    for (const shard of requireArray(index.shards, 'register interest index shards')) {
      const shardData = await readJson(siteUrlToPath(shard.url));
      items.push(...requireArray(shardData.items, shard.name || shard.url));
    }
  } else {
    items.push(...requireArray(index.items || [], 'register interest items'));
  }

  const detailCache = new Map();
  const records = [];
  for (const item of items) {
    if (!item.detailUrl) {
      records.push(item);
      continue;
    }
    let detailShard = detailCache.get(item.detailUrl);
    if (!detailShard) {
      detailShard = await readJson(siteUrlToPath(item.detailUrl));
      detailCache.set(item.detailUrl, detailShard);
    }
    /** @type {RegisterRecord[]} */
    const detailItems = Array.isArray(detailShard.items)
      ? detailShard.items
      : Array.isArray(detailShard.interests)
        ? detailShard.interests
        : [];
    const match = detailItems.find((candidate) => (
      sameText(candidate.slug, item.slug) ||
      sameText(candidate.id, item.id)
    ));
    if (!match) throw new Error(`Register interest detail ${item.slug || item.id} not found in ${item.detailUrl}`);
    // payers' and donors' postal addresses are not published (owner, 29 Nov 2026)
    records.push(registerEntryWithoutAddresses({ ...item, ...match, slug: item.slug || match.slug, browseUrl: item.browseUrl || match.browseUrl }));
  }
  return records;
}
