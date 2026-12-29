// The slider's constituencies: the maps before partition continue Westminster's series, and the Dáil's
// when they were stepped back to from a Dáil map (Phelim Birch's list of timelines, 24 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import dataService from '@civgraph/map/data-service.js';

const maps = JSON.parse(readFileSync(new URL('../../data/database/maps.json', import.meta.url), 'utf8'));
const byId = new Map(maps.maps.map((/** @type {{ id: string }} */ m) => [m.id, m]));
const service = Object.assign(Object.create(Object.getPrototypeOf(dataService)), {
  maps, timelineColumns: new Map(), getAllClasses: () => maps.classes, getMapById: (/** @type {string} */ id) => byId.get(id) || null
});
/** The slider's stops with one map on. @param {string} id */
const stops = (id) => {
  service.noteTimelineColumns([id]);
  const chain = service.getChainForMap(id);
  return service.getMapsInChain(chain, service.getColumnClassIds(chain, id)).map((/** @type {{ map: { id: string } }} */ m) => m.map.id);
};

test('a map before partition steps to Westminster, or back to the Dáil it was reached from', () => {
  service.noteTimelineColumns([]);
  assert.ok(stops('pc-1918-ireland').includes('pc-1948'));
  assert.ok(!stops('pc-1918-ireland').some((/** @type {string} */ id) => id.startsWith('dail-')));
  assert.ok(stops('dail-1969').includes('pc-1885-ireland'));
  assert.ok(stops('pc-1918-ireland').includes('dail-1969'));
  assert.ok(!stops('pc-1918-ireland').includes('pc-1948'));
  // With no constituency map on, the choice is forgotten.
  service.noteTimelineColumns(['provinces-1955']);
  assert.ok(stops('pc-1918-ireland').includes('pc-1948'));
});

test('Northern Ireland\'s constituencies are a timeline of their own', () => {
  assert.ok(!stops('assembly-areas-2008').some((/** @type {string} */ id) => id.startsWith('pc-')));
  assert.ok(stops('assembly-areas-2008').includes('stormont-1920'));
});

test('maps of one row step each in their own timeline: two NUTS levels on together (Phelim Birch, 28 Dec 2026)', () => {
  assert.deepEqual(stops('nuts-1-1999'), ['nuts-1-2024-2027', 'nuts-1-2003-2021', 'nuts-1-1999', 'nuts-1-1995', 'nuts-1-1981-1992']);
  const on = ['nuts-1-1999', 'nuts-2-1999'];
  const chains = on.map((id) => service.getChainForMap(id));
  assert.deepEqual(service.getApplicableDates(chains, on).map((/** @type {number} */ t) => new Date(t).getUTCFullYear()), [2024, 2016, 2003, 1999, 1995, 1981]);
  // 2016 has no level 1 map of its own: level 1 shows the edition then in force.
  assert.deepEqual(service.getEquivalentMapsForDate(on, Date.UTC(2016, 0, 1)), { 'nuts-1-1999': 'nuts-1-2003-2021', 'nuts-2-1999': 'nuts-2-2016-2021' });
});
