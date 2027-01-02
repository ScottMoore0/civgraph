import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { gunzip } from 'node:zlib';
import { isGraphExcludedSource } from '../../build/graph/graph-source-exclusions.mjs';
import { findCivgraphFast, scanSemanticGraphFast } from '../../lib/civgraph-fast.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT_DIR = path.resolve(SCRIPT_DIR, '..', '..', '..');
let ROOT_DIR = DEFAULT_ROOT_DIR;
let GRAPH_DIR = path.join(ROOT_DIR, 'data', 'graph');
let BROWSE_DIR = path.join(ROOT_DIR, 'data', 'browse');
const IO_CONCURRENCY = 16;
const MAX_GRAPH_FILE_BYTES = 25 * 1024 * 1024;
// Keep in sync with build-semantic-graph.mjs: bulk catalogue-link source
// tranches published to Browse/Sources but intentionally not promoted to graph
// entities (so the per-file entity indexes stay under the Pages 25 MiB cap).
const GRAPH_EXCLUDED_SOURCE_ID_PREFIXES = ['approved-publication:cso-pxstat-', 'approved-publication:opendata-ie-', 'approved-publication:nisra-pub-', 'approved-publication:opendata-ni-'];
const gunzipAsync = promisify(gunzip);

const REQUIRED_ENTITY_IDS = [
  'cg:body:house-of-commons',
  'cg:body:northern-ireland-assembly',
  'cg:office:mp',
  'cg:office:mla'
];

/** @type {Set<string | undefined>} asked about a statement's propertyId, which may be missing */
const REGISTER_REFERENCE_PROPERTIES = new Set([
  'cg:property:register-record',
  'cg:property:declared-interest',
  'cg:property:interest-category',
  'cg:property:interest-text',
  'cg:property:nil-return',
  'cg:property:source'
]);

/**
 * The graph as this check reads it (build-semantic-graph.mjs writes it): JSON whose fields are
 * tested before they are trusted, so most are optional here.
 * @typedef {{ url: string, name?: string, count?: number }} ShardRef  one shard file of a sharded list
 * @typedef {{ type?: string, id?: string, value?: unknown }} GraphValueJson  a statement's or qualifier's value
 * @typedef {{ propertyId?: string, value?: GraphValueJson }} QualifierJson
 * @typedef {{ sourceId?: string }} ReferenceJson
 * @typedef {{ id?: string, subjectId?: string, propertyId?: string, value?: GraphValueJson, qualifiers?: QualifierJson | QualifierJson[], references?: ReferenceJson | ReferenceJson[] }} StatementJson
 * @typedef {{ id?: string, label?: string, typeIds?: string | string[], sourceUrl?: string, attributes?: { url?: string } }} EntityJson
 * @typedef {{ slug?: string, id?: string, key?: string, title?: string, name?: string }} BrowseKeys  the fields a Browse record's graph mapping keys come from
 * @typedef {{ slug?: string, id?: string, interests?: { sourceRefs?: unknown }[] }} DetailRow  a row of a Browse detail shard
 * @typedef {{ label?: string, url?: string, type?: string, format?: string }} DownloadRow
 * @typedef {{ path: string, data: unknown }} DigestEntry
 * @typedef {{ id?: string, label?: string, valueType?: string }} RegistryEntry  an entity type or property of the registries
 * @typedef {{ entityCount: number, statementCount: number, referenceCount: number }} GraphCounts
 */

/**
 * @typedef {object} GraphManifest  data/graph/manifest.json
 * @property {Record<string, string>} [inputs]  each Browse index the graph was built from -> its generatedAt then
 * @property {{ entityTypes?: string, properties?: string }} [registries]
 * @property {{ total?: number, shards?: ShardRef[] }} [entities]
 * @property {{ total?: number, shards?: ShardRef[] }} [statements]
 * @property {{ lookup?: string, browseRecordToEntity?: string, statementsBySubjectMap?: string }} [indexes]
 * @property {{ manifest?: string, jsonld?: string, rdfNdjson?: string, provenance?: string }} [exports]
 */

/** @param {string} flag */
function cliOption(flag) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : null;
}

/**
 * Run async `fn` over `items` with bounded concurrency, preserving output order.
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T, index: number) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (next < items.length) {
      const current = next;
      next += 1;
      results[current] = await fn(/** @type {T} */ (items[current]), current);
    }
  }));
  return results;
}

