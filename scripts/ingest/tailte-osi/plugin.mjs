// Tailte Eireann / Ordnance Survey boundary derivations: the 1920s NI DED files and the county
// electoral divisions drawn from them; and the outline of the Republic, joined from Tailte's counties.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

const ED = 'data/maps/electoral-divisions';
const LG = 'data/maps/local-government';
const CACHE = 'render/source-cache/vector-intake';
// The files ni_larne_harbour.py writes, with the map whose tile source each one is.
/** @type {Array<[file: string, mapId: string]>} */
const LARNE = [
  [`${ED}/NorthernIrelandDEDs1926_v2.fgb`, 'deds-ni-1926'],
  [`${ED}/NI_DEDs_1930_v2.fgb`, 'ded-1925-06-24'],
  [`${ED}/NI_DEDs_1924-04-01_v2_partial.fgb`, 'ded-1924-04-01'],
  [`${ED}/NI_DEDs_1924-06-20_v2_partial.fgb`, 'ded-1924-06-20'],
  [`${ED}/NI_DEDs_1925-04-01_v3_partial.fgb`, 'ded-1925-04-01'],
  [`${ED}/NI_DEDs_1930-04-01_v2_partial.fgb`, 'ded-1930-04-01'],
  [`${ED}/NI_County_Electoral_Divisions_1924-04-01_v2_partial.fgb`, 'county-ed-1924-04-01'],
  [`${ED}/NI_County_Electoral_Divisions_1924-06-20_v2.fgb`, 'county-ed-1924-06-20'],
  [`${LG}/NI_Admin_Areas_1921-05-03_1924-04-01_v2.fgb`, 'admin-areas-1921-05-03'],
  [`${LG}/NI_Admin_Areas_1924-06-01_1927-04-01_v2.fgb`, 'admin-areas-1924-06-01'],
  [`${LG}/NI_Admin_Areas_1928-01-23_1929-01-23_v2.fgb`, 'admin-areas-1928-01-23'],
  [`${LG}/Admin_Areas_01-04-1930_v2.fgb`, 'admin-areas-1930-04-01'],
];
// The files ni_larne_harbour_districts.py rewrites: those a map is drawn from, with that map; the rest under data/maps/.
/** @type {Array<[file: string, mapId: string]>} */
const LARNE_TILED = [
  [`${ED}/NI_DEDs_1921_v2.fgb`, 'ded-1921-05-03'],
  [`${ED}/County_Electoral_Divisions_1911_v2.fgb`, 'county-ed-1911'],
  [`${ED}/NI_County_Electoral_Divisions_1921-05-03_v2.fgb`, 'county-ed-1921-05-03'],
  ['data/maps/parliamentary/StormontConstituencies1929_v2.fgb', 'stormont-1929'],
  [`${ED}/Wards_DEDs_Ulster_1911_census_v3.fgb`, 'eds-ulster-1911'],
  [`${ED}/Wards_DEDs_Ulster_1912_v3.fgb`, 'eds-ulster-1912'],
  [`${ED}/Wards_DEDs_Ulster_1913_v3.fgb`, 'eds-ulster-1913'],
  [`${ED}/Wards_DEDs_Ulster_1914_v3.fgb`, 'eds-ulster-1914'],
  [`${ED}/Wards_DEDs_Ulster_1915_v3.fgb`, 'eds-ulster-1915'],
  [`${ED}/Wards_DEDs_Ulster_1916_v3.fgb`, 'eds-ulster-1916'],
  [`${ED}/Wards_DEDs_Ulster_1921_v3.fgb`, 'eds-ulster-1921-nine-county'],
];
const LARNE_DISTRICTS = [
  ...['Unions_1901', 'Unions_1911', 'Unions_1921', 'Unions_NI_1921-04-01', 'Unions_NI_1924-04-01', 'Union_Parts_1901', 'Union_Parts_1911', 'Union_Parts_1921']
    .map((name) => `local-government/Poor_Law_${name}`),
  'local-government/Rural_Urban_Districts_1901', 'local-government/Rural_Urban_Districts_1911', 'local-government/Administrative_Counties_1899',
  ...['1921-04-01', '1924-04-01', '1929-01-01'].map((date) => `health/Dispensary_Districts_NI_${date}`),
];

// The files ni_deds_added.py writes, with the map each is drawn on.
/** @type {Array<[file: string, mapId: string]>} */
const ADDED = [
  ['NI_DEDs_1924-06-20_v3', 'ded-1924-06-20'],
  ['NI_DEDs_1925-04-01_v4', 'ded-1925-04-01'],
  ['NI_DEDs_1935-06-26_v3_partial', 'ded-1935-06-26'],
  ['NI_DEDs_1950-04-01_v3_partial', 'ded-1950-04-01'],
  ['NI_DEDs_1958-04-01_v3_partial', 'ded-1958-04-01'],
  ['NI_DEDs_1969-04-02_v3_partial', 'ded-1969-04-02'],
];

