// The Elections app's results by area (site/apps/elections/lib/area-results.js), on the presidential
// area files themselves: every count's column must add up to the valid poll, and no area is counted twice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { AREA_RESULTS_TEXT, areaCsv, areaTable, areasAt, sortRows } from '../../site/apps/elections/lib/area-results.js';

const DIR = new URL('../../data/elections/president-constituency-results/', import.meta.url);
const readJson = (url) => JSON.parse(readFileSync(url, 'utf8'));

// An election's area files in the shape the API's view=areas answers.
function answer(date) {
  const files = readdirSync(new URL(`${date}/`, DIR)).filter((f) => !f.startsWith('_')).map((f) => readJson(new URL(`${date}/${f}`, DIR)));
  const national = readJson(new URL(`../../data/elections-source/data/elections/ireland-president/${date}/ireland.json`, import.meta.url));
  return {
    national,
    data: {
      areaLabel: 'Constituency',
      numCounts: Math.max(...files.flatMap((a) => a.candidates.map((c) => c.counts.length))),
      candidates: national.candidates.map((c) => ({ id: c.name, name: c.name })),
      areas: files.map((a) => ({
        name: a.constituency,
        ...(a.map.features ? { reportedFor: a.map.features } : {}),
        electorate: a.meta.electorate ?? null, totalPoll: a.meta.total_poll, spoiled: a.meta.spoiled, validPoll: a.meta.valid_poll, turnoutPct: a.meta.turnout_pct ?? null,
        candidates: a.candidates.map((c) => ({ id: c.name, counts: c.counts })),
        nonTransferable: a.non_transferable || [],
      })),
    },
  };
}
const dates = readdirSync(DIR).filter((d) => /^\d{4}/.test(d));
const at = (table, key) => table.total.values[table.columns.findIndex((c) => c.key === key)];

test('every count adds up to the national result, in all nine elections', () => {
  assert.equal(dates.length, 9);
  for (const date of dates) {
    const { data, national } = answer(date);
    const valid = national.candidates.reduce((n, c) => n + c.counts[0], 0);
    const first = areaTable(data, { count: 1, share: false });
    for (const c of national.candidates) assert.equal(at(first, c.name), c.counts[0], `${date} ${c.name}`);
    for (let n = 1; n <= data.numCounts; n += 1) {
      const table = areaTable(data, { count: n, share: false });
      assert.equal(at(table, 'validPoll'), valid, `${date} count ${n}: valid poll`);
      const votes = table.columns.map((c, i) => (c.key === 'nt' || data.candidates.some((x) => x.id === c.key) ? table.total.values[i] : 0));
      assert.equal(votes.reduce((a, b) => a + b, 0), valid, `${date} count ${n}`);
    }
  }
});

test('1945: Limerick is two areas at the first count and one at the second; no electorate columns', () => {
  const { data } = answer('1945-06-16');
  const limerick = (n) => areasAt(data, n).map((a) => a.name).filter((name) => /Limerick/.test(name));
  assert.deepEqual(limerick(1).sort(), ['County Limerick', 'Limerick County Borough']);
  assert.deepEqual(limerick(2), ['County Limerick (including Limerick County Borough)']);
  const keys = areaTable(data, { count: 2, share: false }).columns.map((c) => c.key);
  assert.ok(!keys.includes('electorate') && !keys.includes('turnoutPct') && !keys.includes('Dr Patrick McCartan'));
});

test('shares, the turnout of the whole and the sort', () => {
  const { data } = answer('2025-10-24');
  const table = areaTable(data, { count: 1, share: true });
  assert.ok(Math.abs(table.total.values.slice(0, data.candidates.length).reduce((a, b) => a + b, 0) - 100) < 0.05);
  const sorted = sortRows(table.rows, 0, 'desc').map((r) => r.values[0]);
  assert.deepEqual(sorted, [...sorted].sort((a, b) => b - a));
  assert.deepEqual(sortRows([{ name: 'B', values: [null] }, { name: 'A', values: [1] }, { name: 'C', values: [2] }], 0, 'asc').map((r) => r.name), ['A', 'C', 'B']);
  assert.deepEqual(sortRows([{ name: 'A', values: [] }, { name: 'B', values: [] }], -1, 'desc').map((r) => r.name), ['B', 'A']);
});

test('the CSV has a line an area and every count, adding up to the national poll', () => {
  const { data, national } = answer('1945-06-16');
  const [head, ...lines] = areaCsv(data).trim().split('\r\n').map((l) => l.split(','));
  assert.equal(lines.length, data.areas.length);
  assert.ok(lines.every((l) => l.length === head.length));
  const valid = national.candidates.reduce((n, c) => n + c.counts[0], 0);
  assert.equal(lines.reduce((n, l) => n + Number(l[head.indexOf('Valid poll')]), 0), valid);
});

test('its words are keyed for translation', () => {
  const strings = readFileSync(new URL('../../data/i18n/strings/elections.txt', import.meta.url), 'utf8');
  for (const value of Object.values(AREA_RESULTS_TEXT)) assert.ok(strings.includes(` ${value} ¦`), value);
});
