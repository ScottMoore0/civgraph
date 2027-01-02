// Writing the graph's indexes: shards, search, aliases, related and subject-statement indexes.
import fs from 'node:fs/promises';
import path from 'node:path';
import { slugify } from '../../../lib/graph-entity-id.mjs';
import { graphEntityAliases, readGraphIdMoves, readGraphLedger, readPersonNameRedirects } from '../../../lib/graph-id-ledger.mjs';
import { personKeepOf } from '../../../lib/person-address-ledger.mjs';
import { OUTPUT_DIR, GENERATED_AT, COMPACT_DESCRIPTION_LIMIT, TYPE, SUBJECT_STATEMENT_BUCKETS } from './context.mjs';
import { dedupeRelations, compactObject, sortObjectByKey, normalizeArray, truncateText } from './records.mjs';
import { lookupBucket, writeJson } from './output.mjs';
import { entities } from './store.mjs';
/** @typedef {import('./types.mjs').GraphValue} GraphValue */
/** @typedef {import('./types.mjs').GraphReference} GraphReference */
/** @typedef {import('./types.mjs').GraphEntity} GraphEntity */
/** @typedef {import('./types.mjs').ShardRef} ShardRef */
/** @typedef {import('./types.mjs').EntitySummary} EntitySummary */
/** @typedef {import('./types.mjs').SearchEntry} SearchEntry */
/** @typedef {import('./types.mjs').Relation} Relation */

// Every contest, election and person id the graph has published keeps answering
// (scripts/lib/graph-id-ledger.mjs): an id of the ledger this build no longer has answers with
// the entity it became, through the retired election slugs and the person-id merges. The
// records load puts these in graph_browse_keys as alias:<old id> and slug:<old readable slug>.
/** @param {GraphEntity[]} sortedEntities */
export async function writeEntityAliases(sortedEntities) {
  const aliases = graphEntityAliases(readGraphLedger(), sortedEntities.map((entity) => ({
    id: entity.id,
    browseSlug: entity.browseSlug,
    // a string: the election key getContestEntity and buildPersonEntities put there
    electionKey: /** @type {string | undefined} */ (entity.attributes?.['electionKey']),
    candidature: entity.id.startsWith('cg:candidature:') ? /** @type {import('../../../lib/graph-id-ledger.mjs').GraphCandidature} the parts buildPersonEntities gives it */ (/** @type {unknown} */ ({ ...entity.attributes, description: entity.description })) : undefined
  })), { keepOf: personKeepOf(), nameKeepOf: readPersonNameRedirects(), moves: readGraphIdMoves() });
  await writeJson(path.join(OUTPUT_DIR, 'indexes', 'entity-aliases.json'), {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    generator: 'scripts/build/graph/build-semantic-graph.mjs',
    ...aliases
  }, { pretty: false });
  return aliases;
}

// Split each map (or array) into pieces by position and write one file per piece. (A constant,
// not a module-level const: the build runs on import, before a later const is initialised.)
/**
 * @param {string} name
 * @param {(Record<string, unknown> | unknown[])[]} collections  maps or arrays
 * @param {(pieces: (Record<string, unknown> | unknown[])[]) => Record<string, unknown>} shape  a part's content, from its piece of each collection
 */
export async function writeIndexParts(name, collections, shape) {
  const INDEX_PARTS = 4;
  const urls = [];
  const split = collections.map((c) => {
    const list = Array.isArray(c) ? c : Object.entries(c);
    const size = Math.ceil(list.length / INDEX_PARTS);
    return Array.from({ length: INDEX_PARTS }, (_, i) => list.slice(i * size, (i + 1) * size));
  });
  for (let i = 0; i < INDEX_PARTS; i += 1) {
    // a map's piece is a list of its entries
    const pieces = split.map((pieceList, k) => (Array.isArray(collections[k]) ? /** @type {unknown[]} */ (pieceList[i]) : Object.fromEntries(/** @type {[string, unknown][]} */ (pieceList[i]))));
    const file = `${name}-part-${i}.json`;
    await writeJson(path.join(OUTPUT_DIR, 'indexes', file), { schemaVersion: 1, generatedAt: GENERATED_AT, part: i, ...shape(pieces) }, { pretty: false });
    urls.push(`/data/graph/indexes/${file}`);
  }
  return urls;
}