async function main() {
  const rootArg = cliOption('--root');
  const graphArg = cliOption('--graph-dir');
  const browseArg = cliOption('--browse-dir');
  ROOT_DIR = rootArg ? path.resolve(rootArg) : DEFAULT_ROOT_DIR;
  GRAPH_DIR = graphArg ? path.resolve(graphArg) : path.join(ROOT_DIR, 'data', 'graph');
  BROWSE_DIR = browseArg ? path.resolve(browseArg) : path.join(ROOT_DIR, 'data', 'browse');

  const runDeterminism = process.argv.includes('--determinism');
  /** @type {string[]} */
  const errors = [];

  // data/graph is build output and is no longer tracked (2026-08-12): it is 1.96 GB
  // across 4,604 files, regenerated from data/browse, the catalogue and the election
  // data, and loaded into the records database (records:build); the old /data/graph file
  // URLs answer 410 since 8 Nov 2026 (functions/data/graph/[[path]].js).
  //
  // So a clean checkout legitimately has no graph at all. Without this guard the
  // very next line throws a bare ENOENT on manifest.json, which tells a new
  // contributor nothing about the cause and looks like a broken repository. That is
  // exactly how the *-chunks.json removal broke the build earlier this month: a
  // validator that silently depended on files which only existed because they were
  // still sitting untracked on one developer's disk.
  if (!(await exists(path.join(GRAPH_DIR, 'manifest.json')))) {
    console.log('SKIP: data/graph is absent.');
    console.log('  The semantic graph is build output, not tracked in git. Production serves it');
    console.log('  from R2. To validate it locally, build it first:  npm run build:graph');
    return;
  }

  let entityCount = 0;
  let statementCount = 0;
  let registerRecordCount = 0;
  let declaredInterestCount = 0;

  if (findCivgraphFast()) {
    const fast = scanSemanticGraphFast({
      root: ROOT_DIR,
      graphDir: GRAPH_DIR,
      browseDir: BROWSE_DIR,
      maxFileBytes: MAX_GRAPH_FILE_BYTES
    });
    if (fast) {
      if (fast.missingManifest) {
        console.log('SKIP: data/graph is absent.');
        console.log('  The semantic graph is build output, not tracked in git. Production serves it');
        console.log('  from R2. To validate it locally, build it first:  npm run build:graph');
        return;
      }
      entityCount = fast.entityCount;
      statementCount = fast.statementCount;
      registerRecordCount = fast.registerRecordCount;
      declaredInterestCount = fast.declaredInterestCount;
      errors.push(...fast.errorsBeforeExports);
      const manifest = await readJson(path.join(GRAPH_DIR, 'manifest.json'));
      await validateGraphExports(manifest, {
        entityCount: fast.entityCount,
        statementCount: fast.statementCount,
        referenceCount: fast.referenceCount
      }, errors);
      if (fast.carlaId) {
        const shard = fast.carlaStatementShardUrl ? await readJson(siteUrlToPath(fast.carlaStatementShardUrl)) : null;
        const carlaStatements = shard ? normalizeArray(shard.items?.[fast.carlaId]) : [];
        if (!carlaStatements.some((/** @type {StatementJson} */ statement) => statement.propertyId === 'cg:property:register-record')) {
          errors.push('Carla Lockhart entity exists but has no graph-backed register-record statement.');
        }
      }
      for (const file of fast.oversizedFiles) {
        errors.push(`Graph file exceeds ${MAX_GRAPH_FILE_BYTES} bytes: ${path.relative(ROOT_DIR, path.resolve(ROOT_DIR, file.path))} (${file.bytes} bytes)`);
      }
      if (!errors.length && runDeterminism) {
        const determinismError = await validateDeterministicBuild();
        if (determinismError) errors.push(determinismError);
      }
      finishValidation(errors, { entityCount, statementCount, registerRecordCount, declaredInterestCount, runDeterminism });
      return;
    }
  }

  const manifest = await readJson(path.join(GRAPH_DIR, 'manifest.json'));
  // Freshness, which none of the checks below can see.
  //
  // Everything else here validates the graph against itself, and a graph built from older
  // browse indexes is perfectly consistent with itself. On 2026-09-11 this file reported
  // a pass on a graph that was 1,020 entities behind the persons index. So compare what
  // each input said when the graph was built against what it says now.
  const recordedInputs = manifest.inputs || {};
  if (!Object.keys(recordedInputs).length) {
    errors.push('manifest.json records no inputs, so the graph cannot be shown to be current. Rebuild with scripts/build/graph/build-semantic-graph.mjs.');
  }
  for (const [fileName, builtFrom] of Object.entries(recordedInputs)) {
    const inputPath = path.join(BROWSE_DIR, fileName);
    if (!(await exists(inputPath))) {
      errors.push(`Graph was built from ${fileName}, which no longer exists.`);
      continue;
    }
    const current = (await readJson(inputPath))?.generatedAt;
    if (current && current !== builtFrom) {
      errors.push(`Graph is stale against ${fileName}: built from ${builtFrom}, on disk ${current}. Re-run scripts/build/graph/build-semantic-graph.mjs.`);
    }
  }

  const [entityTypesPayload, propertiesPayload] = await Promise.all([
    readJson(siteUrlToPath(manifest.registries?.entityTypes)),
    readJson(siteUrlToPath(manifest.registries?.properties))
  ]);
  /** @type {RegistryEntry[]} */
  const entityTypes = requireArray(entityTypesPayload.types, 'entity type registry');
  /** @type {RegistryEntry[]} */
  const properties = requireArray(propertiesPayload.properties, 'property registry');
  const entityTypeIds = new Set(entityTypes.map((type) => type.id));
  const propertyIds = new Set(properties.map((property) => property.id));

  /** @type {EntityJson[]} */
  const entities = await loadShardedItems(manifest.entities?.shards, 'entities');
  entityCount = entities.length;
  const entityIds = new Set();
  const entityById = new Map();
  const statementIds = new Set();
  const entityTypeCounts = new Map();
  const statementPropertyCounts = new Map();

  for (const entityType of entityTypes) {
    if (!entityType.id || !entityType.label) errors.push(`Entity type is missing id/label: ${JSON.stringify(entityType)}`);
  }
  for (const property of properties) {
    if (!property.id || !property.label || !property.valueType) errors.push(`Property is missing id/label/valueType: ${JSON.stringify(property)}`);
  }

  /** @type {EntityJson | undefined} */
  let carla;
  for (const entity of entities) {
    if (!entity.id) {
      errors.push(`Entity is missing id: ${JSON.stringify(entity).slice(0, 240)}`);
      continue;
    }
    if (entityIds.has(entity.id)) errors.push(`Duplicate entity id: ${entity.id}`);
    entityIds.add(entity.id);
    entityById.set(entity.id, entity);
    if (!carla && String(entity.label || '').toLowerCase() === 'carla lockhart') carla = entity;
    for (const typeId of normalizeArray(entity.typeIds)) {
      entityTypeCounts.set(typeId, (entityTypeCounts.get(typeId) || 0) + 1);
      if (!entityIds.has(typeId) && !entityTypeIds.has(typeId)) {
        errors.push(`Entity ${entity.id} has unknown type id ${typeId}`);
      }
      if (typeId === 'cg:entity-type:register-record') registerRecordCount += 1;
    }
  }

  for (const requiredId of REQUIRED_ENTITY_IDS) {
    if (!entityIds.has(requiredId)) errors.push(`Required entity is missing: ${requiredId}`);
  }

  if (!carla) errors.push('Required smoke-check person entity is missing: Carla Lockhart');

  let declaredInterestReferenceCount = 0;
  let registerStatementReferenceFailures = 0;
  let statementReferenceCount = 0;
  /** @type {ShardRef[]} */
  const statementShards = requireArray(manifest.statements?.shards, 'statements shards');
  // Stream statement shards in bounded batches so we never retain all 2.5M statements in RAM.
  for (let offset = 0; offset < statementShards.length; offset += IO_CONCURRENCY) {
    const batch = statementShards.slice(offset, offset + IO_CONCURRENCY);
    const loadedBatch = await Promise.all(batch.map(async (/** @type {ShardRef} */ shard) => {
      const payload = await readJson(siteUrlToPath(shard.url));
      /** @type {StatementJson[]} */
      const shardItems = requireArray(payload.items, shard.url);
      if (shard.count !== undefined && shard.count !== shardItems.length) {
        throw new Error(`${shard.url} manifest count ${shard.count} does not match ${shardItems.length}`);
      }
      return shardItems;
    }));
    for (const shardItems of loadedBatch) {
      statementCount += shardItems.length;
      for (const statement of shardItems) {
        if (!statement.id) errors.push(`Statement is missing id: ${JSON.stringify(statement).slice(0, 240)}`);
        if (statementIds.has(statement.id)) errors.push(`Duplicate statement id: ${statement.id}`);
        statementIds.add(statement.id);
        if (!entityIds.has(statement.subjectId)) errors.push(`Statement ${statement.id} has missing subject ${statement.subjectId}`);
        if (!propertyIds.has(statement.propertyId)) errors.push(`Statement ${statement.id} has unknown property ${statement.propertyId}`);
        statementPropertyCounts.set(statement.propertyId, (statementPropertyCounts.get(statement.propertyId) || 0) + 1);
        validateValue(statement, statement.value, entityIds, propertyIds, errors, 'value');
        for (const qualifier of normalizeArray(statement.qualifiers)) {
          if (!propertyIds.has(qualifier.propertyId)) errors.push(`Statement ${statement.id} has unknown qualifier property ${qualifier.propertyId}`);
          validateValue(statement, qualifier.value, entityIds, propertyIds, errors, 'qualifier');
        }
        const refs = normalizeArray(statement.references);
        for (const reference of refs) {
          statementReferenceCount += 1;
          if (reference.sourceId && !entityIds.has(reference.sourceId)) errors.push(`Statement ${statement.id} references missing source ${reference.sourceId}`);
        }
        const subject = entityById.get(statement.subjectId);
        const valueEntity = statement.value?.type === 'entity' ? entityById.get(statement.value.id) : null;
        const isRegisterStatement = (
          subject?.typeIds?.includes('cg:entity-type:register-record') ||
          subject?.typeIds?.includes('cg:entity-type:register-interest') ||
          valueEntity?.typeIds?.includes('cg:entity-type:register-record') ||
          valueEntity?.typeIds?.includes('cg:entity-type:register-interest')
        );
        if (statement.propertyId === 'cg:property:declared-interest') {
          declaredInterestCount += 1;
          declaredInterestReferenceCount += refs.length;
        }
        if (isRegisterStatement && REGISTER_REFERENCE_PROPERTIES.has(statement.propertyId) && !refs.length) {
          registerStatementReferenceFailures += 1;
          if (registerStatementReferenceFailures <= 20) errors.push(`Register statement ${statement.id} has no source references`);
        }
      }
    }
  }
  statementIds.clear();

  if (!registerRecordCount) errors.push('No register record entities were generated.');
  if (!declaredInterestCount) errors.push('No declared-interest statements were generated.');

  const mappingPayload = await readJson(siteUrlToPath(manifest.indexes?.browseRecordToEntity));
  // Written one file per Browse type (byType); older builds wrote one file (items).
  const mappingItems = { ...(mappingPayload.items || {}) };
  const byTypeUrls = Object.values(mappingPayload.byType || {});
  if (byTypeUrls.length) {
    const parts = await mapLimit(byTypeUrls, IO_CONCURRENCY, (url) => readJson(siteUrlToPath(url)));
    for (const part of parts) Object.assign(mappingItems, part.items || {});
  }
  if (mappingPayload.byType && Object.keys(mappingItems).length !== mappingPayload.total) {
    errors.push(`Browse mapping parts hold ${Object.keys(mappingItems).length} keys; the index says ${mappingPayload.total}.`);
  }
  const [mapsItems, personsItems, partiesItems, electionsItems, sourcesItems] = await Promise.all([
    loadBrowseItems('maps.json'),
    loadBrowseItems('persons.json'),
    loadBrowseItems('parties.json'),
    loadBrowseItems('elections.json'),
    loadBrowseItems('sources.json')
  ]);
  validateBrowseMappingsLoaded(mappingItems, {
    maps: mapsItems,
    persons: personsItems,
    parties: partiesItems,
    elections: electionsItems,
    sources: sourcesItems
  }, errors);
  const subjectMapPayload = await validateLookupIndex(manifest, mappingItems, errors);
  const registerIndexItems = await loadRegisterInterestIndexItems();
  const missingRegisterMappings = [];
  for (const item of registerIndexItems) {
    const keys = [
      `register-interests:${item.slug}`,
      `register-interests:${item.id}`,
      `register-interests:${slugify(item.title)}`
    ].filter(Boolean);
    if (!keys.some((key) => mappingItems[key])) missingRegisterMappings.push(item.slug || item.id || item.title);
  }
  if (missingRegisterMappings.length) {
    errors.push(`Missing graph mapping for ${missingRegisterMappings.length} register-interest Browse records. First missing: ${missingRegisterMappings.slice(0, 5).join(', ')}`);
  }

  const registerDetailCoverage = await loadRegisterInterestDetailCoverage(registerIndexItems);
  if (registerRecordCount !== registerIndexItems.length) {
    errors.push(`Register record entity count ${registerRecordCount} does not match Browse register index count ${registerIndexItems.length}`);
  }
  if (declaredInterestCount !== registerDetailCoverage.interestCount) {
    errors.push(`Declared-interest statement count ${declaredInterestCount} does not match grouped detail interest count ${registerDetailCoverage.interestCount}`);
  }
  if (declaredInterestReferenceCount !== registerDetailCoverage.interestSourceRefCount) {
    errors.push(`Declared-interest reference count ${declaredInterestReferenceCount} does not match grouped detail source reference count ${registerDetailCoverage.interestSourceRefCount}`);
  }

  const personElectionAppearanceCount = countPersonElectionAppearances(personsItems);
  const candidatureCount = entityTypeCounts.get('cg:entity-type:candidature') || 0;
  const hasCandidatureCount = statementPropertyCounts.get('cg:property:has-candidature') || 0;
  const contestCount = entityTypeCounts.get('cg:entity-type:contest') || 0;
  if (candidatureCount < Math.floor(personElectionAppearanceCount.uniqueAppearances * 0.98)) {
    errors.push(`Candidature entity count ${candidatureCount} is too low for ${personElectionAppearanceCount.uniqueAppearances} unique person-election appearances`);
  }
  if (hasCandidatureCount < Math.floor(personElectionAppearanceCount.uniqueAppearances * 0.98)) {
    errors.push(`has-candidature statement count ${hasCandidatureCount} is too low for ${personElectionAppearanceCount.uniqueAppearances} unique person-election appearances`);
  }
  if (!contestCount) errors.push('No election contest entities were generated.');
  if (!(statementPropertyCounts.get('cg:property:appeared-in-election') || 0)) errors.push('No party appeared-in-election statements were generated.');
  await validateMapAndSourceFileCoverage(entityTypeCounts, entityById, statementPropertyCounts, mappingItems, errors, mapsItems, sourcesItems);
  await validateGraphExports(manifest, {
    entityCount,
    statementCount,
    referenceCount: statementReferenceCount
  }, errors);

  // The id as the JSON has it: an entity without one was reported above, and finds no statements.
  const carlaStatements = carla ? await loadStatementsForSubject(manifest, /** @type {string} */ (carla.id), subjectMapPayload) : [];
  if (carla && !carlaStatements.some((statement) => statement.propertyId === 'cg:property:register-record')) {
    errors.push('Carla Lockhart entity exists but has no graph-backed register-record statement.');
  }

  const oversizedFiles = await findOversizedGraphFiles(GRAPH_DIR);
  for (const file of oversizedFiles) {
    errors.push(`Graph file exceeds ${MAX_GRAPH_FILE_BYTES} bytes: ${path.relative(ROOT_DIR, file.path)} (${file.bytes} bytes)`);
  }

  if (!errors.length && runDeterminism) {
    const determinismError = await validateDeterministicBuild();
    if (determinismError) errors.push(determinismError);
  }

  finishValidation(errors, { entityCount, statementCount, registerRecordCount, declaredInterestCount, runDeterminism });
}

