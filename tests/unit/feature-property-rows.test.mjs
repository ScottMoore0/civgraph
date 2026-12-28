// The click panel's "All Properties" list (packages/map/src/ui/feature-property-rows.mjs): on
// every map layer, the field its labels come from is listed, first, and its Irish and Ulster-Scots
// fields follow where it has them (Phelim Birch, 23 Dec 2026: St. Peter's, Cork, on a Paddy
// Matthews map did not list its label's field).
//
//   node --test feature-property-rows.test.mjs (in the unit tests folder)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PANEL_EXCLUDED_KEYS, isInternalKey, panelPropertyRows, ulsterScotsField } from '@civgraph/map/ui/feature-property-rows.mjs';

const layers = JSON.parse(readFileSync('render/metadata/maps-test.json', 'utf8')).layers;
const irishFields = JSON.parse(readFileSync('site/assets/i18n/place-name-fields.json', 'utf8')).layers;

test('every layer: the label field leads the list, then its Irish and Ulster-Scots fields', () => {
  const failures = [];
  let checked = 0;
  for (const layer of layers) {
    const english = layer.labelProperty;
    if (typeof english !== 'string' || !english) continue;
    const irish = irishFields[layer.id] || irishFields[layer.sourceMapId] || '';
    const props = { civ_fid: 7, OBJECTID: 3 };
    for (const key of [...(layer.popupProperties || []), ...(layer.categoricalProperties || [])]) props[key] = 'other';
    props[english] = "St. Peter's";
    if (irish) props[irish] = 'Naomh Peadar';
    const sco = ulsterScotsField(layer, props);
    const rows = panelPropertyRows(props, { english: [english, ...(layer.labelPropertyFallbacks || [])], irish, ulsterScots: sco });
    checked += 1;
    const want = [english, ...(irish && irish !== english ? [irish] : []), ...(sco && sco !== english && sco !== irish ? [sco] : [])];
    const got = rows.slice(0, want.length).map((row) => row.key);
    if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${layer.id}: wanted ${want.join(', ')} first, got ${got.join(', ')}`);
  }
  assert.ok(checked > 1000, `only ${checked} layers have a label field`);
  assert.deepEqual(failures, []);
});

test('a label field the list used to drop (Name) is listed and marked as the English label', () => {
  const rows = panelPropertyRows({ Name: "St. Peter's", civ_fid: 1, AREA: 5, County: 'Cork' }, { english: 'Name' });
  assert.deepEqual(rows, [{ key: 'Name', value: "St. Peter's", label: 'en' }, { key: 'County', value: 'Cork' }]);
});

test('the label fallback the feature has is the one listed', () => {
  const rows = panelPropertyRows({ NAME_2: 'Ballymena', TYPE: 'x' }, { english: ['NAME_1', 'NAME_2'] });
  assert.equal(rows[0].key, 'NAME_2');
  assert.equal(rows[0].label, 'en');
});

test('row ids and bookkeeping fields stay out, unless a label comes from them', () => {
  assert.ok(isInternalKey('civ_fid', 1) && isInternalKey('OBJECTID_1', 1) && isInternalKey('id', '12'));
  assert.ok(!isInternalKey('id', 'abc'));
  assert.ok(PANEL_EXCLUDED_KEYS.includes('NAME'));
  assert.deepEqual(panelPropertyRows({ id: 12 }, { english: 'id' }), [{ key: 'id', value: 12, label: 'en' }]);
});

test('Ulster-Scots fields: OpenStreetMap name:sco', () => {
  assert.equal(ulsterScotsField({ popupProperties: ['name', 'name:ga', 'name:sco'] }), 'name:sco');
  assert.equal(ulsterScotsField({ popupProperties: ['GA', 'SCORE'] }), '');
  const rows = panelPropertyRows({ name: 'Belfast', 'name:ga': 'Béal Feirste', 'name:sco': 'Bilfawst', x: 1 }, { english: 'name', irish: 'name:ga', ulsterScots: 'name:sco' });
  assert.deepEqual(rows.map((row) => [row.key, row.label]), [['name', 'en'], ['name:ga', 'ga'], ['name:sco', 'sco'], ['x', undefined]]);
});

test("a value that is only a path on somebody's computer is not listed, whatever its field; a web address is", () => {
  // The two layers whose tiles carry their publisher's own paths.
  const lca = panelPropertyRows({ LCA_NAME: 'Scrabo', DESCRIPTIO: 'I:\\lcatext\\lca\\1.doc', Hyperlink: 'https://www.daera-ni.gov.uk/x' }, { english: 'LCA_NAME' });
  assert.deepEqual(lca.map((row) => row.key), ['LCA_NAME', 'Hyperlink']);
  const fsu = panelPropertyRows({ WATERBODY: 'ALLOW', layer: '01041', path: 'Z:/Staff/134 outlines/01041.shp' }, { english: ['path', 'WATERBODY'] });
  assert.deepEqual(fsu.map((row) => row.key), ['WATERBODY', 'layer']);
  assert.deepEqual(panelPropertyRows({ path: 'Bridle path', note: 'Class A: drives' }, {}).map((row) => row.key), ['path', 'note']);
});
