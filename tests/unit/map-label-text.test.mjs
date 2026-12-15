// What a map label says and where it sits (styling plan OT22, approved 21 and 23 Nov 2026):
// title case at display time, the Irish second line, label points and their build's pieces.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bilingualLines,
  indexLabelPoints,
  labelCollisionBox,
  resolveLabelPointsUrl,
  titleCaseCaps
} from '@civgraph/map/renderer/label-text.mjs';
import { getFeatureLabel, getLabelLines, getLabelStyle, irishSecondLineField, labelFieldsForDetails, setIrishNameFields } from '@civgraph/map/renderer/labels.js';
import { boundaryLevelOf } from '@civgraph/maps-pipeline/boundary-levels.mjs';
import { extentIsIrelandLonLat, labelPointColumns } from '@civgraph/maps-pipeline/label-data.mjs';
import { SITE } from '@civgraph/config';

test('an all-caps name is drawn in title case (the styling plan samples)', () => {
  const samples = {
    'MALONE UPPER (MAIN PORTION)': 'Malone Upper (Main Portion)',
    'GRANGE OF SHILVODAN': 'Grange of Shilvodan',
    'BELFAST CB': 'Belfast CB',
    'DROMORE III': 'Dromore III',
    "ST. ANNE'S": "St. Anne's",
    'BAILE NA NGALL': 'Baile na nGall',
    'NA HÁIRNEACHA': 'Na hÁirneacha',
    'ÁTHA AN TSLÉIBHE': 'Átha an tSléibhe',
    'MCCLEAN': 'McClean',
    "O'NEILL": "O'Neill",
    'DUBLIN NO. 2': 'Dublin No. 2',
    'KILLEA-ROSS': 'Killea-Ross'
  };
  for (const [caps, wanted] of Object.entries(samples)) assert.equal(titleCaseCaps(caps), wanted, caps);
});

test('a name with no capitals words, a number alone or nothing is left as it is', () => {
  for (const value of ['Malone Upper', 'McVicker', 'Dún Laoghaire No. 2', 'Átha an tSléibhe', 'Mc Kenna', '12', '2A', '']) assert.equal(titleCaseCaps(value), value);
  assert.equal(titleCaseCaps(null), '');
  assert.equal(titleCaseCaps(undefined), '');
});

// Phelim Birch, 28 Nov 2026: names that mix cases were left in capitals. Those marked with a layer
// are real names from its feature index (render/metadata/feature-indexes).
test('a name that mixes cases has its capitals words title-cased, the rest left as written', () => {
  const samples = {
    "St. ANNE'S": "St. Anne's", // the forms Phelim named
    "St ANNE'S": "St Anne's",
    'BALLYHACKAMORE and KNOCK': 'Ballyhackamore and Knock',
    'COALISLAND WEST and NEWMILLS': 'Coalisland West and Newmills', // wards-1984
    'BOHO, CLEENISH and LETTERBREEN': 'Boho, Cleenish and Letterbreen', // wards-1984
    'BELLEEK and BOA': 'Belleek and Boa', // wards-1984
    'MOSS-SIDE and MOYARGET': 'Moss-Side and Moyarget', // wards-1984
    'KESH, EDERNEY and LACK': 'Kesh, Ederney and Lack', // wards-1993
    'TORR HEAD and RATHLIN': 'Torr Head and Rathlin', // wards-2012
    'NEWRY and MOURNE': 'Newry and Mourne', // lgd-1991-provisional
    'BALLYHOLME and GROOMSPORT': 'Ballyholme and Groomsport', // deas-1984
    'ROCKFIELD or KILLADEAS': 'Rockfield or Killadeas', // ded-1921-05-03
    'BALLYMENA No. 2 URBAN (TOWN HALL)': 'Ballymena No. 2 Urban (Town Hall)', // ded-1921-05-03
    "St. MARY'S (PART)": "St. Mary's (Part)", // eds-leinster-1985
    'St. LAWRENCE GATE': 'St. Lawrence Gate', // eds-leinster-1910
    'HILL of DOWN': 'Hill of Down', // eds-leinster-1910
    'BORRIS-in-OSSORY': 'Borris-in-Ossory', // eds-leinster-1910
    'CARRICK-on-SHANNON NO. 1 RURAL AREA': 'Carrick-on-Shannon No. 1 Rural Area', // tailte-rural-areas
    'CLONMEL No.1 RURAL AREA': 'Clonmel No.1 Rural Area', // tailte-rural-areas
    'DÚN LAOGHAIRE No. 4': 'Dún Laoghaire No. 4', // eds-leinster-1919
    'CORK No. 5 URBAN (SOUTH WARD)': 'Cork No. 5 Urban (South Ward)', // eds-munster-1907
    "St. PATRICK'S B": "St. Patrick's B", // eds-munster-1996
    "RATHFARNHAM-St. ENDA'S": "Rathfarnham-St. Enda's", // electoral-divisions-fcc2
    'DECIES without DRUM': 'Decies without Drum', // baronies-all-ireland
    'CARBERY EAST (East Division)': 'Carbery East (East Division)', // baronies-all-ireland
    'DRUMGEENY (Farney By)': 'Drumgeeny (Farney By)', // townland-boundaries
    'AGHNASKEW (CREMORNE By)': 'Aghnaskew (Cremorne By)', // townland-boundaries
    'DRUMMOND (ED Inishkeen)': 'Drummond (ED Inishkeen)', // townland-boundaries
    'NURE BEG (Part Of)': 'Nure Beg (Part Of)', // townland-boundaries
    'LEONSGARVE or LEONS (Mc Kenna)': 'Leonsgarve or Leons (Mc Kenna)', // townland-boundaries
    'MOY (Cremorne By)': 'Moy (Cremorne By)', // townland-boundaries
    'GLEBE (Castlecary ED)': 'Glebe (Castlecary ED)', // tailte-hvd-sites
    'GLENRONE RIVER AT McCREA PARK': 'Glenrone River at McCrea Park', // river-and-lake-monitoring-points-2024
    'ÁTHA an tSLÉIBHE': 'Átha an tSléibhe',
    'BAILE na nGALL': 'Baile na nGall',
    'CNOC bPORT': 'Cnoc bPort'
  };
  for (const [mixed, wanted] of Object.entries(samples)) assert.equal(titleCaseCaps(mixed), wanted, mixed);
});

