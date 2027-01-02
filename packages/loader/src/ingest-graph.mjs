/**
 * The semantic graph as rows (phase 2: stored as built). Replaces ~10,300 files on R2, ~8,300
 * of them hash-bucketed indexes rewritten on nearly every build:
 *   graph_entities           entity-shards records + the lookup entry + the search entry
 *   graph_browse_keys        lookup/browse buckets ("persons:<slug>" -> entity) and the
 *                            lookup/slug buckets ("slug:<slug>" -> entity), and the published
 *                            ids and slugs the graph no longer has (indexes/entity-aliases.json:
 *                            "alias:<old id>" and "slug:<old slug>" -> the entity it became)
 *   graph_statements        statements-by-subject shards, in their order
 *   graph_reverse            reverse-entity-value shards
 *   graph_source_statements  source-statements shards
 * plus the small registries and the index heads as documents. The bulk exports stay files
 * (records:downloads); so do the full statement shards, which no table holds.
 *
 * Supports three inputs with identical row output:
 *   - `ingestGraphData(db, data)`     in-process handoff (zero JSON-shard roundtrip);
 *   - `ingestGraphStream(db, file)`   single-file NDJSON stream from build-semantic-graph.mjs;
 *   - `ingestGraph(db, { graphDir, handoffFile })`  uses `handoffFile` when present, else reads
 *     the sharded JSON directory under `graphDir`.
 */
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import path from 'node:path';
import { TableWriter, readJson, transaction } from './db.mjs';
import { foldSearchText } from '@civgraph/core/format.js';

/** @typedef {import('./db.mjs').DocumentRow} DocumentRow */
/** @typedef {import('@civgraph/storage/node').SqliteHandle} SqliteHandle */
/** An entity-search item: the entity's id and its search fields. @typedef {{ entityId?: string, [key: string]: unknown }} SearchItem */
/**
 * Structured in-memory graph payload for direct zero-shard ingestion.
 * @typedef {object} GraphInMemoryData
 * @property {Iterable<{ shard: number, ord: number, entity: { id: string, label?: string, [key: string]: unknown }, summary?: { slug?: string, label?: string, [key: string]: unknown } | null, search?: SearchItem | null }>} entities
 * @property {Iterable<[string, string]>} browseKeys
 * @property {Iterable<[string, string]>} slugKeys
 * @property {{ ids?: Record<string, string>, slugs?: Record<string, string> } | null} [aliases]
 * @property {Iterable<[string, Array<{ id?: string, propertyId?: string, [key: string]: unknown }>]>} statementsBySubject
 * @property {Iterable<[string, unknown[]]>} reverseByEntity
 * @property {Iterable<[string, unknown[]]>} sourceStatements
 * @property {DocumentRow[]} docs
 */

const fold = (/** @type {unknown} */ value) => foldSearchText(value || '');

/**
 * Each JSON file of `dir`, by name, parsed (the graph build's shards: open JSON).
 * @param {string} dir
 */
function* jsonFiles(dir) {
  if (!existsSync(dir)) return;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    yield [file, JSON.parse(readFileSync(path.join(dir, file), 'utf8'))];
  }
}

const graphRel = (/** @type {unknown} */ url) => String(url).replace(/^\/data\/graph\//, '');

/**
 * The items of a head file's parts, each part also passed to onPart(relativeFile, partDoc).
 * @template [T=unknown]
 * @param {string} headFile
 * @param {string} graphDir
 * @param {(rel: string, doc: { items?: T[], bySlug?: Record<string, unknown> }) => void} [onPart]
 * @returns {T[]}
 */
function readParts(headFile, graphDir, onPart = () => {}) {
  const head = /** @type {{ parts?: unknown, items?: T[] } | null} */ (readJson(headFile, null));
  if (!head) return [];
  const parts = Array.isArray(head.parts) ? head.parts : [];
  if (!parts.length) return head.items || [];
  return parts.flatMap((/** @type {unknown} */ url) => {
    const doc = /** @type {{ items?: T[], bySlug?: Record<string, unknown> }} */ (readJson(path.join(graphDir, ...graphRel(url).split('/')), { items: [] }));
    onPart(graphRel(url), doc);
    return doc.items || [];
  });
}

const withoutGeneratedAt = (/** @type {Record<string, unknown>} */ { generatedAt: _g, ...rest }) => rest;

/**
 * Stream lines synchronously from a UTF-8 NDJSON file in fixed chunks so large handoff streams
 * never allocate the entire file as one string.
 * @param {string} file
 * @returns {Generator<string, void, unknown>}
 */
function* iterLinesSync(file) {
  const fd = openSync(file, 'r');
  const buf = Buffer.allocUnsafe(1024 * 1024);
  let carry = '';
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      const chunk = carry + buf.toString('utf8', 0, n);
      let start = 0;
      for (;;) {
        const nl = chunk.indexOf('\n', start);
        if (nl < 0) break;
        const line = nl > start && chunk.charCodeAt(nl - 1) === 13 ? chunk.slice(start, nl - 1) : chunk.slice(start, nl);
        if (line.length) yield line;
        start = nl + 1;
      }
      carry = chunk.slice(start);
    }
    if (carry.length) yield carry;
  } finally {
    closeSync(fd);
  }
}

