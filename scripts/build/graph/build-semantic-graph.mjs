import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { slugify } from '../../lib/graph-entity-id.mjs';
import { OUTPUT_DIR, REGISTRY_DIR, GENERATED_AT, ENTITY_SHARD_SIZE, STATEMENT_SHARD_SIZE, COMPACT_REFERENCE_LIMIT } from './semantic-graph/context.mjs';
import { compactObject, sortObjectByKey, compareById, compareStatements, normalizeArray, requireArray, truncateText, searchHintList } from './semantic-graph/records.mjs';
import { writeLookupIndex, writtenOutputs, keptUnchanged, resetOutputDirectory, removeUnwrittenOutputs, readJson, writeJson } from './semantic-graph/output.mjs';
import { entities, statements, browseRecordToEntity, addNameStatementsForEntities, addEntity, loadContestProvenance, addSyntheticSource } from './semantic-graph/store.mjs';
import { inputStamps, loadBrowseItems, loadPartyNames, loadSourceRecordsWithDetails, loadRegisterInterestRecords } from './semantic-graph/inputs.mjs';
import { buildSourceEntities, buildMapEntities, buildFeatureEntities } from './semantic-graph/maps-sources.mjs';
import { buildPartyEntities, buildPartySubsidiaries, buildElectionEntities } from './semantic-graph/elections.mjs';
import { buildPersonEntities } from './semantic-graph/persons.mjs';
import { buildRegisterInterestEntities } from './semantic-graph/register-interests.mjs';
import { writeEntityAliases, writeIndexParts, writeBrowseRecordToEntity, writeEntitySearchIndex, writeRelatedIndex, buildPublicEntityIdSet, writeSubjectStatementShards, compactValue, compactReference, writeShards } from './semantic-graph/indexes.mjs';
import { writeGraphExports } from './semantic-graph/exports.mjs';
/** @typedef {import('./semantic-graph/types.mjs').RegistryEntry} RegistryEntry */
/** @typedef {import('./semantic-graph/types.mjs').GraphEntity} GraphEntity */
/** @typedef {import('./semantic-graph/types.mjs').GraphStatement} GraphStatement */
/** @typedef {import('./semantic-graph/types.mjs').SourceRecord} SourceRecord */
/** @typedef {import('./semantic-graph/types.mjs').MapRecord} MapRecord */
/** @typedef {import('./semantic-graph/types.mjs').FeatureGroupRecord} FeatureGroupRecord */
/** @typedef {import('./semantic-graph/types.mjs').PartyRecord} PartyRecord */
/** @typedef {import('./semantic-graph/types.mjs').ElectionRecord} ElectionRecord */
/** @typedef {import('./semantic-graph/types.mjs').PersonRecord} PersonRecord */
/** @typedef {import('./semantic-graph/types.mjs').RegisterRecord} RegisterRecord */
/** @typedef {import('./semantic-graph/types.mjs').SlugSummary} SlugSummary */
/** @typedef {import('./semantic-graph/types.mjs').EntitySummary} EntitySummary */
/** @typedef {import('./semantic-graph/types.mjs').Relation} Relation */

/** @type {RegistryEntry[]} */
let entityTypes = [];
/** @type {RegistryEntry[]} */
let properties = [];