test('a mixed name whose capitals are initials keeps them', () => {
  // Real names from the feature indexes: museums, parks, railways, geology, parking, 1918 seats.
  for (const value of ['UCD Archives', 'The GAA Museum', 'GPO Witness History - An Post Museum', 'OPW Maynooth University Archive & Research Centre',
    'National Irish Visual Arts Library (NIVAL)', 'Tramore Valley Park BMX Track', 'Westlink Junction to GVS', 'ORS, sandstone, conglomerate & mudstone',
    'Castletymon SC, Tymon Road North, Tallaght, D24', 'F.E. McWilliam Studio and Gallery', 'Tyrone NE', 'N.E. Liberties of Coleraine', 'Tribute Head II']) {
    assert.equal(titleCaseCaps(value), value);
  }
});

test('the Irish name is a second line only when it says something else, and never broken', () => {
  assert.deepEqual(bilingualLines('BALLYBOUGH', 'AN BAILE BOCHT'), { primary: 'Ballybough', secondary: 'An Baile Bocht' });
  assert.deepEqual(bilingualLines('Ballybough', 'An Baile Bocht'), { primary: 'Ballybough', secondary: 'An Baile Bocht' });
  assert.deepEqual(bilingualLines('Inishmore', 'inishmore'), { primary: 'Inishmore', secondary: '' });
  assert.deepEqual(bilingualLines('Skeam West', 'Sc�im Thiar'), { primary: 'Skeam West', secondary: '' }, 'a lost fada is not drawn');
  assert.deepEqual(bilingualLines('', 'An Spidéal'), { primary: 'An Spidéal', secondary: '' });
  assert.equal(bilingualLines('Ennis', 'Iniś').secondary, 'Iniś'.normalize('NFC'), 'NFC');
});

test('label points are read as id -> point and area, skipping broken features', () => {
  const points = indexLabelPoints({
    features: [
      { properties: { id: 7, area_m2: 1200 }, geometry: { coordinates: [-6.26, 53.35] } },
      { properties: { id: 'A1' }, geometry: { coordinates: [-7, 54] } },
      { properties: { id: null }, geometry: { coordinates: [-7, 54] } },
      { properties: { id: 'bad' }, geometry: { coordinates: ['x', 54] } },
      { properties: { id: 'none' }, geometry: null }
    ]
  });
  assert.deepEqual([...points.keys()], ['7', 'A1']);
  assert.deepEqual(points.get('7'), { lngLat: [-6.26, 53.35], area: 1200 });
  assert.equal(points.get('A1')?.area, 0);
  assert.equal(indexLabelPoints(null).size, 0);
});

