import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countyTable } from '../../scripts/ingest/census/explorer-ireland.mjs';

const [head, ...lines] = readFileSync('scripts/ingest/census/explorer/ireland-1821-1831-counties.csv', 'utf8').trim().split('\n');
const names = head.split(',');
const readings = lines.map((l) => {
  const cells = l.split(','); // no cell of this file holds a comma or a quote but reading_b_from
  const last = cells.pop();
  return Object.fromEntries(names.map((n, i) => [n, i < 8 ? cells[i] : i === 8 ? cells.slice(8).join(',').replace(/"/g, '') : last]));
});

test('1821 and 1831: 40 counties, 4 provinces and Ireland, adding up as printed', () => {
  for (const [year, measures, ireland] of [[1821, 7, '6801827'], [1831, 10, '7767401']]) {
    const t = countyTable(readings, year);
    assert.equal(t.areas.length, 45);
    assert.equal(t.measures.length, measures);
    assert.equal(t.csv.trim().split('\n').find((l) => l.startsWith('Ireland,')).split(',')[1], ireland);
  }
});

test('the six figures a county page prints differently are listed, not changed', () => {
  assert.deepEqual([1821, 1831].flatMap((y) => countyTable(readings, y).differences.map((d) => [d.year, d.area, d.used, d.countyPage])), [
    [1821, 'Dublin City', 792, 796], [1821, 'Antrim', 1625, 1515], [1821, 'Antrim', 43, 153],
    [1821, 'Down', 63621, 63631], [1821, 'Down', 24, 23], [1831, "Queen's County", 23783, 23873]]);
});

test('a reading that differs, a missing figure or a missed total stops the build', () => {
  const change = (patch) => readings.map((r) => (r.census === '1831' && r.area === 'Donegal' && r.measure === 'persons' ? { ...r, ...patch } : r));
  assert.throws(() => countyTable(change({ reading_b: '289148' }), 1831), /two readings differ/);
  assert.throws(() => countyTable(change({ reading_a: '289148', reading_b: '289148' }), 1831), /add up to/);
  assert.throws(() => countyTable(readings.filter((r) => !(r.area === 'Donegal' && r.measure === 'persons')), 1831), /missing/);
});