async function main() {
  const entityTypeRegistry = await readJson(path.join(REGISTRY_DIR, 'graph-entity-types.json'));
  const propertyRegistry = await readJson(path.join(REGISTRY_DIR, 'graph-properties.json'));
  entityTypes = requireArray(entityTypeRegistry.types, 'graph entity type registry');
  properties = requireArray(propertyRegistry.properties, 'graph property registry');

  await resetOutputDirectory();
  seedRegistryEntities();

  const browseElectionSource = addSyntheticSource(
    'civgraph-browse-election-index',
    'Civgraph Browse election index',
    'generated-browse-index'
  );
  const browsePersonSource = addSyntheticSource(
    'civgraph-browse-person-index',
    'Civgraph Browse person index',
    'generated-browse-index'
  );

  await loadContestProvenance();
  /** @type {[MapRecord[], FeatureGroupRecord[], PartyRecord[], ElectionRecord[], PersonRecord[], SourceRecord[], RegisterRecord[]]} */
  const [maps, features, parties, elections, persons, sources, registerRecords] = await Promise.all([
    loadBrowseItems('maps.json'),
    loadBrowseItems('features.json'),
    loadBrowseItems('parties.json'),
    loadBrowseItems('elections.json'),
    loadBrowseItems('persons.json'),
    loadSourceRecordsWithDetails(),
    loadRegisterInterestRecords()
  ]);

  buildSourceEntities(sources);
  buildMapEntities(maps);
  buildFeatureEntities(features);
  buildPartyEntities(parties);
  buildPartySubsidiaries(loadRegistry('parties').entities.entities, parties, await loadPartyNames());
  buildElectionEntities(elections, browseElectionSource);
  buildPersonEntities(persons, browsePersonSource);
  buildRegisterInterestEntities(registerRecords);
  addNameStatementsForEntities();

  const sortedEntities = [...entities.values()].sort(compareById);
  const sortedStatements = [...statements.values()].sort(compareStatements);
  const entityShards = await writeShards(sortedEntities, 'entity-shards', 'entities', ENTITY_SHARD_SIZE);
  const statementShards = await writeShards(sortedStatements, 'statement-shards', 'statements', STATEMENT_SHARD_SIZE);
  const mappedEntityIds = new Set(Object.values(browseRecordToEntity));
  const publicEntityIds = buildPublicEntityIdSet(sortedEntities, mappedEntityIds);
  const compactBySubject = buildCompactStatementsBySubject(sortedStatements, publicEntityIds);
  const entitySummaryById = buildEntitySummaryById(sortedEntities, publicEntityIds);

  const entityTypesDoc = {
    schemaVersion: entityTypeRegistry.schemaVersion || 1,
    generatedAt: GENERATED_AT,
    types: entityTypes
  };
  await writeJson(path.join(OUTPUT_DIR, 'entity-types.json'), entityTypesDoc);
  const propertiesDoc = {
    schemaVersion: propertyRegistry.schemaVersion || 1,
    generatedAt: GENERATED_AT,
    properties
  };
  await writeJson(path.join(OUTPUT_DIR, 'properties.json'), propertiesDoc);

  await fs.mkdir(path.join(OUTPUT_DIR, 'indexes'), { recursive: true });
  const slugIndex = await writeEntitySlugIndex(sortedEntities, publicEntityIds);
  const browseRecordToEntityDoc = await writeBrowseRecordToEntity(browseRecordToEntity);
  const entityAliases = await writeEntityAliases(sortedEntities);
  const subjectStatementIndex = await writeSubjectStatementShards(compactBySubject);
  const entitySearch = await writeEntitySearchIndex(entitySummaryById);
  const reverseEntityValueIndex = await writeReverseEntityValueIndex(sortedStatements, entitySummaryById);
  const sourceStatementIndex = await writeSourceStatementIndex(sortedStatements, entitySummaryById);
  const propertySummaryDoc = await writePropertySummary(sortedStatements);
  // Last of the index files: its version is a digest of all of them.
  const lookupIndex = await writeLookupIndex({
    browseMapping: browseRecordToEntity,
    entitySummaries: slugIndex.entries,
    bySlug: slugIndex.bySlug,
    subjectShardIndex: subjectStatementIndex.subjectToShardIndex,
    reverseIndex: reverseEntityValueIndex,
    sourceIndex: sourceStatementIndex
  });
  const exportIndex = await writeGraphExports(sortedEntities, sortedStatements);

  await fs.mkdir(path.join(OUTPUT_DIR, 'quality'), { recursive: true });
  const summary = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    generator: 'scripts/build/graph/build-semantic-graph.mjs',
    counts: {
      entityTypes: entityTypes.length,
      properties: properties.length,
      entities: sortedEntities.length,
      statements: sortedStatements.length,
      browseMappings: Object.keys(browseRecordToEntity).length,
      registerRecords: registerRecords.length
    },
    coverage: {
      personsFromBrowse: persons.length,
      partiesFromBrowse: parties.length,
      electionsFromBrowse: elections.length,
      sourcesFromBrowse: sources.length,
      mapsFromBrowse: maps.length,
      featureGroupsFromBrowse: features.length,
      registerRecordsFromBrowse: registerRecords.length
    }
  };
  await writeJson(path.join(OUTPUT_DIR, 'quality', 'validation-summary.json'), summary);

  const manifest = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    generator: 'scripts/build/graph/build-semantic-graph.mjs',
    registries: {
      entityTypes: '/data/graph/entity-types.json',
      properties: '/data/graph/properties.json'
    },
    entities: {
      total: sortedEntities.length,
      shards: entityShards
    },
    statements: {
      total: sortedStatements.length,
      shards: statementShards
    },
    indexes: {
      // What a Browse record page reads (writeLookupIndex); the maps below are the same data whole.
      lookup: lookupIndex.url,
      entitySlugs: '/data/graph/indexes/entity-slugs.json',
      entitySearch: entitySearch.url,
      browseRecordToEntity: '/data/graph/indexes/browse-record-to-entity.json',
      statementsBySubjectMap: '/data/graph/indexes/statements-by-subject-map.json',
      statementsBySubjectShards: subjectStatementIndex.shards,
      reverseEntityValuesMap: reverseEntityValueIndex.mapUrl,
      reverseEntityValueShards: reverseEntityValueIndex.shards,
      sourceStatementsMap: sourceStatementIndex.mapUrl,
      sourceStatementShards: sourceStatementIndex.shards,
      propertySummary: '/data/graph/indexes/property-summary.json',
      entityAliases: '/data/graph/indexes/entity-aliases.json'
    },
    quality: {
      validationSummary: '/data/graph/quality/validation-summary.json'
    },
    exports: exportIndex,
    // See inputStamps: lets the validator detect a graph built from older indexes.
    // In name order: the Browse files load in parallel, so the order they finish in varies (wave 45).
    inputs: Object.fromEntries(Object.entries(inputStamps).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  };
  await writeJson(path.join(OUTPUT_DIR, 'manifest.json'), manifest);

  const handoffFile = process.env['CIVGRAPH_GRAPH_HANDOFF'];
  if (handoffFile) {
    await writeGraphHandoff(handoffFile, {
      sortedEntities,
      slugEntries: slugIndex.entries,
      bySlug: slugIndex.bySlug,
      searchItems: entitySearch.items,
      browseRecordToEntity,
      entityAliases,
      compactBySubject,
      reverseEntries: reverseEntityValueIndex.entries,
      sourceEntries: sourceStatementIndex.entries,
      docs: [
        ['graph/manifest.json', manifest],
        ['graph/entity-types.json', entityTypesDoc],
        ['graph/properties.json', propertiesDoc],
        ['graph/indexes/property-summary.json', propertySummaryDoc],
        ['graph/quality/validation-summary.json', summary],
        ['graph/indexes/lookup.json', withoutStampObj(lookupIndex.doc)],
        ['graph/indexes/browse-record-to-entity.json', withoutStampObj(browseRecordToEntityDoc)],
        ['graph/indexes/entity-slugs.json', withoutStampObj(slugIndex.doc)],
        ['graph/indexes/entity-search.json', withoutStampObj(entitySearch.doc)],
      ],
    });
  }

  const removed = await removeUnwrittenOutputs();
  console.log(`Built Civgraph semantic graph: ${sortedEntities.length.toLocaleString('en-GB')} entities, ${sortedStatements.length.toLocaleString('en-GB')} statements, ${Object.keys(browseRecordToEntity).length.toLocaleString('en-GB')} Browse mappings.`);
  console.log(`  ${Object.keys(entityAliases.ids).length.toLocaleString('en-GB')} published id(s) the graph no longer has answer through aliases (indexes/entity-aliases.json)${entityAliases.unresolved.length ? `; ${entityAliases.unresolved.length} cannot be answered (the records check fails): ${entityAliases.unresolved.slice(0, 5).join(', ')}` : ''}.`);
  console.log(`  ${writtenOutputs.size - keptUnchanged} file(s) written, ${keptUnchanged} unchanged but for the build stamp (kept as they were), ${removed} stale file(s) removed.`);
}

