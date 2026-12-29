// A place page's other names, and the county and barony it lies in (packages/core/src/place-fields.mjs):
// the field a value came from decides which it is, and capitals take the site's casing rule.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { PLACE_FIELDS, indexNames, placeFacts } from '@civgraph/core/place-fields.mjs';
import { titleCaseCaps } from '@civgraph/core/place-name-case.mjs';
import { placeBody } from '@civgraph/ui/templates/records/place.js';

const TOWNLANDS = 'osni-open-data-50k-boundaries-townlands';
const readJson = (/** @type {string} */ file) => JSON.parse(readFileSync(file, 'utf8'));
const indexOf = (/** @type {string} */ map) => readJson(`render/metadata/feature-indexes/${map}-vector.json`);

/** One townland as its index gives it. @param {string} townland @param {string} county @param {string} barony */
function townlandFacts(townland, county, barony) {
  const fields = ['TOWNLAND', 'CO_NAME', 'BAR_NAME'];
  /** @type {Record<string, string>} */
  const row = { TOWNLAND: townland, CO_NAME: county, BAR_NAME: barony };
  return placeFacts(TOWNLANDS, { nameFields: fields }, indexNames(fields, (field) => row[field] || ''));
}

test('the county and barony a townland lies in are not other names for it', () => {
  assert.deepEqual(townlandFacts('Ballyquintin', 'DOWN', 'UPPER ARDS'), { names: ['Ballyquintin'], within: { county: 'Down', barony: 'Upper Ards' } });
});

test('the field decides, not the text: a townland called like its county or barony, and a blank field', () => {
  assert.deepEqual(townlandFacts('Armagh', 'ARMAGH', 'ARMAGH'), { names: ['Armagh'], within: { county: 'Armagh', barony: 'Armagh' } });
  assert.deepEqual(townlandFacts('Antrim', '', 'UPPER ANTRIM'), { names: ['Antrim'], within: { barony: 'Upper Antrim' } });
  assert.deepEqual(townlandFacts('Clarbane', 'ARMAGH', ''), { names: ['Clarbane'], within: { county: 'Armagh' } });
});

test('Belfast is no county: the barony says which, or none is shown', () => {
  assert.deepEqual(townlandFacts('Strandtown', 'BELFAST', 'LOWER CASTLEREAGH').within, { county: 'Down', barony: 'Lower Castlereagh' });
  assert.deepEqual(townlandFacts('Ballymacarret', 'BELFAST', 'BELFAST').within, { barony: 'Belfast' });
  assert.deepEqual(townlandFacts('Legoniel', 'BELFAST', 'UPPER BELFAST').within, { county: 'Antrim', barony: 'Upper Belfast' });
  const index = indexOf(TOWNLANDS);
  const within = index.items.filter((/** @type {any} */ item) => item.aliases[1] === 'BELFAST').map((/** @type {any} */ item) => placeFacts(TOWNLANDS, index, item).within.county);
  assert.equal(within.length, 32);
  assert.equal(within.filter((/** @type {string | undefined} */ county) => county === 'Down').length, 11);
  assert.equal(within.filter((/** @type {string | undefined} */ county) => county === undefined).length, 21);
});

test('a settlement code and a web address are not names', () => {
  assert.deepEqual(placeFacts('tailte-settlements-generalised-20m', { nameFields: ['SETTL_NAME', 'SETTLEMENT'] }, { aliases: ['Donegal', '33004'] }), { names: ['Donegal'], within: {} });
  const barony = { aliases: ['Oneilland East', 'Clanbrassil', 'Placenamesni.org', 'Armagh'], nameFields: [0, 3, 4, 5] };
  assert.deepEqual(placeFacts('baronies-all-island', indexOf('baronies-all-island'), barony), { names: ['Oneilland East', 'Clanbrassil'], within: { county: 'Armagh' } });
});

test('an index that does not say its fields gives every value as a name', () => {
  assert.deepEqual(placeFacts(TOWNLANDS, {}, { aliases: ['A', 'B'] }), { names: ['A', 'B'], within: {} });
});

test('every map Browse takes places from is listed, its index says its fields, and each field has a role', () => {
  const catalogue = readJson('data/catalogue/catalogue.json');
  const series = new Map(catalogue.series.map((/** @type {any} */ s) => [s.id, s]));
  const used = new Set();
  for (const id of ['counties', 'settlements', 'civil-parishes', 'townlands']) {
    for (const seriesId of catalogue.subjects.find((/** @type {any} */ s) => s.id === id)?.series || []) {
      const s = series.get(seriesId);
      const map = [s?.placesFrom, ...[...(s?.members || []), ...(s?.local || [])].map((m) => m.id)].filter(Boolean).find((m) => existsSync(`render/metadata/feature-indexes/${m}-vector.json`));
      if (map) used.add(map);
    }
  }
  assert.ok(used.size >= 6);
  for (const map of used) {
    const roles = PLACE_FIELDS[map];
    assert.ok(roles, `${map}: say what each of its fields is in PLACE_FIELDS`);
    const index = indexOf(map);
    assert.ok(index.nameFields?.length, `${map}: its index does not say its fields`);
    for (const field of index.nameFields) assert.ok(roles[field], `${map}: ${field} has no role`);
    for (const item of index.items) {
      assert.equal(item.aliases.length, (item.nameFields || index.nameFields).length, `${map} ${item.id}`);
      assert.ok(placeFacts(map, index, item).names.length, `${map} ${item.id}: no name of its own`);
    }
  }
});

test('initials keep their capitals: N.W. Liberties, never N.w.', () => {
  assert.equal(titleCaseCaps('N.W. LIBERTIES OF LONDONDERRY'), 'N.W. Liberties of Londonderry');
  assert.equal(titleCaseCaps('N.E. LIBERTIES of COLERAINE'), 'N.E. Liberties of Coleraine');
  assert.equal(titleCaseCaps("ST. MARY'S NO. 2"), "St. Mary's No. 2");
});

test('the page shows the barony and county in the box, not under Also known as, nor as alternate names', () => {
  const { body, jsonLd } = placeBody({ slug: 'x-1', title: 'Abbeyfeale', kind: 'Civil Parishes', aliases: ['Mainistir na Féile'], barony: 'Upper Ards', county: 'Limerick' });
  const text = String(body);
  const header = text.slice(0, text.indexOf('<aside'));
  assert.ok(header.includes('Mainistir na Féile') && !header.includes('Limerick') && !header.includes('Upper Ards'));
  assert.match(text, /<dt>Barony<\/dt>\s*<dd>Upper Ards<\/dd>/);
  assert.match(text, /<dt>County<\/dt>\s*<dd>Limerick<\/dd>/);
  assert.ok(!text.includes('Province'));
  assert.deepEqual(/** @type {any} */ (jsonLd)['alternateName'], ['Mainistir na Féile']);
});