/**
 * @param {string[]} errors
 * @param {{ entityCount: number, statementCount: number, registerRecordCount: number, declaredInterestCount: number, runDeterminism: boolean }} stats
 */
function finishValidation(errors, { entityCount, statementCount, registerRecordCount, declaredInterestCount, runDeterminism }) {
  if (errors.length) {
    console.error('Civgraph semantic graph validation failed:');
    for (const error of errors.slice(0, 120)) console.error(`- ${error}`);
    if (errors.length > 120) console.error(`- ...and ${errors.length - 120} more errors.`);
    // Say what to run. Nearly every failure here is simply a stale graph: data/graph is
    // derived from data/browse and data/database, and `npm run build` does NOT rebuild
    // it. Without this line the reader gets a list of missing mappings and no hint that
    // one command fixes all of them -- which is exactly how it played out on 2026-08-04,
    // when a renamed constituency failed the gate and the builder had to be hunted for.
    console.error('');
    console.error('If the inputs changed (data/browse, data/database, elections, maps), the graph is');
    console.error('simply stale -- it is not rebuilt by `npm run build`. Rebuild it with:');
    console.error('');
    console.error('    npm run build:graph');
    console.error('');
    process.exitCode = 1;
    return;
  }

  console.log(`Civgraph semantic graph validation passed: ${entityCount.toLocaleString('en-GB')} entities, ${statementCount.toLocaleString('en-GB')} statements, ${registerRecordCount.toLocaleString('en-GB')} register records, ${declaredInterestCount.toLocaleString('en-GB')} declared-interest statements${runDeterminism ? ', deterministic rebuild verified' : ''}.`);
}