// The other editions of the same divisions, by ni_deds_added_elsewhere.py.
const ELSEWHERE = [
  '1924-04-01', '1937-04-01', '1938-04-01', '1938-05-15', '1938-05-23', '1939-04-01', '1939-05-23', '1945-04-01',
  '1946-04-01', '1946-06-11', '1947-04-01', '1947-10-02', '1948-04-01', '1949-04-01', '1949-05-30', '1949-07-01',
  '1949-07-07', '1954-08-01', '1955-04-01', '1956-04-01', '1957-04-01', '1962-01-01', '1962-04-01', '1963-09-13',
  '1964-04-01', '1964-06-02', '1965-04-01', '1966-07-04', '1967-04-01', '1968-04-01', '1969-04-01',
];

export default definePlugin({
  id: 'tailte-osi',
  title: 'NI DED and county electoral division derivations, and the outline of the Republic',
  kinds: ['maps'],
  personalData: { contains: false, handling: 'none' },
  sources: [
    { id: 'civgraph-deds-1920s', title: "Civgraph's 1920s Northern Ireland DED layers (ded-1925-06-24, ded-1930-04-01)", rights: 'CC-BY', licence: 'CC BY 4.0 (from Tailte Eireann / OSi electoral divisions)' },
    { id: 'belfast-gazette-128', title: 'Belfast Gazette issue 128, 7 Dec 1923, pp. 536-540 (county electoral division orders)', publisher: 'The Belfast Gazette', url: 'https://www.thegazette.co.uk/Belfast/issue/128', rights: 'OGL', licence: 'Open Government Licence' },
    { id: 'tailte-counties-2019', title: 'Counties - National Statutory Boundaries - 2019', publisher: 'Tailte Éireann', url: 'https://data-osi.opendata.arcgis.com/datasets/osi::counties-national-statutory-boundaries-2019', rights: 'CC-BY', licence: 'CC BY 4.0' },
    { id: 'belfast-gazette-105', title: 'Belfast Gazette issue 105, 29 Jun 1923, p. 288 (Whitehead, Templecorran and Island Magee South)', publisher: 'The Belfast Gazette', url: 'https://www.thegazette.co.uk/Belfast/issue/105', rights: 'OGL', licence: 'Open Government Licence' },
    { id: 'belfast-gazette-809', title: 'Belfast Gazette issue 809, 25 Dec 1936, p. 486 (the divisions of Kilkeel Rural District)', publisher: 'The Belfast Gazette', url: 'https://www.thegazette.co.uk/Belfast/issue/809', rights: 'OGL', licence: 'Open Government Licence' },
    { id: 'belfast-gazette-1424', title: 'Belfast Gazette issue 1424, 8 Oct 1948, p. 245 (the divisions of Dungannon Rural District)', publisher: 'The Belfast Gazette', url: 'https://www.thegazette.co.uk/Belfast/issue/1424', rights: 'OGL', licence: 'Open Government Licence' },
    { id: 'belfast-gazette-1848', title: 'Belfast Gazette issue 1848, 23 Nov 1956, p. 311 (Newtownabbey Urban District bill)', publisher: 'The Belfast Gazette', url: 'https://www.thegazette.co.uk/Belfast/issue/1848', rights: 'OGL', licence: 'Open Government Licence' },
    { id: 'osni-townlands', title: 'OSNI Open Data - Largescale Boundaries - Townlands', publisher: 'Ordnance Survey of Northern Ireland', url: 'https://admin.opendatani.gov.uk/dataset/osni-open-data-largescale-boundaries-townlands', rights: 'OGL', licence: 'Open Government Licence v3.0' },
    { id: 'census-ni-1926', title: 'Census of Northern Ireland 1926, Topographical Index and General Report', publisher: 'HMSO Belfast', rights: 'facts-with-citation' },
  ],
  inputs: {
    srcDir: { default: ED, description: 'folder holding the published DED files' },
    counties: { default: 'data/maps/baronies-parishes/Counties_Ireland.fgb', description: 'the Counties of Ireland map: Tailte Éireann\'s 26 counties of 2019, unaltered, with the six of Northern Ireland' },
  },
  steps: {
    'newcastle-merge': {
      title: 'Merge Newcastle North and South into one DED in the 1920s NI DED files and their LODs',
      argv: ['python', 'scripts/ingest/tailte-osi/ni_deds_newcastle_merge.py', '--src-dir', '{input:srcDir}'],
      outputs: [`${ED}/NorthernIrelandDEDs1926.fgb`, `${ED}/NorthernIrelandDEDs1926-lod0.fgb`, `${ED}/NorthernIrelandDEDs1926-lod1.fgb`, `${ED}/NI_DEDs_1930.fgb`, `${ED}/NI_DEDs_1930-lod0.fgb`, `${ED}/NI_DEDs_1930-lod1.fgb`, `${CACHE}/deds-ni-1926.fgb`, `${CACHE}/ded-1930-04-01.fgb`],
      needs: [`${ED}/NI_DEDs_1930.fgb`],
    },
    'larne-harbour': {
      title: 'Draw Larne harbour as the OSNI six-inch shows it on the DED, county division and district files of 1921-30',
      argv: ['python', 'scripts/ingest/tailte-osi/ni_larne_harbour.py', '--src-dir', '{input:srcDir}'],
      outputs: LARNE.flatMap(([file, mapId]) => [file, `${CACHE}/${mapId}.fgb`]),
      needs: [`${ED}/NI_DEDs_1930.fgb`, `${LG}/Admin_Areas_01-04-1930.fgb`],
    },
    'larne-harbour-districts': {
      title: 'Give the 1921 DED file, the 1911 and 1921 county divisions, and the union, district and administrative county files of 1899-1929 the same Larne harbour',
      argv: ['python', 'scripts/ingest/tailte-osi/ni_larne_harbour_districts.py', '--src-dir', '{input:srcDir}'],
      outputs: [...LARNE_TILED.flatMap(([file, mapId]) => [file, `${CACHE}/${mapId}.fgb`]), ...LARNE_DISTRICTS.map((name) => `data/maps/${name}_v2.fgb`)],
      needs: [`${ED}/NI_DEDs_1930_v2.fgb`],
    },
    'county-eds-1911-ids': {
      title: 'Give the 122 county electoral divisions of 1911 without an id one of their own',
      argv: ['python', 'scripts/ingest/tailte-osi/county_eds_1911_ids.py', '--src-dir', '{input:srcDir}'],
      outputs: [`${ED}/County_Electoral_Divisions_1911_v3.fgb`, `${CACHE}/county-ed-1911.fgb`],
      needs: [`${ED}/County_Electoral_Divisions_1911_v2.fgb`],
    },
    'deds-added': {
      title: 'Add to six DED maps the divisions they lacked and whose line is held, and move Aughnahoory to Ballykeel; needs geopandas',
      argv: ['python', 'scripts/ingest/tailte-osi/ni_deds_added.py'],
      outputs: ADDED.flatMap(([file, mapId]) => [`${ED}/${file}.fgb`, `${CACHE}/${mapId}-2026-12-29.fgb`]),
      needs: [`${ED}/NI_DEDs_1924-06-20_v2_partial.fgb`, 'data/maps/townlands/AntrimTownlands.fgb'],
    },
    'deds-added-elsewhere': {
      title: 'Put the divisions of deds-added on the other DED maps where they stood at that date; run deds-added first; needs geopandas',
      argv: ['python', 'scripts/ingest/tailte-osi/ni_deds_added_elsewhere.py'],
      outputs: ELSEWHERE.flatMap((date) => [`${ED}/NI_DEDs_${date}_v3_partial.fgb`, `${CACHE}/ded-${date}-2026-12-29.fgb`]),
      needs: [`${ED}/NI_DEDs_1950-04-01_v3_partial.fgb`, `${ED}/NI_DEDs_1937-04-01_v2_partial.fgb`],
    },
    'roi-outline': {
      title: 'Join Tailte Éireann\'s 26 counties into the outline of the Republic (roi-1938); needs geopandas',
      argv: ['python', 'scripts/ingest/tailte-osi/roi_outline.py', '--counties', '{input:counties}', '--out', `{out:${CACHE}/roi-1938-2026-12-25.fgb}`],
    },
    'county-eds-1924': {
      title: 'Draw the county electoral divisions of the December 1923 schemes from the 1930 DEDs',
      argv: ['python', 'scripts/ingest/tailte-osi/ni_county_eds_1924.py'],
      outputs: [`${ED}/NI_County_Electoral_Divisions_1924-06-20.fgb`, `${CACHE}/county-ed-1924-06-20.fgb`],
      needs: [`${ED}/NI_DEDs_1930.fgb`, 'data/maps/local-government/Admin_Areas_01-04-1930.fgb'],
    },
  },
});
