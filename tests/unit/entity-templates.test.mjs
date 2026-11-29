/**
 * The pure helpers of the entity page templates (Browse phases 2 and 3): constituency.js,
 * body.js, publisher.js, place.js and entity-list.js. The pages themselves are tested over a
 * records database in entity-pages.test.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seatRange, versionsByDate } from '@civgraph/ui/templates/records/constituency.js';
import { largestParties, sourceCitation, votingSystemLabel } from '@civgraph/ui/templates/records/body.js';
import { publisherJurisdiction } from '@civgraph/ui/templates/records/publisher.js';
import { centreText, placeCentre, placeMapUrl } from '@civgraph/ui/templates/records/place.js';
import { counted, entityFactLine, entityFacts, factLine, listPageNumber, listPagePath, pagerState } from '@civgraph/ui/templates/records/entity-list.js';
import { ENTITY_PAGE_TYPE_IDS, PAGE_TYPES, pageType } from '@civgraph/ui/page-types.mjs';

test('the page-types registry has the four entity types, server-rendered, after the older types', () => {
  assert.deepEqual([...ENTITY_PAGE_TYPE_IDS], ['constituencies', 'bodies', 'publishers', 'places']);
  for (const id of ENTITY_PAGE_TYPE_IDS) {
    const type = pageType(id);
    assert.ok(type?.ssr && type.entity && type.crumb && type.singular, id);
  }
  // URLs are a public surface (R13): the older types are still there, in their order.
  assert.deepEqual(PAGE_TYPES.slice(0, 7).map((t) => t.id), ['persons', 'sources', 'register-interests', 'elections', 'maps', 'parties', 'offices']);
});

test('seatRange: one number, a range, or nothing', () => {
  assert.equal(seatRange({ min: 3, max: 5 }), '3–5');
  assert.equal(seatRange({ min: 1, max: 1 }), '1');
  assert.equal(seatRange({ max: 4 }), '4');
  assert.equal(seatRange(null), '');
});

test('versionsByDate: by first use, then last, the build order on a tie, undated last', () => {
  const order = versionsByDate([
    { mapId: 'c', from: '1997-05-01', to: '2005-05-05' },
    { mapId: 'none' },
    { mapId: 'a', from: '1983-06-09', to: '1992-04-09' },
    { mapId: 'b1', from: '1983-06-09', to: '1992-04-09' },
    { mapId: 'a2', from: '1983-06-09', to: '1987-06-11' },
  ]).map((v) => v.mapId);
  assert.deepEqual(order, ['a2', 'a', 'b1', 'c', 'none']);
  assert.deepEqual(versionsByDate(null), []);
});

test('votingSystemLabel: the election-types registry name, else the id', () => {
  assert.equal(votingSystemLabel('stv-hare'), 'single transferable vote');
  assert.equal(votingSystemLabel('fptp'), 'first past the post');
  assert.equal(votingSystemLabel('something-new'), 'something-new');
  assert.equal(votingSystemLabel(null), '');
});

test('sourceCitation: a registry source string, its URL linked', () => {
  assert.deepEqual(sourceCitation('Electoral Act 1923, https://www.irishstatutebook.ie/eli/1923/act/12'), { label: 'Electoral Act 1923', url: 'https://www.irishstatutebook.ie/eli/1923/act/12' });
  assert.deepEqual(sourceCitation('Limerick council, results page, https://a.example/x, and https://b.example/y'), { label: 'Limerick council, results page, https://a.example/x, and', url: 'https://b.example/y' });
  assert.deepEqual(sourceCitation('Houses of the Oireachtas'), { label: 'Houses of the Oireachtas' });
  assert.deepEqual(sourceCitation('https://only.example/'), { label: 'https://only.example/', url: 'https://only.example/' });
  assert.equal(sourceCitation('  '), null);
});

test('largestParties: up to five, name: seats', () => {
  const parties = ['A', 'B', 'C', 'D', 'E', 'F'].map((name, i) => ({ name, seats: 10 - i }));
  assert.equal(largestParties(parties), 'A: 10, B: 9, C: 8, D: 7, E: 6');
  assert.equal(largestParties([{ seats: 3 }]), '');
  assert.equal(largestParties(undefined), '');
});

test('publisherJurisdiction: the providers registry codes as the site names them', () => {
  assert.equal(publisherJurisdiction('NI'), 'Northern Ireland');
  assert.equal(publisherJurisdiction('IE'), 'Republic of Ireland');
  assert.equal(publisherJurisdiction('ie'), 'Republic of Ireland');
  assert.equal(publisherJurisdiction('GB'), 'GB');
  assert.equal(publisherJurisdiction(null), '');
});

test('placeCentre and centreText: [lon, lat] to "lat, lon", four places', () => {
  assert.deepEqual(placeCentre([-5.93, 54.6]), { lat: 54.6, lon: -5.93 });
  assert.equal(placeCentre([200, 54]), null);
  assert.equal(placeCentre(['x', 1]), null);
  assert.equal(placeCentre(null), null);
  assert.equal(centreText({ lat: 54.6, lon: -5.93 }), '54.6000, -5.9300');
  assert.equal(centreText(null), '');
});

test('placeMapUrl: the map app feature link, or nothing without a layer and feature', () => {
  assert.equal(placeMapUrl({ layerId: 'townlands', featureId: '12', title: 'Ballyhack & Co' }), '/maps/#layers=townlands&featureMap=townlands&featureId=12&featureName=Ballyhack+%26+Co');
  assert.equal(placeMapUrl({ layerId: 'townlands', featureId: '0' }), '/maps/#layers=townlands&featureMap=townlands&featureId=0');
  assert.equal(placeMapUrl({ layerId: null, featureId: '12' }), '');
  assert.equal(placeMapUrl({ layerId: 'x', featureId: '' }), '');
});

test('factLine and counted: facts joined by " · ", never a sentence', () => {
  assert.equal(factLine(['Person', '', null, ' Sinn  Féin ', undefined, '1982–2016']), 'Person · Sinn Féin · 1982–2016');
  assert.equal(counted(1, 'contest', 'contests'), '1 contest');
  assert.equal(counted(1234, 'contest', 'contests'), '1,234 contests');
  assert.equal(counted(0, 'contest', 'contests'), '');
  assert.equal(counted('x', 'contest', 'contests'), '');
});

test('entityFacts: from a card or a detail, the same facts', () => {
  const detail = { title: 'Belfast West', body: { slug: 'hoc', name: 'House of Commons' }, seats: { min: 1, max: 1 }, firstYear: 1922, lastYear: 2024, contestCount: 27 };
  const card = { title: 'Belfast West', body: 'House of Commons', firstYear: 1922, lastYear: 2024, contestCount: 27 };
  assert.equal(entityFactLine('constituencies', detail), 'Constituency · House of Commons · 1922–2024 · 1 seat · 27 contests');
  assert.equal(entityFactLine('constituencies', card), 'Constituency · House of Commons · 1922–2024 · 27 contests');
  assert.equal(entityFactLine('constituencies', { seats: { min: 3, max: 5 } }), 'Constituency · 3–5 seats');
  assert.equal(entityFactLine('bodies', { jurisdiction: 'Northern Ireland', firstYear: 1973, lastYear: 2023, electionCount: 1, constituencyCount: 1 }), 'Body · Northern Ireland · 1973–2023 · 1 election · 1 constituency');
  assert.equal(entityFactLine('publishers', { title: 'CSO', short: 'CSO', jurisdiction: 'IE', sourceCount: 3 }), 'Publisher · Republic of Ireland · 3 sources');
  assert.equal(entityFactLine('places', { kind: 'Townlands', mapTitle: 'Townlands' }), 'Place · Townlands · Townlands');
  assert.deepEqual(entityFacts('elsewhere', { yearFrom: 1900, yearTo: 1910 }), ['1900–1910']);
});

test('pagerState: where a page is in its list', () => {
  assert.deepEqual(pagerState(61, 1, 50), { page: 1, pages: 2, total: 61, from: 1, to: 50, previous: null, next: 2 });
  assert.deepEqual(pagerState(61, 2, 50), { page: 2, pages: 2, total: 61, from: 51, to: 61, previous: 1, next: null });
  assert.deepEqual(pagerState(61, 3, 50), { page: 3, pages: 2, total: 61, from: 0, to: 0, previous: 2, next: null });
  assert.deepEqual(pagerState(0, 1, 50), { page: 1, pages: 1, total: 0, from: 0, to: 0, previous: null, next: null });
  assert.equal(pagerState(10, Number.NaN, 50).page, 1);
});

test('listPageNumber and listPagePath: ?page=N, from 1', () => {
  assert.equal(listPageNumber(null), 1);
  assert.equal(listPageNumber(''), 1);
  assert.equal(listPageNumber('7'), 7);
  for (const bad of ['0', '-1', '1.5', 'abc', '01', '99999999']) assert.equal(listPageNumber(bad), null, bad);
  assert.equal(listPagePath('bodies', 1), '/browse/bodies/');
  assert.equal(listPagePath('bodies', 3), '/browse/bodies/?page=3');
});