/**
 * @param {StatementJson} statement
 * @param {GraphValueJson | undefined} value
 * @param {Set<unknown>} entityIds
 * @param {Set<unknown>} _propertyIds
 * @param {string[]} errors
 * @param {string} label
 */
function validateValue(statement, value, entityIds, _propertyIds, errors, label) {
  if (!value?.type) {
    errors.push(`Statement ${statement.id} has missing ${label} type`);
    return;
  }
  if (value.type === 'entity' && !entityIds.has(value.id)) errors.push(`Statement ${statement.id} has missing entity ${label} ${value.id}`);
  if (value.type !== 'entity' && (value.value === undefined || value.value === null)) errors.push(`Statement ${statement.id} has empty ${label}`);
}

/**
 * @param {ShardRef[] | undefined} shards
 * @param {string} label
 */
async function loadShardedItems(shards, label) {
  /** @type {ShardRef[]} */
  const list = requireArray(shards, `${label} shards`);
  const chunks = await mapLimit(list, IO_CONCURRENCY, async (/** @type {ShardRef} */ shard) => {
    const payload = await readJson(siteUrlToPath(shard.url));
    const shardItems = requireArray(payload.items, shard.url);
    if (shard.count !== undefined && shard.count !== shardItems.length) {
      throw new Error(`${shard.url} manifest count ${shard.count} does not match ${shardItems.length}`);
    }
    return shardItems;
  });
  const items = [];
  for (const chunk of chunks) {
    for (const item of chunk) items.push(item);
  }
  return items;
}

async function loadRegisterInterestIndexItems() {
  const index = await readJson(path.join(BROWSE_DIR, 'register-interests.json'));
  if (index.indexLayout !== 'sharded') return requireArray(index.items || [], 'register interest index items');
  return loadShardedItems(index.shards, 'register interest index');
}

/**
 * The hashed lookup files (build-semantic-graph.mjs writeLookupIndex) are what a Browse record
 * page reads, so they must say exactly what the whole maps say: every Browse key to the same
 * entity, and every subject's statements in the shard its entity entry names. A bucket count or
 * hash that drifted between the build and browse.js would show here as keys not found.
 * @param {GraphManifest} manifest
 * @param {Record<string, unknown>} mappingItems  Browse key -> entity id
 * @param {string[]} errors
 */
async function validateLookupIndex(manifest, mappingItems, errors) {
  if (!manifest.indexes?.lookup) {
    errors.push('Graph manifest has no indexes.lookup; Browse record pages would fall back to the whole maps (about 56 MB).');
    return null;
  }
  const head = await readJson(siteUrlToPath(manifest.indexes.lookup));
  /** @param {string} key @param {number} count */
  const bucketOf = (key, count) => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < key.length; i += 1) {
      hash ^= key.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0) % count;
  };
  const bucketPad = head.bucketPad || 4;
  /** @param {'browse' | 'entity'} kind @param {number} b */
  const bucketUrl = (kind, b) => head.urls[kind].replace('{bucket}', String(b).padStart(bucketPad, '0'));

  const browseEntries = Object.entries(mappingItems);
  /** @type {Set<number>} */
  const neededBrowseBuckets = new Set();
  for (const [key] of browseEntries) neededBrowseBuckets.add(bucketOf(key, head.buckets.browse));
  /** @type {Map<number, Record<string, unknown>>} */
  const browseBuckets = new Map();
  await mapLimit([...neededBrowseBuckets], IO_CONCURRENCY, async (b) => {
    browseBuckets.set(b, (await readJson(siteUrlToPath(bucketUrl('browse', b)))).items || {});
  });

  let missing = 0;
  for (const [key, entityId] of browseEntries) {
    const items = browseBuckets.get(bucketOf(key, head.buckets.browse));
    if (items?.[key] !== entityId) {
      missing += 1;
      if (missing <= 5) errors.push(`Lookup: Browse key ${key} does not resolve to ${entityId}`);
    }
  }
  if (missing > 5) errors.push(`Lookup: ${missing} Browse keys in all do not resolve.`);
  browseBuckets.clear();

  const subjectMap = await readJson(siteUrlToPath(manifest.indexes.statementsBySubjectMap));
  const subjectEntries = Object.entries(subjectMap.items || {});
  /** @type {Set<number>} */
  const neededEntityBuckets = new Set();
  for (const [subjectId] of subjectEntries) neededEntityBuckets.add(bucketOf(subjectId, head.buckets.entity));
  /** @type {Map<number, Record<string, { st?: unknown }>>} */
  const entityBuckets = new Map();
  await mapLimit([...neededEntityBuckets], IO_CONCURRENCY, async (b) => {
    entityBuckets.set(b, (await readJson(siteUrlToPath(bucketUrl('entity', b)))).items || {});
  });

  const statementPattern = head.shards?.statements;
  let wrongShard = 0;
  for (const [subjectId, shardUrl] of subjectEntries) {
    const entry = entityBuckets.get(bucketOf(subjectId, head.buckets.entity))?.[subjectId];
    const expected = entry && statementPattern
      ? statementPattern.url.replace('{n}', String(entry.st).padStart(statementPattern.pad || 3, '0'))
      : null;
    if (expected !== shardUrl) {
      wrongShard += 1;
      if (wrongShard <= 5) errors.push(`Lookup: entity ${subjectId} points to ${expected}, the subject map to ${shardUrl}`);
    }
  }
  if (wrongShard > 5) errors.push(`Lookup: ${wrongShard} subjects in all point at the wrong statement shard.`);
  return subjectMap;
}

