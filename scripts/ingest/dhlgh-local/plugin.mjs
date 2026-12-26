// The Republic's local elections of 1979 to 2019 (county and city councils; borough and town councils 1994 to 2009): every count,
// from the results books the Department of Housing publishes on its open data portal.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'dhlgh-local',
  title: "Irish local election counts, from the Department of Housing's results books",
  kinds: ['elections'],
  personalData: { contains: true, handling: 'names-only', note: "Candidates by name with their votes. The books' lists of candidates with home addresses are never read." },
  sources: [
    { id: 'dhlgh-ckan', title: 'Local elections 1979 to 2019: results, transfer of votes and statistics', publisher: 'Department of Housing, Local Government and Heritage', url: 'https://opendata.housing.gov.ie/', rights: 'CC-BY-SA', licence: 'CC BY-SA 4.0' },
  ],
  helpers: ['read_sheets.py', 'town_names.py'],
  inputs: { booksDir: { env: 'CIVGRAPH_IE_LOCAL_BOOKS_DIR', description: 'the downloaded results books, one folder a year, with their MANIFEST.tsv, kept outside the repository' } },
  steps: {
    counts: {
      title: 'Check every count sheet and write the sidecars in data/elections/roi-local-counts/ for the sheets whose own arithmetic closes',
      argv: ['python', 'scripts/ingest/dhlgh-local/build_counts.py', '{input:booksDir}', '--write'],
      note: 'Without --write it only checks. Then the records build.',
    },
    towns: {
      title: 'Write the borough and town council contests of 1994, 1999, 2004 and 2009 (body ireland-local-towns), from the book of 1994 (its transcription, count-sheets.json) and volume 2 of the others',
      argv: ['python', 'scripts/ingest/dhlgh-local/town_contests.py', '{input:booksDir}', '--write'],
      outputs: ['data/elections-source/data/elections/ireland-local-towns/', 'data/elections-source/data/elections_index.json'],
      note: "Without --write it only checks. Then the candidates' identity keys (scripts/ingest/persons/join_town_candidates.py --write), the persons step and the records build.",
    },
    scans: {
      title: 'The same for the scanned books (1979, 1985, 1991), from the transcription kept beside each book (count-sheets.json)',
      argv: ['python', 'scripts/ingest/dhlgh-local/scan_counts.py', '{input:booksDir}', '--write'],
      note: 'Without --write it only checks. Then the records build.',
    },
    statistics: {
      title: "The Department's council statistics of 1934-1967 (data/elections/roi-local-department-statistics.json): check each column against its printed total, and cite them on the 1942, 1950 and 1967 contests, compared with the areas held",
      argv: ['python', 'scripts/ingest/dhlgh-local/local_statistics.py', '--write'],
      outputs: ['data/elections/web-checked-sources.json'],
      note: 'Without --write it only checks and compares. Then the records build.',
    },
  },
});
