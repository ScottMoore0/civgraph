import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// NUTS 2 and NUTS 3 of Ireland and Northern Ireland, 2003-2013 and 2016-2021, built from Civgraph's
// own council maps (owner, batch 4, 11 Nov 2026). Eurostat's codes are facts; GISCO's geometry is
// non-commercial and must not be what these maps load.

const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const maps = new Map(read('data/database/maps.json').maps.map((m) => [m.id, m]));
const layers = new Map(read('render/metadata/maps-test.json').layers.map((l) => [l.id, l]));
const series = read('data/catalogue/catalogue.source.json').series.find((s) => s.id === 'census-nuts-2-regions');

const range = (prefix, from, to) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);
const NI_2021 = ['UKN06', 'UKN07', 'UKN08', 'UKN09', 'UKN0A', 'UKN0B', 'UKN0C', 'UKN0D', 'UKN0E', 'UKN0F', 'UKN0G'];
const NI_2016 = ['UKN06', 'UKN07', 'UKN08', 'UKN09', ...range('UKN', 10, 16)];
const IE_2016 = ['IE041', 'IE042', 'IE051', 'IE052', 'IE053', 'IE061', 'IE062', 'IE063'];
const EXPECTED = {
  'nuts-2-2003-2013': { NUTS_ID: ['IE01', 'IE02', 'UKN0'] },
  'nuts-3-2003-2013': { NUTS_ID: ['IE011', 'IE012', 'IE013', 'IE021', 'IE022', 'IE023', 'IE024', 'IE025', ...range('UKN0', 1, 5)] },
  'nuts-2-2016-2021': { NUTS_ID: ['IE04', 'IE05', 'IE06', 'UKN0'] },
  'nuts-3-2016-2021': { NUTS_ID: [...IE_2016, ...NI_2021], NUTS_ID_2016: [...IE_2016, ...NI_2016] },
};

test('the four NUTS maps are in maps.json, built from council maps and citing the regulations', () => {
  for (const id of Object.keys(EXPECTED)) {
    const m = maps.get(id);
    assert.ok(m, id);
    assert.match(m.files.fgb, /^https:\/\/data\.civgraph\.net\/data\/maps\/census-areas\/NUTS[23]_Ireland_(2003-2013|2016-2021)\.fgb$/, id);
    assert.doesNotMatch(JSON.stringify(m.files), /gisco|ec\.europa\.eu/i, id);
    assert.equal(m.labelProperty, 'NAME', id);
    assert.equal(m.licence, 'CC-BY-4.0', id);
    assert.match(m.licenceNote, /Built for Civgraph by joining its council maps/, id);
    const urls = m.references.map((r) => r.url);
    assert.ok(urls.some((u) => /eur-lex\.europa\.eu\/eli\/reg/.test(u)), `${id} cites a NUTS regulation`);
    assert.ok(urls.some((u) => /eurostat\/web\/nuts\/history/.test(u)), `${id} cites Eurostat's code lists`);
    assert.ok(urls.some((u) => /layers=(local-authorities-20(08|14))/.test(u)) && urls.some((u) => /layers=lgd-(1993|2012)/.test(u)), `${id} cites its council maps`);
  }
  // No map description: the drafted one was AI prose (owner, 19 Nov 2026); the codes are tested below.
  for (const id of Object.keys(EXPECTED)) assert.equal(maps.get(id).description, undefined, id);
});

test('their live layers carry Eurostat\'s codes: UKN0A-0G for 2021 and UKN10-16 for 2016', () => {
  for (const [id, codes] of Object.entries(EXPECTED)) {
    const layer = layers.get(`${id}-vector`);
    assert.ok(layer, id);
    assert.equal(layer.sourceMapId, id);
    assert.equal(layer.labelProperty, 'NAME');
    assert.equal(layer.promoteId, 'id');
    for (const [field, want] of Object.entries(codes)) assert.deepEqual([...layer.categoricalValues[field]].sort(), [...want].sort(), `${id} ${field}`);
  }
});

test('the catalogue row lists the NUTS maps in the order of Phelim Birch\'s document, each year once, and the four are signed off', () => {
  // By NUTS iteration, not by Republic and Northern Ireland (Phelim Birch review #8); his document's order
  // and headings since his answers of 21 Dec 2026, when 1999 and 2024-27 got their own maps at every level; level by level, and so named, since his document of 27 Dec 2026.
  assert.deepEqual(series.members.filter((id) => !series.variantOf[id]).map((id) => series.labels[id]), [
    'NUTS 1, 2024-27 (current)', 'NUTS 1, 2003-21', 'NUTS 1, 1999', 'NUTS 1, 1995', 'NUTS 1, 1981-92',
    'NUTS 2, 2024-27 (current)', 'NUTS 2, 2016-21', 'NUTS 2, 2003-13', 'NUTS 2, 1999', 'NUTS 2, 1995', 'NUTS 2, 1981-92',
    'NUTS 3, 2024-27 (current)', 'NUTS 3, 2016-21', 'NUTS 3, 2003-13', 'NUTS 3, 1999', 'NUTS 3, 1995', 'NUTS 3, 1981-92',
  ]);
  // He describes the CSO and OSNI map as the one of 2003-13 (27 Dec 2026); the one built from council maps is its version.
  assert.equal(series.labels['nuts-2-all-ireland'], 'NUTS 2, 2003-13');
  const signed = new Set(read('data/catalogue/catalogue.source.json').signedOff.map((s) => s.id));
  for (const id of Object.keys(EXPECTED)) assert.ok(signed.has(id), id);
});

