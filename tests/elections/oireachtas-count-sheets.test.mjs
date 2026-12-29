// The Dáil count sheets read from the official volumes (oireachtas-dail-count-sheets.json, and the 1952-68
// bye-elections in oireachtas-dail-byelection-sheets.json) must close
// (and three of 29 November 2019 from the returning officers' own sheets) by their own arithmetic, and every one must have the count sidecar the election manifest reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const FILES = ['oireachtas-dail-count-sheets.json', 'oireachtas-dail-byelection-sheets.json'];
/** @type {{ records: { file: string, date: string, issuedBy?: string, validPoll: number, quota: number, seats: number, numCounts: number,
 *   nonTransferable: (number | null)[], candidates: { name: string, counts: (number | null)[], electedAt: number | null }[] }[] }} */
const doc = { records: FILES.flatMap((file) => JSON.parse(readFileSync(path.join('data', 'elections', file), 'utf8')).records) };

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
    assert.equal(JSON.parse(readFileSync(side, 'utf8')).source, r.issuedBy || 'Houses of the Oireachtas', side);
  }
});

test('29 November 2019: three result sheets, which agree with every figure the contests already had', () => {
  const own = doc.records.filter((r) => r.issuedBy);
  assert.deepEqual(own.map((r) => [path.basename(r.file, '.json'), r.numCounts, 'differsFromSourceFile' in r]).sort(), [['cork-north-central', 10, false], ['dublin-fingal', 8, false], ['dublin-mid-west', 9, false]]);
  for (const r of own) assert.equal(JSON.parse(readFileSync(path.join('data/elections/dail-wikipedia-counts', r.date, path.basename(r.file)), 'utf8')).importedAt, '2026-12-29');
});

test('the 1969-89 electorates: valid poll and invalid votes make the total, and the columns the printed national totals', () => {
  /** @type {{ records: { sourceFile: string, electorate: number, totalPoll?: number, spoilt?: number, validPoll?: number }[] }} */
  const { records } = JSON.parse(readFileSync(path.join('data', 'elections', 'corrections', 'dail-electorates-1948-89.json'), 'utf8'));
  // electors, total votes, invalid votes, valid poll, as each volume prints them
  const printed = {
    '1969-06-18': [1735388, 1334963, 16010, 1318953], '1973-02-28': [1783604, 1366474, 15937, 1350537],
    '1977-06-16': [2118606, 1616770, 13743, 1603027], '1981-06-11': [2275450, 1734379, 16168, 1718211],
    '1982-02-18': [2275450, 1679500, 14367, 1665133], '1982-11-24': [2335153, 1701385, 12665, 1688720],
    '1987-02-17': [2445515, 1793406, 16241, 1777165], '1989-06-15': [2448810, 1677592, 20779, 1656813],
  };
  for (const [date, totals] of Object.entries(printed)) {
    const rows = records.filter((r) => r.sourceFile.includes(`/${date}/`));
    const sum = (/** @type {'electorate' | 'totalPoll' | 'spoilt' | 'validPoll'} */ key) => rows.reduce((s, r) => s + (r[key] ?? 0), 0);
    assert.deepEqual([sum('electorate'), sum('totalPoll'), sum('spoilt'), sum('validPoll')], totals, date);
    for (const r of rows) assert.equal((r.validPoll ?? 0) + (r.spoilt ?? 0), r.totalPoll, r.sourceFile);
  }
});