test('a label-point file is fetched from the data origin, through /_r/ on localhost', () => {
  const url = `${SITE.dataOrigin}/data/maps/labels/dail-2023-vector.labels.geojson`;
  assert.equal(resolveLabelPointsUrl({ labelPointsUrl: url }, { hostname: 'civgraph.net', origin: 'https://civgraph.net' }), url);
  assert.equal(resolveLabelPointsUrl({ labelPointsUrl: url }, { hostname: 'localhost', origin: 'http://localhost:5190' }),
    'http://localhost:5190/_r/data/maps/labels/dail-2023-vector.labels.geojson');
  assert.equal(resolveLabelPointsUrl({}, null), '');
  assert.equal(resolveLabelPointsUrl({ labelPointsUrl: '/relative' }, null), '');
});

test('a two-line label takes more room than one line', () => {
  const one = labelCollisionBox({ x: 100, y: 100 }, 'Ballybough');
  const two = labelCollisionBox({ x: 100, y: 100 }, 'Ballybough', 'An Baile Bocht');
  assert.ok(two.bottom - two.top > one.bottom - one.top);
  assert.ok(two.right - two.left >= one.right - one.left);
  assert.equal(one.left + one.right, 200, 'centred');
});

test('map labels: title case on the drawn label only, and the Irish line only with the language control on', () => {
  const layer = { id: 'test-townlands-vector', labelProperty: 'ENG_NAME_VALUE' };
  const props = { ENG_NAME_VALUE: 'BALLYBOUGH', GLE_NAME_VALUE: 'AN BAILE BOCHT' };
  const saved = globalThis.civgraphI18n;
  try {
    delete globalThis.civgraphI18n;
    assert.equal(irishSecondLineField(layer), null, 'no language control: no Irish');
    assert.deepEqual(getLabelLines(layer, props), { primary: 'Ballybough', secondary: '' });
    assert.equal(getFeatureLabel(layer, props), 'BALLYBOUGH', 'the official form elsewhere');
    // The control turned on (the runtime is loaded), interface in English: the Irish second line.
    globalThis.civgraphI18n = { placeNameField: () => null, irishNameField: () => 'GLE_NAME_VALUE' };
    assert.deepEqual(getLabelLines(layer, props), { primary: 'Ballybough', secondary: 'An Baile Bocht' });
    // Interface in Irish: the Irish name alone, as before.
    globalThis.civgraphI18n = { placeNameField: () => 'GLE_NAME_VALUE', irishNameField: () => 'GLE_NAME_VALUE' };
    assert.deepEqual(getLabelLines(layer, props), { primary: 'An Baile Bocht', secondary: '' });
  } finally {
    if (saved === undefined) delete globalThis.civgraphI18n; else globalThis.civgraphI18n = saved;
  }
});

test('on a dark base map the halo is dark and the label colour is lightened against it', () => {
  const layer = { id: 'x', style: { color: '#1f3a93' }, labelStyle: { haloColor: '#ffffff' } };
  const light = getLabelStyle(layer);
  const dark = getLabelStyle(layer, null, { darkBase: true });
  assert.equal(light.haloColor, '#ffffff');
  assert.equal(light.color, '#1f3a93');
  assert.equal(dark.haloColor, '#111111');
  assert.notEqual(dark.color, '#1f3a93', 'a dark blue is lightened on a dark halo');
});

test('boundary levels follow the styling plan registry rules', () => {
  const cases = {
    'dail-2023-vector': 'district',
    'antrim-townlands-vector': 'townland',
    'district-electoral-divisions-boundaries-vector': 'ward',
    'counties-ireland-vector': 'county',
    'provinces-vector': 'province',
    'roi-small-areas-2022-vector': 'small-area',
    'plu-1911-vector': 'district',
    'npws-special-areas-of-conservation-vector': 'other'
  };
  for (const [id, level] of Object.entries(cases)) assert.equal(boundaryLevelOf({ id }), level, id);
  assert.equal(boundaryLevelOf({ id: 'something-new-vector', category: 'Townlands' }), 'townland', 'by category');
  assert.equal(boundaryLevelOf({}), 'other');
});