/**
 * Ingest pre-built in-memory graph structures directly into SQLite without reading JSON shards.
 * @param {SqliteHandle} db
 * @param {GraphInMemoryData} data
 */
export function ingestGraphData(db, data) {
  const out = transaction(db, () => {
    const ent = new TableWriter(db, 'graph_entities');
    for (const row of data.entities) {
      const { shard, ord, entity, summary = null, search = null } = row;
      ent.add({
        entity_id: entity.id, shard, ord, slug: summary?.slug ?? null,
        label: entity.label ?? summary?.label ?? null, label_norm: fold(entity.label ?? summary?.label),
        entity: JSON.stringify(entity), summary: summary ? JSON.stringify(summary) : null,
        search: search ? JSON.stringify(search) : null,
      });
    }
    const keys = new TableWriter(db, 'graph_browse_keys');
    /** @type {Set<string>} */
    const seenKeys = new Set();
    /** @param {string} key @param {string} id */
    const addKey = (key, id) => {
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      keys.add({ browse_key: key, entity_id: String(id) });
    };
    for (const [key, id] of data.browseKeys) addKey(key, id);
    for (const [slug, id] of data.slugKeys) addKey(`slug:${slug}`, id);
    if (data.aliases) {
      for (const [old, id] of Object.entries(data.aliases.ids || {})) addKey(`alias:${old}`, id);
      for (const [old, id] of Object.entries(data.aliases.slugs || {})) addKey(`slug:${old}`, id);
    }
    const st = new TableWriter(db, 'graph_statements');
    for (const [subject, list] of data.statementsBySubject) {
      for (let ord = 0; ord < list.length; ord += 1) {
        const s = /** @type {{ id?: string, propertyId?: string }} */ (list[ord]);
        st.add({
          subject_id: subject, ord, statement_id: s.id ?? null, property_id: s.propertyId ?? null, statement: JSON.stringify(s),
        });
      }
    }
    const rv = new TableWriter(db, 'graph_reverse');
    for (const [entity, list] of data.reverseByEntity) {
      for (let ord = 0; ord < list.length; ord += 1) {
        rv.add({ entity_id: entity, ord, item: JSON.stringify(list[ord]) });
      }
    }
    const ss = new TableWriter(db, 'graph_source_statements');
    for (const [source, list] of data.sourceStatements) {
      for (let ord = 0; ord < list.length; ord += 1) {
        ss.add({ source_id: source, ord, item: JSON.stringify(list[ord]) });
      }
    }
    return {
      graph_entities: ent.finish(), graph_browse_keys: keys.finish(), graph_statements: st.finish(),
      graph_reverse: rv.finish(), graph_source_statements: ss.finish(),
    };
  });
  return { counts: out, docs: [...data.docs] };
}

/**
 * Stream graph records from a single sequential NDJSON handoff file directly into SQLite
 * (avoids opening and parsing ~10,300 JSON shard/lookup files).
 * @param {SqliteHandle} db
 * @param {string} streamFile
 */
