// The Republic's council maps of 1930 to 1980 are drawn from Phelim Birch's files of 25 July 2026, not
// his first ones of May (scripts/ingest/idb-phelim/council_maps_1930_80_sources.py; owner, 26 Dec 2026).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { repoPath } from '@civgraph/config/node';
import { searchableName } from '@civgraph/core/county-spellings.mjs';

const YEARS = [1930, 1931, 1941, 1942, 1944, 1950, 1953, 1955, 1957, 1965, 1966, 1977, 1980];
// To 1957 the maps were drawn a second time that day, with Leix for Laoighis.
const versionOf = (/** @type {number} */ year) => (year <= 1957 ? '2026-12-26b' : '2026-12-26');
const readJson = (/** @type {string} */ rel) => JSON.parse(readFileSync(repoPath(rel), 'utf8'));
/** @typedef {{ id: string, sourceFile: string, tileUrl: string, labelPointsUrl: string, tilePackage: { sourceSha256: string }, categoricalValues: { ENGLISH: string[], GAEILGE: string[], COUNTYNAME: string[] } }} Layer */
/** @type {Layer[]} */
const layers = readJson('render/metadata/maps-test.json').layers;
const accepted = readJson('config/tile-source-differences.json').layers;
const labels = readJson('data/database/label-points.json').layers;
const delivered = readJson('data/intake/2026-07-26-phelim-delivery.json').files;
const extents = readJson('data/database/tile-extents.json').archives;

for (const year of YEARS) {
  test(`${year}: tiles, labels and record all come from the dated file`, () => {
    const id = `local-authorities-${year}-vector`;
    const layer = /** @type {Layer} */ (layers.find((l) => l.id === id));
    const source = `render/source-cache/vector-intake/local-authorities-${year}-${versionOf(year)}.fgb`;
    assert.equal(layer.sourceFile, source);
    assert.ok(layer.tileUrl.endsWith(`/${id}-${versionOf(year)}.pmtiles`), layer.tileUrl);
    assert.ok(layer.labelPointsUrl.endsWith(`/${id}-${versionOf(year)}.labels.geojson`), layer.labelPointsUrl);
    // His file itself, so no difference is recorded.
    assert.equal(accepted[id], undefined);
    const sha256 = delivered.find((/** @type {{ path: string }} */ f) => f.path === `Civgraph/Local Authorities/${year}.fgb`).sha256;
    assert.equal(layer.tilePackage.sourceSha256, sha256);
    assert.equal(labels[id].source, source);
    assert.equal(labels[id].sourceSha256, sha256);
    assert.equal(labels[id].features, 31);
    assert.equal(extents[`${id}-${versionOf(year)}.pmtiles`].count, 31);
    assert.deepEqual(extents[`${id}-${versionOf(year)}.pmtiles`].extent, extents['local-authorities-1927-vector-test.pmtiles'].extent, 'the same outer extent as the maps before');
  });
}

test('the Laois council is Leix to 1957 and Laoighis from 1965 (owner, 26 Dec 2026)', () => {
  for (const year of YEARS) {
    const words = /** @type {Layer} */ (layers.find((l) => l.id === `local-authorities-${year}-vector`)).categoricalValues;
    const [now, not] = year <= 1957 ? ['Leix', 'Laoighis'] : ['Laoighis', 'Leix'];
    assert.ok(words.COUNTYNAME.includes(`${now} County`) && !words.COUNTYNAME.includes(`${not} County`), String(year));
    assert.ok(words.ENGLISH.includes(`${now.toUpperCase()} COUNTY COUNCIL`) && !words.ENGLISH.includes(`${not.toUpperCase()} COUNTY COUNCIL`), String(year));
  }
});

test('every council of the statistics and the 1945 result on these maps is one the map names', () => {
  const lineOf = (/** @type {string} */ rel) => readFileSync(repoPath(rel), 'utf8').trim().split('\n').map((line) => line.split(','));
  const names = (/** @type {string} */ map) => /** @type {Layer} */ (layers.find((l) => l.id === `${map}-vector`)).categoricalValues.ENGLISH;
  /** @type {Array<{ id: string, geography: string, csv: string, valueColumn: string }>} */
  const entries = readJson('data/database/data-entries.json').dataEntries.filter((/** @type {{ geography?: string }} */ e) => /^local-authorities-19[345]/.test(e.geography || ''));
  assert.equal(entries.length, 6);
  for (const e of entries) {
    const [head, ...rows] = lineOf(e.csv);
    const column = /** @type {string[]} */ (head).indexOf(e.valueColumn);
    assert.deepEqual(rows.filter((r) => r[column] !== '').map((r) => r[0]).sort(), [...names(e.geography)].sort(), e.id);
  }
  const areas = readJson('data/elections/president-constituency-results/1945-06-16/_constituencies.json').constituencies;
  for (const a of areas) assert.ok(names('local-authorities-1944').includes(a.feature), a.name);
});

test('the step from 1957 to 1965 gives the new spelling as a rename, not as land that moved', () => {
  const step = readJson('data/timeline-changes/local-authorities-1957__local-authorities-1965.json');
  const laois = step.changes.filter((/** @type {{ from: string }} */ c) => c.from === 'LEIX COUNTY COUNCIL');
  assert.deepEqual(laois.map((/** @type {{ type: string, to: string }} */ c) => [c.type, c.to]), [['renamed', 'LAOIGHIS COUNTY COUNCIL']]);
  assert.match(step.summary.text, /1 rename\), 2,527 ha/);
});

test('a search for Leix, Laoighis or Laois finds the council under each spelling', () => {
  for (const name of ['LEIX COUNTY COUNCIL', 'LAOIGHIS COUNTY COUNCIL', 'Laois']) {
    for (const query of ['leix', 'laoighis', 'laois']) assert.ok(searchableName(name).includes(query), `${query}: ${name}`);
  }
  assert.equal(searchableName('Leixlip'), 'leixlip');
  assert.equal(searchableName(null), '');
});

test("from 1953 Phelim's corrected names are used", () => {
  for (const year of YEARS.filter((y) => y >= 1953)) {
    const words = /** @type {Layer} */ (layers.find((l) => l.id === `local-authorities-${year}-vector`)).categoricalValues;
    assert.ok(words.GAEILGE.includes('Comhairle Contae Bhaile Átha Cliath') && !words.GAEILGE.includes('Comhairle Contae Bhaile Átha Cliath)'), String(year));
    assert.ok(words.COUNTYNAME.includes('Dublin County') && !words.COUNTYNAME.includes('Dublin County Council'), String(year));
    assert.ok(words.COUNTYNAME.includes('Louth County'), String(year));
  }
});
