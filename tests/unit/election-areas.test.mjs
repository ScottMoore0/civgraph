// data/elections/election-areas.json: every election in it exists and takes the map it names, every
// contest with an area has its areas on that map, one for one, and nothing is matched by likeness.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildUniqueElectionEntries } from '../../scripts/build/election-manifest/entries.mjs';
import { electionKey } from '../../scripts/build/election-manifest/classify.mjs';
import { resolveElectionGeography } from '../../scripts/build/election-manifest/geography.mjs';
import { buildLayerLookup, featureIndexForLayer, loadFeatureIndexes } from '../../scripts/build/election-manifest/feature-indexes.mjs';
import { buildFeatureLookup, listedAreaAnchor, listedFeatures, matchFeaturesForResult } from '../../scripts/build/election-manifest/feature-matching.mjs';
import { isSyntheticNonGeographicResult } from '../../scripts/build/election-manifest/anchors.mjs';
/** @typedef {import('../../scripts/build/election-manifest/types.mjs').ElectionEntry} ElectionEntry */
/** @typedef {import('../../scripts/build/election-manifest/types.mjs').ListedArea} ListedArea */

const read = (/** @type {string} */ file) => JSON.parse(readFileSync(file, 'utf8'));
/** @type {Array<{ election: string, sourceMapId: string, source: string, laterEdition?: boolean, areas: Record<string, ListedArea[]> }>} */
const listed = read('data/elections/election-areas.json').elections;
/** @type {Map<string, ElectionEntry>} */
const entries = new Map(buildUniqueElectionEntries(read('data/elections-source/data/elections_index.json')).map((entry) => [electionKey(entry), entry]));
const layers = read('render/metadata/maps-test.json').layers;
const bySource = buildLayerLookup(layers);
const indexes = loadFeatureIndexes(layers);
const entryOf = (/** @type {string} */ key) => /** @type {ElectionEntry} */ (entries.get(key));
const namesOf = (/** @type {string} */ key) => (entryOf(key).constituencies || []).map(String);
const lookupFor = (/** @type {ElectionEntry} */ entry) => {
  const geography = resolveElectionGeography(entry);
  const index = featureIndexForLayer(indexes, bySource.get(String(geography.sourceMapId)), geography.sourceMapId);
  return { geography, lookup: buildFeatureLookup(index, geography.sourceMapId, geography) };
};
const areasOf = (/** @type {string} */ key, /** @type {string} */ name) => {
  const { geography, lookup } = lookupFor(entryOf(key));
  return matchFeaturesForResult(lookup, entryOf(key), geography, { constituency: name }, entryOf(key));
};

test('every election is listed once, is on file, takes the map named and has its source', () => {
  assert.equal(new Set(listed.map((row) => row.election)).size, listed.length);
  for (const row of listed) {
    assert.ok(entries.has(row.election), row.election);
    assert.equal(resolveElectionGeography(entryOf(row.election)).sourceMapId, row.sourceMapId, row.election);
    assert.ok(row.source, row.election);
  }
});

test('every contest with an area has its areas on the map, and no area is used twice', () => {
  for (const row of listed) {
    const contests = namesOf(row.election).filter((name) => !isSyntheticNonGeographicResult(entryOf(row.election), name));
    assert.deepEqual(contests.toSorted(), Object.keys(row.areas).toSorted(), row.election);
    const used = contests.flatMap((name) => {
      const areas = areasOf(row.election, name);
      assert.equal(areas.length, row.areas[name]?.length, `${row.election} ${name}`);
      return areas.map((area) => String(area.id));
    });
    assert.equal(new Set(used).size, used.length, row.election);
  }
});

test('a council by-election is drawn on the last ward map dated on or before its day', () => {
  const wardMaps = layers.map((/** @type {{ sourceMapId?: string }} */ layer) => String(layer.sourceMapId)).filter((/** @type {string} */ id) => /^ded-\d{4}-\d\d-\d\d$/.test(id)).toSorted();
  for (const row of listed.filter((r) => r.sourceMapId.startsWith('ded-'))) {
    const day = String(row.election.split('__')[1]);
    assert.equal(row.sourceMapId, wardMaps.findLast((/** @type {string} */ id) => id.slice(4) <= day), row.election);
  }
});

test('the Dail elections of 1921 and 1922 take every division of 1918 outside the six counties once', () => {
  const six = /^(Antrim|Armagh|Belfast|Down|Fermanagh|Londonderry|Tyrone)\b/;
  const divisions = (featureIndexForLayer(indexes, bySource.get('pc-1918-ireland'))?.items || []).map((item) => item.name).filter((name) => !six.test(name));
  for (const key of ['dail-eireann__1921-05-24', 'dail-eireann__1922-06-16']) {
    assert.deepEqual(namesOf(key).flatMap((name) => areasOf(key, name).map((area) => area.name)).toSorted(), divisions.toSorted(), key);
  }
});

test('a ward name the map has twice is the right county’s, and its label goes there', () => {
  const key = 'bangor-borough-council__1935-03-15';
  const { geography } = lookupFor(entryOf(key));
  const [ward] = areasOf(key, 'Clifton Ward');
  assert.ok(ward?.aliases?.includes('DOWN'));
  assert.deepEqual(listedAreaAnchor(geography, 'Clifton Ward', ward || null)?.center, ward?.center);
  assert.equal(listedAreaAnchor(geography, 'No such ward', ward || null), null);
});

test('a contest or an area that is not there gets nothing, and an election not listed is matched as before', () => {
  const { lookup } = lookupFor(entryOf('dail-eireann__1921-05-24'));
  assert.deepEqual(listedFeatures(lookup, { sourceMapId: 'pc-1918-ireland', areas: { Cavan: ['Cavan E', 'Cavan'] } }, 'Cavan'), []);
  assert.deepEqual(listedFeatures(lookup, { sourceMapId: 'pc-1918-ireland', areas: { Cavan: ['Cavan E'] } }, 'Clare'), []);
  assert.equal(listedFeatures(lookup, { sourceMapId: 'pc-1918-ireland' }, 'Cavan'), null);
  assert.equal(resolveElectionGeography({ .../** @type {ElectionEntry} */ (entryOf('dail-eireann__1921-05-24')), date: '1923-08-27' }).sourceMapId, null);
});
