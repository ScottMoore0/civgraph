// The Dáil count sheets read from the official volumes (oireachtas-dail-count-sheets.json) must close
// by their own arithmetic, and every one must have the count sidecar the election manifest reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const FILE = path.join('data', 'elections', 'oireachtas-dail-count-sheets.json');
/** @type {{ records: { file: string, date: string, validPoll: number, quota: number, seats: number, numCounts: number,
 *   nonTransferable: (number | null)[], candidates: { name: string, counts: (number | null)[], electedAt: number | null }[] }[] }} */
const doc = JSON.parse(readFileSync(FILE, 'utf8'));

test('every count of every sheet sums to the valid poll', () => {
  for (const r of doc.records) {
    for (let k = 0; k < r.numCounts; k += 1) {
      // an excluded candidate's figure is null; an elected one keeps a figure
      const sum = r.candidates.reduce((s, c) => s + (c.counts[k] ?? 0), 0) + (r.nonTransferable[k] ?? 0);
      assert.equal(sum, r.validPoll, `${r.file} count ${k + 1}`);
    }
  }
});

test('the quota is the Droop quota and the seats are filled', () => {
  for (const r of doc.records) {
    assert.equal(r.quota, Math.floor(r.validPoll / (r.seats + 1)) + 1, r.file);
    assert.equal(r.candidates.filter((c) => c.electedAt !== null).length, r.seats, r.file);
  }
});

test('an excluded candidate never comes back, and nobody loses votes except as a donor', () => {
  for (const r of doc.records) {
    for (const c of r.candidates) {
      const last = c.counts.findLastIndex((v) => v !== null);
      assert.ok(c.counts.slice(0, last + 1).every((v) => v !== null), `${r.file} ${c.name}`);
      for (let k = 1; k <= last; k += 1) {
        const prev = /** @type {number} */ (c.counts[k - 1]);
        const cur = /** @type {number} */ (c.counts[k]);
        // a fall is only an elected candidate's surplus going out, down to the quota
        if (cur < prev) assert.equal(cur, r.quota, `${r.file} ${c.name} count ${k + 1}`);
      }
    }
  }
});

test('every sheet has its count sidecar', () => {
  for (const r of doc.records) {
    const side = path.join('data', 'elections', 'dail-wikipedia-counts', r.date, path.basename(r.file));
    assert.ok(existsSync(side), side);
    assert.equal(JSON.parse(readFileSync(side, 'utf8')).source, 'Houses of the Oireachtas', side);
  }
});
