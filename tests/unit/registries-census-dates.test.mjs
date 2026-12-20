// The census-dates registry: census statistics dated by census day (Phelim Birch, 8 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRegistry, registryErrors } from '@civgraph/registries/index.mjs';
import { censusDateOf } from '@civgraph/registries/census-dates.mjs';

const registry = loadRegistry('census-dates');

test('census dates: the registry passes its checks, and a census given twice or without its source does not', () => {
  assert.deepEqual(registryErrors('census-dates', registry), []);
  const bad = { ...registry, censuses: [...registry.censuses, { jurisdiction: /** @type {const} */ ('ni'), date: '2021-03-22', source: 'nobody' }] };
  assert.equal(registryErrors('census-dates', bad).length, 2);
});

test('census dates: a statistic named by its census has census day; any other keeps its year', () => {
  const of = (/** @type {string} */ name, /** @type {number | undefined} */ year, /** @type {string} */ jurisdiction) => censusDateOf(registry, { name, year, jurisdiction });
  assert.equal(of('Usual resident population (Census 2021, by LGD)', 2021, 'ni'), '2021-03-21');
  assert.equal(of('Irish speakers (Census 2022, by County)', 2022, 'roi'), '2022-04-03');
  assert.equal(of('Enumerated population (Census 1971, by 1972 Ward)', 1971, 'ni'), null, 'no date on file');
  assert.equal(of('Median price paid for a home (2022, by County)', 2022, 'roi'), null);
  assert.equal(of('Change (Census 2011 to Census 2021)', undefined, 'ni'), null);
  assert.equal(of('Population (Census 2011)', 2011, 'ireland'), null, 'two censuses, two days');
});

test('census dates: the catalogue dates its census statistics by them', () => {
  const { maps } = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
  assert.equal(maps['data-2021-population-lgd'].date, '2021-03-21');
});
