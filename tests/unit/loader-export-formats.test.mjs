/**
 * REG-7: the export-formats registry (packages/loader/src/export-formats.mjs). The download format
 * is a public surface (R13): the file names are pinned here, the writers are run on a fixture, and
 * the legacy /data/graph/ redirects name files the registry writes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { migrationFiles, TableWriter, transaction } from '@civgraph/loader/db.mjs';
import { addShownExclusions, shownExclusionFaults } from '@civgraph/loader/download-columns.mjs';
import { EXPORT_FORMATS, downloadFileNames, exportFormat } from '@civgraph/loader/export-formats.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');

/** [candidate, elected at, excluded at, the counts held: [number, total, transfers][]] by contest. */
const CONTESTS = /** @type {[string, number, [string, number | null, number | null, number[][]][]][]} */ ([
  // Galway 1923: counts 1, 2, 3, 4, 15 and 19 are held.
  ['dail-eireann__1923-08-27', 1000, [
    ['Martin Egan', null, 4, [[1, 300, 0], [2, 350, 50], [3, 360, 10], [4, 370, 10], [15, 0, -370]]],
    ['George Nicolls', 19, null, [[1, 600, 0], [2, 650, 50], [3, 660, 10], [4, 670, 10], [15, 900, 230], [19, 990, 90]]],
  ]],
  // Antrim Area A 1973: every stage is held.
  ['local-government-local-government-districts__1973-05-30', 771, [
    ['John Blakeley', null, 2, [[1, 410, 0], [2, 423, 13], [3, 0, -423]]],
    ['John Heffron', 5, null, [[1, 584, 0], [2, 632, 48], [3, 634, 2], [4, 634.81, 0.81], [5, 939.81, 305]]],
  ]],
  // The Seanad of 1925: no count held, only the order of exclusion.
  ['seanad-eireann__1925-12-06', 15286, [['Edward MacLysaght', null, 48, [[1, 500, 0]]], ['The last elected', 65, null, [[1, 9000, 0]]]]],
]);

/** A records database of those contests, from the real migrations. @param {string} file */
function recordsDatabase(file) {
  const db = new DatabaseSync(file);
  for (const migration of migrationFiles()) db.exec(readFileSync(migration, 'utf8'));
  transaction(db, () => {
    const [contests, candidacies, counts] = ['contests', 'candidacies', 'r_counts'].map((t) => new TableWriter(db, t));
    for (const [key, quota, candidates] of CONTESTS) {
      contests.add({ election_key: key, seq: 0, name: 'x', slug: 'x', quota, meta: '{}' });
      let row = 0;
      candidates.forEach(([name, electedAt, excludedAt, stages], ord) => {
        candidacies.add({ election_key: key, contest_seq: 0, ord, name, elected: electedAt ? 1 : 0, elected_at: electedAt, excluded: excludedAt ? 1 : 0, excluded_at: excludedAt, meta: '{}' });
        for (const [n, total, transfers] of stages) { counts.add({ election_key: key, contest_seq: 0, ord: row, candidacy_ord: ord, count_number: n, total_votes: total, transfers }); row += 1; }
      });
    }
  });
  db.close();
}
const EXCLUDED = 'SELECT name, excluded_at, excluded_shown_at FROM candidacies ORDER BY name';

