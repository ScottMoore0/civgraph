/**
 * System accounts are not publishers (owner, 29 Nov 2026): packages/core/src/publisher-accounts.mjs,
 * read against the two publisher registries.
 *
 *   node --test tests/unit/publisher-accounts.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { accountNames, displayPublishers, isSystemAccount, publisherIndex, recordWithoutAccounts, runTogetherKey, withoutNames } from '@civgraph/core/publisher-accounts.mjs';

/** The names the rule caught in the sources and maps of 29 Nov 2026 (the landing note lists them). */
const ACCOUNTS = [
  'Megan.Ryan_DAERANI', 'ScottMoore0', 'MetOffice_data', 'DAERA_OpenContent', 'NPWS_Ireland', 'edelaney05_QueensUB',
  'Gemma.McNickle_QueensUB', 'geohive_curator', 'nms.data_heritagedata', 'cmcveigh_wildlifetrusts', 'c.graham_QueensUB',
  'Kerrie.Norton_DFCGIS', 'Esri_Ireland_Content', 'mm.tcleary', 'NPWSAdmin_dahg', 'sgray_wildlifetrusts',
  'GSIAdministrator', 'SpatialNIAdmin', 'TailteEireannMapGenie', 'EuropeanEnvironmentAgency', 'RiversAgency', 'OpenDataNI',
  'Local source staging', 'Local standalone source', 'EONI standalone',
];
const NAMES = [
  'CSO', 'data.gov.ie', 'Dublinked.ie', 'geodata.gov.ie', 'election.demon.co.uk', 'Tailte/OSI/data.gov.ie', 'Tusla', 'Teagasc',
  'SOLAS', 'NPWS', 'ESB', 'AccessNI', 'ElectionsNI', 'Coillte', 'Wikipedia', 'DfI', 'Some Local Society', 'Met Éireann',
];

const registries = () => {
  const providers = loadRegistry('providers');
  const attribution = JSON.parse(readFileSync('data/database/providers.json', 'utf8'));
  return publisherIndex([
    ...providers.providers.map((/** @type {{ name: string, full: string, aliases?: string[] }} */ p) => ({ name: p.name, spellings: [p.full, ...(p.aliases || [])] })),
    ...(attribution.providers || []).map((/** @type {{ name: string, aliases?: string[] }} */ d) => ({ name: d.name, spellings: d.aliases || [] })),
  ]);
};

test('the rule: logins, administrator accounts, words run together and staging placeholders', () => {
  for (const name of ACCOUNTS) assert.equal(isSystemAccount(name), true, name);
  for (const name of NAMES) assert.equal(isSystemAccount(name), false, name);
  assert.equal(isSystemAccount(''), false);
  assert.equal(isSystemAccount(null), false);
});

test('a registered name is never an account, whatever its spelling', () => {
  const index = registries();
  // OpenTopography is a registered name the run-together rule would catch: the registry wins.
  for (const name of index.known) assert.deepEqual(displayPublishers([name], index), [name], name);
});

test('a record keeps its real publishers; an account that spells a registered one is that one', () => {
  const index = publisherIndex([{ name: 'Open Data NI', spellings: ['OpenData NI'] }, { name: 'DAERA / Open Data NI' }]);
  assert.equal(runTogetherKey('Open Data NI'), 'opendatani');
  assert.deepEqual(displayPublishers(['Megan.Ryan_DAERANI', 'DAERA / Open Data NI'], index), ['DAERA / Open Data NI']);
  assert.deepEqual(displayPublishers(['OpenDataNI'], index), ['Open Data NI']);
  assert.deepEqual(displayPublishers(['SpatialNIAdmin'], index), []);
  assert.deepEqual(displayPublishers(['Kildare County Council ', 'Kildare County Council'], index), ['Kildare County Council']);
  assert.deepEqual(displayPublishers('Some Local Society', index), ['Some Local Society']);
});

test("an account's name leaves the texts Browse shows with the record", () => {
  assert.equal(withoutNames('Feature Service / SpatialNIAdmin / conversion candidate', ['SpatialNIAdmin']), 'Feature Service / conversion candidate');
  assert.equal(withoutNames('NPWS_Ireland: ALEW - Woodland', ['NPWS_Ireland']), 'ALEW - Woodland');
  assert.equal(withoutNames('ALEW is a Feature Service item, owned by NPWS_Ireland. Best conversion source.', ['NPWS_Ireland']), 'Best conversion source.');
  assert.equal(withoutNames('NPWS woodland', ['NPWS_Ireland']), 'NPWS woodland');
  const index = publisherIndex([{ name: 'NPWS' }]);
  const record = {
    provider: ['NPWS_Ireland', 'NPWS'], subtitle: 'Feature Service / NPWS_Ireland / conversion candidate',
    shortCitation: 'NPWS_Ireland: ALEW', keywords: ['Woodland', 'NPWS_Ireland', 'NPWS'], title: 'ALEW',
  };
  const out = recordWithoutAccounts(record, index);
  assert.deepEqual(out, { provider: ['NPWS'], subtitle: 'Feature Service / conversion candidate', shortCitation: 'ALEW', keywords: ['Woodland', 'NPWS'], title: 'ALEW' });
  assert.deepEqual(record.provider, ['NPWS_Ireland', 'NPWS'], 'the input is not changed');
  const plain = { provider: ['NPWS'], title: 'x' };
  assert.equal(recordWithoutAccounts(plain, index), plain, 'a record with no account is the same object');
});

test("another record's account named in a merged record's text goes too", () => {
  const index = publisherIndex([{ name: 'Electoral Office for Northern Ireland' }]);
  const records = [{ provider: ['EONI standalone'] }, { provider: ['Electoral Office for Northern Ireland'] }, { provider: 'SpatialNIAdmin' }];
  const accounts = accountNames(records, index);
  assert.deepEqual(accounts, ['EONI standalone', 'SpatialNIAdmin']);
  const merged = { provider: ['Electoral Office for Northern Ireland'], description: '1 related source row is staged; provider: EONI standalone; formats: GEOJSON.' };
  assert.equal(recordWithoutAccounts(merged, index, accounts).description, '1 related source row is staged; formats: GEOJSON.');
  assert.equal(recordWithoutAccounts(records[1], index, accounts), records[1]);
});
