// URL compatibility (packages/map/src/app/url-compat.mjs, seam A2 of the frontend plan): renamed layer
// ids and election keys in old share links, moved out of packages/map/app/app.js.
//
//   node --test tests/unit/url-compat.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LEGACY_LAYER_ID_PREFIXES,
  RENAMED_ELECTION_BODIES,
  RENAMED_ELECTION_DATES,
  renameElectionDatesInParams,
  renameRetiredRoundsInParams,
  retiredRoundListInParams,
  resolveLegacyLayerId,
  slugifyBody
} from '@civgraph/map/src/app/url-compat.mjs';

test('resolveLegacyLayerId rewrites renamed prefixes and leaves the rest', () => {
  assert.equal(resolveLegacyLayerId('roi-local-authorities-1920-vector-test'), 'local-authorities-1920-vector-test');
  assert.equal(resolveLegacyLayerId('ded-1954-04-01-vector-test'), 'ded-1954-08-01-vector-test');
  assert.equal(resolveLegacyLayerId('admin-areas-1938-05-16-vector-test'), 'admin-areas-1938-05-15-vector-test');
  assert.equal(resolveLegacyLayerId('admin-areas-1939-05-23-alias-test'), 'admin-areas-1939-05-23-vector-test');
  assert.equal(resolveLegacyLayerId('county-ed-1957-04-01-vector-test'), 'counties-ireland-1957-vector-test');
  const known = (/** @type {string} */ id) => id === 'ded-1925-06-24-alias';
  for (const id of ['deds-ni-1926-vector', 'deds-ni-1926-vector-test']) assert.equal(resolveLegacyLayerId(id, known), 'ded-1925-06-24-alias', id);
  assert.equal(resolveLegacyLayerId('deds-ni-1926'), 'ded-1925-06-24');
  for (const id of ['stormont-1920-v1-vector', 'stormont-1920-v1-vector-test', 'stormont-1920-v2-vector']) {
    assert.equal(resolveLegacyLayerId(id, (/** @type {string} */ x) => x === 'stormont-1920-vector'), 'stormont-1920-vector', id);
  }
  assert.equal(resolveLegacyLayerId('wards-2014-vector-test'), 'wards-2014-vector-test');
  assert.equal(resolveLegacyLayerId(''), '');
  assert.equal(resolveLegacyLayerId(null), '');
  for (const [, to] of LEGACY_LAYER_ID_PREFIXES) {
    assert.equal(resolveLegacyLayerId(`${to}x`), `${to}x`, `${to} is not itself renamed`);
  }
});

test('slugifyBody', () => {
  assert.equal(slugifyBody('Bangor Urban District Council'), 'bangor-urban-district-council');
  assert.equal(slugifyBody(' House of Commons of the United Kingdom '), 'house-of-commons-of-the-united-kingdom');
  assert.equal(slugifyBody(null), '');
});

test('renamed election dates: keys and the electionDate parameter', () => {
  assert.ok(RENAMED_ELECTION_DATES.some(([body, from, to]) => body === 'northern-ireland-assembly' && from === '1983-04-27' && to === '1983-04-20'));
  const params = new URLSearchParams({
    election: 'house-of-commons-of-the-united-kingdom__1968-04-17',
    entity: 'northern-ireland-assembly:1983-04-27',
    electionBody: 'House of Commons of the United Kingdom',
    electionDate: '2011-06-06',
    other: '1968-04-17'
  });
  const returned = renameElectionDatesInParams(params);
  assert.equal(returned, params);
  assert.equal(params.get('election'), 'house-of-commons-of-the-united-kingdom__1969-04-17');
  assert.equal(params.get('entity'), 'northern-ireland-assembly:1983-04-20');
  assert.equal(params.get('electionDate'), '2011-06-09');
  // A bare date is only rewritten as the electionDate of that body.
  assert.equal(params.get('other'), '1968-04-17');
  const otherBody = renameElectionDatesInParams(new URLSearchParams({ electionBody: 'Dáil Éireann', electionDate: '2011-06-06' }));
  assert.equal(otherBody.get('electionDate'), '2011-06-06');
});

