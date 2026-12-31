// Phelim Birch's Irish boundary deliveries: LODs for the 25 May 2026 delivery, his per-year
// ED build-spec notes, his Local Electoral Areas spreadsheet, and his per-map descriptions and
// sources (the Google Doc "Civgraph Descriptions & Sources", exported as .docx).
import { definePlugin } from '@civgraph/intake/plugins.mjs';

const COUNCIL_YEARS = [1930, 1931, 1941, 1942, 1944, 1950, 1953, 1955, 1957, 1965, 1966, 1977, 1980];

const LOD_TARGETS = [
  'data/maps/baronies-parishes/Counties_Ireland_1922',
  'data/maps/baronies-parishes/Counties_Ireland_1927',
  'data/maps/local-government/ROI_Local_Authorities_1930',
  'data/maps/local-government/ROI_Local_Authorities_1931',
  'data/maps/local-government/ROI_Local_Authorities_1941',
  'data/maps/local-government/ROI_Local_Authorities_1942',
  'data/maps/local-government/ROI_Local_Authorities_1944',
  'data/maps/local-government/ROI_Local_Authorities_1950',
];

const REQUEST = 'scripts/ingest/idb-phelim/phelim_map_requests.py';
// The maps of Phelim's request of 24 December 2026: map id, what it is, the input that holds its source, the file's date.
/** @type {Array<[mapId: string, title: string, input: string, date: string]>} */
const REQUESTED_MAPS = [
  ['baronies-all-island', 'baronies of Ireland, Townlands.ie 24 April 2022', 'townlandsBaronies', '2022-04-24'],
  ['baronies-roi', 'baronies of the Republic, Tailte Éireann 2026 ungeneralised, one row an area', 'tailteBaronies2026', '2026-12-26'],
  ['baronies-roi-20m', 'baronies of the Republic, Tailte Éireann 2019 generalised 20m', 'tailteBaronies20m', '2026-12-26'],
  ['baronies-ni', 'baronies of Northern Ireland, OSNI by FOI request', 'osniBaronies', '2026-12-26'],
  ['civil-parishes-all-island', 'civil parishes of Ireland, Townlands.ie 24 April 2022', 'townlandsParishes', '2022-04-24'],
  ['civil-parishes-roi', 'civil parishes of the Republic, Tailte Éireann 2026 ungeneralised, one row an area', 'tailteParishes2026', '2026-12-26'],
  ['civil-parishes-ni', 'civil parishes of Northern Ireland, OSNI by FOI request', 'osniParishes', '2026-12-26'],
  ['env-noise-belfast-international-airport-lden', 'noise around Belfast International Airport, DAERA Round 3 Lden', 'noiseRound3', '2026-12-26'],
  ['translink-bus-stops-2026-11', "Translink's bus stops, 12 November 2026", 'busStops202611', '2026-12-26'],
];

