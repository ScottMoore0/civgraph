// The lines drawn with AI tools on the 1972 wards map at 31 places, which the owner accepted on
// 24 Dec 2026 ("I accept your lines."): scripts/ingest/ni-local/ward-lines-1972-review.geojson,
// drawn by apply_ward_lines_1972.py, which wrote ward-lines-1972-applied.json. Every line is
// accepted and drawn, ground moves only between the wards its place names, what the areas and
// districts lose others gain, the maps carry no AI label (the owner's decision of 25 Dec 2026, having
// checked the lines), and the three layers read the files with the lines in.
//
//   node --test ward-lines-1972.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { repoPath } from '@civgraph/config/node';

/** @typedef {{ properties: { number: number, place: string, wards: [string, string][], source: string, confidence: string, status: string }, geometry: { type: string, coordinates: number[][] } }} Line */
/** @typedef {{ civ_fid: number, name: string, area_km2_before: number, area_km2_after: number }} Row */
/** @param {string} rel */
const read = (rel) => JSON.parse(readFileSync(repoPath(rel), 'utf8'));
/** @type {Line[]} */
const LINES = read('scripts/ingest/ni-local/ward-lines-1972-review.geojson').features;
/** @type {{ moved: { number: number, from: string, to: string, square_metres: number }[], changed: Record<'wards' | 'areas' | 'districts', Row[]> }} */
const APPLIED = read('scripts/ingest/ni-local/ward-lines-1972-applied.json');
const NUMBERS = [...Array(31).keys()].map((n) => n + 1);
const DATE = '2026-12-24';

test('all 31 places are accepted, with their wards, source and confidence, and all are drawn', () => {
  assert.deepEqual([...new Set(LINES.map((l) => l.properties.number))], NUMBERS);
  for (const { properties: p, geometry } of LINES) {
    assert.equal(p.status, 'accepted', String(p.number));
    assert.ok(p.source && p.place && ['high', 'medium'].includes(p.confidence), String(p.number));
    assert.equal(geometry.type, 'LineString');
  }
  assert.deepEqual([...new Set(APPLIED.moved.map((m) => m.number))], NUMBERS);
});

test('ground moves only between the wards each place names, and only those wards changed', () => {
  /** @type {Set<string>} */
  const named = new Set();
  for (const m of APPLIED.moved) {
    const wards = LINES.filter((l) => l.properties.number === m.number).flatMap((l) => l.properties.wards.map(([w]) => w));
    assert.ok(wards.includes(m.from) && wards.includes(m.to), `${m.number}: ${m.from} to ${m.to}`);
    named.add(m.from).add(m.to);
  }
  assert.deepEqual([...new Set(APPLIED.changed.wards.map((r) => r.name))].sort(), [...named].sort());
});

test('what some shapes lose others gain, to a hundredth of a hectare a map', () => {
  for (const [layer, rows] of Object.entries(APPLIED.changed)) {
    const sum = rows.reduce((t, r) => t + r.area_km2_after - r.area_km2_before, 0);
    assert.ok(Math.abs(sum) < 0.0021, `${layer}: ${sum} km2`);
  }
  assert.deepEqual(APPLIED.changed.districts.map((r) => r.name).sort(), ['ANTRIM', 'BELFAST', 'LISBURN', 'NEWTOWNABBEY']);
});

test('the three layers and downloads are the files with the lines in', () => {
  const layers = read('render/metadata/maps-test.json').layers;
  const maps = read('data/database/maps.json').maps;
  const labels = read('data/database/label-points.json').layers;
  for (const [id, count] of /** @type {[string, number][]} */ ([['wards-1972', 526], ['deas-1972', 98], ['lgd-1972', 26]])) {
    const layer = layers.find((/** @type {{ id: string }} */ l) => l.id === `${id}-vector`);
    for (const url of [layer.tileUrl, layer.tilePackage.r2Key, layer.labelPointsUrl, layer.sourceFile]) assert.match(url, new RegExp(DATE), id);
    assert.match(maps.find((/** @type {{ id: string }} */ m) => m.id === id).files.fgb, new RegExp(`_1972_${DATE}\\.fgb$`));
    assert.equal(labels[`${id}-vector`].features, count);
    assert.equal(labels[`${id}-vector`].source, layer.sourceFile);
  }
});

test('the wards, areas and districts maps carry no AI label, and still cite what the lines came from (owner, 25 Dec 2026)', () => {
  const maps = read('data/database/maps.json').maps;
  const refs = (/** @type {string} */ id) => maps.find((/** @type {{ id: string }} */ m) => m.id === id).references;
  for (const id of ['wards-1972', 'deas-1972', 'lgd-1972']) assert.doesNotMatch(JSON.stringify(refs(id)), /\bAI\b/, id);
  const labels = refs('wards-1972').map((/** @type {{ label: string }} */ r) => r.label).join('\n');
  for (const source of ['Local Government District maps', 'Wards (1993)', '1:50,000 Transport', 'River Segments']) assert.ok(labels.includes(source), source);
});
