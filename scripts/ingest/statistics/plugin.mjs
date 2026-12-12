// Official statistics beyond the census: population estimates, births and deaths, benefits, house
// prices, recorded crime, health and schools, from the held NISRA portal tables and CSO cubes.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'statistics',
  title: 'Statistics beyond the census (NISRA data portal, CSO PxStat)',
  kinds: ['sources'],
  personalData: { contains: false, handling: 'none', note: 'Aggregate statistics only.' },
  sources: [
    { id: 'nisra-portal', title: 'NISRA data portal tables', publisher: 'NISRA and the NI departments', url: 'https://data.nisra.gov.uk/', rights: 'OGL', licence: 'Open Government Licence v3.0' },
    { id: 'cso-pxstat', title: 'CSO PxStat tables', publisher: 'Central Statistics Office and the departments it hosts', url: 'https://data.cso.ie/', rights: 'CC-BY', licence: 'CC BY 4.0' },
  ],
  inputs: {
    portal: { description: 'the folder of cleaned NISRA portal tables (<table>.csv.gz)' },
    pxstat: { description: 'the folder of CSO PxStat cubes (<first three letters>/<matrix>.json), the copy of 29 Apr 2026' },
    pxstatUpdate: { description: 'the CSO PxStat fetch of 9 Dec 2026 (new/ and revisions/, <first three letters>/<matrix>.json): used where it holds a cube' },
    revised: { description: 'the folder of updated NISRA portal tables as PxStat CSV (<table>.csv; R2 data/nisra-portal/revisions/<date>/)' },
    boundaries: { description: 'the folder with the Small Area and Garda boundary FGBs' },
  },
  steps: {
    'area-keys': { title: 'The join keys in the published boundary tiles (area-keys.json)', argv: ['node', 'scripts/ingest/statistics/read-area-keys.mjs'], network: true },
    'garda-population': { title: 'Garda division populations from Census 2022 Small Areas', argv: ['python', 'scripts/ingest/statistics/garda_division_population.py', '--boundaries', '{input:boundaries}', '--pxstat', '{input:pxstat}'] },
    beyond: { title: 'The CSVs and data/database/data-entries/beyond.json', argv: ['python', 'scripts/ingest/statistics/build_beyond.py', '--portal', '{input:portal}', '--pxstat', '{input:pxstat}', '--pxstat-update', '{input:pxstatUpdate}', '--revised', '{input:revised}'], outputs: ['data/census/derived/'] },
  },
  helpers: ['beyond_build.py', 'beyond_lib.py', 'beyond_ni.py', 'beyond_roi.py'],
  data: ['area-keys.json', 'garda-division-population.json'],
});
