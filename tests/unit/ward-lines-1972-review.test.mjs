// The new lines drawn for the 1972 wards map (scripts/ingest/ni-local/ward-lines-1972-review.geojson)
// wait for the owner to pass or refuse each one (23 Dec 2026: "Draw lines for me to review"). Until
// he has, none is on the map: the map's list of changes has nothing from them.
//
//   node --test ward-lines-1972-review.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { repoPath } from '@civgraph/config/node';

/** @typedef {{ properties: { number: number, place: string, wards: [string, string][], source: string, confidence: string, status: string }, geometry: { type: string, coordinates: number[][] } }} Line */
/** @param {string} rel */
const read = (rel) => JSON.parse(readFileSync(repoPath(rel), 'utf8'));
/** @type {Line[]} */
const LINES = read('scripts/ingest/ni-local/ward-lines-1972-review.geojson').features;
const NAMES = new Set(read('data/database/spatial-index/wards-1972.json').map((/** @type {{ name: string }} */ e) => e.name.toUpperCase()));

test('thirty-one numbered places, each with its wards, source and confidence, all for review', () => {
  assert.deepEqual([...new Set(LINES.map((l) => l.properties.number))], [...Array(31).keys()].map((n) => n + 1));
  for (const { properties: p, geometry } of LINES) {
    assert.equal(p.status, 'for review', String(p.number));
    assert.ok(p.source && p.place && ['high', 'medium'].includes(p.confidence), String(p.number));
    assert.ok(p.wards.length >= 2 && p.wards.every(([ward]) => [...NAMES].some((n) => n.startsWith(ward))), String(p.number));
    assert.equal(geometry.type, 'LineString');
    for (const [x, y] of geometry.coordinates) assert.ok(x > -8.2 && x < -5.4 && y > 54 && y < 55.4, String(p.number));
  }
});

test('no line is on the map yet: every change to its shapes came from the townlands and overlaps approved first', () => {
  const changed = read('scripts/ingest/ni-local/wards-1972-corrections.json').wards.changed;
  for (const name of ['COALISLAND NORTH', 'COALISLAND SOUTH', 'LEGONIEL', 'CLIFTONVILLE', 'MAGHERALAVE']) {
    assert.ok(!changed.some((/** @type {{ name: string }} */ r) => r.name === name), name);
  }
});