test('the Tailte NUTS maps label each area by its own name, not "Ireland"', () => {
  assert.equal(maps.get('tailte-nuts2-boundaries-ungeneralised').labelProperty, 'NUTS2NAME');
  assert.equal(maps.get('tailte-nuts3-boundaries-generalised-20m').labelProperty, 'NUTS3NAME');
  assert.equal(layers.get('tailte-nuts2-boundaries-ungeneralised-vector').labelProperty, 'NUTS2NAME');
  assert.equal(layers.get('tailte-nuts3-boundaries-generalised-20m-vector').labelProperty, 'NUTS3NAME');
  for (const id of ['tailte-nuts2-boundaries-ungeneralised-vector', 'tailte-nuts3-boundaries-generalised-20m-vector']) {
    const names = read(`render/metadata/feature-indexes/${id}.json`).items.map((i) => i.name);
    assert.ok(names.length > 1 && !names.includes('Ireland'), id);
  }
});

test('the Republic-only Tailte Eireann maps are versions of their iteration, not rows or members of their own (Phelim Birch review #8, #9)', () => {
  assert.deepEqual(series.variantOf, {
    'tailte-nuts2-boundaries-ungeneralised': 'nuts-2-2016-2021',
    'tailte-nuts3-boundaries-generalised-20m': 'nuts-3-2016-2021',
  });
  // The one built from council maps is hidden (Phelim Birch, 27 Dec 2026: the two are identical).
  const all = read('data/catalogue/catalogue.source.json').series;
  for (const id of Object.keys(series.variantOf)) assert.equal(all.filter((s) => s.members.includes(id)).length, 1, `${id} is in one row`);
});

// Phelim Birch's NUTS maps of 1981-92, 1995 and 1999 (levels 1-3) and 2024-27 (levels 1-3), added as he named
// them, credited to him, CC BY 4.0 (owner, 9 Dec 2026; 1999 and 2024-27 levels 2-3 on 21 Dec 2026). What he
// wrote about each is in data/catalogue/descriptions.json, not in maps.json.
const PHELIM = {
  'nuts-1-1981-1992': ['R7B', 'R8'],
  'nuts-2-1981-1992': ['R7B', 'R8'],
  'nuts-3-1981-1992': ['R7B', ...range('R800', 1, 9)],
  'nuts-1-1995': ['IE', 'UKB'],
  'nuts-2-1995': ['IE', 'UKB'],
  'nuts-3-1995': ['UKB', ...range('IE00', 1, 8)],
  'nuts-1-1999': ['IE', 'UKN'],
  'nuts-2-1999': ['IE01', 'IE02', 'UKN'],
  'nuts-3-1999': [...range('IE01', 1, 3), ...range('IE02', 1, 5), ...range('UKN0', 1, 5)],
  'nuts-1-2003-2021': ['IE', 'UKN'],
  'nuts-1-2024-2027': ['IE'],
  'nuts-2-2024-2027': ['IE04', 'IE05', 'IE06'],
  'nuts-3-2024-2027': IE_2016,
};

test("Phelim Birch's NUTS maps carry his names, his credit, CC BY 4.0, no description, and the codes of their version", () => {
  for (const [id, codes] of Object.entries(PHELIM)) {
    const m = maps.get(id);
    assert.ok(m, id);
    assert.match(m.name, /^NUTS (1981-92|1995|1999|2003-21|2024-27) Level [123]$/, id);
    assert.deepEqual(m.provider, ['Phelim Birch'], id);
    assert.equal(m.licence, 'CC-BY-4.0', id);
    assert.equal(m.description, undefined, id);
    assert.match(m.files.fgb, /^https:\/\/data\.civgraph\.net\/data\/maps\/census-areas\/NUTS[123]_Ireland_[0-9-]+\.fgb$/, id);
    // The document's heading says which maps are in force.
    assert.equal(series.labels[id].replace(/ \(current\)$/, ''), m.name.replace(/^NUTS (\S+) Level (\d)$/, 'NUTS $2, $1'), id);
    assert.ok(series.members.includes(id), id);
    const layer = layers.get(`${id}-vector`);
    assert.ok(layer, id);
    assert.equal(layer.labelProperty, 'NUTS_NAME', id);
    assert.deepEqual([...layer.categoricalValues.NUTS_ID].sort(), [...codes].sort(), id);
  }
});
