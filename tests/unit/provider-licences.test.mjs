// Standing licences by provider (owner decision D1, 29 Nov 2026): a map with no licence of its own
// takes its source map's, or its providers' standing licence (scripts/lib/provider-licences.mjs,
// data/database/provider-licences.json), and a map whose sources disagree gets none.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { licenceKey, licenceResolver, linkedHosts } from '../../scripts/lib/provider-licences.mjs';
import { catalogueLicenceResolver, mapRights } from '../../scripts/lib/map-licence.mjs';
import { renderStanding } from '../../scripts/build/build-licence-page.mjs';

/** @type {import('../../scripts/lib/provider-licences.mjs').StandingTable} */
const TABLE = {
  providers: [
    { id: 'osni', names: ['OSNI'], licence: 'Open Government Licence v3.0', sourceHosts: ['opendatani.gov.uk'] },
    { id: 'te', names: ['Tailte Éireann'], licence: 'CC BY 4.0', sourceHosts: ['data.gov.ie'] },
    { id: 'paddy', names: ['Paddy Matthews'], licence: 'CC BY 4.0' },
    { id: 'scott', names: ['Scott Moore'], licence: 'CC BY-SA 4.0' },
  ],
};
const ODNI = [{ url: 'https://admin.opendatani.gov.uk/dataset/x' }];

/** @param {Record<string, unknown>[]} maps */
const resolverOf = (maps) => licenceResolver(TABLE, new Map(maps.map((m) => [String(m.id), m])));

test("the map's own licence always wins", () => {
  const resolve = resolverOf([]);
  assert.deepEqual(resolve({ id: 'a', licence: 'CC BY-SA 4.0', provider: ['OSNI'], references: ODNI }), { licence: 'CC BY-SA 4.0', basis: 'own', entries: [] });
  assert.equal(resolve({ id: 'b', license: 'OGL v3.0', provider: ['Scott Moore'] }).licence, 'OGL v3.0');
});

test("a provider's standing licence applies only to a map from its open data", () => {
  const resolve = resolverOf([]);
  assert.deepEqual(resolve({ id: 'a', provider: ['OSNI'], references: ODNI }), { licence: 'Open Government Licence v3.0', basis: 'standing', entries: ['osni'] });
  assert.deepEqual(resolve({ id: 'b', provider: ['OSNI'], references: [{ url: 'https://www.legislation.gov.uk/x' }] }),
    { licence: null, reason: 'not-from-portal', providers: ['OSNI'] });
  // A person's entry has no hosts: it applies to every map of theirs.
  assert.equal(resolve({ id: 'c', provider: ['Paddy Matthews'] }).licence, 'CC BY 4.0');
  assert.deepEqual(resolve({ id: 'd', provider: ['Parlconst.org'] }), { licence: null, reason: 'not-in-table', providers: ['Parlconst.org'] });
  assert.deepEqual(resolve({ id: 'e' }), { licence: null, reason: 'no-provider', providers: [] });
});

test('providers or credited sources under different licences are listed, not chosen for', () => {
  const resolve = resolverOf([]);
  assert.deepEqual(resolve({ id: 'a', provider: ['OSNI', 'Tailte Éireann'], references: [...ODNI, { url: 'https://data.gov.ie/dataset/y' }] }),
    { licence: null, reason: 'mixed', providers: ['OSNI', 'Tailte Éireann'], licences: ['Open Government Licence v3.0', 'CC BY 4.0'] });
  const credited = resolve({ id: 'b', provider: ['Scott Moore'], sourceCredits: ["Derived from Paddy Matthews' maps"] });
  assert.equal(credited.licence, null);
  assert.equal('reason' in credited && credited.reason, 'mixed');
  // Two spellings of one licence agree.
  assert.equal(licenceKey('OGL v3.0'), licenceKey('Open Government Licence v3.0'));
});

