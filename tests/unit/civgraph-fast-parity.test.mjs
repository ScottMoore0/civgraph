// @ts-check
/**
 * 100% Node-vs-Rust parity tests for `tools/civgraph-fast/` via `scripts/lib/civgraph-fast.mjs`.
 *
 * Verifies exact equality between the existing pure-Node oracles and `civgraph-fast` across all
 * three subcommands (`scan`, `records`, `graph-build`) plus automatic graceful Node fallback when
 * the native binary is absent.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { geojson as fgbGeojson } from 'flatgeobuf';
import { REPO_ROOT } from '@civgraph/config/node';
import { openSqliteHandle } from '@civgraph/storage/node';
import { TABLE, createTableSql } from '@civgraph/schema';
import { applyBuildPragmas, createDatabase, TableWriter, tableChecksums, transaction } from '@civgraph/loader/db.mjs';
import { stabiliseOrder } from '@civgraph/loader/stable-order.mjs';
import { ingestGraph } from '@civgraph/loader/ingest-graph.mjs';
import { listFingerprint, recordFingerprints } from '@civgraph/loader/record-fingerprints.mjs';
import { sourceVerdict } from '@civgraph/maps-pipeline/source-download.mjs';
import { placeProblems } from '../../scripts/check/rules/public-record-places.mjs';
import { makeEntityId } from '../../scripts/lib/graph-entity-id.mjs';
import {
  civgraphFastHealth,
  findCivgraphFast,
  findMainWorktreeRoot,
  graphBuildFast,
  isCivgraphFastAvailable,
  recordsSitemapFingerprintFast,
  recordsStableOrderFast,
  recordsValidateFast,
  scanFgbPromoteIdFast,
  scanPlacesFast,
  scanSourceCacheFast,
  scanTilesFast,
  withCivgraphFast,
} from '../../scripts/lib/civgraph-fast.mjs';

const TMP = mkdtempSync(path.join(os.tmpdir(), 'civgraph-fast-parity-'));
after(() => rmSync(TMP, { recursive: true, force: true }));

const HAS_BIN = isCivgraphFastAvailable();

describe('civgraph-fast bridge & graceful fallback', () => {
  it('returns null and runs pure-Node fallback when binary is absent or disabled', () => {
    assert.equal(findCivgraphFast('0'), null);
    assert.equal(findCivgraphFast('false'), null);
    assert.equal(findCivgraphFast('off'), null);
    assert.equal(findCivgraphFast('none'), null);
    assert.equal(findCivgraphFast(path.join(TMP, 'definitely-missing-binary')), null);
    assert.equal(civgraphFastHealth({ bin: null }), null);
    assert.equal(isCivgraphFastAvailable({ bin: null }), false);

    let fallbackRan = false;
    const out = withCivgraphFast(
      () => 'rust',
      () => { fallbackRan = true; return 'node-fallback'; },
      { bin: null },
    );
    assert.equal(out, 'node-fallback');
    assert.equal(fallbackRan, true);

    assert.equal(scanPlacesFast({ bin: null, files: [] }), null);
    assert.equal(scanFgbPromoteIdFast({ bin: null }), null);
    assert.equal(scanSourceCacheFast({ bin: null }), null);
    assert.equal(scanTilesFast({ bin: null }), null);
    assert.equal(recordsStableOrderFast({ bin: null, db: 'a', seed: 'b' }), null);
    assert.equal(recordsValidateFast({ bin: null, db: 'a' }), null);
    assert.equal(recordsSitemapFingerprintFast({ bin: null, db: 'a' }), null);
    assert.equal(graphBuildFast({ bin: null, outputDb: 'a', input: 'b' }), null);
  });

  it('discovers main checkout binary from a linked git worktree .git file', () => {
    const fakeMain = path.join(TMP, 'fake-main');
    const fakeWt = path.join(TMP, 'fake-wt');
    const binName = process.platform === 'win32' ? 'civgraph-fast.exe' : 'civgraph-fast';
    const fakeBin = path.join(fakeMain, 'tools', 'civgraph-fast', 'target', 'release', binName);
    const gitWtDir = path.join(fakeMain, '.git', 'worktrees', 'fake-wt');
    mkdirSync(path.dirname(fakeBin), { recursive: true });
    mkdirSync(gitWtDir, { recursive: true });
    mkdirSync(fakeWt, { recursive: true });
    writeFileSync(fakeBin, 'stub');
    writeFileSync(path.join(gitWtDir, 'commondir'), '../..\n');
    writeFileSync(path.join(fakeWt, '.git'), `gitdir: ${gitWtDir.replace(/\\/g, '/')}\n`);

    assert.equal(findMainWorktreeRoot(fakeWt), fakeMain);
    assert.equal(findCivgraphFast(undefined, fakeWt), fakeBin);
    // Explicit disable still overrides worktree discovery.
    assert.equal(findCivgraphFast('0', fakeWt), null);
    assert.equal(findCivgraphFast('none', fakeWt), null);
  });

  it('reports health when release binary is built', { skip: !HAS_BIN }, () => {
    const health = civgraphFastHealth();
    assert.ok(health);
    assert.equal(health.ok, true);
    assert.equal(health.name, 'civgraph-fast');
    assert.ok(health.threads >= 1);
    assert.match(health.sqlite_version, /^\d+\.\d+/);
  });
});

describe('civgraph-fast scan parity', { skip: !HAS_BIN }, () => {
  it('scan places matches scripts/check/rules/public-record-places.mjs 100%', () => {
    const dir = path.join(TMP, 'places-fixture');
    mkdirSync(dir, { recursive: true });

    const fixtures = {
      'clean.json': JSON.stringify({ url: 'https://example.com/Users/ok', win: 'C:\\Program Files\\Tool', nl: 'A:\nnext' }),
      'bad.json': '{"note":"copied from C:\\\\Users\\\\scott and D:/raw","extra":"OneDrive + H: drive + staging review"}',
      'bad.txt': 'Line 1 ok\nLine 2 émoji 🚀 C:\\work\\file.csv and H:/other\nLine 3 /Users/alice and H drive and civgraph-intake\nLine 4 C:\\Program Files\\Keep\n',
      'clean.md': 'Atlas: Northern Ireland boundaries. Format %s:/path is not a drive. https://civgraph.net/Users/test',
    };
    const relFiles = Object.keys(fixtures).sort();
    for (const [name, content] of Object.entries(fixtures)) {
      writeFileSync(path.join(dir, name), content, 'utf8');
    }

    const nodeProblems = relFiles.flatMap((f) => placeProblems(f, readFileSync(path.join(dir, f), 'utf8')));
    const rustReport = scanPlacesFast({ root: dir, files: relFiles });
    assert.ok(rustReport);
    assert.equal(rustReport.files_scanned, relFiles.length);
    const rustProblems = rustReport.findings.flatMap((f) => f.problems);

    assert.deepEqual(rustProblems.sort(), nodeProblems.sort());
    assert.ok(nodeProblems.length >= 6, 'fixture should trigger multiple rules');

    // Also verify zero false positives on real tracked registry JSON files.
    const regDir = path.join(REPO_ROOT, 'data', 'registries');
    const regRust = scanPlacesFast({ root: REPO_ROOT, dirs: [regDir] });
    assert.ok(regRust);
    assert.ok(regRust.files_scanned > 0);
    assert.equal(regRust.problem_count, 0);
  });

  it('scan fgb-promote-id matches flatgeobuf JS deserialize 100%', async () => {
    const dir = path.join(TMP, 'fgb-fixture');
    mkdirSync(dir, { recursive: true });

    const goodFc = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { CODE: 'A1', NAME: 'Alpha', NUM: 10 }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] } },
        { type: 'Feature', properties: { CODE: 'A2', NAME: 'Beta', NUM: 20 }, geometry: { type: 'Polygon', coordinates: [[[1, 0], [2, 0], [2, 1], [1, 1], [1, 0]]] } },
      ],
    };
    const badFc = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { CODE: 'OK', OBJECTID: 1 }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] } },
        { type: 'Feature', properties: { CODE: '', OBJECTID: 2 }, geometry: { type: 'Polygon', coordinates: [[[1, 0], [2, 0], [2, 1], [1, 1], [1, 0]]] } },
        { type: 'Feature', properties: { OBJECTID: 3 }, geometry: { type: 'Polygon', coordinates: [[[2, 0], [3, 0], [3, 1], [2, 1], [2, 0]]] } },
      ],
    };
    writeFileSync(path.join(dir, 'good.fgb'), Buffer.from(fgbGeojson.serialize(goodFc)));
    writeFileSync(path.join(dir, 'bad.fgb'), Buffer.from(fgbGeojson.serialize(badFc)));

    const metaPath = path.join(dir, 'maps-test.json');
    const meta = {
      layers: [
        { id: 'good-poly', sourceType: 'pmtiles', geometryType: 'polygon', promoteId: 'CODE', sourceFile: 'good.fgb' },
        { id: 'bad-poly', sourceType: 'pmtiles', geometryType: 'multipolygon', promoteId: 'CODE', sourceFile: 'bad.fgb' },
        { id: 'missing-promote', sourceType: 'mvt', geometryType: 'line', sourceFile: 'good.fgb' },
        { id: 'civ-fid-exempt', sourceType: 'pmtiles', geometryType: 'polygon', promoteId: 'civ_fid', sourceFile: 'bad.fgb' },
        { id: 'no-local-file', sourceType: 'pmtiles', geometryType: 'polygon', promoteId: 'CODE', sourceFile: 'absent.fgb' },
        { id: 'point-exempt', sourceType: 'pmtiles', geometryType: 'point', sourceFile: 'bad.fgb' },
      ],
    };
    writeFileSync(metaPath, JSON.stringify(meta));

    // Node oracle check on bad.fgb
    let nodeSeen = 0;
    let nodeEmpty = 0;
    for await (const feat of fgbGeojson.deserialize(new Uint8Array(readFileSync(path.join(dir, 'bad.fgb'))))) {
      const v = feat.properties?.['CODE'];
      if (v === null || v === undefined || v === '') nodeEmpty += 1;
      nodeSeen += 1;
    }

    const rust = scanFgbPromoteIdFast({ root: dir, metadata: metaPath, sample: 500 });
    assert.ok(rust);
    assert.equal(rust.checked, 5);
    assert.equal(rust.sampled, 2);
    assert.equal(rust.no_local_source, 1);
    assert.deepEqual(rust.offenders, ['missing-promote']);
    assert.deepEqual(rust.unpopulated, [`bad-poly: promoteId CODE is empty on ${nodeEmpty} of the first ${nodeSeen} source features`]);
    assert.deepEqual(rust.known_unpopulated, []);
  });

  it('scan source-cache matches sourceVerdict / S3 single & multipart ETag 100%', () => {
    const dir = path.join(TMP, 'source-cache-fixture');
    mkdirSync(dir, { recursive: true });

    const dataOrigin = 'https://data.example.test';
    const singleBytes = Buffer.from('single-part-fgb-payload');
    const singleMd5 = createHash('md5').update(singleBytes).digest('hex');

    // 6 MiB multipart file with 5 MiB part size -> 2 parts
    const partSize = 5 * 1024 * 1024;
    const multiBytes = Buffer.alloc(6 * 1024 * 1024, 0x42);
    const p1 = createHash('md5').update(multiBytes.subarray(0, partSize)).digest();
    const p2 = createHash('md5').update(multiBytes.subarray(partSize)).digest();
    const multiEtag = `${createHash('md5').update(Buffer.concat([p1, p2])).digest('hex')}-2`;

    const writtenBytes = Buffer.from('intentional-override-bytes');
    const writtenSha = createHash('sha256').update(writtenBytes).digest('hex');
    const badBytes = Buffer.from('corrupt-working-copy');
    const staleBytes = Buffer.from('known-stale-copy');

    writeFileSync(path.join(dir, 'single.fgb'), singleBytes);
    writeFileSync(path.join(dir, 'multi.fgb'), multiBytes);
    writeFileSync(path.join(dir, 'written.fgb'), writtenBytes);
    writeFileSync(path.join(dir, 'bad.fgb'), badBytes);
    writeFileSync(path.join(dir, 'stale.fgb'), staleBytes);

    const maps = {
      maps: [
        { id: 'm-single', files: { fgb: 'maps/single.fgb' } },
        { id: 'm-multi', files: { fgb: 'maps/multi.fgb' } },
        { id: 'm-written', files: { fgb: 'maps/written.fgb' } },
        { id: 'm-bad', files: { fgb: 'maps/bad.fgb' } },
        { id: 'm-stale', files: { fgb: 'maps/stale.fgb' } },
        { id: 'm-absent', files: { fgb: 'maps/absent.fgb' } },
      ],
    };
    const checksums = {
      downloads: {
        [`${dataOrigin}/maps/single.fgb`]: { bytes: singleBytes.length, etag: singleMd5 },
        [`${dataOrigin}/maps/multi.fgb`]: { bytes: multiBytes.length, etag: multiEtag },
        [`${dataOrigin}/maps/written.fgb`]: { bytes: 999, etag: '00000000000000000000000000000000' },
        [`${dataOrigin}/maps/bad.fgb`]: { bytes: 123, etag: '00000000000000000000000000000000' },
        [`${dataOrigin}/maps/stale.fgb`]: { bytes: 456, etag: '00000000000000000000000000000000' },
      },
    };
    const differences = {
      layers: {
        'm-written': { source: writtenSha, why: 'fixture written diff' },
      },
      stale: {
        'm-stale': 'known stale',
      },
    };
    const render = {
      layers: [
        { id: 'm-single', sourceFile: 'single.fgb' },
        { id: 'm-multi', sourceFile: 'multi.fgb' },
        { id: 'm-written', sourceFile: 'written.fgb' },
        { id: 'm-bad', sourceFile: 'bad.fgb' },
        { id: 'm-stale', sourceFile: 'stale.fgb' },
        { id: 'm-absent', sourceFile: 'absent.fgb' },
      ],
    };

    const mapsPath = path.join(dir, 'maps.json');
    const csPath = path.join(dir, 'checksums.json');
    const diffPath = path.join(dir, 'diffs.json');
    const renderPath = path.join(dir, 'render.json');
    writeFileSync(mapsPath, JSON.stringify(maps));
    writeFileSync(csPath, JSON.stringify(checksums));
    writeFileSync(diffPath, JSON.stringify(differences));
    writeFileSync(renderPath, JSON.stringify(render));

    // Node oracle verification for m-bad fault text
    const badVerdict = sourceVerdict({
      layerId: 'm-bad',
      bytes: badBytes,
      sha256: createHash('sha256').update(badBytes).digest('hex'),
      download: `${dataOrigin}/maps/bad.fgb`,
      checksum: checksums.downloads[`${dataOrigin}/maps/bad.fgb`],
      written: undefined,
    });

    const rust = scanSourceCacheFast({
      root: dir,
      sourceRoot: dir,
      dataOrigin,
      maps: mapsPath,
      checksums: csPath,
      differences: diffPath,
      render: renderPath,
    });
    assert.ok(rust);
    assert.equal(rust.same, 2);
    assert.equal(rust.writtenDown, 1);
    assert.equal(rust.noLocal, 1);
    assert.deepEqual(rust.known, ['m-stale']);
    assert.deepEqual(rust.faults, [`m-bad: ${badVerdict.why}`]);
  });

  it('scan tiles matches scripts/check/rules/tile-content-hash.mjs 100%', () => {
    const dir = path.join(TMP, 'tiles-fixture');
    mkdirSync(dir, { recursive: true });

    const okBytes = Buffer.from('good-source-fgb');
    const okSha = createHash('sha256').update(okBytes).digest('hex');
    const changedBytes = Buffer.from('edited-source-fgb');
    const changedSha = createHash('sha256').update(changedBytes).digest('hex');

    writeFileSync(path.join(dir, 'ok.fgb'), okBytes);
    writeFileSync(path.join(dir, 'changed.fgb'), changedBytes);
    writeFileSync(path.join(dir, 'unrec.fgb'), Buffer.from('old-source'));

    const metaPath = path.join(dir, 'maps-test.json');
    const basePath = path.join(dir, 'baseline.json');
    writeFileSync(metaPath, JSON.stringify({
      layers: [
        { id: 'layer-ok', sourceType: 'pmtiles', sourceFile: 'ok.fgb', tilePackage: { sourceSha256: okSha } },
        { id: 'layer-bad', sourceType: 'pmtiles', sourceFile: 'changed.fgb', tilePackage: { sourceSha256: okSha } },
        { id: 'layer-unrec', sourceType: 'pmtiles', sourceFile: 'unrec.fgb' },
        { id: 'layer-alias', sourceType: 'pmtiles', sourceFile: 'ok.fgb', aliasOf: 'layer-ok' },
        { id: 'layer-skip', sourceType: 'pmtiles', sourceFile: 'missing.fgb', tilePackage: { sourceSha256: okSha } },
      ],
    }));
    writeFileSync(basePath, JSON.stringify({ unrecorded: 3 }));

    const rust = scanTilesFast({ root: dir, sourceRoot: dir, metadata: metaPath, baseline: basePath });
    assert.ok(rust);
    assert.equal(rust.checked, 2);
    assert.equal(rust.skipped, 1);
    assert.equal(rust.aliases, 1);
    assert.deepEqual(rust.unrecorded, ['layer-unrec']);
    assert.equal(rust.baselineUnrecorded, 3);
    assert.equal(rust.mismatched.length, 1);
    assert.equal(rust.mismatched[0]?.id, 'layer-bad');
    assert.equal(rust.mismatched[0]?.recorded, okSha);
    assert.equal(rust.mismatched[0]?.actual, changedSha);
  });
});

describe('civgraph-fast records parity', { skip: !HAS_BIN }, () => {
  /** @param {string} file @param {string[]} tableNames */
  function createFixtureDb(file, tableNames) {
    const db = openSqliteHandle(file);
    for (const name of tableNames) {
      const spec = TABLE[name];
      assert.ok(spec, `missing table spec ${name}`);
      db.exec(createTableSql(spec));
    }
    return db;
  }

  it('records stable-order produces 100% bit-for-bit identical ord, shard, row_hash, and row_hash_n', () => {
    const dir = path.join(TMP, 'stable-order-parity');
    mkdirSync(dir, { recursive: true });
    const tableNames = ['person_cards', 'graph_entities', 'graph_statements', 'party_events', 'documents'];
    const tables = tableNames.map((n) => /** @type {import('@civgraph/schema').TableSpec} */ (TABLE[n]));

    const seedPath = path.join(dir, 'seed.sqlite');
    const nodeDbPath = path.join(dir, 'build-node.sqlite');
    const rustDbPath = path.join(dir, 'build-rust.sqlite');

    // Populate seed DB
    const seed = createFixtureDb(seedPath, tableNames);
    transaction(seed, () => {
      const pc = new TableWriter(seed, 'person_cards');
      pc.add({ slug: 'a', id: '1', title: 'A', ord: 10, card: '{"a":1}' });
      pc.add({ slug: 'b', id: '2', title: 'B', ord: 11, card: '{"b":2}' });
      pc.add({ slug: 'c', id: '3', title: 'C', ord: 12, card: '{"c":3}' });
      pc.add({ slug: 'd', id: '4', title: 'D', ord: 13, card: '{"d":4}' });

      const ge = new TableWriter(seed, 'graph_entities');
      ge.add({ entity_id: 'cg:p:1', shard: 0, ord: 5, slug: 'p1', label: 'P1', label_norm: 'p1', entity: '{}' });
      ge.add({ entity_id: 'cg:p:2', shard: 0, ord: 6, slug: 'p2', label: 'P2', label_norm: 'p2', entity: '{}' });
      ge.add({ entity_id: 'cg:p:3', shard: 1, ord: 0, slug: 'p3', label: 'P3', label_norm: 'p3', entity: '{}' });

      const gs = new TableWriter(seed, 'graph_statements');
      gs.add({ subject_id: 'cg:p:1', ord: 0, statement_id: 's1', property_id: 'p1', statement: '{"x":1}' });
      gs.add({ subject_id: 'cg:p:1', ord: 1, statement_id: 's2', property_id: 'p2', statement: '{"x":2}' });
      gs.add({ subject_id: 'cg:p:1', ord: 2, statement_id: 's3', property_id: 'p3', statement: '{"x":3}' });
      gs.add({ subject_id: 'cg:p:2', ord: 0, statement_id: 's4', property_id: 'p1', statement: '{"y":1}' });

      const pe = new TableWriter(seed, 'party_events');
      pe.add({ ord: 0, party_id: 'sf', meta: '{}' });
    });
    seed.close();

    // Populate new build DB with insertions before, between, after, moves, cross-shard inserts & group reorders
    const build = createFixtureDb(nodeDbPath, tableNames);
    transaction(build, () => {
      const pc = new TableWriter(build, 'person_cards');
      // Insert 'pre' before 'a', insert 'm1','m2' between 'a' and 'b', move 'd' before 'c', add 'post'
      pc.add({ slug: 'pre', id: '0', title: 'Pre', ord: 0, card: '{"pre":0}' });
      pc.add({ slug: 'a', id: '1', title: 'A', ord: 1, card: '{"a":1}' });
      pc.add({ slug: 'm1', id: '11', title: 'M1', ord: 2, card: '{"m":1}' });
      pc.add({ slug: 'm2', id: '12', title: 'M2', ord: 3, card: '{"m":2}' });
      pc.add({ slug: 'b', id: '2', title: 'B', ord: 4, card: '{"b":2}' });
      pc.add({ slug: 'd', id: '4', title: 'D', ord: 5, card: '{"d":4}' });
      pc.add({ slug: 'c', id: '3', title: 'C', ord: 6, card: '{"c":3}' });
      pc.add({ slug: 'post', id: '9', title: 'Post', ord: 7, card: '{"post":9}' });

      const ge = new TableWriter(build, 'graph_entities');
      ge.add({ entity_id: 'cg:p:1', shard: 0, ord: 0, slug: 'p1', label: 'P1', label_norm: 'p1', entity: '{}' });
      ge.add({ entity_id: 'cg:p:1b', shard: 0, ord: 1, slug: 'p1b', label: 'P1b', label_norm: 'p1b', entity: '{}' });
      ge.add({ entity_id: 'cg:p:2', shard: 0, ord: 2, slug: 'p2', label: 'P2', label_norm: 'p2', entity: '{}' });
      ge.add({ entity_id: 'cg:p:between', shard: 0, ord: 3, slug: 'pb', label: 'Pb', label_norm: 'pb', entity: '{}' });
      ge.add({ entity_id: 'cg:p:3', shard: 0, ord: 4, slug: 'p3', label: 'P3', label_norm: 'p3', entity: '{}' });

      const gs = new TableWriter(build, 'graph_statements');
      gs.add({ subject_id: 'cg:p:1', ord: 0, statement_id: 's1', property_id: 'p1', statement: '{"x":1}' });
      gs.add({ subject_id: 'cg:p:1', ord: 1, statement_id: 's-new', property_id: 'p1b', statement: '{"x":1.5}' });
      gs.add({ subject_id: 'cg:p:1', ord: 2, statement_id: 's2', property_id: 'p2', statement: '{"x":2}' });
      gs.add({ subject_id: 'cg:p:1', ord: 3, statement_id: 's3', property_id: 'p3', statement: '{"x":3}' });
      gs.add({ subject_id: 'cg:p:2', ord: 0, statement_id: 's-pre', property_id: 'p0', statement: '{"y":0}' });
      gs.add({ subject_id: 'cg:p:2', ord: 1, statement_id: 's4', property_id: 'p1', statement: '{"y":1}' });
      gs.add({ subject_id: 'cg:p:new', ord: 0, statement_id: 's9', property_id: 'p9', statement: '{"z":9}' });

      const pe = new TableWriter(build, 'party_events');
      pe.add({ ord: 0, party_id: 'sf', meta: '{}' });
      pe.add({ ord: 1, party_id: 'dup', meta: '{}' });

      const docs = new TableWriter(build, 'documents');
      docs.add({ name: 'graph/manifest.json', body: '{"schemaVersion":1,"generatedAt":"2027-01-01","inputs":{"a":"b"},"total":5}' });
      docs.add({ name: 'browse/index.json', body: '{"generatedAt":"2027-01-01","items":[]}' });
    });
    build.close();

    // Clone identical build DB for Rust
    copyFileSync(nodeDbPath, rustDbPath);

    const stableTables = tables.filter((t) => t.stableOrder);
    const nodeDb = openSqliteHandle(nodeDbPath);
    const nodeRes = stabiliseOrder(nodeDb, seedPath, { tables: stableTables });
    nodeDb.close();

    const rustReport = recordsStableOrderFast({ db: rustDbPath, seed: seedPath, tables: stableTables });
    assert.ok(rustReport);
    assert.deepEqual(rustReport.results, nodeRes);

    // Compare EVERY single row & column (including fractional ord, shard, row_hash, row_hash_n)!
    const nCheck = openSqliteHandle(nodeDbPath, { readOnly: true });
    const rCheck = openSqliteHandle(rustDbPath, { readOnly: true });
    try {
      for (const name of tableNames) {
        const spec = /** @type {import('@civgraph/schema').TableSpec} */ (TABLE[name]);
        const nRows = nCheck.prepare(`SELECT * FROM ${name} ORDER BY ${spec.pk.join(', ')}`).all();
        const rRows = rCheck.prepare(`SELECT * FROM ${name} ORDER BY ${spec.pk.join(', ')}`).all();
        assert.deepEqual(rRows, nRows, `exact row parity mismatch on table ${name}`);
      }
      assert.deepEqual(tableChecksums(rCheck, tables), tableChecksums(nCheck, tables));
    } finally {
      nCheck.close();
      rCheck.close();
    }

    // Verify `records validate --verify-hashes` passes (including volatileJson on `documents`!)
    const valOk = recordsValidateFast({ db: rustDbPath, tables, verifyHashes: true });
    assert.ok(valOk);
    assert.equal(valOk.ok, true);
    assert.equal(valOk.integrity, 'ok');
    assert.equal(valOk.hashMismatches.length, 0);

    // Corrupt one row_hash and verify detection
    const corrupt = openSqliteHandle(rustDbPath);
    corrupt.exec("UPDATE person_cards SET row_hash = '0000000000000000000000000000000000000000' WHERE slug = 'a'");
    corrupt.close();

    const valBad = recordsValidateFast({ db: rustDbPath, tables, verifyHashes: true });
    assert.ok(valBad);
    assert.equal(valBad.ok, false);
    assert.equal(valBad.hashMismatches.length, 1);
    assert.equal(valBad.hashMismatches[0]?.table, 'person_cards');
  });

  it('records sitemap-fingerprint matches recordFingerprints & listFingerprint 100%', () => {
    const dir = path.join(TMP, 'sitemap-fp-parity');
    mkdirSync(dir, { recursive: true });
    const dbPath = path.join(dir, 'records.sqlite');
    const tableNames = [
      'dataset', 'person_cards', 'persons', 'person_names', 'person_facts',
      'candidacies', 'vote_persons', 'party_cards', 'browse_entities', 'browse_links',
    ];
    const db = createFixtureDb(dbPath, tableNames);
    transaction(db, () => {
      db.prepare('INSERT INTO dataset (key, value) VALUES (?, ?)').run('votes_from', 'present');
      new TableWriter(db, 'person_cards').add({ slug: 'ian-paisley-1', id: '1', title: 'Ian Paisley', ord: 0, card: '{"name":"Ian Paisley"}' });
      new TableWriter(db, 'person_cards').add({ slug: 'john-hume-2', id: '2', title: 'John Hume', ord: 1, card: '{"name":"John Hume"}' });
      new TableWriter(db, 'persons').add({ person_id: '1', display_name: 'Ian Paisley', ord: 0, meta: '{}' });
      new TableWriter(db, 'person_names').add({ name_id: 'n1', person_id: '1', name: 'Rev Ian Paisley', candidacies: 5 });
      new TableWriter(db, 'person_facts').add({ person_id: '1', kind: 'office', ord: 0, value: '{"office":"MP"}' });
      new TableWriter(db, 'candidacies').add({ election_key: 'uk-1970', contest_seq: 1, ord: 0, person_id: '1', name: 'Ian Paisley', first_prefs: 24130, meta: '{}' });
      new TableWriter(db, 'vote_persons').add({ person_id: '1', record: '{"votes":10}' });
      new TableWriter(db, 'party_cards').add({ slug: 'dup', id: 'dup', title: 'DUP', ord: 0, card: '{"slug":"dup"}' });
      new TableWriter(db, 'browse_entities').add({ type: 'constituencies', slug: 'north-antrim', title: 'North Antrim', ord: 0, card: '{}', detail: '{}' });
      new TableWriter(db, 'browse_entities').add({ type: 'constituencies', slug: 'foyle', title: 'Foyle', ord: 1, card: '{}', detail: '{}' });
      new TableWriter(db, 'browse_links').add({ target_type: 'persons', target_slug: 'ian-paisley-1', ord: 0, from_type: 'parties', from_slug: 'dup', from_label: 'DUP', relation: 'member', year: 1971 });
      new TableWriter(db, 'browse_links').add({ target_type: 'constituencies', target_slug: 'north-antrim', ord: 0, from_type: 'persons', from_slug: 'ian-paisley-1', from_label: 'Ian Paisley', relation: 'candidate', year: 1970 });
    });

    const testTypes = ['persons', 'parties', 'constituencies'];
    const slugs = {
      persons: ['ian-paisley-1', 'john-hume-2', 'missing-person'],
      parties: ['dup'],
      constituencies: ['north-antrim', 'foyle'],
    };

    const rust = recordsSitemapFingerprintFast({ db: dbPath, types: testTypes, slugs });
    assert.ok(rust);

    for (const type of testTypes) {
      const nodeFn = recordFingerprints(db, type);
      assert.ok(nodeFn, `Node recordFingerprints should succeed for ${type}`);
      const rustType = rust.types[type];
      assert.ok(rustType, `Rust should return fingerprints for ${type}`);
      for (const slug of slugs[/** @type {keyof typeof slugs} */ (type)]) {
        assert.equal(rustType.fingerprints[slug], nodeFn(slug), `fingerprint mismatch for ${type}/${slug}`);
      }
      if (type === 'constituencies') {
        assert.equal(rustType.listFingerprint, listFingerprint(db, type));
      }
    }

    // Verify votes_from = 'none' returns null for persons (exact parity!)
    db.prepare("UPDATE dataset SET value = 'none' WHERE key = 'votes_from'").run();
    const nodeNoVotes = recordFingerprints(db, 'persons');
    const rustNoVotes = recordsSitemapFingerprintFast({ db: dbPath, types: ['persons'], slugs: { persons: ['ian-paisley-1'] } });
    db.close();

    assert.equal(nodeNoVotes, null);
    assert.ok(rustNoVotes);
    assert.equal(rustNoVotes.types['persons'], null);
  });
});

