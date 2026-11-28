/**
 * The catalogue's filter box as pure derivations (packages/map/src/catalogue/filter-model.mjs;
 * owner, 28 Nov 2026): the Provider list's order and its controls, the count line's wording, and
 * the series and maps it counts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROVIDER_ORDER, filteredLine, nextProviderOrder, providerOrderOf, shelfTotals, sortProviders, yearsPhrase } from '@civgraph/map/catalogue/filter-model.mjs';

/** @param {string} id @param {number} count @param {string} [listed] */
const choice = (id, count, listed = id) => ({ id, full: listed, short: id.toUpperCase(), listed, jurisdiction: '', count, chosen: false });
const LIST = [choice('osni', 21, 'Ordnance Survey'), choice('tailte', 26, 'Tailte Éireann'), choice('cso', 11, 'Central Statistics Office'), choice('bcni', 11, 'Boundary Commission')];
const ids = (/** @type {Array<{ id: string }>} */ list) => list.map((p) => p.id);

test('the list opens most credited first; equal counts keep their names in order', () => {
  assert.deepEqual(DEFAULT_PROVIDER_ORDER, { by: 'count', dir: 'desc' });
  assert.deepEqual(ids(sortProviders(LIST, DEFAULT_PROVIDER_ORDER)), ['tailte', 'osni', 'bcni', 'cso']);
  assert.deepEqual(ids(sortProviders(LIST, { by: 'count', dir: 'asc' })), ['bcni', 'cso', 'osni', 'tailte']);
});

test('by name it orders the name the list shows (the name beside a jurisdiction chip), either way round', () => {
  assert.deepEqual(ids(sortProviders(LIST, { by: 'name', dir: 'asc' })), ['bcni', 'cso', 'osni', 'tailte']);
  assert.deepEqual(ids(sortProviders(LIST, { by: 'name', dir: 'desc' })), ['tailte', 'osni', 'cso', 'bcni']);
  // The list passed in is left as it was.
  assert.deepEqual(ids(LIST), ['osni', 'tailte', 'cso', 'bcni']);
});

test("the order's controls: a new key starts its natural way round; the arrow turns it round", () => {
  const byName = nextProviderOrder(DEFAULT_PROVIDER_ORDER, 'by-name');
  assert.deepEqual(byName, { by: 'name', dir: 'asc' });
  assert.deepEqual(nextProviderOrder(byName, 'flip'), { by: 'name', dir: 'desc' });
  assert.deepEqual(nextProviderOrder({ by: 'name', dir: 'desc' }, 'by-count'), { by: 'count', dir: 'desc' });
  assert.deepEqual(nextProviderOrder(DEFAULT_PROVIDER_ORDER, 'flip'), { by: 'count', dir: 'asc' });
  // The key already chosen, chosen again, changes nothing.
  assert.equal(nextProviderOrder(byName, 'by-name'), byName);
});

test('a stored order is checked: anything else is the default', () => {
  assert.deepEqual(providerOrderOf(undefined), DEFAULT_PROVIDER_ORDER);
  assert.deepEqual(providerOrderOf('count'), DEFAULT_PROVIDER_ORDER);
  assert.deepEqual(providerOrderOf({ by: 'size', dir: 'up' }), DEFAULT_PROVIDER_ORDER);
  assert.deepEqual(providerOrderOf({ by: 'name' }), { by: 'name', dir: 'asc' });
  assert.deepEqual(providerOrderOf({ by: 'name', dir: 'desc' }), { by: 'name', dir: 'desc' });
});

test('the count line: the owner\'s wording with years; Where and Provider named when set', () => {
  assert.equal(yearsPhrase(1900, 1950), 'between 1900 and 1950');
  assert.equal(yearsPhrase(1900, null), 'from 1900 on');
  assert.equal(yearsPhrase(null, 1950), 'up to 1950');
  assert.equal(yearsPhrase(1921, 1921), 'in 1921');
  assert.equal(yearsPhrase(null, null), '');
  assert.equal(filteredLine({ series: 12, maps: 40 }, { from: 1900, to: 1950 }), '12 series, 40 maps currently filtered between 1900 and 1950.');
  assert.equal(filteredLine({ series: 1, maps: 1 }, { scope: 'NI', from: null, to: null }), '1 series, 1 map currently filtered to NI.');
  assert.equal(filteredLine({ series: 5, maps: 9 }, { providers: ['OSNI'], from: null, to: null }), '5 series, 9 maps currently filtered from OSNI.');
  assert.equal(filteredLine({ series: 5, maps: 9 }, { providers: ['OSNI', 'LPS'], from: null, to: null }), '5 series, 9 maps currently filtered from OSNI or LPS.');
  assert.equal(filteredLine({ series: 5, maps: 9 }, { scope: 'ROI', providers: ['CSO', 'TÉ', 'OSI'], from: 1990, to: null }), '5 series, 9 maps currently filtered to ROI, from 3 providers, from 1990 on.');
  assert.equal(filteredLine({ series: 2, maps: 3 }, { from: null, to: null }), '2 series, 3 maps currently filtered.');
});

test('the counts: series per shelf, and every map a row can add (council maps too), or only those kept', () => {
  const shelves = [
    { count: 2, subjects: [{ series: [{ members: [{ id: 'a' }, { id: 'b' }] }, { members: [{ id: 'c' }], local: [{ id: 'd' }] }] }] },
    { count: 1, subjects: [{ series: [{ members: [{ id: 'e' }] }] }] },
  ];
  assert.deepEqual(shelfTotals(shelves), { series: 3, maps: 5 });
  assert.deepEqual(shelfTotals(shelves, (id) => id !== 'b' && id !== 'd'), { series: 3, maps: 3 });
  assert.deepEqual(shelfTotals([]), { series: 0, maps: 0 });
});