test('a year-only election date renamed to the full date is rewritten once, at a key boundary (Belfast 1961)', () => {
  const params = renameElectionDatesInParams(new URLSearchParams({
    election: 'belfast-county-borough-council__1961',
    entity: 'belfast-county-borough-council-aldermen:1961',
    layers: 'election-belfast-county-borough-council-1961,wards-2014',
    electionBody: 'Belfast County Borough Council',
    electionDate: '1961'
  }));
  assert.equal(params.get('election'), 'belfast-county-borough-council__1961-05-17');
  assert.equal(params.get('entity'), 'belfast-county-borough-council-aldermen:1961-05-17');
  assert.equal(params.get('layers'), 'election-belfast-county-borough-council-1961-05-17,wards-2014');
  assert.equal(params.get('electionDate'), '1961-05-17');
  // The new key, and the 1961 Shankill by-election of 29 June, are not rewritten again: the old
  // date is a prefix of both.
  for (const key of ['belfast-county-borough-council__1961-05-17', 'belfast-county-borough-council__1961-06-29',
    'belfast-county-borough-council-aldermen__1961-05-17']) {
    assert.equal(renameElectionDatesInParams(new URLSearchParams({ election: key })).get('election'), key);
  }
  const twice = renameElectionDatesInParams(renameElectionDatesInParams(new URLSearchParams({ election: 'belfast-county-borough-council__1961' })));
  assert.equal(twice.get('election'), 'belfast-county-borough-council__1961-05-17');
  // The aldermen's body is its own entry: the councillors' rule does not reach into its key.
  assert.equal(renameElectionDatesInParams(new URLSearchParams({ election: 'belfast-county-borough-council-aldermen__1961' })).get('election'),
    'belfast-county-borough-council-aldermen__1961-05-17');
  // Another body's 1961 round is left alone.
  assert.equal(renameElectionDatesInParams(new URLSearchParams({ election: 'lurgan-borough-council__1961' })).get('election'), 'lurgan-borough-council__1961');
});

test('the Irish local elections of 1999 moved from 10 to 11 June: old map links open them, and no other election moves', () => {
  const params = renameElectionDatesInParams(new URLSearchParams({
    election: 'ireland-local__1999-06-10',
    entity: 'ireland-local:1999-06-10',
    layers: 'election-ireland-local-1999-06-10,wards-2014',
    electionBody: 'Local Authorities of Ireland',
    electionDate: '1999-06-10'
  }));
  assert.equal(params.get('election'), 'ireland-local__1999-06-11');
  assert.equal(params.get('entity'), 'ireland-local:1999-06-11');
  assert.equal(params.get('layers'), 'election-ireland-local-1999-06-11,wards-2014');
  assert.equal(params.get('electionDate'), '1999-06-11');
  // The form the map writes: the body's name as a slug.
  const own = renameElectionDatesInParams(new URLSearchParams({ election: 'local-authorities-of-ireland:1999-06-10:ardee', layers: 'election-local-authorities-of-ireland-1999-06-10' }));
  assert.equal(own.get('election'), 'local-authorities-of-ireland:1999-06-11:ardee');
  assert.equal(own.get('layers'), 'election-local-authorities-of-ireland-1999-06-11');
  // The European election in Northern Ireland stays under 10 June; a new key is not rewritten again.
  for (const key of ['european-parliament__1999-06-10', 'ireland-referendum__1999-06-11-recognition-for-local-government', 'ireland-european__1999-06-11']) {
    assert.equal(renameElectionDatesInParams(new URLSearchParams({ election: key })).get('election'), key);
  }
  assert.equal(renameElectionDatesInParams(new URLSearchParams({ electionBody: 'European Parliament', electionDate: '1999-06-10' })).get('electionDate'), '1999-06-10');
});

