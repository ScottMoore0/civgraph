// Standing licences by provider (owner decision D1, 29 Nov 2026): a map with no licence of its own
// takes its source map's, or its providers' standing licence (scripts/lib/provider-licences.mjs,
// data/database/provider-licences.json). A map whose providers' licences differ is under each, part
// by part; credited sources keep their own licences, which must fit the map's (owner, 29 Nov 2026).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { licenceKey, licenceResolver, linkedAddresses, linkedHosts } from '../../scripts/lib/provider-licences.mjs';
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

/** @param {string} licence @param {string[]} providers @param {string[]} entries */
const part = (licence, providers, entries) => ({ licence, providers, entries });

/** @param {Record<string, unknown>[]} maps */
const resolverOf = (maps) => licenceResolver(TABLE, new Map(maps.map((m) => [String(m.id), m])));

test("the map's own licence always wins", () => {
  const resolve = resolverOf([]);
  assert.deepEqual(resolve({ id: 'a', licence: 'CC BY-SA 4.0', provider: ['OSNI'], references: ODNI }),
    { licence: 'CC BY-SA 4.0', basis: 'own', entries: [], parts: [part('CC BY-SA 4.0', ['OSNI'], [])], sources: [] });
  assert.equal(resolve({ id: 'b', license: 'OGL v3.0', provider: ['Scott Moore'] }).licence, 'OGL v3.0');
});

test("a provider's standing licence applies only to a map from its open data", () => {
  const resolve = resolverOf([]);
  assert.deepEqual(resolve({ id: 'a', provider: ['OSNI'], references: ODNI }),
    { licence: 'Open Government Licence v3.0', basis: 'standing', entries: ['osni'], parts: [part('Open Government Licence v3.0', ['OSNI'], ['osni'])], sources: [] });
  assert.deepEqual(resolve({ id: 'b', provider: ['OSNI'], references: [{ url: 'https://www.legislation.gov.uk/x' }] }),
    { licence: null, reason: 'not-from-portal', providers: ['OSNI'] });
  // A person's entry has no hosts: it applies to every map of theirs.
  assert.equal(resolve({ id: 'c', provider: ['Paddy Matthews'] }).licence, 'CC BY 4.0');
  assert.deepEqual(resolve({ id: 'd', provider: ['Parlconst.org'] }), { licence: null, reason: 'not-in-table', providers: ['Parlconst.org'] });
  assert.deepEqual(resolve({ id: 'e' }), { licence: null, reason: 'no-provider', providers: [] });
});

test('providers under different licences: the map is under each, part by part', () => {
  const resolve = resolverOf([]);
  assert.deepEqual(resolve({ id: 'a', provider: ['OSNI', 'Tailte Éireann', 'Paddy Matthews'], references: [...ODNI, { url: 'https://data.gov.ie/dataset/y' }] }), {
    licence: null, basis: 'standing', entries: ['osni', 'te', 'paddy'], sources: [],
    parts: [part('Open Government Licence v3.0', ['OSNI'], ['osni']), part('CC BY 4.0', ['Tailte Éireann', 'Paddy Matthews'], ['te', 'paddy'])],
  });
  // Every provider must still be in the table, and from its portal.
  assert.deepEqual(resolve({ id: 'b', provider: ['OSNI', 'Scott Moore'] }), { licence: null, reason: 'not-from-portal', providers: ['OSNI'] });
  // Two spellings of one licence agree.
  assert.equal(licenceKey('OGL v3.0'), licenceKey('Open Government Licence v3.0'));
});

test('credited sources keep their own licence, which must fit the map', () => {
  const resolve = resolverOf([]);
  // A ShareAlike map takes in a CC BY source (owner, 29 Nov 2026: Scott Moore's maps from Paddy Matthews' DEDs).
  assert.deepEqual(resolve({ id: 'a', provider: ['Scott Moore'], sourceCredits: ["Derived from Paddy Matthews' maps"] }), {
    licence: 'CC BY-SA 4.0', basis: 'standing', entries: ['scott'],
    parts: [part('CC BY-SA 4.0', ['Scott Moore'], ['scott'])], sources: [part('CC BY 4.0', ['Paddy Matthews'], ['paddy'])],
  });
  // An attribution-only map cannot take in a ShareAlike source, nor a ShareAlike one an OGL source.
  const refused = resolve({ id: 'b', provider: ['Paddy Matthews'], sourceCredits: ['After Scott Moore'] });
  assert.equal('reason' in refused && refused.reason, 'mixed');
  const ogl = resolve({ id: 'c', provider: ['Scott Moore'], sourceCredits: ['OSNI'], references: ODNI });
  assert.equal('reason' in ogl && ogl.reason, 'mixed');
});

