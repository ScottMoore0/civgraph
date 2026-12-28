// The maps Phelim Birch asked to remove are hidden, not removed: out of every row, their files kept
// in maps.json, and their old links opening the row they were in (owner's rule, 26 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (/** @type {string} */ p) => JSON.parse(readFileSync(p, 'utf8'));
const catalogue = read('data/catalogue/catalogue.json');
const maps = new Map(read('data/database/maps.json').maps.map((/** @type {{ id: string }} */ m) => [m.id, m]));

test('the eleven maps Phelim Birch asked to remove are in no row, keep their files, and their links open a row', () => {
  /** @type {Record<string, { series: string, map?: string }>} */
  const opens = {
    'roi-gaeltacht-areas': { series: 'language-and-gaeltacht-gaeltacht-areas', map: 'tailte-gaeltacht-boundaries-ungeneralised' },
    'nuts-2-2003-2013': { series: 'census-nuts-2-regions', map: 'nuts-2-all-ireland' },
    'oda-map-00571-fossit-3-town': { series: 'nature-habitats-and-designated-sites-habitat-network' },
    'irish-hill-summit-domains': { series: 'hills-and-mountains-hills-and-highlands' },
    'irish-hill-prominence-domains': { series: 'hills-and-mountains-hills-and-highlands' },
    'tailte-airports': { series: 'air-and-sea-transport-airports-group' },
    'dlr-dlr-roads-schedule': { series: 'roads-and-traffic-road-network' },
    'tailte-road-rail-intersections': { series: 'roads-and-traffic-traffic-management-and-signs' },
    'dlr-council-allotments': { series: 'parks-and-open-space-parks' },
    'roi-settlements-ungeneralised': { series: 'settlements-settlements' },
    'tailte-settlements-generalised-20m': { series: 'settlements-settlements' },
  };
  const shown = new Set(catalogue.series.flatMap((/** @type {{ members: { id: string }[], local?: { id: string }[] }} */ s) => [...s.members, ...(s.local || [])].map((m) => m.id)));
  for (const [id, link] of Object.entries(opens)) {
    assert.ok(!shown.has(id), `${id} is in no row`);
    assert.ok(/** @type {{ files?: object }} */ (maps.get(id))?.files, `${id} keeps its files`);
    assert.deepEqual(catalogue.mapLinks[id], link, id);
  }
  assert.equal(catalogue.seriesRedirects['hills-and-mountains-hills-and-highlands--boundaries'], 'hills-and-mountains-hills-and-highlands');
});

test('the maps the owner keeps, and those Phelim Birch only asks about, stay in their rows', () => {
  const shown = new Set(catalogue.series.flatMap((/** @type {{ members: { id: string }[] }} */ s) => s.members.map((m) => m.id)));
  for (const id of ['dcc-dublinbikes-api', 'dlr-trim-trails', 'roi-settlements-2011']) assert.ok(shown.has(id), id);
});

test('Settlements in the Republic is the 2011 map alone, with no timeline (Phelim Birch, 28 Dec 2026)', () => {
  const row = catalogue.series.find((/** @type {{ id: string }} */ s) => s.id === 'settlements-settlements');
  assert.deepEqual(row.members.map((/** @type {{ id: string }} */ m) => m.id), ['roi-settlements-2011']);
  // The 873 place pages of Browse keep their addresses, which are the hidden map's.
  assert.equal(row.placesFrom, 'tailte-settlements-generalised-20m');
  assert.deepEqual(Object.keys(read('data/timeline-changes/index.json').pairs).filter((id) => id.includes('roi-settlements')), []);
});