function seedRegistryEntities() {
  for (const type of entityTypes) {
    addEntity(type.id, {
      label: type.label,
      description: type.description,
      kind: 'entity-type',
      attributes: {
        registry: 'entity-types'
      }
    });
  }
}

/**
 * @param {GraphEntity[]} items
 * @param {Set<string>} allowedEntityIds
 */
async function writeEntitySlugIndex(items, allowedEntityIds) {
  /** @type {[string, SlugSummary][]} */
  const entries = [];
  const typeLabelsById = new Map(entityTypes.map((type) => [type.id, type.label]));
  for (const entity of items) {
    if (allowedEntityIds && !allowedEntityIds.has(entity.id)) continue;
    const slug = slugify(entity.browseSlug || entity.label || entity.id);
    // slug is never empty (slugify falls back to 'entry'), so compactObject keeps it
    entries.push([entity.id, /** @type {SlugSummary} */ (compactObject({
      slug,
      label: entity.label,
      typeIds: entity.typeIds,
      typeLabels: normalizeArray(entity.typeIds).map((typeId) => typeLabelsById.get(typeId) || typeId),
      browseType: entity.browseType,
      browseSlug: entity.browseSlug,
      browseUrl: entity.browseUrl
    }))]);
  }
  entries.sort(([a], [b]) => a.localeCompare(b, 'en'));
  /** @type {Record<string, string>} */
  const bySlug = {};
  /** @type {Record<string, string>} */
  const byIdShard = {};
  const shards = [];
  const shardDir = path.join(OUTPUT_DIR, 'indexes', 'entity-summary-shards');
  await fs.mkdir(shardDir, { recursive: true });
  const entitiesPerShard = 1000;
  for (let start = 0, shardIndex = 0; start < entries.length; start += entitiesPerShard, shardIndex += 1) {
    const chunk = entries.slice(start, start + entitiesPerShard);
    const name = `entity-summaries-${String(shardIndex).padStart(3, '0')}.json`;
    const url = `/data/graph/indexes/entity-summary-shards/${name}`;
    const itemsById = Object.fromEntries(chunk);
    await writeJson(path.join(shardDir, name), {
      schemaVersion: 1,
      generatedAt: GENERATED_AT,
      shard: shardIndex,
      total: chunk.length,
      items: itemsById
    });
    const stat = await fs.stat(path.join(shardDir, name));
    shards.push({ name, url, count: chunk.length, bytes: stat.size });
    for (const [entityId, summary] of chunk) {
      byIdShard[entityId] = url;
      if (!bySlug[summary.slug]) bySlug[summary.slug] = entityId;
    }
  }
  // Written in parts: one file passed the 25 MiB Cloudflare Pages per-file limit once the
  // 1832-1922 Westminster results were added. entity-slugs.json lists the parts; browse.js
  // loads them and merges bySlug and byIdShard.
  const parts = await writeIndexParts('entity-slugs', [bySlug, byIdShard], ([slugs, ids]) => ({ bySlug: slugs, byIdShard: ids }));
  const slugDoc = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    total: entries.length,
    parts,
    shards
  };
  await writeJson(path.join(OUTPUT_DIR, 'indexes', 'entity-slugs.json'), slugDoc);
  return { entries, bySlug, doc: slugDoc };
}