test('an archived copy of a portal page links that page; a host with a path matches under it', () => {
  const archived = { references: [{ url: 'https://web.archive.org/web/20250623200047/https://data.gov.ie/dataset/lea-2019' }] };
  assert.ok(linkedAddresses(archived).includes('data.gov.ie/dataset/lea-2019'));
  assert.equal(resolverOf([])({ id: 'a', provider: ['Tailte Éireann'], ...archived }).licence, 'CC BY 4.0');
  const table = { providers: [{ id: 'n', names: ['NISRA'], licence: 'Open Government Licence v3.0', sourceHosts: ['www.nisra.gov.uk/publications/sdz'] }] };
  const resolve = licenceResolver(table, new Map());
  assert.equal(resolve({ id: 'a', provider: ['NISRA'], references: [{ url: 'https://www.nisra.gov.uk/publications/sdz' }] }).licence, 'Open Government Licence v3.0');
  assert.equal(resolve({ id: 'b', provider: ['NISRA'], references: [{ url: 'https://www.nisra.gov.uk/support/dz' }] }).licence, null);
});

test('a map whose licence is held back for review gets none, even from its portal (owner, 29 Nov 2026)', () => {
  const resolve = resolverOf([]);
  const held = { id: 'a', provider: ['Tailte Éireann'], references: [{ url: 'https://data.gov.ie/dataset/x' }], licenceReview: 'The dataset record says CC BY-NC-ND 4.0.' };
  assert.deepEqual(resolve(held), { licence: null, reason: 'held', providers: ['Tailte Éireann'] });
  // The map's own licence still wins; a blank note holds nothing back.
  assert.equal(resolve({ ...held, id: 'b', licence: 'CC BY 4.0' }).licence, 'CC BY 4.0');
  assert.equal(resolve({ ...held, id: 'c', licenceReview: '  ' }).licence, 'CC BY 4.0');
  // The Browse page shows it as a map with no licence recorded.
  const rights = mapRights(held, resolve);
  assert.equal(rights.licence, null);
  assert.equal(JSON.stringify(rights).includes('NC-ND'), false);
});

test("a derived edition takes its source map's licence, unless its own providers disagree", () => {
  const resolve = resolverOf([
    { id: 'src', provider: ['OSNI'], references: ODNI },
    { id: 'own', licence: 'CC BY 4.0', provider: ['Parlconst.org'] },
    { id: 'loop-a', cloneOf: 'loop-b' }, { id: 'loop-b', cloneOf: 'loop-a' },
  ]);
  assert.deepEqual(resolve({ id: 'c1', provider: ['OSNI'], cloneOf: 'src' }),
    { licence: 'Open Government Licence v3.0', basis: 'derived', entries: ['osni'], parts: [part('Open Government Licence v3.0', ['OSNI'], ['osni'])], sources: [] });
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
    assert.ok(['CC BY 4.0', 'CC BY-SA 4.0', 'Open Government Licence v3.0', 'ODbL 1.0', 'Copernicus data policy (Regulation (EU) No 1159/2013)'].includes(entry.licence), `${entry.id}: ${entry.licence}`);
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
      // One licence, or each part of a map under several (each naming whom it covers).
      const shown = rights.licence ? [rights.licence] : rights.licences;
      assert.ok(shown.length && (rights.licence || rights.licences.length > 1), map.id);
      for (const l of [...shown, ...rights.sourceLicences]) assert.match(l.page, /^\/pages\/licence#(standing-[a-z0-9-]+|rights-[a-z0-9.-]+)$/);
      for (const l of [...rights.licences, ...rights.sourceLicences]) assert.ok(l.credit.length, map.id);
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