export function ingestGraphStream(db, streamFile) {
  /** @type {DocumentRow[]} */
  const docs = [];
  const out = transaction(db, () => {
    const ent = new TableWriter(db, 'graph_entities');
    const keys = new TableWriter(db, 'graph_browse_keys');
    const st = new TableWriter(db, 'graph_statements');
    const rv = new TableWriter(db, 'graph_reverse');
    const ss = new TableWriter(db, 'graph_source_statements');
    /** @type {Set<string>} */
    const seenKeys = new Set();

    for (const line of iterLinesSync(streamFile)) {
      const rec = /** @type {Record<string, unknown>} */ (JSON.parse(line));
      switch (rec['t']) {
        case 'e': {
          const entity = /** @type {{ id: string, label?: string }} */ (rec['e']);
          const summary = /** @type {{ slug?: string, label?: string } | null} */ (rec['m'] ?? null);
          const search = /** @type {SearchItem | null} */ (rec['q'] ?? null);
          ent.add({
            entity_id: entity.id,
            shard: /** @type {number} */ (rec['s']),
            ord: /** @type {number} */ (rec['o']),
            slug: summary?.slug ?? null,
            label: entity.label ?? summary?.label ?? null,
            label_norm: fold(entity.label ?? summary?.label),
            entity: JSON.stringify(entity),
            summary: summary ? JSON.stringify(summary) : null,
            search: search ? JSON.stringify(search) : null,
          });
          break;
        }
        case 'k': {
          const key = /** @type {string} */ (rec['k']);
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            keys.add({ browse_key: key, entity_id: String(rec['id']) });
          }
          break;
        }
        case 'st': {
          const subject = /** @type {string} */ (rec['id']);
          const list = /** @type {Array<{ id?: string, propertyId?: string }>} */ (rec['l'] || []);
          for (let ord = 0; ord < list.length; ord += 1) {
            const s = /** @type {{ id?: string, propertyId?: string }} */ (list[ord]);
            st.add({
              subject_id: subject, ord, statement_id: s.id ?? null, property_id: s.propertyId ?? null, statement: JSON.stringify(s),
            });
          }
          break;
        }
        case 'rv': {
          const entity = /** @type {string} */ (rec['id']);
          const list = /** @type {unknown[]} */ (rec['l'] || []);
          for (let ord = 0; ord < list.length; ord += 1) rv.add({ entity_id: entity, ord, item: JSON.stringify(list[ord]) });
          break;
        }
        case 'ss': {
          const source = /** @type {string} */ (rec['id']);
          const list = /** @type {unknown[]} */ (rec['l'] || []);
          for (let ord = 0; ord < list.length; ord += 1) ss.add({ source_id: source, ord, item: JSON.stringify(list[ord]) });
          break;
        }
        case 'doc': {
          docs.push({ name: /** @type {string} */ (rec['n']), body: JSON.stringify(rec['b']) });
          break;
        }
        default:
          throw new Error(`ingestGraphStream: unknown record type ${String(rec['t'])}`);
      }
    }
    return {
      graph_entities: ent.finish(), graph_browse_keys: keys.finish(), graph_statements: st.finish(),
      graph_reverse: rv.finish(), graph_source_statements: ss.finish(),
    };
  });
  return { counts: out, docs };
}

/**
 * @param {SqliteHandle} db
 * @param {{ graphDir: string, handoffFile?: string | null }} options
 */
