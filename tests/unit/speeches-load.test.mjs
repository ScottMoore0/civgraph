// The speech databases' D1 loader (scripts/records/speeches/load-speeches-d1.mjs): which failures it retries and how
// long it waits, what an FTS range's count means before a retry, what it reads from wrangler's --json answer, the files
// a resumed load still has to run, and the rows written it expects (the estimate the owner's 40M cap is checked by).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOAD_RETRY_MS, expectedWrites, ftsRangeVerdict, isTransient, parseArgs, parseWranglerJson, remaining, retryWait,
} from '../../scripts/records/speeches/load-speeches-d1.mjs';

test('isTransient: D1 overloaded, the network and server errors are retried; SQL errors are not', () => {
  assert.equal(isTransient('D1 DB is overloaded. Requests queued for too long. [code: 7429]'), true);
  assert.equal(isTransient('TypeError: fetch failed'), true);
  assert.equal(isTransient('A request to the Cloudflare API failed. Internal server error [code: 7500] 503'), true);
  assert.equal(isTransient('Network connection lost.'), true);
  assert.equal(isTransient(''), true, 'wrangler died without a word');
  assert.equal(isTransient('UNIQUE constraint failed: speeches.speech_id: SQLITE_CONSTRAINT'), false);
  assert.equal(isTransient('near "x": syntax error at offset 3: SQLITE_ERROR [code: 7500]'), false);
});

test('retryWait: the listed waits, at least the overloaded wait for a 7429, then no more attempts', () => {
  assert.equal(retryWait(1, 'fetch failed'), LOAD_RETRY_MS.waits[0]);
  assert.equal(retryWait(1, '[code: 7429]'), LOAD_RETRY_MS.overloaded);
  assert.equal(retryWait(LOAD_RETRY_MS.waits.length, 'fetch failed'), LOAD_RETRY_MS.waits[LOAD_RETRY_MS.waits.length - 1]);
  assert.equal(retryWait(LOAD_RETRY_MS.waits.length + 1, 'fetch failed'), null);
});

test('ftsRangeVerdict: all indexed is done, none is a retry, part is a stop', () => {
  assert.equal(ftsRangeVerdict(3000, 3000), 'done');
  assert.equal(ftsRangeVerdict(0, 3000), 'retry');
  assert.equal(ftsRangeVerdict(1200, 3000), 'stop');
});

test('parseWranglerJson: rows written and read and the size from the --json answer; a failure is null', () => {
  const text = `noise before\n${JSON.stringify([{ results: [{ 'Total queries executed': 5, 'Rows read': 5, 'Rows written': 13, 'Database size (MB)': '0.05' }],
    success: true, meta: { rows_read: 5, rows_written: 13, size_after: 45056 } }])}`;
  assert.deepEqual({ ...parseWranglerJson(text), results: undefined }, { rowsWritten: 13, rowsRead: 5, sizeMb: 0.05, results: undefined });
  assert.equal(parseWranglerJson('✘ [ERROR] fetch failed'), null);
  assert.equal(parseWranglerJson(JSON.stringify([{ success: false }])), null);
});

test('remaining and expectedWrites: done files are skipped; rows before the indexes, index entries, FTS pages', () => {
  const manifest = {
    database: 'civgraph-speeches-seanad', body: 'seanad', speeches: 6000, updates: 4,
    files: /** @type {any[]} */ ([
      { file: '0000-schema.sql', kind: 'schema' },
      { file: '0001-data-0001.sql', kind: 'data', rows: 3000, updates: 4, rowids: [1, 3000] },
      { file: '0001-data-0002.sql', kind: 'data', rows: 3000, updates: 0, rowids: [3001, 6000] },
      { file: '0002-small.sql', kind: 'small', rows: 100 },
      { file: '0003-indexes.sql', kind: 'indexes', rows: 12000 },
      { file: '0004-fts-0000.sql', kind: 'fts-create' },
      { file: '0004-fts-0001.sql', kind: 'fts', rows: 6000, rowids: [1, 6000], textBytes: 8_000_000 },
    ]),
  };
  const state = { database: manifest.database, done: { '0000-schema.sql': { rowsWritten: 13, rowsRead: 5, sizeMb: 0.05, attempts: 1, seconds: 2, at: '' } } };
  const todo = remaining(manifest, state);
  assert.deepEqual(todo.map((t) => t.file.file), manifest.files.slice(1).map((f) => f.file));
  assert.equal(todo[0].expected, 3004, 'a row each and an appended part each, no index yet');
  assert.equal(todo[3].expected, 12000);
  assert.equal(todo[5].expected, 6000 + Math.ceil((8_000_000 * 0.43 * 2) / 4096));
  assert.equal(expectedWrites({ file: 'x', kind: 'data', rows: 10, updates: 0 }, 2), 30, 'a row loaded after two indexes writes three');
});

test('parseArgs: the folder, the cap and the estimate flag; no cap is no limit', () => {
  assert.deepEqual(parseArgs(['--dir', 'E:/x', '--max-row-writes', '40000000', '--estimate']),
    { dir: 'E:/x', database: null, log: null, cwd: null, estimate: true, maxRowWrites: 40_000_000 });
  assert.equal(parseArgs(['--dir', 'E:/x']).maxRowWrites, Infinity);
});