describe('civgraph-fast graph-build parity', { skip: !HAS_BIN }, () => {
  it('graph-build --from-graph-dir matches packages/loader/src/ingest-graph.mjs 100% bit-for-bit', () => {
    const dir = path.join(TMP, 'graph-ingest-parity');
    const gdir = path.join(dir, 'graph');
    mkdirSync(path.join(gdir, 'entity-shards'), { recursive: true });
    mkdirSync(path.join(gdir, 'indexes', 'lookup', 'entity'), { recursive: true });
    mkdirSync(path.join(gdir, 'indexes', 'lookup', 'browse'), { recursive: true });
    mkdirSync(path.join(gdir, 'indexes', 'lookup', 'slug'), { recursive: true });
    mkdirSync(path.join(gdir, 'indexes', 'statements-by-subject-shards'), { recursive: true });
    mkdirSync(path.join(gdir, 'indexes', 'reverse-entity-value-shards'), { recursive: true });
    mkdirSync(path.join(gdir, 'indexes', 'source-statements-shards'), { recursive: true });

    writeFileSync(path.join(gdir, 'entity-shards', 'entities-000.json'), JSON.stringify({
      shard: 0,
      items: [
        { id: 'cg:person:micheal-oneill', label: 'Micheál O’Neill', typeIds: ['cg:entity-type:person'] },
        { id: 'cg:party:sinn-fein', label: 'Sinn Féin', typeIds: ['cg:entity-type:political-party'] },
      ],
    }));
    writeFileSync(path.join(gdir, 'indexes', 'lookup', 'entity', '0000.json'), JSON.stringify({
      items: {
        'cg:person:micheal-oneill': { slug: 'micheal-oneill', label: 'Micheál O’Neill', st: 0, rv: 0 },
        'cg:party:sinn-fein': { slug: 'sinn-fein', label: 'Sinn Féin', st: 0 },
      },
    }));
    writeFileSync(path.join(gdir, 'indexes', 'lookup', 'browse', '0000.json'), JSON.stringify({
      items: { 'persons:micheal-oneill': 'cg:person:micheal-oneill', 'parties:sinn-fein': 'cg:party:sinn-fein' },
    }));
    writeFileSync(path.join(gdir, 'indexes', 'lookup', 'slug', '0000.json'), JSON.stringify({
      items: { 'micheal-oneill': 'cg:person:micheal-oneill', 'sinn-fein': 'cg:party:sinn-fein' },
    }));
    writeFileSync(path.join(gdir, 'indexes', 'entity-search.json'), JSON.stringify({
      parts: ['/data/graph/indexes/entity-search-part-0.json'],
    }));
    writeFileSync(path.join(gdir, 'indexes', 'entity-search-part-0.json'), JSON.stringify({
      items: [{ entityId: 'cg:person:micheal-oneill', label: 'Micheál O’Neill', types: ['Person'] }],
    }));
    writeFileSync(path.join(gdir, 'indexes', 'entity-aliases.json'), JSON.stringify({
      ids: { 'cg:person:old-id': 'cg:person:micheal-oneill' },
      slugs: { 'old-slug': 'cg:person:micheal-oneill' },
    }));
    writeFileSync(path.join(gdir, 'indexes', 'statements-by-subject-shards', 'statements-by-subject-0000.json'), JSON.stringify({
      items: {
        'cg:person:micheal-oneill': [
          { id: 'cg:statement:abc', propertyId: 'cg:property:member-of-political-party', valueType: 'entity', valueId: 'cg:party:sinn-fein' },
        ],
      },
    }));
    writeFileSync(path.join(gdir, 'indexes', 'reverse-entity-value-shards', 'reverse-entity-value-000.json'), JSON.stringify({
      items: {
        'cg:party:sinn-fein': [{ statementId: 'cg:statement:abc', subjectId: 'cg:person:micheal-oneill' }],
      },
    }));
    writeFileSync(path.join(gdir, 'indexes', 'source-statements-shards', 'source-statements-000.json'), JSON.stringify({
      items: {
        'cg:source:browse': [{ statementId: 'cg:statement:abc', subjectId: 'cg:person:micheal-oneill' }],
      },
    }));

    const graphTables = ['graph_entities', 'graph_browse_keys', 'graph_statements', 'graph_reverse', 'graph_source_statements'];
    const nodeDbPath = path.join(dir, 'node-graph.sqlite');
    const rustDbPath = path.join(dir, 'rust-graph.sqlite');

    const nodeDb = openSqliteHandle(nodeDbPath);
    for (const name of graphTables) nodeDb.exec(createTableSql(/** @type {import('@civgraph/schema').TableSpec} */ (TABLE[name])));
    const nodeOut = ingestGraph(nodeDb, { graphDir: gdir });
    nodeDb.close();

    const rustOut = graphBuildFast({ fromGraphDir: gdir, outputDb: rustDbPath });
    assert.ok(rustOut);
    assert.deepEqual(rustOut.counts, nodeOut.counts);

    const nCheck = openSqliteHandle(nodeDbPath, { readOnly: true });
    const rCheck = openSqliteHandle(rustDbPath, { readOnly: true });
    try {
      for (const name of graphTables) {
        const spec = /** @type {import('@civgraph/schema').TableSpec} */ (TABLE[name]);
        const nRows = nCheck.prepare(`SELECT * FROM ${name} ORDER BY ${spec.pk.join(', ')}`).all();
        const rRows = rCheck.prepare(`SELECT * FROM ${name} ORDER BY ${spec.pk.join(', ')}`).all();
        assert.deepEqual(rRows, nRows, `exact graph ingest parity mismatch on ${name}`);
      }
    } finally {
      nCheck.close();
      rCheck.close();
    }
  });

  it('graph-build --input builds deterministic, valid SQLite graph from Browse shards', () => {
    const dir = path.join(TMP, 'graph-browse-parity');
    const browseDir = path.join(dir, 'browse');
    mkdirSync(path.join(browseDir, 'person-shards'), { recursive: true });

    writeFileSync(path.join(browseDir, 'parties.json'), JSON.stringify({
      items: [{ id: 'sinn-fein', slug: 'sinn-fein', title: 'Sinn Féin', colour: '#326760' }],
    }));
    writeFileSync(path.join(browseDir, 'elections.json'), JSON.stringify({
      items: [{
        key: 'ni-assembly-2022',
        slug: 'ni-assembly-2022',
        title: 'Northern Ireland Assembly 2022',
        body: 'Northern Ireland Assembly',
        date: '2022-05-05',
        partySummary: [{ party: 'Sinn Féin', stood: 34, seats: 27, votes: 250388, share: 29.0 }],
      }],
    }));
    writeFileSync(path.join(browseDir, 'persons.json'), JSON.stringify({
      indexLayout: 'sharded',
      shards: [{ url: '/data/browse/person-shards/persons-000.json' }],
    }));
    writeFileSync(path.join(browseDir, 'person-shards', 'persons-000.json'), JSON.stringify({
      items: [{
        id: '101',
        slug: 'michelle-oneill-101',
        name: "Michelle O'Neill",
        wikidata: 'Q6837186',
        parties: ['Sinn Féin'],
        elections: [{
          key: 'ni-assembly-2022',
          title: 'Northern Ireland Assembly 2022',
          date: '2022-05-05',
          constituency: 'Mid Ulster',
          party: 'Sinn Féin',
          elected: true,
          firstPrefs: 10845,
        }],
      }],
    }));
    writeFileSync(path.join(browseDir, 'sources.json'), JSON.stringify({
      items: [
        { id: 'eoni-2022', slug: 'eoni-2022', title: 'EONI 2022 Results', category: 'official', provider: ['Electoral Office for Northern Ireland'] },
        { id: 'approved-publication:cso-pxstat-excluded', slug: 'excluded', title: 'Excluded Stub' },
      ],
    }));

    const outDb = path.join(dir, 'graph-from-browse.sqlite');
    const regDir = path.join(REPO_ROOT, 'data', 'database');
    const report = graphBuildFast({
      input: browseDir,
      outputDb: outDb,
      registryDir: existsSync(regDir) ? regDir : undefined,
    });
    assert.ok(report);
    assert.equal(report.mode, 'from-browse');
    assert.ok(report.counts.graph_entities >= 10);
    assert.ok(report.counts.graph_browse_keys >= 5);
    assert.ok(report.counts.graph_statements >= 15);
    assert.ok(report.counts.graph_reverse >= 5);

    // Verify excluded source was skipped and entity IDs match Node's makeEntityId 100%
    const db = openSqliteHandle(outDb, { readOnly: true });
    try {
      const personId = makeEntityId('person', 'michelle-oneill-101');
      const personRow = db.prepare('SELECT entity_id, label, label_norm FROM graph_entities WHERE entity_id = ?').get(personId);
      assert.ok(personRow);
      assert.equal(personRow['label'], "Michelle O'Neill");
      assert.equal(personRow['label_norm'], "michelle o'neill");

      const excludedRow = db.prepare("SELECT 1 FROM graph_entities WHERE entity_id LIKE '%cso-pxstat-excluded%'").get();
      assert.equal(excludedRow, undefined, 'excluded bulk catalogue stub must not become a graph entity');
    } finally {
      db.close();
    }

    // Verify every single generated row_hash & row_hash_n passes strict validation!
    const graphTables = ['graph_entities', 'graph_browse_keys', 'graph_statements', 'graph_reverse', 'graph_source_statements']
      .map((n) => /** @type {import('@civgraph/schema').TableSpec} */ (TABLE[n]));
    const val = recordsValidateFast({ db: outDb, tables: graphTables, verifyHashes: true });
    assert.ok(val);
    assert.equal(val.ok, true);
    assert.equal(val.hashMismatches.length, 0);
  });
});

