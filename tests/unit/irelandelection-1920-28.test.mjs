// The 80 Republic of Ireland council contests of 1920, 1925 and 1928 (including Sligo Corporation's
// 15 January 1919 PR-STV poll, which IrelandElection.com groups under 1920) whose first preferences
// add up to the valid poll (owner-approved #14, 31 Dec 2026). The 24 broken or voteless contests
// stay off.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { contestStatementErrors } from '@civgraph/core/figure-sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = 'data/elections-source/data/elections/ireland-local';
const json = (/** @type {string} */ rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

/** @type {Record<string, number>} */
const EXPECTED_DATES = {
  '1919-01-15': 3,
  '1920-06-04': 3,
  '1925-06-23': 35,
  '1928-06-26': 39,
};

test('exactly 80 contests are filed across the four rounds and listed in _index.json and elections_index.json', () => {
  const eidx = json('data/elections-source/data/elections_index.json');
  const il = eidx.bodies.find((/** @type {{ slug: string }} */ b) => b.slug === 'ireland-local');
  let total = 0;
  for (const [date, count] of Object.entries(EXPECTED_DATES)) {
    const folder = path.join(ROOT, DIR, date);
    const files = readdirSync(folder).filter((f) => f.endsWith('.json') && f !== '_index.json');
    const idx = json(`${DIR}/${date}/_index.json`);
    const entry = il.dates.find((/** @type {{ date: string }} */ d) => d.date === date);
    assert.equal(files.length, count, `${date} file count`);
    assert.equal(idx.length, count, `${date} _index count`);
    assert.ok(entry, `${date} missing from elections_index.json`);
    assert.deepEqual(entry.constituencies, idx.map((/** @type {{ name: string }} */ r) => r.name), `${date} constituencies`);
    total += files.length;
  }
  assert.equal(total, 80);
});

test('every contest adds up to its valid poll, credits IrelandElection.com and declares its figureSources cleanly', () => {
  for (const date of Object.keys(EXPECTED_DATES)) {
    const idx = json(`${DIR}/${date}/_index.json`);
    for (const row of idx) {
      const doc = json(`${DIR}/${date}/${row.file}`);
      assert.equal(doc.source?.publisher, 'IrelandElection.com', `${date}/${row.file}`);
      assert.equal(doc.source?.kind, 'results-compilation', `${date}/${row.file}`);
      assert.match(doc.source_url, /^https:\/\/irelandelection\.com\/election\//, `${date}/${row.file}`);
      assert.deepEqual(contestStatementErrors(doc), [], `${date}/${row.file}`);
      assert.ok(doc.candidates.length > doc.seats, `${date}/${row.file} must be contested`);
      const sum = doc.candidates.reduce((/** @type {number} */ a, /** @type {{ first_pref: number }} */ c) => a + c.first_pref, 0);
      assert.equal(sum, doc.meta.valid_poll, `${date}/${row.file} first preferences must sum to valid_poll`);
      for (const c of doc.candidates) {
        assert.match(String(c.sourcePersonId || ''), /^ie:\d+$/, `${date}/${row.file} ${c.name}`);
      }
    }
  }
});
