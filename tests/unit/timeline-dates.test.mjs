// Timeline dates and change wording (packages/map/src/app/timeline/dates.mjs, frontend-plan.md 5.2 A3).
//
//   node --test tests/unit/timeline-dates.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { formatHectares, parseTimelineDate, timelineChangeName, timelineLevelName, timelineSublabel, yearOnlyMapDate } from '@civgraph/map/src/app/timeline/dates.mjs';

const iso = (date) => date?.toISOString().slice(0, 10) ?? null;

test('parseTimelineDate reads years, ISO dates and timestamps as UTC', () => {
  assert.equal(iso(parseTimelineDate(1950)), '1950-01-01');
  assert.equal(iso(parseTimelineDate('1950')), '1950-01-01');
  assert.equal(iso(parseTimelineDate('1950-06')), '1950-06-01');
  assert.equal(iso(parseTimelineDate('1950-06-02')), '1950-06-02');
  assert.equal(iso(parseTimelineDate(Date.UTC(2024, 10, 29))), '2024-11-29');
  assert.equal(parseTimelineDate(null), null);
  assert.equal(parseTimelineDate(''), null);
  assert.equal(parseTimelineDate('not a date'), null);
});

test('parseTimelineDate takes a negative timestamp (before 1970) as a timestamp, not a year', () => {
  assert.equal(iso(parseTimelineDate(-31536000000)), '1969-01-01');
});

test('yearOnlyMapDate keeps the day only when it is meant', () => {
  assert.equal(yearOnlyMapDate({ date: '2023' }), '2023');
  assert.equal(yearOnlyMapDate({ id: 'deds-1977', date: '1977-01-01' }), '1977');
  assert.equal(yearOnlyMapDate({ id: 'x', name: 'Counties 1 Jan 1919', date: '1919-01-01' }), null);
  assert.equal(yearOnlyMapDate({ id: 'x', date: '1919-01-01', dateEffective: '1919-01-01' }), null);
  assert.equal(yearOnlyMapDate({ date: '1950-06-02' }), null);
  // Settlement Development Limits, November 2014: the slider said "01 Nov 2014".
  assert.equal(yearOnlyMapDate({ id: 'settlements-2015', date: '2014-11' }), 'Nov 2014');
  assert.equal(yearOnlyMapDate(null), null);
});

test('timelineChangeName title-cases names written in capitals', () => {
  assert.equal(timelineChangeName('CROSSGAR and KILLYLEAGH'), 'Crossgar and Killyleagh');
  // Only a joining word between spaces is lowered.
  assert.equal(timelineChangeName('BALLYNAHINCH (PART OF)'), 'Ballynahinch (Part Of)');
  assert.equal(timelineChangeName('ROSS OF MULL'), 'Ross of Mull');
  assert.equal(timelineChangeName('Mixed Case Name'), 'Mixed Case Name');
  assert.equal(timelineChangeName(''), 'an unnamed area');
});

test('formatHectares', () => {
  assert.equal(formatHectares(0), '0.0 ha');
  assert.equal(formatHectares(3.14), '3.1 ha');
  assert.equal(formatHectares(42.6), '43 ha');
  assert.equal(formatHectares(12345.4), '12,345 ha');
  assert.equal(formatHectares('x'), '0.0 ha');
});

test('timelineSublabel: the catalogue category under the date, unless it only repeats the date', () => {
  assert.equal(timelineSublabel('Counties', '1977'), 'Counties');
  assert.equal(timelineSublabel('  Wards \n', '2014'), 'Wards');
  // A row named by a year, or by the date itself, says nothing the label does not.
  assert.equal(timelineSublabel('2017', '2017'), '');
  assert.equal(timelineSublabel('1922', '1977'), '');
  assert.equal(timelineSublabel('1 Jan 1919', '1 Jan 1919'), '');
  assert.equal(timelineSublabel('', '1977'), '');
  assert.equal(timelineSublabel(undefined, '1977'), '');
});

test('timelineLevelName: timelines sharing a name are told apart by the name in brackets', () => {
  const all = ['Counties', 'NUTS Regions (NUTS 1)', 'NUTS Regions (NUTS 2)', 'NUTS Regions (NUTS 3)',
    'Electoral Divisions (Republic of Ireland)', 'Small Census Areas', 'Small Census Areas (Republic of Ireland)', undefined];
  assert.equal(timelineLevelName('NUTS Regions (NUTS 2)', all), 'NUTS 2');
  for (const name of ['Counties', 'Electoral Divisions (Republic of Ireland)', 'Small Census Areas (Republic of Ireland)', undefined]) {
    assert.equal(timelineLevelName(name, all), '', String(name));
  }
  const site = JSON.parse(readFileSync(new URL('../../data/database/maps.json', import.meta.url), 'utf8')).timeSeriesChains.map((/** @type {{ name: string }} */ t) => t.name);
  assert.deepEqual(site.map((/** @type {string} */ name) => timelineLevelName(name, site)).filter(Boolean), ['NUTS 1', 'NUTS 2', 'NUTS 3']);
});