/**
 * @param {Record<string, unknown>} mappingItems  Browse key -> entity id
 * @param {{ maps: BrowseKeys[], persons: BrowseKeys[], parties: BrowseKeys[], elections: BrowseKeys[], sources: BrowseKeys[] }} loaded
 * @param {string[]} errors
 */
function validateBrowseMappingsLoaded(mappingItems, loaded, errors) {
  /** @type {[string, BrowseKeys[]][]} */
  const checks = [
    ['maps', loaded.maps],
    ['persons', loaded.persons],
    ['parties', loaded.parties],
    ['elections', loaded.elections],
    ['sources', loaded.sources]
  ];
  for (const [type, items] of checks) {
    const missing = [];
    for (const item of items) {
      // Bulk catalogue-link source tranches (e.g. the CSO PxStat backfill) are
      // published to Browse/Sources but intentionally not promoted to
      // semantic-graph entities (see GRAPH_EXCLUDED_SOURCE_ID_PREFIXES in
      // build-semantic-graph.mjs), so they are exempt from the graph-mapping
      // requirement. They remain fully searchable via the Browse sources index.
      if (type === 'sources' && GRAPH_EXCLUDED_SOURCE_ID_PREFIXES.some((p) => String(item.id || '').startsWith(p))) continue;
      const keys = browseMappingKeys(type, item);
      if (!keys.some((key) => mappingItems[key])) missing.push(item.slug || item.id || item.key || item.title || item.name);
    }
    if (missing.length) errors.push(`Missing graph mapping for ${missing.length} ${type} Browse records. First missing: ${missing.slice(0, 5).join(', ')}`);
  }
}

/** @param {string} fileName */
async function loadBrowseItems(fileName) {
  const payload = await readJson(path.join(BROWSE_DIR, fileName));
  if (payload.indexLayout === 'sharded' && Array.isArray(payload.shards)) {
    return loadShardedItems(payload.shards, fileName);
  }
  return requireArray(payload.items || [], fileName);
}

/**
 * @param {string} type
 * @param {BrowseKeys} item
 */
function browseMappingKeys(type, item) {
  const values = [item.slug, item.id, item.key, item.title, item.name].filter(Boolean);
  return [...new Set(values.flatMap((value) => [`${type}:${value}`, `${type}:${slugify(value)}`]))];
}

/**
 * Index detail rows by normalised slug and id, keeping earliest index to preserve Array.prototype.find semantics.
 * @param {DetailRow[]} rows
 */
function indexDetailRows(rows) {
  /** @type {Map<string, number>} */
  const bySlug = new Map();
  /** @type {Map<string, number>} */
  const byId = new Map();
  for (let i = 0; i < rows.length; i += 1) {
    const row = /** @type {DetailRow} */ (rows[i]);
    const sk = normalizeKey(row.slug);
    if (!bySlug.has(sk)) bySlug.set(sk, i);
    const ik = normalizeKey(row.id);
    if (!byId.has(ik)) byId.set(ik, i);
  }
  return { rows, bySlug, byId };
}

/**
 * @param {{ rows: DetailRow[], bySlug: Map<string, number>, byId: Map<string, number> }} indexed
 * @param {{ slug?: unknown, id?: unknown }} item
 */
function findIndexedDetailRow(indexed, item) {
  const si = indexed.bySlug.get(normalizeKey(item.slug));
  const ii = indexed.byId.get(normalizeKey(item.id));
  if (si === undefined && ii === undefined) return undefined;
  const idx = si === undefined ? /** @type {number} */ (ii) : ii === undefined ? si : Math.min(si, ii);
  return indexed.rows[idx];
}

/** @param {Array<{ slug?: string, id?: string, detailUrl?: string }>} indexItems */
async function loadRegisterInterestDetailCoverage(indexItems) {
  const uniqueUrls = [...new Set(indexItems.map((item) => item.detailUrl).filter(Boolean))];
  /** @type {Map<string, ReturnType<typeof indexDetailRows>>} */
  const detailCache = new Map();
  await mapLimit(/** @type {string[]} */ (uniqueUrls), IO_CONCURRENCY, async (detailUrl) => {
    const shard = await readJson(siteUrlToPath(detailUrl));
    /** @type {DetailRow[]} */
    const detailItems = Array.isArray(shard.items)
      ? shard.items
      : Array.isArray(shard.interests)
        ? shard.interests
        : [];
    detailCache.set(detailUrl, indexDetailRows(detailItems));
  });
  let recordCount = 0;
  let interestCount = 0;
  let interestSourceRefCount = 0;
  for (const item of indexItems) {
    if (!item.detailUrl) continue;
    const indexed = detailCache.get(item.detailUrl);
    const match = indexed ? findIndexedDetailRow(indexed, item) : undefined;
    if (!match) throw new Error(`Register detail row missing for ${item.slug || item.id} in ${item.detailUrl}`);
    recordCount += 1;
    for (const interest of normalizeArray(match.interests)) {
      interestCount += 1;
      interestSourceRefCount += normalizeArray(interest.sourceRefs).length;
    }
  }
  return { recordCount, interestCount, interestSourceRefCount };
}

