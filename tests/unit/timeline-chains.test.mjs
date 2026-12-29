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
  const bad = [...chains].flatMap(([id, ids]) => ids.filter((x) => hidden.has(x)).map((x) => `${id}: ${x}`));
  assert.deepEqual(bad, []);
});

test('every map on a timeline is in a row of the catalogue, as a map or as one to be added', () => {
  /** @type {{ members: { id: string }[], todo?: { id: string }[] }[]} */
  const series = read('data/catalogue/catalogue.json').series;
  const listed = new Set(series.flatMap((s) => [...s.members, ...(s.todo || [])].map((m) => m.id)));
  const bad = [...chains].flatMap(([id, ids]) => ids.filter((x) => !listed.has(x)).map((x) => `${id}: ${x}`));
  assert.deepEqual(bad, []);
});

test('the timeline does not pass over a map the catalogue draws', () => {
  // The slider leaves out a map by its placeholder flag or by a search word. The 1 Apr 1944 electoral
  // divisions kept the word "placeholder" after they were drawn, and were never a stop.
  /** @type {Record<string, { status?: string }>} */
  const drawn = read('data/catalogue/catalogue.json').maps;
  const words = ['placeholder', 'to-be-added', 'to be added'];
  const bad = maps.maps
    .filter((/** @type {{ id: string }} */ m) => drawn[m.id] && drawn[m.id]?.status !== 'placeholder')
    .filter((/** @type {{ placeholder?: unknown, keywords?: unknown[] }} */ m) => m.placeholder || (m.keywords || []).some((k) => words.includes(String(k).trim().toLowerCase())))
    .map((/** @type {{ id: string }} */ m) => m.id);
  assert.deepEqual(bad, []);
  assert.ok(chains.get('roi-electoral-divisions')?.includes('eds-roi-1944'));
});

test('a timeline has two dates or more', () => {
  const dates = new Map(maps.maps.map((/** @type {{ id: string, date?: string }} */ m) => [m.id, m.date]));
  assert.deepEqual([...chains].filter(([, ids]) => new Set(ids.map((x) => dates.get(x)).filter(Boolean)).size < 2).map(([id]) => id), []);
});

test('a map is on one timeline at most', () => {
  const seen = new Map();
  for (const [id, ids] of chains) for (const x of ids) { assert.ok(!seen.has(x), `${x} is on ${seen.get(x)} and ${id}`); seen.set(x, id); }
});

test('the 1915 counties are not joined to the Administrative Areas, nor the CSO divisions to the legal ones', () => {
  assert.ok(!chains.get('local-govt')?.includes('counties-county-boroughs-1915'));
  assert.ok(!chains.get('roi-electoral-divisions')?.some((id) => ['eds-2006', 'eds-2022'].includes(id)));
  assert.deepEqual(chains.get('cso-electoral-divisions'), ['eds-2022', 'eds-2006']);
  assert.deepEqual(chains.get('ni-elbs'), ['elb-1993', 'elb-1984', 'elb-1973']);
});

test('the coastline from the OSNI orthophotos is a timeline of 13 years, on the slider and in the render copy', () => {
  // The chain named its maps by `mapIds`, which the slider does not read, so it was never offered
  // (approved by the owner, 26 Dec 2026).
  const years = [2003, 2004, 2005, 2006, 2007, 2008, 2009, 2012, 2014, 2016, 2017, 2019, 2020];
  const ids = years.map((year) => `osni-ortho-coverage-${year}`);
  assert.deepEqual([...(chains.get('osni-ortho-coverage') || [])].sort(), ids);
  assert.deepEqual(maps.timeSeriesChains.flatMap((/** @type {{ id: string, segments: { mapIds?: string[] }[] }} */ c) => c.segments.filter((s) => s.mapIds).map(() => c.id)), []);
  const render = read('render/metadata/maps-test.json').timeSeriesChains.find((/** @type {{ id: string }} */ c) => c.id === 'osni-ortho-coverage');
  assert.deepEqual(ids.filter((id) => !JSON.stringify(render).includes(id)), []);
  // Lines have no areas to compare, so none of its steps is in the change index.
  assert.deepEqual(Object.keys(read('data/timeline-changes/index.json').pairs).filter((id) => id.includes('ortho-coverage')), []);
});

test('the timelines are those of Phelim Birch\'s list, as he amended it on 28 Dec 2026', () => {
  // Northern Ireland's constituencies are no longer joined to Westminster's. The Republic's settlements are the
  // 2011 map alone, so have no timeline; Northern Ireland's are named as their row is.
  assert.equal(chains.has('settlements'), false);
  const named = new Map(maps.timeSeriesChains.map((/** @type {{ id: string, name: string }} */ c) => [c.id, c.name]));
  assert.equal(named.get('ni-settlements'), 'Settlement Development Limits');
  // One row, three timelines: a level each, of that level's six editions (five for level 1), without copies of a file.
  const row = read('data/catalogue/catalogue.source.json').series.find((/** @type {{ id: string }} */ s) => s.id === 'census-nuts-2-regions');
  for (const level of [1, 2, 3]) {
    assert.equal(named.get(`nuts-${level}`), `NUTS Regions (NUTS ${level})`);
    const editions = row.members.filter((/** @type {string} */ id) => row.units[id] === `NUTS ${level} Regions` && !row.variantOf[id]);
    assert.deepEqual([...(chains.get(`nuts-${level}`) || [])].sort(), editions.sort());
    assert.equal(editions.length, level === 1 ? 5 : 6);
  }
  // Each step has its changes, months being dates too (settlements of 2014-11).
  const pairs = read('data/timeline-changes/index.json').pairs;
  assert.ok(pairs['settlements-2005__settlements-2015']);
  assert.equal(Object.keys(pairs).filter((id) => id.startsWith('nuts-')).length, 14);
  assert.deepEqual(chains.get('ni-settlements'), ['settlements-2015', 'settlements-2005']);
  const parliamentary = maps.timeSeriesChains.find((/** @type {{ id: string }} */ c) => c.id === 'parliamentary');
  assert.deepEqual(parliamentary.segments.map((/** @type {{ column: string }} */ s) => s.column), ['UK Parliament', 'Dáil Éireann']);
  assert.equal(chains.get('ni-constituencies')?.length, 10);
  assert.ok(!chains.get('ni-constituencies')?.some((id) => id.startsWith('pc-')));
  for (const id of ['local-authorities-1920-10-04', 'local-authorities-1915']) assert.ok(chains.get('pre-partition-counties')?.includes(id));
  for (const id of ['roi-lea-2019', 'roi-lea-2014', 'roi-lea-2008']) assert.ok(chains.get('roi-local-electoral-areas')?.includes(id));
  // Every bus stop map held is on it: the map of November 2026, once it lands, must be named in the class too.
  const stops = maps.maps.filter((/** @type {{ id: string }} */ m) => /^translink-bus-stops-/.test(m.id)).map((/** @type {{ id: string }} */ m) => m.id);
  assert.deepEqual([...(chains.get('ni-bus-stops') || [])].sort(), stops.sort());
});