export function ingestGraph(db, { graphDir, handoffFile = null }) {
  if (handoffFile && existsSync(handoffFile)) return ingestGraphStream(db, handoffFile);

  const idx = path.join(graphDir, 'indexes');
  /** @type {Map<string, { slug?: string, label?: string, [key: string]: unknown }>} */
  const lookupEntry = new Map();
  for (const [, bucket] of jsonFiles(path.join(idx, 'lookup', 'entity'))) {
    for (const [id, entry] of Object.entries(bucket.items || {})) {
      const { st: _st, rv: _rv, ss: _ss, ...summary } = entry;
      lookupEntry.set(id, summary);
    }
  }
  /** @type {Map<string, SearchItem>} */
  const searchEntry = new Map();
  for (const item of /** @type {(SearchItem | null)[]} */ (readParts(path.join(idx, 'entity-search.json'), graphDir))) {
    if (item?.entityId && !searchEntry.has(item.entityId)) searchEntry.set(item.entityId, item);
  }

  const out = transaction(db, () => {
    const ent = new TableWriter(db, 'graph_entities');
    for (const [file, shard] of jsonFiles(path.join(graphDir, 'entity-shards'))) {
      const shardNo = Number(shard.shard ?? file.match(/(\d+)/)?.[1] ?? 0);
      (shard.items || []).forEach((/** @type {{ id: string, label?: string }} */ entity, /** @type {number} */ ord) => {
        const summary = lookupEntry.get(entity.id);
        const search = searchEntry.get(entity.id);
        ent.add({
          entity_id: entity.id, shard: shardNo, ord, slug: summary?.slug ?? null,
          label: entity.label ?? summary?.label ?? null, label_norm: fold(entity.label ?? summary?.label),
          entity: JSON.stringify(entity), summary: summary ? JSON.stringify(summary) : null,
          search: search ? JSON.stringify(search) : null,
        });
      });
    }
    const keys = new TableWriter(db, 'graph_browse_keys');
    const seenKeys = new Set();
    for (const [, bucket] of jsonFiles(path.join(idx, 'lookup', 'browse'))) {
      for (const [key, id] of Object.entries(bucket.items || {})) {
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        keys.add({ browse_key: key, entity_id: String(id) });
      }
    }
    // Readable entity slugs (lookup/slug buckets), as "slug:<slug>" keys beside the Browse ones.
    for (const [, bucket] of jsonFiles(path.join(idx, 'lookup', 'slug'))) {
      for (const [slug, id] of Object.entries(bucket.items || {})) {
        const key = `slug:${slug}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        keys.add({ browse_key: key, entity_id: String(id) });
      }
    }
    // Published ids the graph no longer has (indexes/entity-aliases.json, scripts/lib/
    // graph-id-ledger.mjs): "alias:<old id>" -> the entity it became, which /_api/graph?entity=
    // answers with; and the old readable slugs, after every live one.
    const aliases = /** @type {{ ids?: Record<string, string>, slugs?: Record<string, string> } | null} */ (readJson(path.join(idx, 'entity-aliases.json'), null));
    for (const [prefix, map] of /** @type {[string, Record<string, string> | undefined][]} */ ([['alias:', aliases?.ids], ['slug:', aliases?.slugs]])) {
      for (const [old, id] of Object.entries(map || {})) {
        const key = `${prefix}${old}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        keys.add({ browse_key: key, entity_id: String(id) });
      }
    }
    const st = new TableWriter(db, 'graph_statements');
    for (const [, shard] of jsonFiles(path.join(idx, 'statements-by-subject-shards'))) {
      for (const [subject, list] of Object.entries(shard.items || {})) {
        (list || []).forEach((/** @type {{ id?: string, propertyId?: string }} */ s, /** @type {number} */ ord) => st.add({
          subject_id: subject, ord, statement_id: s.id ?? null, property_id: s.propertyId ?? null, statement: JSON.stringify(s),
        }));
      }
    }
    const rv = new TableWriter(db, 'graph_reverse');
    for (const [, shard] of jsonFiles(path.join(idx, 'reverse-entity-value-shards'))) {
      for (const [entity, list] of Object.entries(shard.items || {})) {
        (list || []).forEach((/** @type {unknown} */ item, /** @type {number} */ ord) => rv.add({ entity_id: entity, ord, item: JSON.stringify(item) }));
      }
    }
    const ss = new TableWriter(db, 'graph_source_statements');
    for (const [, shard] of jsonFiles(path.join(idx, 'source-statements-shards'))) {
      for (const [source, list] of Object.entries(shard.items || {})) {
        (list || []).forEach((/** @type {unknown} */ item, /** @type {number} */ ord) => ss.add({ source_id: source, ord, item: JSON.stringify(item) }));
      }
    }
    return {
      graph_entities: ent.finish(), graph_browse_keys: keys.finish(), graph_statements: st.finish(),
      graph_reverse: rv.finish(), graph_source_statements: ss.finish(),
    };
  });

  /** @type {DocumentRow[]} */
  const docs = [];
  for (const [name, file] of /** @type {[string, string][]} */ ([
    ['graph/manifest.json', path.join(graphDir, 'manifest.json')],
    ['graph/entity-types.json', path.join(graphDir, 'entity-types.json')],
    ['graph/properties.json', path.join(graphDir, 'properties.json')],
    ['graph/indexes/property-summary.json', path.join(idx, 'property-summary.json')],
    ['graph/quality/validation-summary.json', path.join(graphDir, 'quality', 'validation-summary.json')],
  ])) {
    const value = readJson(file, null);
    if (value) docs.push({ name, body: JSON.stringify(value) });
  }
  // The index heads (data phase 4), without generatedAt so an unchanged graph loads no row.
  for (const file of ['lookup.json', 'browse-record-to-entity.json', 'entity-slugs.json', 'entity-search.json']) {
    const value = /** @type {Record<string, unknown> | null} */ (readJson(path.join(idx, file), null));
    if (value) docs.push({ name: `graph/indexes/${file}`, body: JSON.stringify(withoutGeneratedAt(value)) });
  }
  return { counts: out, docs };
}
