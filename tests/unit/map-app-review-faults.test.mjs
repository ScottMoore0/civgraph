// Faults Phelim Birch reported in his review of the catalogue (26 Nov to 3 Dec 2026), each held by
// the words or classes the fault was about.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chipHtml } from '@civgraph/map/catalogue/view-maps.js';
import { CATALOGUE_CSS } from '@civgraph/map/catalogue/styles.js';
import { ELECTION_SHELF_COLOURS } from '@civgraph/map/views/colours.mjs';
import { BODY_GROUPS, rowHtml } from '@civgraph/map/catalogue/view-elections.js';

/** @typedef {import('@civgraph/map/catalogue/index.js').CatalogueNext} CatalogueNext */
const row = /** @type {import('@civgraph/map/catalogue/catalogue-types.js').CatalogueRow} */ (/** @type {unknown} */ ({ id: 'r', name: 'Row', members: [], shelf: 'water' }));
/** @param {Record<string, unknown>} rec */
const pane = (rec) => /** @type {CatalogueNext} */ (/** @type {unknown} */ ({ rec: () => rec, mapSummary: () => '1984 · A provider', thumb: () => '' }));

test("a map's note is not in its hover text; it says when the map is incomplete, and the chip is marked", () => {
  const part = chipHtml(pane({ status: 'incomplete', note: 'A long note.' }), row, { id: 'm', label: '1984' });
  assert.match(part, /title="1984 · A provider · incomplete"/);
  assert.match(part, /cn-chip--part/);
  assert.doesNotMatch(part, /A long note/);
  assert.match(CATALOGUE_CSS, /\.cn-chip--part:not\(\[aria-pressed="true"\]\) \{[^}]*dashed/);
  assert.doesNotMatch(chipHtml(pane({ status: 'ready' }), row, { id: 'm', label: '1984' }), /cn-chip--part/);
});

test('an election row has no tag for its body or for being a bye-election', () => {
  const e = /** @type {Parameters<typeof rowHtml>[1]} */ (/** @type {unknown} */ ({ key: 'k', title: '1928 Kildare bye-election', date: '1928-06-27', body: 'Dáil Éireann', bodySlug: 'dail-eireann', kind: 'by-election', seats: 1 }));
  const html = rowHtml(pane({}), e);
  assert.doesNotMatch(html, /cn-badge/);
  assert.match(html, /1928 Kildare bye-election/);
});

test('every election shelf has a colour of its own', () => {
  const used = BODY_GROUPS.map((s) => /** @type {Record<string, string>} */ (ELECTION_SHELF_COLOURS)[s.id]);
  assert.ok(used.every(Boolean), JSON.stringify(used));
  assert.equal(new Set(used).size, used.length);
});

test('the map app writes "bye-election" in its own words', () => {
  for (const file of ['packages/map/src/catalogue/view-elections.js', 'packages/map/src/app/timeline/controls.js', 'packages/map/src/election/trends-methods.js', 'site/maps/index.template.html']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /'By-elections'|(?:skipping|Hide) by-elections|by-elections are excluded/, file);
  }
});

test('the Details page has no "Priority Property" row', () => {
  assert.doesNotMatch(readFileSync('packages/map/src/ui/map-details.js', 'utf8'), /Priority Property/);
});