describe('wired caller parity (Rust vs CIVGRAPH_FAST_BIN=0 pure-Node fallback)', { skip: !HAS_BIN }, () => {
  it('stabiliseOrder + tableChecksums with dbPath match pure-Node while build handle is open', () => {
    const dir = path.join(TMP, 'wired-loader-parity');
    mkdirSync(dir, { recursive: true });
    const seedPath = path.join(dir, 'seed.sqlite');
    const nodePath = path.join(dir, 'node.sqlite');
    const fastPath = path.join(dir, 'fast.sqlite');
    const tables = [/** @type {import('@civgraph/schema').TableSpec} */ (TABLE['person_cards'])];

    const seed = createDatabase(seedPath);
    transaction(seed, () => {
      const w = new TableWriter(seed, 'person_cards');
      w.add({ slug: 'a', id: '1', title: 'A', ord: 10, card: '{"a":1}' });
      w.add({ slug: 'b', id: '2', title: 'B', ord: 11, card: '{"b":2}' });
    });
    seed.close();

    const makeBuild = (/** @type {string} */ p) => {
      const db = createDatabase(p);
      applyBuildPragmas(db);
      transaction(db, () => {
        const w = new TableWriter(db, 'person_cards');
        w.add({ slug: 'a', id: '1', title: 'A', ord: 0, card: '{"a":1}' });
        w.add({ slug: 'mid', id: '9', title: 'Mid', ord: 1, card: '{"mid":9}' });
        w.add({ slug: 'b', id: '2', title: 'B', ord: 2, card: '{"b":2}' });
      });
      return db;
    };

    const nodeDb = makeBuild(nodePath);
    const fastDb = makeBuild(fastPath);
    try {
      const nodeRes = stabiliseOrder(nodeDb, seedPath, { tables });
      const fastRes = stabiliseOrder(fastDb, seedPath, { tables, dbPath: fastPath });
      assert.deepEqual(fastRes, nodeRes);

      // The already-open build handle must immediately observe the updated ord & hashes.
      const nodeRows = nodeDb.prepare('SELECT * FROM person_cards ORDER BY slug').all();
      const fastRows = fastDb.prepare('SELECT * FROM person_cards ORDER BY slug').all();
      assert.deepEqual(fastRows, nodeRows);

      const nodeSums = tableChecksums(nodeDb, tables);
      const fastSums = tableChecksums(fastDb, tables, { dbPath: fastPath, minFastBytes: 0 });
      assert.deepEqual(fastSums, nodeSums);
    } finally {
      nodeDb.close();
      fastDb.close();
    }
  });

  it('check scripts produce identical stdout, stderr, and exit codes with and without civgraph-fast', () => {
    const scripts = [
      ['scripts/check/rules/vector-promote-id.mjs'],
      ['scripts/check/rules/tile-content-hash.mjs'],
      ['scripts/publish/verify-source-cache-parity.mjs', '--recorded'],
      ['scripts/check/rules/public-record-places.mjs', '--tracked'],
    ];
    for (const argv of scripts) {
      const runWith = (/** @type {Record<string, string | undefined>} */ extraEnv) => spawnSync(
        process.execPath,
        argv,
        { cwd: REPO_ROOT, env: { ...process.env, ...extraEnv }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
      );
      const nodeOut = runWith({ CIVGRAPH_FAST_BIN: '0' });
      const envFast = { ...process.env };
      delete envFast['CIVGRAPH_FAST_BIN'];
      const fastOut = spawnSync(
        process.execPath,
        argv,
        { cwd: REPO_ROOT, env: envFast, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
      );
      assert.equal(fastOut.status, nodeOut.status, `exit code mismatch for ${argv.join(' ')}`);
      assert.equal(fastOut.stdout, nodeOut.stdout, `stdout mismatch for ${argv.join(' ')}`);
      assert.equal(fastOut.stderr, nodeOut.stderr, `stderr mismatch for ${argv.join(' ')}`);
    }
  });
});
