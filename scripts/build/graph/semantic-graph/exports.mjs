// Writing the graph's bulk exports: JSON-LD, N-Triples-style NDJSON and provenance rows, gzipped.
import fs from 'node:fs/promises';
import path from 'node:path';
import { OUTPUT_DIR, GENERATED_AT, JSONLD_CONTEXT } from './context.mjs';
import { compactObject, normalizeArray } from './records.mjs';
import { writeGzipJson, writeGzipText, writeIfChanged, writeJson } from './output.mjs';
import { entities } from './store.mjs';
import { compactReference } from './indexes.mjs';
/** @typedef {import('./types.mjs').GraphValue} GraphValue */
/** @typedef {import('./types.mjs').GraphReference} GraphReference */
/** @typedef {import('./types.mjs').GraphEntity} GraphEntity */
/** @typedef {import('./types.mjs').GraphStatement} GraphStatement */
/** @typedef {import('./types.mjs').ShardRef} ShardRef */

/**
 * @param {GraphEntity[]} sortedEntities
 * @param {GraphStatement[]} sortedStatements
 */
export async function writeGraphExports(sortedEntities, sortedStatements) {
  const jsonLdEntityShards = await writeCompressedJsonLdShards({
    items: sortedEntities,
    dirName: 'jsonld/entity-shards',
    baseName: 'entities-jsonld',
    shardSize: 5000,
    mapItem: jsonLdEntity
  });
  const jsonLdStatementShards = await writeCompressedJsonLdShards({
    items: sortedStatements,
    dirName: 'jsonld/statement-shards',
    baseName: 'statements-jsonld',
    shardSize: 2500,
    mapItem: jsonLdStatement
  });
  const rdfShards = await writeCompressedNdjsonShards({
    items: sortedStatements,
    dirName: 'rdf-ndjson-shards',
    baseName: 'civgraph-rdf',
    shardSize: 10000,
    mapItem: rdfStatement
  });
  const provenanceRows = buildProvenanceRows(sortedStatements);
  const provenanceShards = await writeCompressedJsonShards({
    items: provenanceRows,
    dirName: 'provenance-shards',
    baseName: 'civgraph-provenance',
    shardSize: 10000
  });

  const jsonLdManifest = {
    '@context': JSONLD_CONTEXT,
    '@id': 'https://civgraph.org/exports/civgraph.jsonld',
    '@type': 'civgraph:GraphExport',
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    compression: 'gzip',
    entityCount: sortedEntities.length,
    statementCount: sortedStatements.length,
    entityShards: jsonLdEntityShards,
    statementShards: jsonLdStatementShards
  };
  const jsonLdUrl = '/data/graph/exports/civgraph.jsonld';
  await writeJson(path.join(OUTPUT_DIR, 'exports', 'civgraph.jsonld'), jsonLdManifest);

  const rdfManifest = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    format: 'rdf-style-ndjson',
    compression: 'gzip',
    statementCount: sortedStatements.length,
    shards: rdfShards
  };
  const rdfUrl = '/data/graph/exports/civgraph-rdf.ndjson';
  await writeNdjsonManifest(path.join(OUTPUT_DIR, 'exports', 'civgraph-rdf.ndjson'), rdfManifest, rdfShards);

  const provenanceManifest = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    format: 'civgraph-provenance-json',
    compression: 'gzip',
    referenceCount: provenanceRows.length,
    shards: provenanceShards
  };
  const provenanceUrl = '/data/graph/exports/civgraph-provenance.json';
  await writeJson(path.join(OUTPUT_DIR, 'exports', 'civgraph-provenance.json'), provenanceManifest);

  const manifest = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    exports: {
      jsonld: jsonLdUrl,
      rdfNdjson: rdfUrl,
      provenance: provenanceUrl
    },
    counts: {
      entities: sortedEntities.length,
      statements: sortedStatements.length,
      provenanceReferences: provenanceRows.length
    }
  };
  const manifestUrl = '/data/graph/exports/manifest.json';
  await writeJson(path.join(OUTPUT_DIR, 'exports', 'manifest.json'), manifest);

  return {
    manifest: manifestUrl,
    jsonld: jsonLdUrl,
    rdfNdjson: rdfUrl,
    provenance: provenanceUrl
  };
}

