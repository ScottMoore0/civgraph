// Phelim Birch's Irish boundary deliveries: LODs for the 25 May 2026 delivery, his per-year
// ED build-spec notes, his Local Electoral Areas spreadsheet, and his per-map descriptions and
// sources (the Google Doc "Civgraph Descriptions & Sources", exported as .docx).
import { definePlugin } from '@civgraph/intake/plugins.mjs';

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
  sources: [{ id: 'phelim-birch-deliveries', title: "Phelim Birch's Irish administrative boundary files and ED build-spec notes", rights: 'owner-permission', note: 'Delivered to the owner for publication on Civgraph.' }],
  inputs: {
    notesDir: { description: "the folder of Phelim's per-year ED notes from a delivery's media" },
    leaSheet: { description: "Phelim's Local Electoral Areas spreadsheet, exported as .xlsx" },
    descriptionsDocx: { description: "Phelim's Google Doc of descriptions and sources, exported as .docx" },
  },
  helpers: ['descriptions-docx.mjs', 'map-description-match.mjs'],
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
  },
});
