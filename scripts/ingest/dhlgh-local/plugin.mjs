// The Republic's local elections of 2004, 2009, 2014 and 2019 (county and city councils): every count,
// from the results books the Department of Housing publishes on its open data portal.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'dhlgh-local',
  title: "Irish local election counts, from the Department of Housing's results books",
  kinds: ['elections'],
  personalData: { contains: true, handling: 'names-only', note: "Candidates by name with their votes. The books' lists of candidates with home addresses are never read." },
  sources: [
    { id: 'dhlgh-ckan', title: 'Local elections 2004, 2009, 2014 and 2019: results, transfer of votes and statistics', publisher: 'Department of Housing, Local Government and Heritage', url: 'https://opendata.housing.gov.ie/', rights: 'CC-BY-SA', licence: 'CC BY-SA 4.0' },
  ],
  helpers: ['read_sheets.py'],
  inputs: { booksDir: { env: 'CIVGRAPH_IE_LOCAL_BOOKS_DIR', description: 'the downloaded results books, one folder a year, with their MANIFEST.tsv, kept outside the repository' } },
  steps: {
    counts: {
      title: 'Check every count sheet and write the sidecars in data/elections/roi-local-counts/ for the sheets whose own arithmetic closes',
      argv: ['python', 'scripts/ingest/dhlgh-local/build_counts.py', '{input:booksDir}', '--write'],
      note: 'Without --write it only checks. Then the records build.',
    },
  },
});