test('the download\'s copy has the stage the contest page shows beside excluded_at, which stays', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'civgraph-shown-'));
  try {
    const file = path.join(dir, 'copy.sqlite');
    recordsDatabase(file);
    const db = new DatabaseSync(file);
    const hashes = () => db.prepare('SELECT row_hash FROM candidacies ORDER BY election_key, ord').all();
    const before = hashes();
    assert.equal(addShownExclusions(db), 3);
    assert.deepEqual(db.prepare(EXCLUDED).all().map((r) => Object.values(r)), [
      ['Edward MacLysaght', 48, 48], ['George Nicolls', null, null], ['John Blakeley', 2, 3], ['John Heffron', null, null], ['Martin Egan', 4, 15], ['The last elected', null, null],
    ]);
    assert.deepEqual(hashes(), before);
    assert.deepEqual(shownExclusionFaults(db), []);
    // The check finds a wrong number, a missing one, and one on somebody who was elected.
    db.exec("UPDATE candidacies SET excluded_shown_at = 5 WHERE name = 'Martin Egan'; UPDATE candidacies SET excluded_shown_at = NULL WHERE name = 'John Blakeley'; UPDATE candidacies SET excluded_shown_at = 1 WHERE name = 'John Heffron'");
    const faults = shownExclusionFaults(db);
    assert.ok(faults.includes('dail-eireann__1923-08-27 #0 candidacy 0: excluded_shown_at 5, the page 15'), faults.join('; '));
    assert.ok(faults.includes('local-government-local-government-districts__1973-05-30 #0 candidacy 0: excluded_shown_at null, the page 3'));
    assert.ok(faults.includes('1 candidacies not excluded have an excluded_shown_at'));
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('export formats: the published file names, in manifest order, are unchanged', () => {
  assert.deepEqual(EXPORT_FORMATS.map((f) => f.id), ['sqlite', 'jsonld', 'rdf-ndjson', 'provenance', 'graph-shards']);
  assert.deepEqual(downloadFileNames('2026-11-12'), [
    'civgraph-records-2026-11-12.sqlite.gz',
    'civgraph-records-latest.sqlite.gz',
    'civgraph.jsonld.gz',
    'civgraph-rdf.ndjson.gz',
    'civgraph-provenance.json.gz',
    'civgraph-graph-shards.tar.gz'
  ]);
  assert.equal(exportFormat('jsonld')?.id, 'jsonld');
  assert.equal(exportFormat('csv'), null);
});

test('export formats: each writer writes the files it lists, and skips a source that is absent', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'civgraph-export-formats-'));
  try {
    const out = path.join(dir, 'downloads');
    const graphDir = path.join(dir, 'graph');
    const db = path.join(dir, 'records.sqlite');
    mkdirSync(out);
    mkdirSync(path.join(graphDir, 'exports', 'jsonld'), { recursive: true });
    mkdirSync(path.join(graphDir, 'statement-shards'));
    recordsDatabase(db);
    const original = readFileSync(db);
    writeFileSync(path.join(graphDir, 'exports', 'civgraph.jsonld'), '{"@graph":[]}\n');
    writeFileSync(path.join(graphDir, 'exports', 'civgraph-rdf.ndjson'), 'a b c .\n');
    writeFileSync(path.join(graphDir, 'exports', 'jsonld', 'part-001.json'), '[]');
    writeFileSync(path.join(graphDir, 'statement-shards', 'statements-000.json'), '{}');
    const ctx = { out, db, graphDir, version: 'v1' };
    /** @type {string[]} */
    const written = [];
    for (const format of EXPORT_FORMATS) written.push(...await format.write(ctx));
    // No civgraph-provenance.json in this graph: its format writes nothing.
    assert.deepEqual(written, downloadFileNames('v1').filter((name) => name !== 'civgraph-provenance.json.gz'));
    assert.deepEqual(readdirSync(out).sort(), [...written].sort());
    // The database itself is as it was; the download is it with the one column more.
    assert.deepEqual(readFileSync(db), original);
    const unzipped = path.join(dir, 'download.sqlite');
    writeFileSync(unzipped, gunzipSync(readFileSync(path.join(out, 'civgraph-records-v1.sqlite.gz'))));
    const [mine, theirs] = [db, unzipped].map((file) => new DatabaseSync(file, { readOnly: true }));
    const tables = "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name";
    assert.deepEqual(theirs.prepare(tables).all(), mine.prepare(tables).all());
    for (const { name } of mine.prepare(tables).all()) {
      const columns = (/** @type {DatabaseSync} */ handle) => handle.prepare(`SELECT name FROM pragma_table_info('${name}')`).all().map((c) => c.name);
      assert.deepEqual(columns(theirs), [...columns(mine), ...(name === 'candidacies' ? ['excluded_shown_at'] : [])], String(name));
      const all = `SELECT ${columns(mine).map((c) => `"${c}"`).join(', ')} FROM "${name}"`;
      assert.deepEqual(theirs.prepare(all).all(), mine.prepare(all).all(), String(name));
    }
    assert.equal(theirs.prepare("SELECT excluded_shown_at AS n FROM candidacies WHERE name = 'Martin Egan'").get()?.n, 15);
    mine.close();
    theirs.close();
    assert.deepEqual(readFileSync(path.join(out, 'civgraph-records-latest.sqlite.gz')), readFileSync(path.join(out, 'civgraph-records-v1.sqlite.gz')));
    assert.equal(gunzipSync(readFileSync(path.join(out, 'civgraph-rdf.ndjson.gz'))).toString(), 'a b c .\n');
    // The shard archive carries its licence and credit as LICENCE.txt (citations review S15).
    const tar = gunzipSync(readFileSync(path.join(out, 'civgraph-graph-shards.tar.gz'))).toString('latin1');
    assert.match(tar, /LICENCE\.txt/);
    assert.match(tar, /Creative Commons Attribution 4\.0 licence/);
    assert.match(tar, /statement-shards/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('export formats: the legacy graph redirects point at files the registry writes', () => {
  const fn = readFileSync(path.join(ROOT, 'packages/api/src/handlers/data-graph.js'), 'utf8');
  const match = fn.match(/const DOWNLOAD_FILES = new Set\(\[([^\]]*)\]\)/);
  assert.ok(match, 'packages/api/src/handlers/data-graph.js DOWNLOAD_FILES');
  const names = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const files = downloadFileNames('any');
  for (const name of names) assert.ok(files.includes(`${name}.gz`), `${name}.gz is a download`);
  for (const archive of fn.matchAll(/(civgraph-[a-z-]+\.tar\.gz)/g)) assert.ok(files.includes(archive[1]), `${archive[1]} is a download`);
});