export default definePlugin({
  id: 'idb-phelim',
  title: "Phelim Birch's Irish boundary deliveries",
  kinds: ['maps', 'catalogue'],
  personalData: { contains: false, handling: 'none' },
  sources: [
    { id: 'phelim-birch-deliveries', title: "Phelim Birch's Irish administrative boundary files and ED build-spec notes", rights: 'owner-permission', note: 'Delivered to the owner for publication on Civgraph.' },
    { id: 'tailte-townlands-dublin', title: 'Townlands of County Dublin (Tailte Eireann), the townland lines used to move whole townlands between DEDs', rights: 'CC-BY', licence: 'CC BY 4.0' },
    { id: 'openstreetmap', title: 'Townlands.ie downloads of baronies and civil parishes, 24 April 2022', publisher: 'OpenStreetMap contributors, via Townlands.ie', url: 'https://web.archive.org/web/20240430103905/https://www.townlands.ie/static/downloads/baronies.zip', licence: 'Open Data Commons Open Database License (ODbL)' },
    { id: 'tailte-cso-boundaries', title: 'Baronies (2026 and 2019) and Civil Parishes (2026) - National Statutory Boundaries', publisher: 'Tailte Éireann', url: 'https://data-osi.opendata.arcgis.com/', rights: 'CC-BY', licence: 'CC BY 4.0' },
    { id: 'osni-baronies-parishes-foi', title: 'OSNI baronies and parishes, 2007, by FOI request', publisher: 'Ordnance Survey of Northern Ireland (Land & Property Services)', rights: 'owner-permission', note: 'Released on request; not an official OSNI product. OSNI named no licence, so none is shown. Owner, 26 Dec 2026: fine to publish.' },
    { id: 'opendatani', title: "OpenDataNI: DAERA's Environmental Noise Directive - Noise Mapping (Round 3) and Translink's Bus Stop List", publisher: 'Department of Agriculture, Environment and Rural Affairs; Translink', url: 'https://admin.opendatani.gov.uk/', rights: 'OGL', licence: 'Open Government Licence v3.0' },
  ],
  inputs: {
    notesDir: { description: "the folder of Phelim's per-year ED notes from a delivery's media" },
    leaSheet: { description: "Phelim's Local Electoral Areas spreadsheet, exported as .xlsx" },
    descriptionsDocx: { description: "Phelim's Google Doc of descriptions and sources, exported as .docx (headings his rules cannot place: data/intake/phelim-description-heading-matches.json)" },
    srcDir: { default: 'data/maps/electoral-divisions', description: 'folder holding Leinster1926EDs.fgb and Wards_DEDs_Leinster_1910_April_29_2026-11-23.fgb' },
    cacheDir: { default: 'render/source-cache/vector-intake', description: 'folder holding eds-leinster-1926-area-ids-2026-12-08.fgb' },
    townlands: { default: 'data/maps/townlands/Townlands_Dublin.fgb', description: 'the Dublin townland layer (Tailte Eireann)' },
    phelim1921: { description: "Phelim's '1921 10 01 ROI.fgb' (Drive, 24 Oct 2026)" },
    reviewDir: { description: 'folder outside the repo for the Drogheda review candidates' },
    councilsJuly2026: { description: "the folder of Phelim's council maps of 25 July 2026 as he sent them, 1930.fgb to 1980.fgb (delivery of 26 July 2026, 'Civgraph/Local Authorities')" },
    munsterDownload: { description: "Phelim's EDs_Munster_pre_2019.fgb (the Munster EDs 1986-97 download, one row a piece)" },
    munsterIds: { description: 'CSV of civ_fid, ENGLISH, GAEILGE, CONTAE, COUNTY, PROVINCE read from the published Munster EDs archive (one list serves the three years)' },
    townlandsBaronies: { description: "Townlands.ie's baronies.zip of 24 April 2022" },
    townlandsParishes: { description: "Townlands.ie's civil_parishes.zip of 24 April 2022" },
    tailteBaronies2026: { description: "Tailte Éireann's Baronies Ungeneralised 2026, as GeoJSON" },
    tailteParishes2026: { description: "Tailte Éireann's Civil Parishes Ungeneralised 2026, as GeoJSON" },
    tailteBaronies20m: { description: "Tailte Éireann's Baronies 2019 Generalised 20m, as GeoPackage" },
    osniBaronies: { description: 'OSNI_Baronies_Largescale.fgb, as on the data host' },
    osniParishes: { description: 'OSNI_Civil_Parishes.fgb, as on the data host' },
    noiseRound3: { description: "DAERA's end_noisedata_round3.zip" },
    busStops202611: { description: "Translink's bus-stop-export-20261014.xls" },
  },
  helpers: ['descriptions-docx.mjs', 'map-description-match.mjs', 'source-credits.mjs', 'source-links.mjs'],
  steps: {
    'lods-20260525': {
      title: 'Write the -lod0 and -lod1 FGBs of the 25 May 2026 delivery\'s eight layers',
      argv: ['node', 'scripts/ingest/idb-phelim/build-idb-20260525-lods.mjs'],
      outputs: LOD_TARGETS.flatMap((t) => [`${t}-lod0.fgb`, `${t}-lod1.fgb`]),
      needs: LOD_TARGETS.map((t) => `${t}.fgb`),
    },
    'ed-notes': {
      title: 'Parse the ED build-spec notes into data/intake/2026-07-26-ed-composition-specs.json',
      argv: ['node', 'scripts/ingest/idb-phelim/parse-phelim-ed-notes.mjs', '{input:notesDir}'],
    },
    'lea-sheet': {
      title: 'Transcribe the Local Electoral Areas spreadsheet into data/intake/2026-11-23-phelim-lea-sheet.json',
      argv: ['node', 'scripts/ingest/idb-phelim/import-lea-sheet.mjs', '{input:leaSheet}'],
      outputs: ['data/intake/2026-11-23-phelim-lea-sheet.json'],
    },
    'map-descriptions': {
      title: 'Import his per-map descriptions and source lists, word for word, into data/catalogue/descriptions.json',
      argv: ['node', 'scripts/ingest/idb-phelim/import-map-descriptions.mjs', '--docx', '{input:descriptionsDocx}', '--write'],
      outputs: ['data/catalogue/descriptions.json'],
    },
    'ded-error-note-2026-10-24': {
      title: "Apply what still stands of Phelim's note on the 1911 and 1926 DED maps to the 1 Oct 1921 Leinster file (Wicklow Urban one DED; Clonskeagh, Conyngham Road and Roebuck in their own DEDs); write Drogheda candidates for review",
      argv: ['python', 'scripts/ingest/idb-phelim/ded_error_note_2026_10_24.py', '--src-dir', '{input:srcDir}', '--cache-dir', '{input:cacheDir}',
        '--townlands', '{input:townlands}', '--phelim-1921', '{input:phelim1921}', '--review-dir', '{input:reviewDir}'],
      outputs: ['data/maps/electoral-divisions/Leinster1926EDs_2026-12-09.fgb', 'render/source-cache/vector-intake/eds-leinster-1926-2026-12-09.fgb'],
      needs: ['data/maps/electoral-divisions/Leinster1926EDs.fgb', 'render/source-cache/vector-intake/eds-leinster-1926-area-ids-2026-12-08.fgb'],
    },
    'munster-eds-1986-areas': {
      title: 'Write the Munster EDs 1986 tile source, one row an area, separating Cullen, Clonea and Bealanageary (owner, 23 Dec 2026, item 1d): 1,182 areas, the old ids kept',
      argv: ['python', 'scripts/ingest/idb-phelim/munster_eds_1986_97_areas.py', '--download', '{input:munsterDownload}', '--ids', '{input:munsterIds}',
        '--out', '{out:render/source-cache/vector-intake/eds-munster-1986-2026-12-23.fgb}', '--layer', 'eds-munster-1986-2026-12-23'],
    },
    'munster-eds-1994-areas': {
      title: 'Write the Munster EDs 1994 tile source, one row an area, separating Cullen, Clonea and Bealanageary (owner, 23 Dec 2026, item 1d): 1,182 areas, the old ids kept',
      argv: ['python', 'scripts/ingest/idb-phelim/munster_eds_1986_97_areas.py', '--download', '{input:munsterDownload}', '--ids', '{input:munsterIds}',
        '--out', '{out:render/source-cache/vector-intake/eds-munster-1994-2026-12-23.fgb}', '--layer', 'eds-munster-1994-2026-12-23'],
    },
    'munster-eds-1997-areas': {
      title: 'Write the Munster EDs 1997 tile source, one row an area, separating Cullen, Clonea and Bealanageary (owner, 23 Dec 2026, item 1d): 1,182 areas, the old ids kept',
      argv: ['python', 'scripts/ingest/idb-phelim/munster_eds_1986_97_areas.py', '--download', '{input:munsterDownload}', '--ids', '{input:munsterIds}',
        '--out', '{out:render/source-cache/vector-intake/eds-munster-1997-2026-12-23.fgb}', '--layer', 'eds-munster-1997-2026-12-23'],
    },
    'council-maps-1930-80': {
      title: `Write the tile sources of the ${COUNCIL_YEARS.length} Republic council maps of 1930 to 1980 from Phelim's files of 25 July 2026 (corrected Dublin shoreline), Leix up to 1957 (owner, 26 Dec 2026)`,
      argv: ['python', 'scripts/ingest/idb-phelim/council_maps_1930_80_sources.py', '--july', '{input:councilsJuly2026}', '--out-dir', 'render/source-cache/vector-intake'],
      outputs: COUNCIL_YEARS.map((year) => `render/source-cache/vector-intake/local-authorities-${year}-2026-12-26${year <= 1957 ? 'b' : ''}.fgb`),
    },
    ...Object.fromEntries(REQUESTED_MAPS.map(([mapId, title, input, date]) => [`request-${mapId}`, {
      title: `Write the map ${mapId}: ${title}`,
      argv: ['python', REQUEST, '--map', mapId, '--source', `{input:${input}}`, '--out', `{out:render/source-cache/vector-intake/${mapId}-${date}.fgb}`],
    }])),
  },
});