/** @param {GraphEntity} entity */
function jsonLdEntity(entity) {
  return compactObject({
    '@id': entity.id,
    '@type': normalizeArray(entity.typeIds),
    'rdfs:label': entity.label,
    'schema:description': entity.description,
    'civgraph:kind': entity.kind,
    'civgraph:browseType': entity.browseType,
    'civgraph:browseSlug': entity.browseSlug,
    'civgraph:browseUrl': entity.browseUrl,
    'civgraph:sourceUrl': entity.sourceUrl,
    'civgraph:attributes': entity.attributes
  });
}

/** @param {GraphStatement} statement */
function jsonLdStatement(statement) {
  return compactObject({
    '@id': statement.id,
    '@type': 'civgraph:Statement',
    'civgraph:subject': { '@id': statement.subjectId },
    'civgraph:property': { '@id': statement.propertyId },
    'civgraph:value': jsonLdValue(statement.value),
    'civgraph:rank': statement.rank,
    'civgraph:qualifier': normalizeArray(statement.qualifiers).map((qualifierItem) => compactObject({
      'civgraph:property': { '@id': qualifierItem.propertyId },
      'civgraph:value': jsonLdValue(qualifierItem.value)
    })),
    'prov:wasDerivedFrom': normalizeArray(statement.references).map(jsonLdReference)
  });
}

/** @param {GraphValue | undefined} value */
function jsonLdValue(value) {
  if (!value) return null;
  if (value.type === 'entity') {
    const entity = entities.get(value.id);
    return compactObject({
      '@id': value.id,
      'rdfs:label': entity?.label || value.label
    });
  }
  return compactObject({
    '@value': value.value,
    '@type': jsonLdDatatype(value.type)
  });
}

/** @param {string} type */
function jsonLdDatatype(type) {
  if (type === 'date') return 'xsd:date';
  if (type === 'number') return 'xsd:decimal';
  if (type === 'boolean') return 'xsd:boolean';
  if (type === 'url') return 'xsd:anyURI';
  return 'xsd:string';
}

/** @param {GraphReference} reference */
function jsonLdReference(reference) {
  return compactObject({
    '@id': reference.sourceId,
    'rdfs:label': reference.sourceTitle || entities.get(reference.sourceId)?.label,
    'civgraph:sourceKind': reference.sourceKind,
    'civgraph:sourceRecordId': reference.sourceRecordId,
    'civgraph:sourceRowId': reference.sourceRowId,
    'schema:url': reference.sourceUrl,
    'civgraph:sourcePageStart': reference.sourcePageStart,
    'civgraph:sourcePageEnd': reference.sourcePageEnd,
    'civgraph:date': reference.date,
    'civgraph:extractionConfidence': reference.extractionConfidence
  });
}

/** @param {GraphStatement} statement */
function rdfStatement(statement) {
  return compactObject({
    recordType: 'statement',
    statement: statement.id,
    subject: statement.subjectId,
    predicate: statement.propertyId,
    object: rdfValue(statement.value),
    rank: statement.rank,
    qualifiers: normalizeArray(statement.qualifiers).map((qualifierItem) => compactObject({
      predicate: qualifierItem.propertyId,
      object: rdfValue(qualifierItem.value)
    })),
    references: normalizeArray(statement.references).map(compactReference)
  });
}

/** @param {GraphValue | undefined} value */
function rdfValue(value) {
  if (!value) return null;
  if (value.type === 'entity') {
    const entity = entities.get(value.id);
    return compactObject({
      type: 'iri',
      value: value.id,
      label: entity?.label || value.label
    });
  }
  return compactObject({
    type: 'literal',
    datatype: value.type,
    value: value.value
  });
}

/** @param {GraphStatement[]} sortedStatements */
function buildProvenanceRows(sortedStatements) {
  /** @type {Record<string, unknown>[]} */
  const rows = [];
  for (const statement of sortedStatements) {
    normalizeArray(statement.references).forEach((reference, index) => {
      rows.push(compactObject({
        statementId: statement.id,
        referenceIndex: index,
        subjectId: statement.subjectId,
        propertyId: statement.propertyId,
        sourceId: reference.sourceId,
        sourceTitle: reference.sourceTitle || entities.get(reference.sourceId)?.label,
        sourceKind: reference.sourceKind,
        sourceRecordId: reference.sourceRecordId,
        sourceRowId: reference.sourceRowId,
        sourcePageStart: reference.sourcePageStart,
        sourcePageEnd: reference.sourcePageEnd,
        date: reference.date,
        extractionConfidence: reference.extractionConfidence
      }));
    });
  }
  return rows;
}