test('label-point SQL: point on surface of the joined pieces, in lon/lat, with a geodesic area', () => {
  const [area, point] = labelPointColumns(29902);
  assert.match(point, /^ST_PointOnSurface\(ST_Union\(ST_Transform\(ST_MakeValid\(geometry\), 4326\)\)\) AS geometry$/);
  assert.match(area, /^SUM\(ST_Area\(ST_Transform\(ST_MakeValid\(geometry\), 4326\), 1\)\) AS area_m2$/);
  assert.match(labelPointColumns(4326)[1], /ST_Union\(ST_MakeValid\(geometry\)\)/);
  assert.equal(labelPointColumns(null)[0], '0 AS area_m2', 'an SRID-0 source cannot be measured');
});

test('label-point SQL: an SRID-0 source whose extent is lon/lat on the island is measured as EPSG:4326', () => {
  const [area, point] = labelPointColumns(null, true);
  assert.equal(area, 'SUM(ST_Area(SetSRID(ST_MakeValid(geometry), 4326), 1)) AS area_m2');
  assert.equal(point, 'ST_PointOnSurface(ST_Union(SetSRID(ST_MakeValid(geometry), 4326))) AS geometry');
  assert.equal(labelPointColumns(29902, true)[0], labelPointColumns(29902)[0], 'a declared EPSG code wins');
  // ni-1921.fgb (no CRS in the file), and the Irish Grid extent of a projected source.
  assert.equal(extentIsIrelandLonLat([-8.177502, 54.022724, -5.432789, 55.312984]), true);
  assert.equal(extentIsIrelandLonLat([-10.662971, 51.419897, -5.43279, 55.44658]), true);
  assert.equal(extentIsIrelandLonLat([180125.56, 91135.32, 365000, 453000]), false);
  assert.equal(extentIsIrelandLonLat([-3.3, 55.9, -3.1, 56.0]), false, 'Edinburgh');
  assert.equal(extentIsIrelandLonLat(null), false);
  assert.equal(extentIsIrelandLonLat([-8, 54]), false);
});

test('map labels: the Irish second line for every reader once the map has loaded place-name-fields.json', () => {
  const layer = { id: 'test-townlands-vector', labelProperty: 'ENG_NAME_VALUE' };
  const props = { ENG_NAME_VALUE: 'BALLYBOUGH', GLE_NAME_VALUE: 'AN BAILE BOCHT' };
  const saved = globalThis.civgraphI18n;
  try {
    delete globalThis.civgraphI18n;
    setIrishNameFields({ layers: { 'test-townlands-vector': 'GLE_NAME_VALUE' }, hints: [] });
    assert.equal(irishSecondLineField(layer), 'GLE_NAME_VALUE');
    assert.deepEqual(getLabelLines(layer, props), { primary: 'Ballybough', secondary: 'An Baile Bocht' });
    // A layer the table does not list, but whose popup names a hinted property.
    setIrishNameFields({ layers: {}, hints: ['ED_GAEILGE'] });
    assert.equal(irishSecondLineField({ id: 'x', labelProperty: 'ED_ENGLISH', popupProperties: ['ED_GAEILGE'] }), 'ED_GAEILGE');
    assert.equal(irishSecondLineField({ id: 'y', labelProperty: 'NAME' }), null, 'no Irish property: English alone');
  } finally {
    setIrishNameFields(null);
    if (saved === undefined) delete globalThis.civgraphI18n; else globalThis.civgraphI18n = saved;
  }
});

test('Details page label fields: the English field and the Irish one the labels carry', () => {
  const saved = globalThis.civgraphI18n;
  delete globalThis.civgraphI18n;
  try {
    setIrishNameFields({ layers: { 'local-authorities-2024': 'GLE_NAME_VALUE' }, hints: ['GAEILGE'] });
    assert.deepEqual(labelFieldsForDetails({ id: 'local-authorities-2024', labelProperty: 'ENG_NAME_VALUE' }), { english: 'ENG_NAME_VALUE', irish: 'GLE_NAME_VALUE' });
    assert.deepEqual(labelFieldsForDetails({ id: 'md', labelProperty: 'ENGLISH', popupProperties: ['ENGLISH', 'GAEILGE'] }), { english: 'ENGLISH', irish: 'GAEILGE' });
    assert.deepEqual(labelFieldsForDetails({ id: 'stormont-1969', labelProperty: 'NAME' }), { english: 'NAME', irish: '' });
  } finally {
    setIrishNameFields(null);
    if (saved === undefined) delete globalThis.civgraphI18n; else globalThis.civgraphI18n = saved;
  }
});