test('the local government referendum of 1999 moved with them: every old form of a map link opens it', () => {
  const [from, to] = ['1999-06-10-recognition-for-local-government', '1999-06-11-recognition-for-local-government'];
  const params = renameElectionDatesInParams(new URLSearchParams({
    election: `referendum-ireland:${from}:county-cavan`,
    entity: `ireland-referendum__${from}`,
    layers: `election-referendum-ireland-${from},election-ireland-referendum-${from}`,
    electionBody: 'Referendum (Ireland)',
    electionDate: from
  }));
  assert.equal(params.get('election'), `referendum-ireland:${to}:county-cavan`);
  assert.equal(params.get('entity'), `ireland-referendum__${to}`);
  assert.equal(params.get('layers'), `election-referendum-ireland-${to},election-ireland-referendum-${to}`);
  assert.equal(params.get('electionDate'), to);
});

test('renamed election bodies: keys, layer ids and the electionBody parameter', () => {
  assert.equal(RENAMED_ELECTION_BODIES.length >= 2, true);
  const params = renameElectionDatesInParams(new URLSearchParams({
    election: 'bangor-urban-district-council__1920-01-15',
    layers: 'election-lisburn-urban-district-council-1920-01-15,wards-2014',
    electionBody: 'Bangor Urban District Council',
    electionDate: '1920-01-15'
  }));
  assert.equal(params.get('election'), 'bangor-borough-council__1920-01-15');
  assert.equal(params.get('layers'), 'election-lisburn-borough-council-1920-01-15,wards-2014');
  assert.equal(params.get('electionBody'), 'Bangor Borough Council');
  const cookstown = renameElectionDatesInParams(new URLSearchParams({ election: 'local-government-cookstown__1973-11-28:cookstown-area-a', layers: 'election-cookstown-1973-11-28', electionBody: 'Cookstown', electionDate: '1973-11-28' }));
  assert.equal(cookstown.get('election'), 'local-government-local-government-districts__1973-11-28:cookstown-area-a');
  assert.equal(cookstown.get('layers'), 'election-local-government-districts-1973-11-28');
  assert.equal(cookstown.get('electionBody'), 'Local Government Districts');
  // Another date of the same body is left alone.
  const later = renameElectionDatesInParams(new URLSearchParams({ electionBody: 'Bangor Urban District Council', electionDate: '1923-01-15' }));
  assert.equal(later.get('electionBody'), 'Bangor Urban District Council');
});

test('resolveLegacyLayerId tries the other suffix spelling against the loaded index (renames.csv)', () => {
  const index = new Set(['lgd-2012-vector-test', 'eds-1911-raster', 'civil-parishes-alias-test', 'counties-ireland-1957-vector-test']);
  const isKnown = (id) => index.has(id);
  assert.equal(resolveLegacyLayerId('lgd-2012-vector', isKnown), 'lgd-2012-vector-test', 'new spelling before the source ids flip');
  assert.equal(resolveLegacyLayerId('eds-1911-raster-test', isKnown), 'eds-1911-raster', 'old spelling after they flip');
  assert.equal(resolveLegacyLayerId('civil-parishes-alias', isKnown), 'civil-parishes-alias-test');
  assert.equal(resolveLegacyLayerId('lgd-2012-vector-test', isKnown), 'lgd-2012-vector-test', 'a live id is kept');
  assert.equal(resolveLegacyLayerId('county-ed-1957-04-01-vector', isKnown), 'counties-ireland-1957-vector-test', 'renamed prefix, then the suffix');
  assert.equal(resolveLegacyLayerId('unknown-vector', isKnown), 'unknown-vector', 'unknown in both spellings: unchanged');
  assert.equal(resolveLegacyLayerId('lgd-2012-vector'), 'lgd-2012-vector', 'without an index only the prefixes apply');
  // The scanned-map image overlays lost "-test" on 29 Nov 2026: an old share link still opens them.
  const images = new Set(['wards-1984-wards85-antrim-1-raster-image']);
  assert.equal(resolveLegacyLayerId('wards-1984-wards85-antrim-1-raster-image-test', (id) => images.has(id)), 'wards-1984-wards85-antrim-1-raster-image');
});