/**
 * @template T
 * @param {{ items: T[], dirName: string, baseName: string, shardSize: number, mapItem: (item: T) => unknown }} options
 */
async function writeCompressedJsonLdShards({ items, dirName, baseName, shardSize, mapItem }) {
  const dir = path.join(OUTPUT_DIR, 'exports', dirName);
  await fs.mkdir(dir, { recursive: true });
  const shards = [];
  for (let start = 0, shardIndex = 0; start < items.length; start += shardSize, shardIndex += 1) {
    const chunk = items.slice(start, start + shardSize);
    const name = `${baseName}-${String(shardIndex).padStart(3, '0')}.jsonld.gz`;
    const filePath = path.join(dir, name);
    const payload = {
      '@context': JSONLD_CONTEXT,
      schemaVersion: 1,
      shard: shardIndex,
      total: chunk.length,
      '@graph': chunk.map(mapItem)
    };
    const uncompressedBytes = await writeGzipJson(filePath, payload);
    const stat = await fs.stat(filePath);
    shards.push({
      name,
      url: `/data/graph/exports/${dirName}/${name}`,
      count: chunk.length,
      bytes: stat.size,
      uncompressedBytes
    });
  }
  return shards;
}

/** @param {{ items: unknown[], dirName: string, baseName: string, shardSize: number }} options */
async function writeCompressedJsonShards({ items, dirName, baseName, shardSize }) {
  const dir = path.join(OUTPUT_DIR, 'exports', dirName);
  await fs.mkdir(dir, { recursive: true });
  const shards = [];
  for (let start = 0, shardIndex = 0; start < items.length; start += shardSize, shardIndex += 1) {
    const chunk = items.slice(start, start + shardSize);
    const name = `${baseName}-${String(shardIndex).padStart(3, '0')}.json.gz`;
    const filePath = path.join(dir, name);
    const payload = {
      schemaVersion: 1,
      shard: shardIndex,
      total: chunk.length,
      items: chunk
    };
    const uncompressedBytes = await writeGzipJson(filePath, payload);
    const stat = await fs.stat(filePath);
    shards.push({
      name,
      url: `/data/graph/exports/${dirName}/${name}`,
      count: chunk.length,
      bytes: stat.size,
      uncompressedBytes
    });
  }
  return shards;
}

/**
 * @template T
 * @param {{ items: T[], dirName: string, baseName: string, shardSize: number, mapItem: (item: T) => unknown }} options
 */
async function writeCompressedNdjsonShards({ items, dirName, baseName, shardSize, mapItem }) {
  const dir = path.join(OUTPUT_DIR, 'exports', dirName);
  await fs.mkdir(dir, { recursive: true });
  const shards = [];
  for (let start = 0, shardIndex = 0; start < items.length; start += shardSize, shardIndex += 1) {
    const chunk = items.slice(start, start + shardSize);
    const name = `${baseName}-${String(shardIndex).padStart(3, '0')}.ndjson.gz`;
    const filePath = path.join(dir, name);
    const text = `${chunk.map((item) => JSON.stringify(mapItem(item))).join('\n')}\n`;
    await writeGzipText(filePath, text);
    const stat = await fs.stat(filePath);
    shards.push({
      name,
      url: `/data/graph/exports/${dirName}/${name}`,
      count: chunk.length,
      bytes: stat.size,
      uncompressedBytes: Buffer.byteLength(text)
    });
  }
  return shards;
}

/**
 * @param {string} filePath
 * @param {Record<string, unknown>} manifest
 * @param {ShardRef[]} shards
 */
async function writeNdjsonManifest(filePath, manifest, shards) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const rows = [
    compactObject({ recordType: 'manifest', ...manifest }),
    ...shards.map((shard) => compactObject({ recordType: 'shard', ...shard }))
  ];
  await writeIfChanged(filePath, `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`);
}
