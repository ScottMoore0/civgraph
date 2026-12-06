// The Department of Housing, Local Government and Heritage: official election results volumes.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'dhlgh',
  title: 'Official Irish election results volumes (Department of Housing, Local Government and Heritage)',
  kinds: ['elections'],
  personalData: { contains: true, handling: 'names-only', note: 'Candidates by name and party only; some older volumes also print home addresses, which are never read into the data.' },
  sources: [
    { id: 'dhlgh-european-results', title: 'European Parliament election results, 1979-2019', publisher: 'Department of Housing, Local Government and Heritage', url: 'https://opendata.housing.gov.ie/', rights: 'CC-BY-SA', licence: 'CC BY-SA 4.0' },
  ],
  steps: {
    'european-count-sheets': {
      title: 'Check the official European count sheets (data/elections/european-count-sheets.txt) and write them as count sidecars (data/elections/europe-counts/)',
      argv: ['python', 'scripts/ingest/dhlgh/european_count_sheets.py', '--write'],
    },
  },
  // prints the 2014 and 2019 sheets from the PDFs' text layer, for european-count-sheets.txt.
  research: ['european_sheets_from_pdf.py'],
});