test("a derived edition takes its source map's licence, unless its own providers disagree", () => {
  const resolve = resolverOf([
    { id: 'src', provider: ['OSNI'], references: ODNI },
    { id: 'own', licence: 'CC BY 4.0', provider: ['Parlconst.org'] },
    { id: 'loop-a', cloneOf: 'loop-b' }, { id: 'loop-b', cloneOf: 'loop-a' },
  ]);
  assert.deepEqual(resolve({ id: 'c1', provider: ['OSNI'], cloneOf: 'src' }), { licence: 'Open Government Licence v3.0', basis: 'derived', entries: ['osni'] });
  assert.equal(resolve({ id: 'c2', provider: ['Parlconst.org'], cloneOf: 'own' }).licence, 'CC BY 4.0');
  const mixed = resolve({ id: 'c3', provider: ['Scott Moore'], cloneOf: 'src' });
  assert.equal('reason' in mixed && mixed.reason, 'mixed');
  assert.equal(resolve({ id: 'loop-a', cloneOf: 'loop-b' }).licence, null);
});

test('linkedHosts reads references, downloads and source downloads, at any depth', () => {
  assert.deepEqual([...linkedHosts({ references: [{ url: 'https://A.example/x' }], downloads: { fgb: 'https://b.example/y' }, sourceDownloads: ['not a url', 'http://c.example'] })],
    ['a.example', 'b.example', 'c.example']);
});

test("the table: every entry is well formed, and cites the publisher's statement", () => {
  const table = JSON.parse(readFileSync('data/database/provider-licences.json', 'utf8'));
  const { providers } = JSON.parse(readFileSync('data/database/providers.json', 'utf8'));
  const known = new Set(providers.map((/** @type {{ name: string }} */ p) => p.name));
  const seen = new Set();
  for (const entry of table.providers) {
    assert.match(entry.id, /^[a-z0-9-]+$/);
    assert.ok(['CC BY 4.0', 'CC BY-SA 4.0', 'Open Government Licence v3.0'].includes(entry.licence), `${entry.id}: ${entry.licence}`);
    assert.ok(entry.citations?.length, `${entry.id} cites nothing`);
    for (const name of entry.names) {
      assert.ok(!seen.has(name), `${name} is in two entries`);
      seen.add(name);
      assert.ok(known.has(name), `${name} is not a provider name of data/database/providers.json`);
    }
    // A public body's entry applies only where the map comes from its open data.
    if (entry.citations.some((/** @type {{ url?: string }} */ c) => c.url)) assert.ok(entry.sourceHosts?.length, `${entry.id} has no sourceHosts`);
  }
});

test('on the catalogue: a resolved licence links its row of the table; own licences are unchanged', () => {
  const { maps } = JSON.parse(readFileSync('data/database/maps.json', 'utf8'));
  const resolve = catalogueLicenceResolver(maps);
  let standing = 0;
  for (const map of maps) {
    const rights = mapRights(map, resolve);
    if (map.licence || map.license) assert.equal(rights.licenceBasis, 'own', map.id);
    if (rights.licenceBasis === 'standing') {
      standing += 1;
      assert.match(/** @type {{ page: string }} */ (rights.licence).page, /^\/pages\/licence#(standing-[a-z0-9-]+|rights-[a-z0-9.-]+)$/);
    }
  }
  assert.ok(standing > 300, `only ${standing} maps take a standing licence`);
});

test('the Licence page table has a row per entry, each with its id and links', () => {
  const html = renderStanding({ asOf: '2026-11-29', providers: [{ id: 'osni', names: ['OSNI', 'A & B'], licence: 'Open Government Licence v3.0', appliesTo: 'Open data', citations: [{ label: 'Terms', url: 'https://example.org/t' }, { label: 'Owner' }], checked: '2026-11-29' }] });
  assert.match(html, /<tr id="standing-osni"><th scope="row">OSNI, A &amp; B<\/th>/);
  assert.match(html, /href="https:\/\/www\.nationalarchives\.gov\.uk\/doc\/open-government-licence\/version\/3\/"/);
  assert.match(html, /<a href="https:\/\/example\.org\/t"[^>]*>Terms<\/a>; Owner \(checked 2026-11-29\)/);
});