// The Browse-record-to-entity map, one file per Browse type. A record page needs only its own
// type's keys ("persons:...", "sources:..."), and as one file the map passed the Pages 25 MiB
// limit when the 1801-1831 results were added, so browse.js loads just the type it is showing.
/** @param {Record<string, string>} mapping */
export async function writeBrowseRecordToEntity(mapping) {
  /** @type {Record<string, Record<string, string>>} */
  const byTypeItems = {};
  for (const [key, entityId] of Object.entries(sortObjectByKey(mapping))) {
    const type = key.slice(0, key.indexOf(':'));
    (byTypeItems[type] ??= {})[key] = entityId;
  }
  /** @type {Record<string, string>} */
  const byType = {};
  for (const [type, items] of Object.entries(byTypeItems)) {
    const file = `browse-record-to-entity-${slugify(type)}.json`;
    await writeJson(path.join(OUTPUT_DIR, 'indexes', file), {
      schemaVersion: 1, generatedAt: GENERATED_AT, type, total: Object.keys(items).length, items
    }, { pretty: false });
    byType[type] = `/data/graph/indexes/${file}`;
  }
  const doc = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    total: Object.keys(mapping).length,
    byType
  };
  await writeJson(path.join(OUTPUT_DIR, 'indexes', 'browse-record-to-entity.json'), doc);
  return doc;
}

/** @param {Record<string, EntitySummary>} entitySummaryById */
export async function writeEntitySearchIndex(entitySummaryById) {
  const items = Object.values(entitySummaryById)
    // entityId is never empty, so compactObject keeps it
    .map((summary) => /** @type {SearchEntry} */ (compactObject({
      entityId: summary.entityId,
      // Omit slug when it is identical to browseSlug (the common case): consumers
      // fall back to browseSlug, and dropping the redundant field keeps this index
      // under the 25 MiB Cloudflare Pages per-file cap as the corpus grows.
      slug: summary.slug === summary.browseSlug ? undefined : summary.slug,
      label: summary.label,
      types: summary.typeLabels,
      browseType: summary.browseType,
      browseSlug: summary.browseSlug,
      searchHints: summary.searchHints
    })))
    .sort((a, b) => String(a.label || '').localeCompare(String(b.label || ''), 'en') || a.entityId.localeCompare(b.entityId, 'en'));
  const url = '/data/graph/indexes/entity-search.json';
  // In parts, like entity-slugs.json: the single file passed the 25 MiB per-file limit.
  const parts = await writeIndexParts('entity-search', [items], ([piece]) => ({ items: piece }));
  const doc = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    total: items.length,
    parts
  };
  await writeJson(path.join(OUTPUT_DIR, 'indexes', 'entity-search.json'), doc, { pretty: false });
  return { url, count: items.length, items, doc };
}

/**
 * @param {string} prefix
 * @param {Record<string, Relation[]>} relationMap  entity id -> the statements related to it
 */
export async function writeRelatedIndex(prefix, relationMap) {
  const entries = Object.entries(relationMap)
    .map(([entityId, relations]) => /** @type {const} */ ([entityId, dedupeRelations(relations).slice(0, 1000)]))
    .sort(([a], [b]) => a.localeCompare(b, 'en'));
  const shardDir = path.join(OUTPUT_DIR, 'indexes', `${prefix}-shards`);
  await fs.mkdir(shardDir, { recursive: true });
  /** @type {Record<string, string>} */
  const entityToShard = {};
  /** @type {Record<string, number>} */
  const entityToShardIndex = {};
  const shards = [];
  const entitiesPerShard = 20;
  for (let start = 0, shardIndex = 0; start < entries.length; start += entitiesPerShard, shardIndex += 1) {
    const chunk = entries.slice(start, start + entitiesPerShard);
    const name = `${prefix}-${String(shardIndex).padStart(3, '0')}.json`;
    const url = `/data/graph/indexes/${prefix}-shards/${name}`;
    const items = Object.fromEntries(chunk);
    await writeJson(path.join(shardDir, name), {
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      shard: shardIndex,
      totalSubjects: chunk.length,
      items
    });
    const stat = await fs.stat(path.join(shardDir, name));
    shards.push({ name, url, count: chunk.length, bytes: stat.size });
    for (const [entityId] of chunk) {
      entityToShard[entityId] = url;
      entityToShardIndex[entityId] = shardIndex;
    }
  }
  const mapName = `${prefix}-map.json`;
  const mapUrl = `/data/graph/indexes/${mapName}`;
  await writeJson(path.join(OUTPUT_DIR, 'indexes', mapName), {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    totalSubjects: entries.length,
    items: entityToShard
  });
  return { mapUrl, shards, entityToShardIndex, prefix, entries };
}

/**
 * @param {GraphEntity[]} items
 * @param {Set<string>} mappedEntityIds
 */
export function buildPublicEntityIdSet(items, mappedEntityIds) {
  const publicTypeIds = new Set([
    TYPE.person,
    TYPE.party,
    TYPE.body,
    TYPE.office,
    TYPE.election,
    TYPE.contest,
    TYPE.mapLayer,
    TYPE.featureGroup,
    TYPE.geographicFeature,
    TYPE.provider,
    TYPE.source,
    TYPE.registerRecord,
    TYPE.mapCategory,
    TYPE.dateYear,
    TYPE.dateMonth
  ]);
  const ids = new Set(mappedEntityIds);
  for (const entity of items) {
    if (normalizeArray(entity.typeIds).some((typeId) => publicTypeIds.has(typeId))) ids.add(entity.id);
  }
  return ids;
}

