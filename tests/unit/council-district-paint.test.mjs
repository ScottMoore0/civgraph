// Council maps show party colours in the District view for every year (owner, 22 Dec 2026, B19).
// The council maps before 2014 print their councils' names in capitals ("DUNGANNON" on lgd-1972,
// lgd-1984 and lgd-1993) and Londonderry for Derry on lgd-1972; the results name the council
// ("Dungannon", "Derry"), and MapLibre's match is exact, so 1973-2011 drew every council grey.
// For every local election round on record, each council it names must find its area on the map
// the build gives that year, through the paint the map draws (MapLibre's own evaluator).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { createExpression } = await import('@maplibre/maplibre-gl-style-spec');
const { resultMatchExpression, resultPaintOptions } = await import('@civgraph/map/election/area-join.mjs');
const { councilFeatureAliases } = await import('@civgraph/map/election/result-match.mjs');
const { resolveLocalGovernmentCouncilGeography } = await import('../../scripts/build/election-manifest/geography.mjs');
const { buildUniqueElectionEntries } = await import('../../scripts/build/election-manifest/entries.mjs');

const ROOT = path.resolve(import.meta.dirname, '../..');
const INDEX = path.join(ROOT, 'data/elections-source/data/elections_index.json');
const names = (/** @type {string} */ mapId) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/database/spatial-index', `${mapId}.json`), 'utf8')).map((/** @type {{ name: string }} */ f) => f.name);

/** The paint of a council map, as buildElectionMatchExpression builds it, evaluated on one label. */
function painter(/** @type {string[]} */ councils) {
  // A council row as councilPaintRows reads it.
  const rows = councils.map((council) => ({ constituency: council, matchName: council, paintNames: councilFeatureAliases(council), matched: true }));
  const expression = resultMatchExpression(rows, (row) => row.constituency, 'none', resultPaintOptions(['get', 'label'], null, true));
  const compiled = createExpression(expression);
  assert.equal(compiled.result, 'success', JSON.stringify(compiled.value));
  return (/** @type {string} */ label) => /** @type {any} */ (compiled.value).evaluate({ zoom: 7 }, { type: 'Polygon', properties: { label } });
}

// Each local round as the build reads it: its councils (a result's localBody) and its date.
const rounds = buildUniqueElectionEntries(JSON.parse(fs.readFileSync(INDEX, 'utf8')))
  .filter((entry) => entry.bodyGroup === 'local-government')
  .map((entry) => ({ date: String(entry.date), councils: /** @type {{ bodies?: string[] }} */ (entry).bodies || [] }))
  .sort((a, b) => a.date.localeCompare(b.date));

test('every local election round is covered, 1973 to the newest', () => {
  assert.ok(rounds.length >= 75, `${rounds.length} rounds`);
  for (const year of ['1973', '1977', '1985', '1993', '2005', '2011', '2014', '2023']) assert.ok(rounds.some(({ date }) => date.startsWith(year)), year);
});

for (const { date, councils } of rounds) {
  test(`${date}: each council of the round is painted on its council map`, () => {
    assert.ok(councils.length, 'councils');
    const mapId = /** @type {{ sourceMapId: string }} */ (resolveLocalGovernmentCouncilGeography({ bodyGroup: 'local-government', date })).sourceMapId;
    const paint = painter(councils);
    const painted = new Set(names(mapId).map(paint));
    const missing = councils.filter((council) => !painted.has(council));
    assert.deepEqual(missing, [], `${mapId}: no area for ${missing.join(', ')}`);
  });
}

test('the match ignores case on council maps only; a constituency map stays exact', () => {
  const rows = [{ constituency: 'Dungannon', matchName: 'Dungannon', matched: true }];
  const council = createExpression(resultMatchExpression(rows, () => 'yes', 'no', resultPaintOptions(['get', 'label'], null, true)));
  const exact = createExpression(resultMatchExpression(rows, () => 'yes', 'no', resultPaintOptions(['get', 'label'], null, false)));
  const at = (/** @type {any} */ e, /** @type {string} */ label) => e.value.evaluate({ zoom: 7 }, { type: 'Polygon', properties: { label } });
  assert.equal(at(council, 'DUNGANNON'), 'yes');
  assert.equal(at(council, 'Dungannon'), 'yes');
  assert.equal(at(exact, 'DUNGANNON'), 'no');
  assert.equal(at(exact, 'Dungannon'), 'yes');
});
