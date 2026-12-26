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

export default definePlugin({
  id: 'idb-phelim',
  title: "Phelim Birch's Irish boundary deliveries",
  kinds: ['maps', 'catalogue'],
  personalData: { contains: false, handling: 'none' },
  sources: [
    { id: 'phelim-birch-deliveries', title: "Phelim Birch's Irish administrative boundary files and ED build-spec notes", rights: 'owner-permission', note: 'Delivered to the owner for publication on Civgraph.' },
    { id: 'tailte-townlands-dublin', title: 'Townlands of County Dublin (Tailte Eireann), the townland lines used to move whole townlands between DEDs', rights: 'CC-BY', licence: 'CC BY 4.0' },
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
      title: `Write the tile sources of the ${COUNCIL_YEARS.length} Republic council maps of 1930 to 1980 from Phelim's files of 25 July 2026 (corrected Dublin shoreline), the words as the site has them (owner, 26 Dec 2026)`,
      argv: ['python', 'scripts/ingest/idb-phelim/council_maps_1930_80_sources.py', '--july', '{input:councilsJuly2026}', '--out-dir', 'render/source-cache/vector-intake'],
      outputs: COUNCIL_YEARS.map((year) => `render/source-cache/vector-intake/local-authorities-${year}-2026-12-26.fgb`),
    },
  },
});
