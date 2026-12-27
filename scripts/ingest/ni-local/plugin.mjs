// The grouped pre-1973 Northern Ireland local elections: the committed snapshots the grouped
// build reads (round status from the council intake, the boundary layers' feature lists).
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'ni-local',
  title: 'Pre-1973 Northern Ireland local elections snapshots',
  kinds: ['elections'],
  personalData: { contains: true, handling: 'names-only', note: 'Round statuses and area names; the forename fills name candidates already on file, by name and person id only. The intake\'s free-text notes and citations are not copied.' },
  sources: [
    { id: 'ni-councils-intake', title: 'The NI councils transcription intake (calendar, authorities, review exclusions, per-round work files)', rights: 'facts-with-citation' },
    { id: 'newspapers', title: 'Newspapers of 1973 to 1985 (British Newspaper Archive, Irish Newspaper Archives), each cited by title, date and page', rights: 'facts-with-citation' },
    { id: 'osni-townlands', title: "OSNI Open Data: Largescale Boundaries, Townlands", rights: 'OGL', licence: 'OGL v3.0' },
    { id: 'civgraph-boundary-layers', title: "Civgraph's NI boundary layers (DEDs, wards, administrative areas)", rights: 'CC-BY', licence: 'CC BY 4.0' },
  ],
  inputs: {
    intake: { env: 'CIVGRAPH_NI_INTAKE', description: 'the council intake folder' },
    cache: { default: 'render/source-cache/vector-intake', description: 'folder of the converted layers\' source FGBs' },
    townlands: { default: 'data/maps/townlands', description: 'folder of OSNI\'s townlands of the six counties (<County>Townlands.fgb)' },
    areas1972: { default: 'data/maps/local-government/DEAs_1972_2026-12-15.fgb', description: 'the published 1972 electoral areas before the corrections of 23 Dec 2026' },
  },
  helpers: ['council-by-elections-1973-85-decisions.json', 'ward-lines-1972-review.geojson', 'wards-1972-corrections.json', 'ward-lines-1972-applied.json'],
  steps: {
    'round-status': {
      title: 'Snapshot the intake\'s round statuses into data/elections/ni-local/round-status.json',
      argv: ['python', 'scripts/ingest/ni-local/import-intake-status.py', '--intake', '{input:intake}'],
    },
    'layer-features': {
      title: 'List the boundary layers\' features into data/elections/ni-local/layer-features.json (needs geopandas)',
      argv: ['python', 'scripts/ingest/ni-local/build-layer-features.py', '--cache', '{input:cache}'],
      needs: ['render/source-cache/vector-intake'],
    },
    'wards-1972-corrections': {
      title: 'Correct the 1972 wards, electoral areas and districts from the ward descriptions of 1972, with OSNI\'s townland shapes (owner, 23 Dec 2026); needs geopandas',
      argv: ['python', 'scripts/ingest/ni-local/correct_wards_1972.py', '--wards', '{input:cache}/wards-1972.fgb', '--areas', '{input:areas1972}',
        '--districts', '{input:cache}/lgd-1972-area-ids-2026-12-15.fgb', '--townlands', '{input:townlands}',
        '--wards-out', '{out:render/source-cache/vector-intake/wards-1972-2026-12-23.fgb}', '--areas-out', '{out:render/source-cache/vector-intake/deas-1972-2026-12-23.fgb}',
        '--districts-out', '{out:render/source-cache/vector-intake/lgd-1972-2026-12-23.fgb}', '--changes', '{out:scripts/ingest/ni-local/wards-1972-corrections.json}'],
      needs: ['render/source-cache/vector-intake', 'data/maps/townlands'],
    },
    'wards-1972-lines': {
      title: 'Draw the 31 lines the owner accepted on 24 Dec 2026 on the corrected 1972 wards, areas and districts (ward-lines-1972-review.geojson); needs geopandas',
      argv: ['python', 'scripts/ingest/ni-local/apply_ward_lines_1972.py', '--wards', '{input:cache}/wards-1972-2026-12-23.fgb',
        '--areas', '{input:cache}/deas-1972-2026-12-23.fgb', '--districts', '{input:cache}/lgd-1972-2026-12-23.fgb',
        '--wards-out', '{out:render/source-cache/vector-intake/wards-1972-2026-12-24.fgb}', '--areas-out', '{out:render/source-cache/vector-intake/deas-1972-2026-12-24.fgb}',
        '--districts-out', '{out:render/source-cache/vector-intake/lgd-1972-2026-12-24.fgb}', '--changes', '{out:scripts/ingest/ni-local/ward-lines-1972-applied.json}'],
      needs: ['render/source-cache/vector-intake'],
    },
    'council-by-elections-1973-85': {
      title: 'File the council by-elections of 1973 to 1985 found in newspapers, from data/elections/ni-local/council-by-elections-1973-85.json and the decisions beside the script',
      argv: ['python', 'scripts/ingest/ni-local/import_council_by_elections_1973_85.py'],
    },
    'forename-fills': {
      title: 'Fill the forenames of initial-only council candidates from the same person\'s other candidacies into data/elections/ni-local/forename-fills.json, with the review list (needs the stamped election bundles)',
      argv: ['node', 'scripts/ingest/ni-local/build-forename-fills.mjs'],
    },
  },
});