/**
 * @param {GraphEntity[]} items
 * @param {Set<string>} allowedEntityIds
 */
function buildEntitySummaryById(items, allowedEntityIds) {
  const typeLabelsById = new Map(entityTypes.map((type) => [type.id, type.label]));
  /** @type {Record<string, EntitySummary>} */
  const summaries = {};
  for (const entity of items) {
    if (allowedEntityIds && !allowedEntityIds.has(entity.id)) continue;
    const slug = slugify(entity.browseSlug || entity.label || entity.id);
    // entityId and slug are never empty (slugify falls back to 'entry'), so compactObject keeps them
    summaries[entity.id] = /** @type {EntitySummary} */ (compactObject({
      entityId: entity.id,
      slug,
      label: entity.label,
      description: truncateText(entity.description || '', 220),
      typeIds: entity.typeIds,
      typeLabels: normalizeArray(entity.typeIds).map((typeId) => typeLabelsById.get(typeId) || typeId),
      browseType: entity.browseType,
      browseSlug: entity.browseSlug,
      browseUrl: entity.browseUrl,
      searchHints: searchHintList(entity.attributes?.['searchHints'], 20)
    }));
  }
  return summaries;
}

/**
 * @param {GraphStatement[]} statements
 * @param {Record<string, EntitySummary>} entitySummaryById
 */