/** @param {Array<BrowseKeys & { elections?: Array<{ key?: unknown, title?: unknown, constituency?: unknown, party?: unknown, status?: unknown }> }>} people */
function countPersonElectionAppearances(people) {
  const unique = new Set();
  let total = 0;
  for (const person of people) {
    for (const election of normalizeArray(person.elections)) {
      total += 1;
      unique.add([
        person.slug || person.id || person.name || person.title,
        election.key || election.title,
        election.constituency,
        election.party,
        election.status
      ].map((value) => normalizeKey(value)).join('|'));
    }
  }
  return { total, uniqueAppearances: unique.size };
}

/**
 * @param {Map<string, number>} entityTypeCounts
 * @param {Map<string, EntityJson>} entityById
 * @param {Map<string, number>} statementPropertyCounts
 * @param {Record<string, unknown>} _mappingItems
 * @param {string[]} errors
 * @param {Array<BrowseKeys & { sourceFiles?: Array<{ url?: unknown }>, downloads?: DownloadRow | DownloadRow[] }>} maps
 * @param {Array<BrowseKeys & { detailUrl?: string, downloads?: DownloadRow | DownloadRow[] }>} sourceIndexItems
 */
async function validateMapAndSourceFileCoverage(entityTypeCounts, entityById, statementPropertyCounts, _mappingItems, errors, maps, sourceIndexItems) {
  const sources = await loadSourceRecordsWithDetails(sourceIndexItems);
  const mapLayerCount = entityTypeCounts.get('cg:entity-type:map-layer') || 0;
  if (mapLayerCount < maps.length) {
    errors.push(`Map-layer entity count ${mapLayerCount} is lower than Browse map count ${maps.length}`);
  }
  const fileUrls = new Set();
  for (const entity of entityById.values()) {
    if (normalizeArray(entity.typeIds).includes('cg:entity-type:source-file')) {
      const url = normalizeUrl(entity.attributes?.url || entity.sourceUrl);
      if (url) fileUrls.add(url);
    }
  }
  const expectedFileUrls = new Set();
  const expectedMapSourceFileLinks = new Set();
  const expectedDownloadLinks = new Set();
  for (const map of maps) {
    const mapKey = map.slug || map.id || map.title;
    for (const file of normalizeArray(map.sourceFiles)) {
      if (file?.url) {
        expectedFileUrls.add(normalizeUrl(file.url));
        expectedMapSourceFileLinks.add(`${mapKey}|${normalizeUrl(file.url)}`);
      }
    }
    for (const download of normalizeDownloadLinks(map.downloads)) {
      expectedFileUrls.add(normalizeUrl(download.url));
      expectedDownloadLinks.add(`${mapKey}|${normalizeUrl(download.url)}`);
    }
  }
  for (const source of sources) {
    // The builder deliberately keeps bulk catalogue-link tranches out of the graph, so
    // requiring entities for their downloads asks for something that is not supposed to
    // exist. That mismatch is what produced '17,820 missing source-file entities' on every
    // run: both sides were arithmetically right about a rule only the builder knew.
    if (isGraphExcludedSource(source)) continue;
    const sourceKey = source.slug || source.id || source.title;
    for (const download of normalizeDownloadLinks(source.downloads)) {
      expectedFileUrls.add(normalizeUrl(download.url));
      expectedDownloadLinks.add(`${sourceKey}|${normalizeUrl(download.url)}`);
    }
  }
  const missingUrls = [...expectedFileUrls].filter((url) => url && !fileUrls.has(url));
  if (missingUrls.length) {
    errors.push(`Missing source-file entities for ${missingUrls.length} map/source file URLs. First missing: ${missingUrls.slice(0, 5).join(', ')}`);
  }
  const sourceFileStatementCount = statementPropertyCounts.get('cg:property:source-file') || 0;
  const downloadStatementCount = statementPropertyCounts.get('cg:property:download') || 0;
  if (sourceFileStatementCount < expectedMapSourceFileLinks.size) {
    errors.push(`source-file statement count ${sourceFileStatementCount} is lower than expected map source file links ${expectedMapSourceFileLinks.size}`);
  }
  if (downloadStatementCount < expectedDownloadLinks.size) {
    errors.push(`download statement count ${downloadStatementCount} is lower than expected map/source download links ${expectedDownloadLinks.size}`);
  }
  if (!(statementPropertyCounts.get('cg:property:provider') || 0)) errors.push('No provider statements were generated.');
  await validateFeatureCoverage(entityTypeCounts, statementPropertyCounts, errors);
}

/**
 * @param {Map<string, number>} entityTypeCounts
 * @param {Map<string, number>} statementPropertyCounts
 * @param {string[]} errors
 */
async function validateFeatureCoverage(entityTypeCounts, statementPropertyCounts, errors) {
  /** @type {{ sampleFeatures?: unknown }[]} */
  const features = await loadBrowseItems('features.json');
  const featureGroupCount = entityTypeCounts.get('cg:entity-type:feature-group') || 0;
  const geographicFeatureCount = entityTypeCounts.get('cg:entity-type:geographic-feature') || 0;
  const sampleFeatureCount = features.reduce((sum, item) => sum + normalizeArray(item.sampleFeatures).length, 0);
  if (featureGroupCount !== features.length) {
    errors.push(`Feature-group entity count ${featureGroupCount} does not match Browse feature group count ${features.length}`);
  }
  if (geographicFeatureCount !== sampleFeatureCount) {
    errors.push(`Geographic feature entity count ${geographicFeatureCount} does not match bounded sample feature count ${sampleFeatureCount}`);
  }
  const featureInLayerCount = statementPropertyCounts.get('cg:property:feature-in-layer') || 0;
  const hasFeatureCount = statementPropertyCounts.get('cg:property:has-feature') || 0;
  if (featureInLayerCount < featureGroupCount) errors.push(`feature-in-layer statement count ${featureInLayerCount} is lower than feature group count ${featureGroupCount}`);
  if (hasFeatureCount !== sampleFeatureCount) errors.push(`has-feature statement count ${hasFeatureCount} does not match bounded sample feature count ${sampleFeatureCount}`);
}

