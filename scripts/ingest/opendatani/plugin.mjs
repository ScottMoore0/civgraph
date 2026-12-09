// The all-Ireland planning applications layer (chunked and LOD files for the map), and the
// OpenDataNI resource fetcher (one file per resource id; gap audit B, 9 Dec 2026).
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'opendatani',
  title: 'Planning applications layer chunks, and the OpenDataNI resource fetcher',
  kinds: ['maps'],
  personalData: { contains: false, handling: 'none' },
  sources: [
    { id: 'roi-national-planning-applications', title: 'National Planning Applications', publisher: 'Department of Housing, Local Government and Heritage (data.gov.ie)', url: 'https://data.gov.ie/', rights: 'CC-BY', licence: 'CC BY 4.0' },
    { id: 'opendatani', title: 'OpenDataNI datasets and resources', publisher: 'OpenDataNI (Northern Ireland public bodies)', url: 'https://www.opendatani.gov.uk/', rights: 'OGL', licence: 'Open Government Licence, unless a dataset says otherwise' },
  ],
  inputs: {
    list: { description: 'a TSV of resources with a header naming dataset, resource_id and url (the gap audit B-odni-*.tsv lists qualify)' },
    target: { description: 'the folder to fetch into (a new dated folder, never the April mirror)' },
  },
  steps: {
    'planning-chunks': {
      title: 'Spatial chunks and LODs of the planning applications FGB',
      argv: ['python', 'scripts/ingest/opendatani/build_planning_chunks.py'],
      note: 'Give the source FGB and the output folder after -- (without them it reads and writes the folders outside the repository where the chunks were first built, named at the top of the script, and a run captures nothing).',
    },
    'fetch-resources': {
      title: 'Fetch listed OpenDataNI resources, one file per resource id, with sha256 sidecars and a manifest (add --r2-prefix and --max-bytes after --)',
      argv: ['node', 'scripts/ingest/opendatani/fetch-resources.mjs', '--list', '{input:list}', '--target', '{input:target}'],
      network: true,
    },
  },
  // the fetcher's file naming and refusal test (opendatani-fetch-resources.test.mjs)
  helpers: ['resource-files.mjs'],
});