async function writeReverseEntityValueIndex(statements, entitySummaryById) {
  const propertyLabels = new Map(properties.map((property) => [property.id, property.label]));
  /** @type {Record<string, Relation[]>} */
  const byValue = {};
  for (const statement of statements) {
    if (statement.value?.type !== 'entity') continue;
    const valueSummary = entitySummaryById[statement.value.id];
    const subjectSummary = entitySummaryById[statement.subjectId];
    if (!valueSummary || !subjectSummary) continue;
    if (!byValue[statement.value.id]) byValue[statement.value.id] = [];
    /** @type {Relation[]} */ (byValue[statement.value.id]).push(compactObject({
      statementId: statement.id,
      subjectId: statement.subjectId,
      subjectSlug: subjectSummary.slug,
      subjectLabel: subjectSummary.label,
      subjectTypeLabels: subjectSummary.typeLabels,
      propertyId: statement.propertyId,
      propertyLabel: propertyLabels.get(statement.propertyId) || statement.propertyId
    }));
  }
  return writeRelatedIndex('reverse-entity-value', byValue);
}

/**
 * @param {GraphStatement[]} statements
 * @param {Record<string, EntitySummary>} entitySummaryById
 */
async function writeSourceStatementIndex(statements, entitySummaryById) {
  const propertyLabels = new Map(properties.map((property) => [property.id, property.label]));
  /** @type {Record<string, Relation[]>} */
  const bySource = {};
  for (const statement of statements) {
    const subjectSummary = entitySummaryById[statement.subjectId];
    if (!subjectSummary) continue;
    for (const reference of normalizeArray(statement.references)) {
      if (!reference.sourceId || !entitySummaryById[reference.sourceId]) continue;
      if (!bySource[reference.sourceId]) bySource[reference.sourceId] = [];
      /** @type {Relation[]} */ (bySource[reference.sourceId]).push(compactObject({
        statementId: statement.id,
        subjectId: statement.subjectId,
        subjectSlug: subjectSummary.slug,
        subjectLabel: subjectSummary.label,
        subjectTypeLabels: subjectSummary.typeLabels,
        propertyId: statement.propertyId,
        propertyLabel: propertyLabels.get(statement.propertyId) || statement.propertyId,
        sourceKind: reference.sourceKind,
        sourceRowId: reference.sourceRowId,
        date: reference.date
      }));
    }
  }
  return writeRelatedIndex('source-statements', bySource);
}

/** @param {GraphStatement[]} statements */
async function writePropertySummary(statements) {
  const propertyLabels = new Map(properties.map((property) => [property.id, property.label]));
  /** @type {Record<string, number>} */
  const counts = {};
  for (const statement of statements) counts[statement.propertyId] = (counts[statement.propertyId] || 0) + 1;
  const items = Object.entries(counts)
    .map(([propertyId, count]) => ({ propertyId, propertyLabel: propertyLabels.get(propertyId) || propertyId, count }))
    .sort((a, b) => b.count - a.count || a.propertyId.localeCompare(b.propertyId, 'en'));
  const doc = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    total: items.length,
    items
  };
  await writeJson(path.join(OUTPUT_DIR, 'indexes', 'property-summary.json'), doc);
  return doc;
}

/** @param {Record<string, unknown>} obj */
const withoutStampObj = ({ generatedAt: _g, ...rest }) => rest;

/**
 * Write a single sequential NDJSON handoff stream for packages/loader/src/ingest-graph.mjs so
 * `ingest graph` does not have to open and JSON.parse ~10,300 shard and lookup files on disk.
 * @param {string} handoffFile
 * @param {{
 *   sortedEntities: GraphEntity[],
 *   slugEntries: [string, SlugSummary][],
 *   bySlug: Record<string, string>,
 *   searchItems: import('./semantic-graph/types.mjs').SearchEntry[],
 *   browseRecordToEntity: Record<string, string>,
 *   entityAliases: { ids: Record<string, string>, slugs: Record<string, string> },
 *   compactBySubject: Record<string, Record<string, unknown>[]>,
 *   reverseEntries: readonly (readonly [string, Relation[]])[],
 *   sourceEntries: readonly (readonly [string, Relation[]])[],
 *   docs: Array<[string, Record<string, unknown>]>
 * }} payload
 */