/** @param {Array<BrowseKeys & { detailUrl?: string, downloads?: DownloadRow | DownloadRow[] }>} items */
async function loadSourceRecordsWithDetails(items) {
  const uniqueUrls = [...new Set(items.map((item) => item.detailUrl).filter(Boolean))];
  /** @type {Map<string, ReturnType<typeof indexDetailRows>>} */
  const detailCache = new Map();
  await mapLimit(/** @type {string[]} */ (uniqueUrls), IO_CONCURRENCY, async (detailUrl) => {
    const shard = await readJson(siteUrlToPath(detailUrl));
    /** @type {DetailRow[]} */
    const detailItems = Array.isArray(shard.items) ? shard.items : [];
    detailCache.set(detailUrl, indexDetailRows(detailItems));
  });
  const enriched = [];
  for (const item of items) {
    if (!item.detailUrl) {
      enriched.push(item);
      continue;
    }
    const indexed = detailCache.get(item.detailUrl);
    const match = indexed ? findIndexedDetailRow(indexed, item) : undefined;
    enriched.push(match ? { ...item, ...match } : item);
  }
  return enriched;
}

/** @param {DownloadRow | DownloadRow[] | null | undefined} downloads */
function normalizeDownloadLinks(downloads) {
  const rows = normalizeArray(downloads);
  const links = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] || {};
    const next = rows[index + 1] || {};
    if (String(row.label || '').toLowerCase() === 'label' && String(next.label || '').toLowerCase() === 'file' && isLikelyUrl(next.url)) {
      links.push({ label: row.url || next.label || next.url, url: next.url, type: row.url || '' });
      index += 1;
      continue;
    }
    if (isLikelyUrl(row.url)) links.push({ label: row.label || row.url, url: row.url, type: row.type || row.format || '' });
  }
  const byUrl = new Map();
  for (const link of links) {
    const key = normalizeUrl(link.url);
    if (key && !byUrl.has(key)) byUrl.set(key, link);
  }
  return [...byUrl.values()];
}

/** @param {unknown} value */
function isLikelyUrl(value) {
  return /^https?:\/\//i.test(String(value || '').trim()) || /^\//.test(String(value || '').trim());
}

/** @param {unknown} value */
function normalizeUrl(value) {
  return String(value || '').trim();
}

async function validateDeterministicBuild() {
  const first = await normalizedGraphDigest();
  execFileSync(process.execPath, [path.join(ROOT_DIR, 'scripts', 'build', 'graph', 'build-semantic-graph.mjs')], {
    cwd: ROOT_DIR,
    stdio: 'pipe'
  });
  const second = await normalizedGraphDigest();
  execFileSync(process.execPath, [path.join(ROOT_DIR, 'scripts', 'build', 'graph', 'build-semantic-graph.mjs')], {
    cwd: ROOT_DIR,
    stdio: 'pipe'
  });
  const third = await normalizedGraphDigest();
  if (second !== third) return `Graph build is not deterministic: ${second} != ${third}`;
  if (first !== second) {
    // Existing generatedAt values or stale output can make the first digest differ. Two fresh builds must match.
    return '';
  }
  return '';
}

async function normalizedGraphDigest() {
  /** @type {DigestEntry[]} */
  const entries = [];
  await collectNormalizedJsonEntries(GRAPH_DIR, GRAPH_DIR, entries);
  entries.sort((a, b) => a.path.localeCompare(b.path));
  const hash = crypto.createHash('sha256');
  for (const entry of entries) {
    hash.update(entry.path);
    hash.update('\n');
    hash.update(JSON.stringify(entry.data));
    hash.update('\n');
  }
  return hash.digest('hex');
}

/**
 * @param {string} rootDir
 * @param {string} currentDir
 * @param {DigestEntry[]} entries
 */
async function collectNormalizedJsonEntries(rootDir, currentDir, entries) {
  const dirEntries = await fs.readdir(currentDir, { withFileTypes: true });
  dirEntries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of dirEntries) {
    const filePath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await collectNormalizedJsonEntries(rootDir, filePath, entries);
      continue;
    }
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const data = stripVolatileFields(await readJson(filePath));
    entries.push({
      path: path.relative(rootDir, filePath).replace(/\\/g, '/'),
      data
    });
  }
}

/**
 * @param {unknown} value
 * @returns {unknown} the value without its generatedAt fields, at any depth
 */
function stripVolatileFields(value) {
  if (Array.isArray(value)) return value.map(stripVolatileFields);
  if (value && typeof value === 'object') {
    /** @type {Record<string, unknown>} */
    const output = {};
    for (const [key, child] of Object.entries(value)) {
      if (key === 'generatedAt') continue;
      output[key] = stripVolatileFields(child);
    }
    return output;
  }
  return value;
}

/**
 * @param {GraphManifest} manifest
 * @param {string} subjectId
 * @param {{ items?: Record<string, string> } | null} [cachedSubjectMap]
 */
async function loadStatementsForSubject(manifest, subjectId, cachedSubjectMap = null) {
  const subjectMapPayload = cachedSubjectMap || await readJson(siteUrlToPath(manifest.indexes?.statementsBySubjectMap));
  const shardUrl = subjectMapPayload.items?.[subjectId];
  if (!shardUrl) return [];
  const shard = await readJson(siteUrlToPath(shardUrl));
  return normalizeArray(shard.items?.[subjectId]);
}

/**
 * @param {GraphManifest} manifest
 * @param {GraphCounts} counts
 * @param {string[]} errors
 */
