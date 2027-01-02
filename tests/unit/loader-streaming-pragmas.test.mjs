// Records loader build PRAGMAs, finalizeDatabase, and streaming/in-process handoff parity
// (packages/loader/src/db.mjs, ingest-graph.mjs, ingest-votes.mjs, scripts/lib/local-places.mjs).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openSqliteHandle } from '@civgraph/storage/node';
import { HASHED_TABLES } from '@civgraph/schema';
import { applyBuildPragmas, createDatabase, finalizeDatabase, tableChecksums, TableWriter, transaction } from '@civgraph/loader/db.mjs';
import { compareRecords } from '@civgraph/loader/compare-records.mjs';
import { ingestGraph, ingestGraphData, ingestGraphStream } from '@civgraph/loader/ingest-graph.mjs';
import { ingestVotes, ingestVotesData, ingestVotesStream } from '@civgraph/loader/ingest-votes.mjs';
import { localPlacesIn, mayNameLocalPlace } from '../../scripts/lib/local-places.mjs';

const scratch = () => mkdtempSync(path.join(tmpdir(), 'civgraph-loader-perf-'));

test('createDatabase applies build PRAGMAs and finalizeDatabase restores crash-safe DELETE + NORMAL mode', () => {
  const dir = scratch();
  try {
    const file = path.join(dir, 'build.sqlite');
    const db = createDatabase(file);
    try {
      const jm = String(db.prepare('PRAGMA journal_mode').get()?.['journal_mode'] ?? '').toLowerCase();
      const sync = Number(db.prepare('PRAGMA synchronous').get()?.['synchronous']);
      const tempStore = Number(db.prepare('PRAGMA temp_store').get()?.['temp_store']);
      const cacheSize = Number(db.prepare('PRAGMA cache_size').get()?.['cache_size']);
      assert.equal(jm, 'memory');
      assert.equal(sync, 0);
      assert.equal(tempStore, 2);
      assert.equal(cacheSize, -512000);

      transaction(db, () => {
        const w = new TableWriter(db, 'person_cards');
        w.add({ slug: 'ada-lovelace', ord: 0, card: '{"slug":"ada-lovelace"}' });
      });

      finalizeDatabase(db);
      const jmAfter = String(db.prepare('PRAGMA journal_mode').get()?.['journal_mode'] ?? '').toLowerCase();
      const syncAfter = Number(db.prepare('PRAGMA synchronous').get()?.['synchronous']);
      assert.equal(jmAfter, 'delete');
      assert.equal(syncAfter, 1);
    } finally {
      db.close();
    }
    const reopened = openSqliteHandle(file, { readOnly: true });
    try {
      assert.equal(String(reopened.prepare('PRAGMA integrity_check').get()?.['integrity_check']), 'ok');
      assert.equal(Number(reopened.prepare('SELECT COUNT(*) AS n FROM person_cards').get()?.['n']), 1);
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ingestGraph: sharded JSON directory, NDJSON handoff stream, and in-memory data produce byte-for-byte identical tables', () => {
  const dir = scratch();
  try {
    const graphDir = path.join(dir, 'graph');
    const idx = path.join(graphDir, 'indexes');
    for (const rel of [
      'entity-shards',
      'quality',
      'indexes/lookup/entity',
      'indexes/lookup/browse',
      'indexes/lookup/slug',
      'indexes/statements-by-subject-shards',
      'indexes/reverse-entity-value-shards',
      'indexes/source-statements-shards',
    ]) {
      mkdirSync(path.join(graphDir, rel), { recursive: true });
    }

    const entities = [
      { id: 'cg:person:1', label: 'Mary Robinson', typeIds: ['cg:type:person'] },
      { id: 'cg:person:2', label: 'John Hume', typeIds: ['cg:type:person'] },
    ];
    const summaries = new Map([
      ['cg:person:1', { slug: 'mary-robinson', label: 'Mary Robinson', typeIds: ['cg:type:person'] }],
      ['cg:person:2', { slug: 'john-hume', label: 'John Hume', typeIds: ['cg:type:person'] }],
    ]);
    const searches = new Map([
      ['cg:person:1', { entityId: 'cg:person:1', label: 'Mary Robinson', browseSlug: 'mary-robinson' }],
      ['cg:person:2', { entityId: 'cg:person:2', label: 'John Hume', browseSlug: 'john-hume' }],
    ]);
    const browseKeys = [['persons:mary-robinson', 'cg:person:1'], ['persons:john-hume', 'cg:person:2']];
    const slugKeys = [['mary-robinson', 'cg:person:1'], ['john-hume', 'cg:person:2']];
    const aliases = { ids: { 'cg:person:old-1': 'cg:person:1' }, slugs: { 'm-robinson': 'cg:person:1' } };
    const statementsBySubject = [
      ['cg:person:1', [{ id: 'st:1', propertyId: 'cg:prop:office', valueText: 'President' }]],
    ];
    const reverseByEntity = [
      ['cg:person:2', [{ statementId: 'st:2', subjectId: 'cg:person:1' }]],
    ];
    const sourceStatements = [
      ['cg:source:1', [{ statementId: 'st:1', subjectId: 'cg:person:1' }]],
    ];

    writeFileSync(path.join(graphDir, 'entity-shards', 'entities-000.json'), JSON.stringify({ shard: 0, items: entities }));
    writeFileSync(path.join(idx, 'lookup', 'entity', '0000.json'), JSON.stringify({
      items: {
        'cg:person:1': { ...summaries.get('cg:person:1'), st: 0, rv: 0 },
        'cg:person:2': { ...summaries.get('cg:person:2'), st: 1, ss: 0 },
      },
    }));
    writeFileSync(path.join(idx, 'entity-search.json'), JSON.stringify({ schemaVersion: 1, generatedAt: '2026-01-01', items: [...searches.values()] }));
    writeFileSync(path.join(idx, 'lookup', 'browse', '0000.json'), JSON.stringify({ items: Object.fromEntries(browseKeys) }));
    writeFileSync(path.join(idx, 'lookup', 'slug', '0000.json'), JSON.stringify({ items: Object.fromEntries(slugKeys) }));
    writeFileSync(path.join(idx, 'entity-aliases.json'), JSON.stringify(aliases));
    writeFileSync(path.join(idx, 'statements-by-subject-shards', 'statements-by-subject-0000.json'), JSON.stringify({ items: Object.fromEntries(statementsBySubject) }));
    writeFileSync(path.join(idx, 'reverse-entity-value-shards', 'reverse-entity-value-000.json'), JSON.stringify({ items: Object.fromEntries(reverseByEntity) }));
    writeFileSync(path.join(idx, 'source-statements-shards', 'source-statements-000.json'), JSON.stringify({ items: Object.fromEntries(sourceStatements) }));

    const manifest = { schemaVersion: 1, generatedAt: '2026-01-01', entities: { total: 2 } };
    const entityTypes = { schemaVersion: 1, generatedAt: '2026-01-01', types: [] };
    const properties = { schemaVersion: 1, generatedAt: '2026-01-01', properties: [] };
    const propSummary = { schemaVersion: 1, generatedAt: '2026-01-01', items: [] };
    const valSummary = { schemaVersion: 1, generatedAt: '2026-01-01', counts: { entities: 2 } };
    const lookupHead = { schemaVersion: 1, generatedAt: '2026-01-01', version: 'abc123' };
    const browseHead = { schemaVersion: 1, generatedAt: '2026-01-01', total: 2 };
    const slugsHead = { schemaVersion: 1, generatedAt: '2026-01-01', total: 2 };
    writeFileSync(path.join(graphDir, 'manifest.json'), JSON.stringify(manifest));
    writeFileSync(path.join(graphDir, 'entity-types.json'), JSON.stringify(entityTypes));
    writeFileSync(path.join(graphDir, 'properties.json'), JSON.stringify(properties));
    writeFileSync(path.join(idx, 'property-summary.json'), JSON.stringify(propSummary));
    writeFileSync(path.join(graphDir, 'quality', 'validation-summary.json'), JSON.stringify(valSummary));
    writeFileSync(path.join(idx, 'lookup.json'), JSON.stringify(lookupHead));
    writeFileSync(path.join(idx, 'browse-record-to-entity.json'), JSON.stringify(browseHead));
    writeFileSync(path.join(idx, 'entity-slugs.json'), JSON.stringify(slugsHead));

    const handoffFile = path.join(dir, 'handoff-graph.ndjson');
    const lines = [
      ...entities.map((e, o) => JSON.stringify({ t: 'e', s: 0, o, e, m: summaries.get(e.id), q: searches.get(e.id) })),
      ...browseKeys.map(([k, id]) => JSON.stringify({ t: 'k', k, id })),
      ...slugKeys.map(([s, id]) => JSON.stringify({ t: 'k', k: `slug:${s}`, id })),
      ...Object.entries(aliases.ids).map(([old, id]) => JSON.stringify({ t: 'k', k: `alias:${old}`, id })),
      ...Object.entries(aliases.slugs).map(([old, id]) => JSON.stringify({ t: 'k', k: `slug:${old}`, id })),
      ...statementsBySubject.map(([id, l]) => JSON.stringify({ t: 'st', id, l })),
      ...reverseByEntity.map(([id, l]) => JSON.stringify({ t: 'rv', id, l })),
      ...sourceStatements.map(([id, l]) => JSON.stringify({ t: 'ss', id, l })),
      JSON.stringify({ t: 'doc', n: 'graph/manifest.json', b: manifest }),
      JSON.stringify({ t: 'doc', n: 'graph/entity-types.json', b: entityTypes }),
      JSON.stringify({ t: 'doc', n: 'graph/properties.json', b: properties }),
      JSON.stringify({ t: 'doc', n: 'graph/indexes/property-summary.json', b: propSummary }),
      JSON.stringify({ t: 'doc', n: 'graph/quality/validation-summary.json', b: valSummary }),
      JSON.stringify({ t: 'doc', n: 'graph/indexes/lookup.json', b: { schemaVersion: 1, version: 'abc123' } }),
      JSON.stringify({ t: 'doc', n: 'graph/indexes/browse-record-to-entity.json', b: { schemaVersion: 1, total: 2 } }),
      JSON.stringify({ t: 'doc', n: 'graph/indexes/entity-slugs.json', b: { schemaVersion: 1, total: 2 } }),
      JSON.stringify({ t: 'doc', n: 'graph/indexes/entity-search.json', b: { schemaVersion: 1, items: [...searches.values()] } }),
    ];
    writeFileSync(handoffFile, `${lines.join('\n')}\n`);

    const dbShards = path.join(dir, 'shards.sqlite');
    const dbStream = path.join(dir, 'stream.sqlite');
    const dbMemory = path.join(dir, 'memory.sqlite');

    const writeDocs = (db, docs) => transaction(db, () => {
      const w = new TableWriter(db, 'documents');
      for (const d of docs.sort((a, b) => a.name.localeCompare(b.name))) w.add(d);
    });

    const a = createDatabase(dbShards);
    const resShards = ingestGraph(a, { graphDir });
    writeDocs(a, resShards.docs);
    const sumShards = tableChecksums(a, HASHED_TABLES);
    finalizeDatabase(a);
    a.close();

    const b = createDatabase(dbStream);
    const resStream = ingestGraphStream(b, handoffFile);
    writeDocs(b, resStream.docs);
    const sumStream = tableChecksums(b, HASHED_TABLES);
    finalizeDatabase(b);
    b.close();

    const c = createDatabase(dbMemory);
    const resMemory = ingestGraphData(c, {
      entities: entities.map((e, o) => ({ shard: 0, ord: o, entity: e, summary: summaries.get(e.id) ?? null, search: searches.get(e.id) ?? null })),
      browseKeys: /** @type {[string, string][]} */ (browseKeys),
      slugKeys: /** @type {[string, string][]} */ (slugKeys),
      aliases,
      statementsBySubject: /** @type {[string, Array<{ id?: string, propertyId?: string }>][]} */ (statementsBySubject),
      reverseByEntity: /** @type {[string, unknown[]][]} */ (reverseByEntity),
      sourceStatements: /** @type {[string, unknown[]][]} */ (sourceStatements),
      docs: resStream.docs,
    });
    writeDocs(c, resMemory.docs);
    const sumMemory = tableChecksums(c, HASHED_TABLES);
    finalizeDatabase(c);
    c.close();

    assert.deepEqual(resStream.counts, resShards.counts);
    assert.deepEqual(resMemory.counts, resShards.counts);
    assert.deepEqual(sumStream, sumShards);
    assert.deepEqual(sumMemory, sumShards);
    assert.equal(compareRecords(dbShards, dbStream).identical, true);
    assert.equal(compareRecords(dbShards, dbMemory).identical, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ingestVotes: sharded JSON directory, NDJSON handoff stream, and in-memory data produce byte-for-byte identical tables', () => {
  const dir = scratch();
  try {
    const votesDir = path.join(dir, 'votes');
    for (const sub of ['divisions', 'persons', 'parties']) mkdirSync(path.join(votesDir, sub), { recursive: true });
    const indexDoc = { schemaVersion: 1, shards: 256, persons: 1, parties: 1 };
    const divRec = {
      body: 'dail', date: '2024-01-15', number: '1', title: 'Motion A',
      votes: [['Alice Example', 42, 'aye', 0, 'Fianna Fáil'], ['Bob Example', null, 'no', 0, '']],
    };
    const personDoc = { schemaVersion: 1, personId: 42, divisions: [['div-1', '2024-01-15', 'dail', 0, 'aye', 0, 'carried', 'aye']] };
    const partyDoc = { schemaVersion: 1, slug: 'fianna-fail', labels: ['Fianna Fáil'], terms: [] };

    writeFileSync(path.join(votesDir, 'index.json'), JSON.stringify(indexDoc));
    writeFileSync(path.join(votesDir, 'divisions', '000.json'), JSON.stringify({ shard: 0, divisions: { 'div-1': divRec } }));
    writeFileSync(path.join(votesDir, 'persons', '42.json'), JSON.stringify(personDoc));
    writeFileSync(path.join(votesDir, 'parties', 'fianna-fail.json'), JSON.stringify(partyDoc));

    const handoffFile = path.join(dir, 'handoff-votes.ndjson');
    writeFileSync(handoffFile, [
      JSON.stringify({ t: 'i', d: indexDoc }),
      JSON.stringify({ t: 'd', s: 0, id: 'div-1', r: divRec }),
      JSON.stringify({ t: 'p', id: '42', r: personDoc }),
      JSON.stringify({ t: 'g', id: 'fianna-fail', r: partyDoc }),
    ].join('\n') + '\n');

    const dbShards = path.join(dir, 'v-shards.sqlite');
    const dbStream = path.join(dir, 'v-stream.sqlite');
    const dbMemory = path.join(dir, 'v-memory.sqlite');

    const a = createDatabase(dbShards);
    const resShards = ingestVotes(a, { votesDir });
    const sumShards = tableChecksums(a, HASHED_TABLES);
    finalizeDatabase(a);
    a.close();

    const b = createDatabase(dbStream);
    const resStream = ingestVotesStream(b, handoffFile);
    const sumStream = tableChecksums(b, HASHED_TABLES);
    finalizeDatabase(b);
    b.close();

    const c = createDatabase(dbMemory);
    const resMemory = ingestVotesData(c, {
      index: indexDoc,
      divisionShards: [{ shard: 0, divisions: { 'div-1': divRec } }],
      persons: [['42', personDoc]],
      parties: [['fianna-fail', partyDoc]],
    });
    const sumMemory = tableChecksums(c, HASHED_TABLES);
    finalizeDatabase(c);
    c.close();

    assert.deepEqual(resStream, resShards);
    assert.deepEqual(resMemory, resShards);
    assert.deepEqual(sumStream, sumShards);
    assert.deepEqual(sumMemory, sumShards);
    assert.equal(compareRecords(dbShards, dbStream).identical, true);
    assert.equal(compareRecords(dbShards, dbMemory).identical, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('local-places fast prefilter never misses any localPlacesIn pattern', () => {
  const positives = [
    ['H: drive copy', false],
    ['C:\\Users\\alice\\file.txt', false],
    ['{"path":"D:\\\\archive\\\\x.json"}', true],
    ['{"url":"E:/sources/file.csv"}', true],
    ['See G-drive notes', false],
    ['Checked on the external drives', false],
    ['Updated during staging reviews', false],
    ['Saved in /Users/scott/work', false],
    ['Synced via OneDrive', false],
    ['Copied from My Drive', false],
    ['Located in civgraph-intake', false],
  ];
  for (const [sample, json] of positives) {
    assert.equal(mayNameLocalPlace(String(sample), { json: Boolean(json) }), true, `prefilter must pass: ${sample}`);
    assert.ok(localPlacesIn(String(sample), { json: Boolean(json) }).length > 0, `localPlacesIn must flag: ${sample}`);
  }
  assert.equal(mayNameLocalPlace('{"url":"https://civgraph.net/data/maps.json","label":"Atlas: Ireland"}', { json: true }), false);
  assert.deepEqual(localPlacesIn('{"url":"https://civgraph.net/data/maps.json","label":"Atlas: Ireland"}', { json: true }), []);
});

test('applyBuildPragmas can be called on an already-open handle without error', () => {
  const db = openSqliteHandle(':memory:');
  try {
    applyBuildPragmas(db);
    finalizeDatabase(db);
  } finally {
    db.close();
  }
});
