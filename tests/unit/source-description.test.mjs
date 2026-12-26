// A Browse source page shows the publisher's own description, or Phelim Birch's, and never one the
// pipeline wrote (owner, 29 Nov 2026): scripts/lib/source-description.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { NO_MAP_SENTENCE } from '../../scripts/lib/listed-sources.mjs';
import { htmlText, publisherDescription, wholeSentences } from '../../scripts/lib/source-description.mjs';

const ODNI_LEAD = 'Open data dataset published on Open Data NI (opendatani.gov.uk) by Department of Agriculture, Environment and Rural Affairs, licensed UK Open Government Licence (OGL). Catalogue reference record; the data is served from Open Data NI.';
const IA_LEAD = 'Large raster map image item uploaded to the Internet Archive. The Browse entry hotlinks the item and download URL; Civgraph does not store the raster image.';

test("Open Data NI: the dataset's own notes after the template, as text", () => {
  assert.equal(publisherDescription({ id: 'approved-publication:opendata-ni-shoreline', description: `${ODNI_LEAD} <div style='x'><p>The primary objective &amp; aim.</p><p>Second&nbsp;part.</p></div>` }),
    'The primary objective & aim. Second part.');
  assert.equal(publisherDescription({ id: 'approved-publication:opendata-ni-x', description: ODNI_LEAD }), '', 'no notes, no description');
  assert.equal(publisherDescription({ id: 'approved-publication:opendata-ni-x', description: 'Some other text.' }), '', 'not the template: nothing is guessed');
});

test('the pipeline\'s own descriptions are never shown', () => {
  for (const [id, description] of [
    ['peatland-geoportal:context-layer-review:x', 'Best conversion source if approved: ArcGIS Feature Service (esriGeometryPolygon); use item metadata and sibling records for provenance.'],
    ['approved-publication:opendata-ie-x', 'Open data dataset published on data.gov.ie (Open Data Portal Ireland) by Marine Institute, licensed Creative Commons Attribution 4.0. Catalogue reference record; the data is served from data.gov.ie.'],
    ['approved-publication:census-cube-a0105', 'CSO PxStat statistical cube (matrix A0105). Licence: CC BY 4.0.'],
    ['election-source:aghalee-rural-district-council__1899-04-06', 'Generated election bundle for 1899 Aghalee Rural District Council election.'],
    ['medium-priority:2-x:y:00001', 'X is published as a medium-priority Civgraph source/provenance record from Met Éireann, data.gov.ie.'],
    ['raw-source:data-gov-ie:x', 'X is staged as a document source record from Dublinked.ie, data.gov.ie.'],
    ['reference-work:walker', 'The results of the general elections. How Civgraph uses it: cited.'],
  ]) assert.equal(publisherDescription({ id, description }), '', id);
});

test("the listed sources: the owner's sentence exactly, or nothing (owner, 26 Dec 2026)", () => {
  const id = 'medium-priority:5-x:y:00001';
  assert.equal(publisherDescription({ id, description: NO_MAP_SENTENCE }), 'Civgraph lists this source; it has no map of it yet.');
  assert.equal(publisherDescription({ id, description: `${NO_MAP_SENTENCE} Runtime review pending.` }), '');
  assert.equal(publisherDescription({ id: 'raw-source:x', description: NO_MAP_SENTENCE }), '', 'only on the listed sources');
});

test("Internet Archive scans: the item's own description between the template's sentences", () => {
  assert.equal(publisherDescription({ id: 'external:internet-archive-raster-map:moyle', description: `${IA_LEAD} / Moyle ward boundaries 1985 (Ballycastle)` }), 'Moyle ward boundaries 1985 (Ballycastle)');
  assert.equal(publisherDescription({ id: 'external:internet-archive-raster-map:x', description: `${IA_LEAD} / Sheet 1 / Deduplicated duplicate image records: a; b` }), 'Sheet 1');
  assert.equal(publisherDescription({ id: 'external:internet-archive-raster-map:x', description: IA_LEAD }), '');
});

test("a map's source files: Phelim Birch's description of his map, verbatim, and no other", () => {
  const maps = new Map([
    ['eds-1912', { provider: ['Phelim Birch', 'Paddy Matthews'], description: 'District Electoral Divisions/Wards of Ireland, as at 29 Apr 1912.' }],
    ['dlr-trees', { provider: ['Dún Laoghaire-Rathdown County Council'], description: 'Trees (DLR) — published by Dún Laoghaire-Rathdown County Council.' }],
  ]);
  const mapOf = (/** @type {string} */ id) => maps.get(id);
  assert.equal(publisherDescription({ id: 'map-source:eds-1912', sourceMapId: 'eds-1912', description: 'District Electoral Divisions/Wards of Ireland, as at 29 Apr 1912. 1 related provider/source row is staged.' }, mapOf),
    'District Electoral Divisions/Wards of Ireland, as at 29 Apr 1912.');
  assert.equal(publisherDescription({ id: 'map-source:dlr-trees', description: 'Trees (DLR) — published by Dún Laoghaire-Rathdown County Council.' }, mapOf), '');
  assert.equal(publisherDescription({ id: 'map-source:gone', description: 'x y z' }, mapOf), '');
});

test('curated book and table records keep their own text', () => {
  assert.equal(publisherDescription({ id: 'book:x', description: '  A  book. ' }), 'A book.');
  assert.equal(publisherDescription({ id: 'table:y', description: undefined }), '');
});

test('helpers: HTML as text; a cut-off text back to its last full sentence', () => {
  assert.equal(htmlText('<p>A&#39;s &#x2019; &rsquo;</p><script>x()</script><br>b'), "A's ’ ’ b");
  assert.equal(wholeSentences('One. Two, three and'), 'One.');
  assert.equal(wholeSentences('One. Two.'), 'One. Two.');
  assert.equal(wholeSentences('No sentence end'), 'No sentence end');
});