/** @param {Record<string, Record<string, unknown>[]>} compactBySubject  subject id -> its statements, compacted */
export async function writeSubjectStatementShards(compactBySubject) {
  const entries = Object.entries(compactBySubject).sort(([a], [b]) => a.localeCompare(b, 'en'));
  const shardDir = path.join(OUTPUT_DIR, 'indexes', 'statements-by-subject-shards');
  await fs.mkdir(shardDir, { recursive: true });
  /** @type {Record<string, string>} */
  const subjectToShard = {};
  /** @type {Record<string, number>} */
  const subjectToShardIndex = {};
  const shards = [];
  /** @type {[string, Record<string, unknown>[]][][]} */
  const buckets = Array.from({ length: SUBJECT_STATEMENT_BUCKETS }, () => []);
  for (const entry of entries) /** @type {[string, Record<string, unknown>[]][]} */ (buckets[lookupBucket(entry[0], SUBJECT_STATEMENT_BUCKETS)]).push(entry);
  for (let shardIndex = 0; shardIndex < buckets.length; shardIndex += 1) {
    const chunk = /** @type {[string, Record<string, unknown>[]][]} */ (buckets[shardIndex]);
    if (!chunk.length) continue;
    const items = Object.fromEntries(chunk);
    const name = `statements-by-subject-${String(shardIndex).padStart(4, '0')}.json`;
    const url = `/data/graph/indexes/statements-by-subject-shards/${name}`;
    const filePath = path.join(shardDir, name);
    await writeJson(filePath, {
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      shard: shardIndex,
      totalSubjects: chunk.length,
      items
    }, { pretty: false });
    const stat = await fs.stat(filePath);
    for (const [subjectId] of chunk) {
      subjectToShard[subjectId] = url;
      subjectToShardIndex[subjectId] = shardIndex;
    }
    shards.push({
      name,
      url,
      count: chunk.length,
      bytes: stat.size
    });
  }
  await writeJson(path.join(OUTPUT_DIR, 'indexes', 'statements-by-subject-map.json'), {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    totalSubjects: entries.length,
    items: subjectToShard
  }, { pretty: false });
  return { shards, subjectToShard, subjectToShardIndex };
}

/** @param {GraphValue | undefined} value */
export function compactValue(value) {
  if (!value) return {};
  if (value.type === 'entity') {
    const entity = entities.get(value.id);
    // An explicit value.label wins so a value can display its own text (e.g. a
    // full date) while still linking to a coarser bucket entity (its year).
    return {
      label: value.label || entity?.label || value.id,
      text: value.label || entity?.label || value.id,
      description: truncateText(entity?.description || '', COMPACT_DESCRIPTION_LIMIT)
    };
  }
  if (value.type === 'boolean') {
    return {
      label: value.value ? 'Yes' : 'No',
      text: value.value ? 'Yes' : 'No'
    };
  }
  return {
    label: value.value === null || value.value === undefined ? '' : String(value.value),
    text: value.value === null || value.value === undefined ? '' : String(value.value)
  };
}

/** @param {GraphReference} ref */
export function compactReference(ref) {
  return compactObject({
    sourceId: ref.sourceId,
    sourceTitle: ref.sourceTitle || entities.get(ref.sourceId)?.label,
    sourceKind: ref.sourceKind,
    // The source's own address, so a record page can link it (QA H5).
    sourceUrl: ref.sourceUrl,
    sourceRecordId: ref.sourceRecordId,
    sourceRowId: ref.sourceRowId,
    date: ref.date,
    page: ref.sourcePageStart || ref.sourcePageEnd,
    extractionConfidence: ref.extractionConfidence
  });
}

/**
 * @param {unknown[]} items
 * @param {string} dirName
 * @param {string} baseName
 * @param {number} shardSize
 * @returns {Promise<ShardRef[]>}
 */
export async function writeShards(items, dirName, baseName, shardSize) {
  const dir = path.join(OUTPUT_DIR, dirName);
  await fs.mkdir(dir, { recursive: true });
  const shards = [];
  for (let start = 0, shardIndex = 0; start < items.length; start += shardSize, shardIndex += 1) {
    const chunk = items.slice(start, start + shardSize);
    const name = `${baseName}-${String(shardIndex).padStart(3, '0')}.json`;
    const filePath = path.join(dir, name);
    await writeJson(filePath, {
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      shard: shardIndex,
      total: chunk.length,
      items: chunk
    });
    const stat = await fs.stat(filePath);
    shards.push({
      name,
      url: `/data/graph/${dirName}/${name}`,
      count: chunk.length,
      bytes: stat.size
    });
  }
  return shards;
}
