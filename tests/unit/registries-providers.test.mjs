/**
 * The providers registry (data/registries/providers.json) and the catalogue's Provider filter
 * (packages/map/src/catalogue/row-model.mjs): every provider string the catalogue credits has an
 * entry, an entry's body is in the attribution registry (data/database/providers.json), distinct
 * bodies stay apart, and the filter's counts and test (Phelim Birch's notes, owner-approved 19 Nov 2026).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRegistry, registryErrors } from '@civgraph/registries/index.mjs';
import { browserProviders } from '@civgraph/registries/providers.mjs';
import { passesProviders, providerCounts, providerIndex, rowProviderIds } from '@civgraph/map/catalogue/row-model.mjs';
import { PROVIDERS, shortProvider } from '@civgraph/map/catalogue/util.js';

const read = (/** @type {string} */ p) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const registry = loadRegistry('providers');
const catalogue = read('data/catalogue/catalogue.json');

test('every provider the catalogue credits (rows and maps) has an entry, and every entry is credited', () => {
  const { idOf } = providerIndex(browserProviders(registry).providers);
  const credited = new Set();
  for (const s of catalogue.series) for (const p of s.provider || []) credited.add(p);
  for (const m of Object.values(catalogue.maps)) for (const p of /** @type {{ provider?: string[] }} */ (m).provider || []) credited.add(p);
  // A hidden map's old link still opens it, with its credit ("Copernicus DEM", on the hill domains).
  const hidden = new Set(read('data/catalogue/catalogue.source.json').hidden.map((/** @type {{ id: string }} */ h) => h.id));
  for (const m of read('data/database/maps.json').maps) if (hidden.has(m.id)) for (const p of [m.provider || []].flat()) if (idOf.has(p)) credited.add(p);
  assert.deepEqual([...credited].filter((p) => !idOf.has(p)), [], 'add these to data/registries/providers.json');
  assert.deepEqual([...idOf.keys()].filter((n) => !credited.has(n)), [], 'entries the catalogue no longer credits');
});

test("an entry's body is in the attribution registry, and the same body is never two entries", () => {
  const bodies = new Set(read('data/database/providers.json').providers.map((/** @type {{ id: string }} */ p) => p.id));
  for (const p of registry.providers) if (p.body) assert.ok(bodies.has(p.body), `${p.id}: no body ${p.body}`);
  const seen = new Map();
  for (const p of registry.providers) if (p.body) { assert.ok(!seen.has(p.body), `${p.id} and ${seen.get(p.body)} are one body`); seen.set(p.body, p.id); }
});

test('distinct bodies stay apart; only spellings of one body are merged', () => {
  const { idOf } = PROVIDERS;
  assert.equal(idOf.get('LPS'), idOf.get('Land & Property Services'));
  assert.equal(idOf.get('DfI Roads'), idOf.get('Department for Infrastructure - Roads'));
  for (const [a, b] of [['Land & Property Services', 'Land & Property Services (OSNI)'], ['Database of British and Irish Hills', 'Hill Bagging'],
    ['Copernicus', 'Copernicus DEM'], ['GSNI', 'Tellus'], ['Department for Communities', 'Department for Communities - Historic Environment Division'], ['Ordnance Survey', 'Land & Property Services (OSNI)']]) {
    assert.notEqual(idOf.get(a), idOf.get(b), `${a} / ${b}`);
  }
});

test('the registry refuses an id given twice and a string naming two entries', () => {
  const twice = { ...registry, providers: [...registry.providers, { ...registry.providers[0], name: 'Something else' }] };
  assert.ok(registryErrors('providers', twice).some((e) => /given twice/.test(e)));
  const clash = { ...registry, providers: [...registry.providers, { id: 'clash', name: 'Land & Property Services (OSNI)', full: 'x', short: 'x' }] };
  assert.ok(registryErrors('providers', clash).some((e) => /names both/.test(e)));
});