async function validateGraphExports(manifest, counts, errors) {
  if (!manifest.exports?.manifest || !manifest.exports?.jsonld || !manifest.exports?.rdfNdjson || !manifest.exports?.provenance) {
    errors.push('Graph manifest is missing JSON-LD, RDF NDJSON, or provenance export links.');
    return;
  }

  const exportManifest = await readJson(siteUrlToPath(manifest.exports.manifest));
  if (exportManifest.counts?.entities !== counts.entityCount) {
    errors.push(`Export manifest entity count ${exportManifest.counts?.entities} does not match graph entity count ${counts.entityCount}`);
  }
  if (exportManifest.counts?.statements !== counts.statementCount) {
    errors.push(`Export manifest statement count ${exportManifest.counts?.statements} does not match graph statement count ${counts.statementCount}`);
  }
  if (exportManifest.counts?.provenanceReferences !== counts.referenceCount) {
    errors.push(`Export manifest provenance reference count ${exportManifest.counts?.provenanceReferences} does not match graph reference count ${counts.referenceCount}`);
  }

  const jsonld = await readJson(siteUrlToPath(manifest.exports.jsonld));
  if (!jsonld['@context'] || !jsonld.entityShards || !jsonld.statementShards) {
    errors.push('JSON-LD export manifest is missing @context or shard lists.');
  }
  if (jsonld.entityCount !== counts.entityCount) {
    errors.push(`JSON-LD entity count ${jsonld.entityCount} does not match graph entity count ${counts.entityCount}`);
  }
  if (jsonld.statementCount !== counts.statementCount) {
    errors.push(`JSON-LD statement count ${jsonld.statementCount} does not match graph statement count ${counts.statementCount}`);
  }
  if (sumShardCounts(jsonld.entityShards) !== counts.entityCount) {
    errors.push(`JSON-LD entity shard counts do not sum to ${counts.entityCount}`);
  }
  if (sumShardCounts(jsonld.statementShards) !== counts.statementCount) {
    errors.push(`JSON-LD statement shard counts do not sum to ${counts.statementCount}`);
  }
  await validateCompressedJsonSample(jsonld.entityShards, '@graph', errors, 'JSON-LD entity export');
  await validateCompressedJsonSample(jsonld.statementShards, '@graph', errors, 'JSON-LD statement export');

  const rdfRows = await readNdjson(siteUrlToPath(manifest.exports.rdfNdjson));
  const rdfManifest = rdfRows.find((row) => row.recordType === 'manifest');
  const rdfShards = rdfRows.filter((row) => row.recordType === 'shard');
  if (!rdfManifest || rdfManifest.statementCount !== counts.statementCount) {
    errors.push(`RDF NDJSON manifest statement count ${rdfManifest?.statementCount} does not match graph statement count ${counts.statementCount}`);
  }
  if (sumShardCounts(rdfShards) !== counts.statementCount) {
    errors.push(`RDF NDJSON shard counts do not sum to ${counts.statementCount}`);
  }
  await validateCompressedNdjsonSample(rdfShards, errors, 'RDF NDJSON export');

  const provenance = await readJson(siteUrlToPath(manifest.exports.provenance));
  if (provenance.referenceCount !== counts.referenceCount) {
    errors.push(`Provenance export reference count ${provenance.referenceCount} does not match graph reference count ${counts.referenceCount}`);
  }
  if (sumShardCounts(provenance.shards) !== counts.referenceCount) {
    errors.push(`Provenance shard counts do not sum to ${counts.referenceCount}`);
  }
  await validateCompressedJsonSample(provenance.shards, 'items', errors, 'provenance export');
}

/**
 * @param {ShardRef[] | undefined} shards
 * @param {string} arrayKey
 * @param {string[]} errors
 * @param {string} label
 */
async function validateCompressedJsonSample(shards, arrayKey, errors, label) {
  const samples = sampleShards(shards);
  for (const shard of samples) {
    const payload = await readGzipJson(siteUrlToPath(shard.url));
    const items = payload[arrayKey];
    if (!Array.isArray(items)) {
      errors.push(`${label} shard ${shard.url} is missing ${arrayKey} array.`);
      continue;
    }
    if (items.length !== shard.count) {
      errors.push(`${label} shard ${shard.url} manifest count ${shard.count} does not match ${items.length}`);
    }
  }
}

/**
 * @param {ShardRef[] | undefined} shards
 * @param {string[]} errors
 * @param {string} label
 */
async function validateCompressedNdjsonSample(shards, errors, label) {
  const samples = sampleShards(shards);
  for (const shard of samples) {
    const text = await readGzipText(siteUrlToPath(shard.url));
    const lines = text.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length !== shard.count) {
      errors.push(`${label} shard ${shard.url} manifest count ${shard.count} does not match ${lines.length}`);
      continue;
    }
    for (const line of /** @type {string[]} */ ([lines[0], lines[lines.length - 1]].filter(Boolean))) {
      JSON.parse(line);
    }
  }
}

/** @param {ShardRef[] | undefined} shards */
function sampleShards(shards) {
  const items = requireArray(shards || [], 'export shards');
  if (items.length <= 2) return items;
  return [/** @type {ShardRef} */ (items[0]), /** @type {ShardRef} */ (items[items.length - 1])];
}

/** @param {ShardRef[] | undefined} shards */
function sumShardCounts(shards) {
  return normalizeArray(shards).reduce((total, shard) => total + Number(shard.count || 0), 0);
}

/** @param {string} filePath */
async function readGzipJson(filePath) {
  return JSON.parse(await readGzipText(filePath));
}

/** @param {string} filePath */
async function readGzipText(filePath) {
  return String(await gunzipAsync(await fs.readFile(filePath)));
}

/** @param {string} filePath */
async function readNdjson(filePath) {
  const text = await fs.readFile(filePath, 'utf8');
  return text.trim().split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
}

/**
 * @param {string} dir
 * @returns {Promise<{ path: string, bytes: number }[]>}
 */
async function findOversizedGraphFiles(dir) {
  /** @type {string[]} */
  const files = [];
  /** @param {string} currentDir */
  async function walk(currentDir) {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    /** @type {Promise<void>[]} */
    const subdirs = [];
    for (const entry of entries) {
      const filePath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) subdirs.push(walk(filePath));
      else if (entry.isFile()) files.push(filePath);
    }
    if (subdirs.length) await Promise.all(subdirs);
  }
  await walk(dir);
  /** @type {{ path: string, bytes: number }[]} */
  const oversized = [];
  await mapLimit(files, IO_CONCURRENCY * 2, async (filePath) => {
    const stat = await fs.stat(filePath);
    if (stat.size > MAX_GRAPH_FILE_BYTES) oversized.push({ path: filePath, bytes: stat.size });
  });
  oversized.sort((a, b) => a.path.localeCompare(b.path));
  return oversized;
}

/** @param {string} filePath */
async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

/** @param {string} filePath */
async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/** @param {unknown} url  a site path (/data/graph/..., /data/browse/...) */
function siteUrlToPath(url) {
  if (!url) throw new Error('Missing graph URL in manifest.');
  const clean = decodeURIComponent(/** @type {string} */ (String(url).split('?')[0]).replace(/^\/+/, ''));
  if (clean.startsWith('data/graph/')) return path.join(GRAPH_DIR, ...clean.slice('data/graph/'.length).split('/'));
  if (clean === 'data/graph') return GRAPH_DIR;
  if (clean.startsWith('data/browse/')) return path.join(BROWSE_DIR, ...clean.slice('data/browse/'.length).split('/'));
  if (clean === 'data/browse') return BROWSE_DIR;
  return path.join(ROOT_DIR, ...clean.split('/'));
}

/**
 * @template T
 * @param {T | T[] | null | undefined} value
 * @returns {T[]}
 */
function normalizeArray(value) {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * @template T
 * @param {T} value
 * @param {string} label
 * @returns {T & unknown[]} the value itself, which is an array (or this throws)
 */
function requireArray(value, label) {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
  return value;
}

/** @param {unknown} value */
function normalizeKey(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** @param {unknown} value */
function slugify(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'entry';
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
