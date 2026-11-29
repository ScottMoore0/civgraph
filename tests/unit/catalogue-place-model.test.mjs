/**
 * The places a search finds (packages/map/src/catalogue/place-model.mjs), as the owner chose on
 * 28 Nov 2026: grouped by name and kind, the kind from the catalogue row a map belongs to, each
 * kind's editions by year; a point shows a pin, not a dot that reads as a very small area.
 * Checked on made-up records, on the catalogue's own rows and on the gazetteer's spatial index.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { groupPlaces, groupThumbRecord, isPointBox, placeGroupLine, placeKindName, placeThumbKind, safePinColour, singularUnit } from '@civgraph/map/catalogue/place-model.mjs';

/** @param {Record<string, unknown>} r @returns {any} */
const rec = (r) => ({ type: 'feature', title: 'LISBURN', ...r });

test('a point\'s box has no width and no height', () => {
  assert.equal(isPointBox([-6.04, 54.51, -6.04, 54.51]), true);
  assert.equal(isPointBox([-6.2, 54.4, -5.9, 54.6]), false);
  // A line along a meridian is not a point.
  assert.equal(isPointBox([-6.04, 54.4, -6.04, 54.6]), false);
  for (const bad of [null, undefined, [], [1, 2, 3], [1, 2, 1, Number.NaN], ['1', 2, '1', 2], 'x']) assert.equal(isPointBox(bad), false);
});

test('a record\'s picture: a pin for a point, even with a rendered thumbnail; its shape otherwise', () => {
  const point = [-6.04, 54.51, -6.04, 54.51];
  assert.equal(placeThumbKind(rec({ bbox: point })), 'pin');
  assert.equal(placeThumbKind(rec({ bbox: null, featureThumbnail: { bbox: point, url: 'https://example.org/dot.png' } })), 'pin');
  assert.equal(placeThumbKind(rec({ bbox: [-6.2, 54.4, -5.9, 54.6] })), 'shape');
  assert.equal(placeThumbKind(rec({ featureThumbnail: { url: 'https://example.org/area.webp' } })), 'shape');
  assert.equal(placeThumbKind(rec({})), 'unknown');
});

test('a group shows its first area, or its first point when it has no area', () => {
  const gazetteer = { record: rec({ mapId: 'place-names-gazetteer', bbox: [-6.04, 54.51, -6.04, 54.51] }) };
  const lgd1993 = { record: rec({ mapId: 'lgd-1993', bbox: [-6.3, 54.4, -5.9, 54.6] }) };
  const lgd1984 = { record: rec({ mapId: 'lgd-1984', bbox: [-6.3, 54.4, -5.9, 54.6] }) };
  assert.equal(groupThumbRecord([gazetteer, lgd1993, lgd1984]), lgd1993.record);
  assert.equal(groupThumbRecord([gazetteer]), gazetteer.record);
  const unknown = { record: rec({ mapId: 'x' }) };
  assert.equal(groupThumbRecord([unknown, gazetteer]), unknown.record);
  assert.equal(groupThumbRecord([]), null);
});

test('a pin\'s colour is a colour value or nothing', () => {
  assert.equal(safePinColour('#FF6600'), '#FF6600');
  assert.equal(safePinColour(' rgb(10, 20, 30) '), 'rgb(10, 20, 30)');
  for (const bad of [undefined, '', 'red;background:url(x)', '#ff66001122', 'var(--x)', '"><script>']) assert.equal(safePinColour(bad), null);
});

test('the gazetteer\'s towns are points, so each shows a pin', () => {
  const file = new URL('../../data/database/spatial-index/place-names-gazetteer.json', import.meta.url);
  if (!existsSync(file)) return;
  /** @type {Array<{ name: string, bbox: number[] }>} */
  const features = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(features.length > 100);
  for (const f of features) assert.equal(placeThumbKind(rec({ title: f.name, bbox: f.bbox })), 'pin', f.name);
});

test('a kind is the singular of what the catalogue row calls its areas', () => {
  assert.equal(singularUnit('Local Government Districts'), 'Local Government District');
  assert.equal(singularUnit('Counties'), 'County');
  assert.equal(singularUnit('Parishes'), 'Parish');
  assert.equal(singularUnit('Townlands'), 'Townland');
  assert.equal(placeKindName({ seriesName: 'Local Government Districts', mapUnit: 'Super Data Zones', mapName: 'Local Government Districts 1993' }), 'Local Government District');
  assert.equal(placeKindName({ seriesUnit: 'Wards', seriesName: 'Local Government Wards' }), 'Ward');
  // A map in no row: its own unit, else its name less its date and brackets.
  assert.equal(placeKindName({ mapUnit: 'Settlements', mapName: 'Settlements 2015' }), 'Settlement');
  assert.equal(placeKindName({ mapName: 'District Electoral Divisions 24 Jun 1925' }), 'District Electoral Division');
  assert.equal(placeKindName({ mapName: 'Settlements 2015 (inc Lurgan, Portadown and Craigavon)' }), 'Settlement');
  assert.equal(placeKindName({}), '');
});