test("short names: the rows' credit lines keep the ones they had", () => {
  assert.equal(shortProvider('Tailte Éireann'), 'TÉ');
  assert.equal(shortProvider('Paddy Matthews'), 'Matthews');
  assert.equal(shortProvider('Phelim Birch'), 'Birch');
  assert.equal(shortProvider('Local Government Boundary Commission for Northern Ireland'), 'LGBC NI');
  assert.equal(shortProvider('Not a provider'), 'Not a provider');
});

test('the filter: a row passes when it credits any chosen provider; counts are rows per provider', () => {
  const { idOf } = PROVIDERS;
  const rec = (/** @type {string} */ id) => catalogue.maps[id];
  const counties = catalogue.series.find((/** @type {{ id: string }} */ s) => s.id === 'counties-counties');
  const ids = rowProviderIds(counties, rec, idOf);
  assert.ok(ids.has('osni') && ids.has('tailte'));
  assert.equal(passesProviders(ids, []), true);
  assert.equal(passesProviders(ids, ['cso', 'osni']), true);
  assert.equal(passesProviders(ids, ['cso']), false);
  assert.deepEqual([...providerCounts([new Set(['a', 'b']), new Set(['a'])])], [['a', 2], ['b', 1]]);
});

test("jurisdiction chips follow the attribution registry: NI and IE bodies carry one, others none (owner, 28 Nov 2026)", () => {
  const bodies = new Map(read('data/database/providers.json').providers.map((/** @type {{ id: string, jurisdiction?: string }} */ p) => [p.id, p.jurisdiction]));
  for (const p of registry.providers) {
    const j = p.body ? bodies.get(p.body) : undefined;
    if (j === 'NI' || j === 'IE') assert.equal(p.jurisdiction, j, `${p.id}: the attribution registry has ${j}`);
    else if (p.body) assert.equal(p.jurisdiction, undefined, `${p.id}: ${j || 'no'} jurisdiction takes no chip`);
  }
  // A name shown beside its chip drops only the jurisdiction the chip says.
  for (const p of registry.providers) {
    if (!p.filterName) continue;
    assert.ok(p.jurisdiction, `${p.id}: a filterName goes with a chip`);
    assert.ok(/Northern Ireland/.test(p.full) && !/Northern Ireland/.test(p.filterName), `${p.id}: ${p.filterName}`);
  }
  const { byId } = PROVIDERS;
  assert.deepEqual(byId.get('osni'), { id: 'osni', full: 'Land & Property Services (OSNI)', short: 'LPS (OSNI)', jurisdiction: 'NI', listed: 'Land & Property Services (OSNI)' });
  assert.equal(byId.get('tailte')?.jurisdiction, 'IE');
  assert.equal(byId.get('osm')?.jurisdiction, '');
  assert.equal(byId.get('nio')?.listed, 'Northern Ireland Office');
});

test('the Historic Environment Division is listed by its own name, keeping HED (owner, 28 Nov 2026)', () => {
  assert.deepEqual(PROVIDERS.byId.get('dfc-hed'), { id: 'dfc-hed', full: 'Historic Environment Division', short: 'HED', jurisdiction: 'NI', listed: 'Historic Environment Division' });
});

test("people are the attribution registry's individuals, and the browser slice lists them (owner's report, 28 Nov 2026)", () => {
  const bodies = new Map(read('data/database/providers.json').providers.map((/** @type {{ id: string, jurisdiction?: string }} */ p) => [p.id, p.jurisdiction]));
  for (const p of registry.providers) assert.equal(Boolean(p.person), Boolean(p.body && bodies.get(p.body) === 'individual'), `${p.id}: person follows the attribution registry`);
  assert.deepEqual(browserProviders(registry).people, registry.providers.filter((p) => p.person).map((p) => p.id));
  assert.ok(browserProviders(registry).people.includes('paddy-matthews'));
});
