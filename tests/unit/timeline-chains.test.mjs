// The timeline steps only between maps the catalogue lists, and only where the series is one series
// (Phelim Birch, 26-30 Nov 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (/** @type {string} */ path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const maps = read('data/database/maps.json');
const classes = new Map(maps.classes.map((/** @type {{ id: string }} */ c) => [c.id, c]));
/** @type {Map<string, string[]>} */
const chains = new Map(maps.timeSeriesChains.map((/** @type {{ id: string, segments: { classIds?: string[], mapIds?: string[] }[] }} */ chain) => [
  chain.id, chain.segments.flatMap((s) => [...(s.classIds || []).flatMap((id) => classes.get(id).maps), ...(s.mapIds || [])]),
]));

test('no timeline offers a map the catalogue has taken off', () => {
  const hidden = new Set(read('data/catalogue/catalogue.source.json').hidden.map((/** @type {{ id: string }} */ h) => h.id));
  // A referendum's own maps are hidden (they are drawn as elections), all but one.
  const bad = [...chains].filter(([id]) => id !== 'referendums').flatMap(([id, ids]) => ids.filter((x) => hidden.has(x)).map((x) => `${id}: ${x}`));
  assert.deepEqual(bad, []);
});

test('a map is on one timeline at most', () => {
  const seen = new Map();
  for (const [id, ids] of chains) for (const x of ids) { assert.ok(!seen.has(x), `${x} is on ${seen.get(x)} and ${id}`); seen.set(x, id); }
});

test('the 1915 counties are not joined to the Administrative Areas, nor the CSO divisions to the legal ones', () => {
  assert.ok(!chains.get('local-govt')?.includes('counties-county-boroughs-1915'));
  assert.ok(!chains.get('roi-electoral-divisions')?.some((id) => ['eds-2006', 'eds-2022'].includes(id)));
  assert.deepEqual(chains.get('cso-electoral-divisions'), ['eds-2022', 'eds-2006']);
  assert.deepEqual(chains.get('ni-elbs'), ['elb-1993', 'elb-1984']);
});