async function writeGraphHandoff(handoffFile, payload) {
  await fs.mkdir(path.dirname(path.resolve(handoffFile)), { recursive: true });
  const summaryById = new Map(payload.slugEntries);
  /** @type {Map<string, import('./semantic-graph/types.mjs').SearchEntry>} */
  const searchById = new Map();
  for (const item of payload.searchItems) {
    if (item?.entityId && !searchById.has(item.entityId)) searchById.set(item.entityId, item);
  }
  const stream = createWriteStream(handoffFile, { encoding: 'utf8', highWaterMark: 1024 * 1024 });
  /** @param {string} line */
  const writeLine = (line) => {
    if (!stream.write(line)) {
      return new Promise((resolve) => { stream.once('drain', () => resolve(undefined)); });
    }
    return null;
  };
  try {
    for (let i = 0; i < payload.sortedEntities.length; i += 1) {
      const entity = /** @type {GraphEntity} */ (payload.sortedEntities[i]);
      const shard = Math.floor(i / ENTITY_SHARD_SIZE);
      const ord = i % ENTITY_SHARD_SIZE;
      const p = writeLine(`${JSON.stringify({ t: 'e', s: shard, o: ord, e: entity, m: summaryById.get(entity.id) ?? null, q: searchById.get(entity.id) ?? null })}\n`);
      if (p) await p;
    }
    for (const [k, id] of Object.entries(payload.browseRecordToEntity)) {
      const p = writeLine(`${JSON.stringify({ t: 'k', k, id })}\n`);
      if (p) await p;
    }
    for (const [slug, id] of Object.entries(payload.bySlug)) {
      const p = writeLine(`${JSON.stringify({ t: 'k', k: `slug:${slug}`, id })}\n`);
      if (p) await p;
    }
    for (const [old, id] of Object.entries(payload.entityAliases.ids || {})) {
      const p = writeLine(`${JSON.stringify({ t: 'k', k: `alias:${old}`, id })}\n`);
      if (p) await p;
    }
    for (const [old, id] of Object.entries(payload.entityAliases.slugs || {})) {
      const p = writeLine(`${JSON.stringify({ t: 'k', k: `slug:${old}`, id })}\n`);
      if (p) await p;
    }
    for (const [subject, list] of Object.entries(payload.compactBySubject)) {
      const p = writeLine(`${JSON.stringify({ t: 'st', id: subject, l: list })}\n`);
      if (p) await p;
    }
    for (const [entityId, list] of payload.reverseEntries) {
      const p = writeLine(`${JSON.stringify({ t: 'rv', id: entityId, l: list })}\n`);
      if (p) await p;
    }
    for (const [sourceId, list] of payload.sourceEntries) {
      const p = writeLine(`${JSON.stringify({ t: 'ss', id: sourceId, l: list })}\n`);
      if (p) await p;
    }
    for (const [name, body] of payload.docs) {
      const p = writeLine(`${JSON.stringify({ t: 'doc', n: name, b: body })}\n`);
      if (p) await p;
    }
    await new Promise((resolve, reject) => {
      stream.once('error', reject);
      stream.end(() => resolve(undefined));
    });
  } catch (error) {
    stream.destroy();
    throw error;
  }
}

/**
 * @param {GraphStatement[]} sortedStatements
 * @param {Set<string>} allowedSubjectIds
 */
function buildCompactStatementsBySubject(sortedStatements, allowedSubjectIds) {
  /** @type {Record<string, Record<string, unknown>[]>} */
  const bySubject = {};
  const propertiesById = new Map(properties.map((property) => [property.id, property]));
  for (const statement of sortedStatements) {
    if (allowedSubjectIds && !allowedSubjectIds.has(statement.subjectId)) continue;
    const property = propertiesById.get(statement.propertyId);
    const value = compactValue(statement.value);
    const compact = compactObject({
      id: statement.id,
      propertyId: statement.propertyId,
      propertyLabel: property?.label || statement.propertyId,
      valueType: statement.value?.type,
      valueId: statement.value?.id,
      valueLabel: value.label,
      valueText: value.text,
      valueDescription: value.description,
      qualifiers: normalizeArray(statement.qualifiers).map((item) => compactObject({
        propertyId: item.propertyId,
        propertyLabel: propertiesById.get(item.propertyId)?.label || item.propertyId,
        valueType: item.value?.type,
        valueId: item.value?.id,
        valueLabel: compactValue(item.value).label,
        valueText: compactValue(item.value).text
      })),
      referenceCount: normalizeArray(statement.references).length,
      references: normalizeArray(statement.references).slice(0, COMPACT_REFERENCE_LIMIT).map(compactReference)
    });
    if (!bySubject[statement.subjectId]) bySubject[statement.subjectId] = [];
    /** @type {Record<string, unknown>[]} */ (bySubject[statement.subjectId]).push(compact);
  }
  return sortObjectByKey(bySubject);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