/** @param {string} mapId @param {string} kind @param {string} date @param {string} [title] @param {number[]} [bbox] */
const entry = (mapId, kind, date, title = 'LISBURN', bbox = [-6.3, 54.4, -5.9, 54.6]) => ({ record: rec({ title, mapId, subtitle: mapId, bbox }), kind, date });

test('places group by name and kind: the gazetteer town apart from the district, editions by year', () => {
  const found = [
    entry('place-names-gazetteer', 'Urban Place Name', '', 'LISBURN', [-6.04, 54.51, -6.04, 54.51]),
    entry('lgd-1993', 'Local Government District', '1993-05-19'),
    entry('lgd-1984', 'Local Government District', '1985-05-15'),
    entry('lgd-1972', 'Local Government District', '1972-07-17'),
    entry('deas-2012', 'District Electoral Area', '2012', 'Lisburn North'),
    entry('deds-ni-1926', 'District Electoral Division', '1926', 'LISBURN NORTH'),
    entry('deas-1972', 'District Electoral Area', '1972', 'LISBURN AREA A'),
  ];
  const groups = groupPlaces(found, 'lisburn');
  assert.deepEqual(groups.map((g) => [g.name, g.kind, g.items.length]), [
    // Named as searched first, most editions first among them; then the search's order.
    ['LISBURN', 'Local Government District', 3],
    ['LISBURN', 'Urban Place Name', 1],
    ['Lisburn North', 'District Electoral Area', 1],
    ['LISBURN NORTH', 'District Electoral Division', 1],
    ['LISBURN AREA A', 'District Electoral Area', 1],
  ]);
  const [lgd, town] = groups;
  assert.deepEqual(lgd?.items.map((e) => e.record.mapId), ['lgd-1972', 'lgd-1984', 'lgd-1993']);
  // The closed row shows the newest edition; the town its pin.
  assert.equal(lgd?.thumb?.mapId, 'lgd-1993');
  assert.equal(town && placeThumbKind(/** @type {any} */ (town.thumb)), 'pin');
  const yearOf = (/** @type {string} */ d) => Number(/\d{4}/.exec(d)?.[0]) || null;
  assert.equal(placeGroupLine(/** @type {any} */ (lgd), yearOf), 'Local Government District · 3 editions');
  assert.equal(placeGroupLine(/** @type {any} */ (town), yearOf), 'Urban Place Name');
  assert.equal(placeGroupLine(/** @type {any} */ (groups[2]), yearOf), 'District Electoral Area · 2012');
  // Two places of one name in one map are places, not editions; undated editions come last.
  const two = groupPlaces([entry('wards-2012', 'Ward', '2014', 'Killough'), entry('wards-2012', 'Ward', '2014', 'Killough'), entry('wards-x', 'Ward', '', 'Killough'), entry('wards-1993', 'Ward', '1993', 'Killough')], 'killough');
  assert.deepEqual(two[0]?.items.map((e) => e.record.mapId), ['wards-1993', 'wards-2012', 'wards-2012', 'wards-x']);
  assert.equal(placeGroupLine(/** @type {any} */ (groupPlaces([entry('wards-2012', 'Ward', '2014'), entry('wards-2012', 'Ward', '2014')], 'x')[0]), yearOf), 'Ward · 2 places');
});

test('on the catalogue rows themselves, the LGD editions named LISBURN make one row', () => {
  const file = new URL('../../data/catalogue/catalogue.json', import.meta.url);
  if (!existsSync(file)) return;
  /** @type {{ series: Array<{ id: string, name?: string, unit?: string, members: Array<{ id: string }> }>, maps: Record<string, { name?: string, unit?: string, date?: string }> }} */
  const cat = JSON.parse(readFileSync(file, 'utf8'));
  const seriesOf = new Map(cat.series.flatMap((s) => s.members.map((m) => [m.id, s])));
  const kindOf = (/** @type {string} */ id) => placeKindName({ seriesUnit: seriesOf.get(id)?.unit, seriesName: seriesOf.get(id)?.name, mapUnit: cat.maps[id]?.unit, mapName: cat.maps[id]?.name });
  const ids = ['place-names-gazetteer', 'lgd-1993', 'lgd-1984', 'lgd-1972'];
  const groups = groupPlaces(ids.map((id) => entry(id, kindOf(id), String(cat.maps[id]?.date || ''))), 'lisburn');
  assert.deepEqual(groups.map((g) => g.kind), ['Local Government District', 'Urban Place Name']);
  assert.deepEqual(groups[0]?.items.map((e) => e.record.mapId), ['lgd-1972', 'lgd-1984', 'lgd-1993']);
});
