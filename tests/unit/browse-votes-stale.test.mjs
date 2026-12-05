// scripts/build/build_browse_votes.py writes into its output folder rather than replacing it, and the
// records build reads every file there (packages/loader/src/ingest-votes.mjs). A file an earlier run
// wrote for a person or party the current run no longer has must go, or a checkout that ran the
// earlier build differs from a clean one: on 5 Dec 2026 the main checkout kept 35 such person files
// (34 merged-away ids, and Michael Ferguson 37024's votes dated after his death), so check:clean's
// check:sitemap found his page's fingerprint changed while the main checkout's passed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const DIVISION_COLUMNS = ['body', 'date', 'division_id', 'number', 'title', 'question', 'result', 'ayes', 'noes', 'abstain', 'ni_votes', 'decision_type', 'source', 'source_url'];
const VOTE_COLUMNS = ['division_id', 'body', 'member_external_id', 'civgraph_person_id', 'vote', 'teller', 'member_name'];
const csv = (/** @type {string[]} */ columns, /** @type {Record<string, string>[]} */ rows) => `${[columns.join(','), ...rows.map((r) => columns.map((c) => r[c] ?? '').join(','))].join('\n')}\n`;

test('build_browse_votes.py removes the files an earlier run left that this run did not write', (t) => {
  const python = process.env['CIVGRAPH_PYTHON'] || 'python';
  const dir = mkdtempSync(path.join(os.tmpdir(), 'browse-votes-stale-'));
  try {
    // A hermetic run: an empty build tree (no election bundles, parties or person shards) and an
    // empty repository root (no registry, merge logs or division citations).
    const build = path.join(dir, 'build');
    const repo = path.join(dir, 'repo');
    const tidy = path.join(dir, 'votes', 'tidy');
    const out = path.join(dir, 'out');
    for (const d of [build, repo, tidy]) mkdirSync(d, { recursive: true });
    writeFileSync(path.join(tidy, 'divisions.csv'), csv(DIVISION_COLUMNS, [
      { body: 'niassembly', date: '2007-01-29', division_id: 'niassembly:1', number: '1', title: 'A motion', question: 'A motion', result: 'Negatived', ayes: '1', noes: '1', abstain: '0', source: 'test' },
    ]));
    writeFileSync(path.join(tidy, 'votes.csv'), csv(VOTE_COLUMNS, [
      { division_id: 'niassembly:1', body: 'niassembly', member_external_id: 'niassembly:1', civgraph_person_id: '101', vote: 'aye', member_name: 'Ann' },
      { division_id: 'niassembly:1', body: 'niassembly', member_external_id: 'niassembly:2', civgraph_person_id: '102', vote: 'no', member_name: 'Bob' },
    ]));
    // What an earlier run left: a person this run has no votes for, a division shard and a party.
    for (const [sub, name] of [['persons', '999.json'], ['divisions', '000.json'], ['parties', 'old-party.json']]) {
      mkdirSync(path.join(out, sub), { recursive: true });
      writeFileSync(path.join(out, sub, name), '{"schemaVersion":1}');
    }
    writeFileSync(path.join(out, 'persons', 'notes.txt'), 'not the builder\'s');

    const res = spawnSync(python, ['scripts/build/build_browse_votes.py', '--votes-dir', path.join(dir, 'votes'), '--out', out], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env, CIVGRAPH_BUILD_DIR: build, CIVGRAPH_REPO: repo },
    });
    if (res.error) {
      t.skip(`no python (${res.error.message})`);
      return;
    }
    assert.equal(res.status, 0, res.stderr);
    const files = (/** @type {string} */ sub) => readdirSync(path.join(out, sub)).sort();
    assert.deepEqual(files('persons'), ['101.json', '102.json', 'notes.txt'], 'the stale person file is gone; a file that is not JSON is left');
    const shard = files('divisions');
    assert.equal(shard.length, 1, 'one division, one shard');
    assert.ok(shard[0] === '000.json' || !existsSync(path.join(out, 'divisions', '000.json')), 'a shard this run did not write is gone');
    assert.deepEqual(files('parties'), [], 'no party this run: the stale party file is gone');
    assert.match(res.stdout, /removed 1 stale persons file\(s\) from an earlier run: 999\.json/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