// A retired council round (13 Dec 2026): the map opens its one by-election, or sends the reader to
// the Browse list of its by-elections (url-state.js restoreURLState).
test('a retired round in a map address opens its one by-election, or names the list of its by-elections', () => {
  const one = renameRetiredRoundsInParams(new URLSearchParams({
    electionBody: 'Northern Ireland local elections', electionDate: '1940', electionLevel: 'council', electionShow: 'seats',
    layers: 'osni-1940,election-northern-ireland-local-elections-1940',
  }));
  assert.equal(one.get('electionBody'), 'Belfast County Borough Council');
  assert.equal(one.get('electionDate'), '1940-02-02');
  assert.equal(one.get('layers'), 'osni-1940,election-belfast-county-borough-council-1940-02-02');
  assert.equal(one.has('electionLevel') || one.has('electionShow'), false);
  assert.equal(renameRetiredRoundsInParams(new URLSearchParams({ election: 'northern-ireland-local-elections:1966' })).get('election'), 'belfast-county-borough-council:1966-10-05');
  assert.equal(renameRetiredRoundsInParams(new URLSearchParams({ electionBody: 'Irish local elections', electionDate: '1919' })).get('electionDate'), '1919-06-11');
  const LIST = '/browse/#/elections?group=Northern%20Ireland%20councils%20before%201973&kind=by-election&from=1971&to=1971';
  assert.equal(retiredRoundListInParams(new URLSearchParams({ electionBody: 'Northern Ireland local elections', electionDate: '1971' })), LIST);
  assert.equal(retiredRoundListInParams(new URLSearchParams({ election: 'northern-ireland-local-elections:1971' })), LIST);
  assert.equal(retiredRoundListInParams(new URLSearchParams({ layers: 'election-northern-ireland-local-elections-1971' })), LIST);
  // A year that keeps its round, and any other election, are left as they were.
  const kept = new URLSearchParams({ electionBody: 'Northern Ireland local elections', electionDate: '1949', electionLevel: 'council' });
  assert.equal(renameRetiredRoundsInParams(kept).toString(), 'electionBody=Northern+Ireland+local+elections&electionDate=1949&electionLevel=council');
  assert.equal(retiredRoundListInParams(kept), null);
  assert.equal(retiredRoundListInParams(new URLSearchParams({ electionBody: 'Belfast County Borough Council', electionDate: '1971' })), null);
});

test('the 2018 North Antrim recall petition moved to 19 September: old map links and share links open it', () => {
  const params = renameElectionDatesInParams(new URLSearchParams({
    election: 'house-of-commons-of-the-united-kingdom:2018-08-29:north-antrim',
    entity: 'house-of-commons-of-the-united-kingdom__2018-08-29',
    layers: 'election-house-of-commons-of-the-united-kingdom-2018-08-29',
    electionBody: 'House of Commons of the United Kingdom',
    electionDate: '2018-08-29'
  }));
  assert.equal(params.get('election'), 'house-of-commons-of-the-united-kingdom:2018-09-19:north-antrim');
  assert.equal(params.get('entity'), 'house-of-commons-of-the-united-kingdom__2018-09-19');
  assert.equal(params.get('layers'), 'election-house-of-commons-of-the-united-kingdom-2018-09-19');
  assert.equal(params.get('electionDate'), '2018-09-19');
});

test('Coleraine and Limavady moved to 16 October 1946: old map links and share links open them', () => {
  for (const [body, name, contest] of /** @type {[string, string, string][]} */ ([['coleraine-borough-council', 'Coleraine Borough Council', 'aldermen'], ['limavady-urban-district-council', 'Limavady Urban District Council', 'limavady']])) {
    const params = renameElectionDatesInParams(new URLSearchParams({
      election: `${body}:1946-09-18:${contest}`, entity: `${body}__1946-09-18`, layers: `election-${body}-1946-09-18`, electionBody: name, electionDate: '1946-09-18'
    }));
    assert.deepEqual(['election', 'entity', 'layers', 'electionDate'].map((k) => params.get(k)), [`${body}:1946-10-16:${contest}`, `${body}__1946-10-16`, `election-${body}-1946-10-16`, '1946-10-16']);
  }
});
