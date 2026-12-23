// Council minute books: scans by council archives in the Republic, copied to the Internet Archive.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'council-minutes',
  title: 'Council minute books',
  kinds: ['sources'],
  personalData: { contains: false, handling: 'none', note: 'The registry holds facts about volumes and no names from their pages.' },
  sources: [{ id: 'council-minute-books', title: 'Minute books of councils in the Republic of Ireland, 1649 to 2014', publisher: 'Limerick, Louth, Leitrim, Donegal and Galway archives', url: 'https://archive.org/', rights: 'owner-permission', note: 'The scans are on the Internet Archive; the site holds facts about each volume and links to it. Licence wording awaited from the owner.' }],
  // The upload's two files, kept outside the repository: the list of volumes and the manifest.
  inputs: { volumes: { env: 'COUNCIL_MINUTES_VOLUMES' }, manifest: { env: 'COUNCIL_MINUTES_MANIFEST' } },
  steps: {
    registry: {
      title: 'Write data/database/council-minute-books.json from the upload list and its manifest',
      argv: ['node', 'scripts/ingest/council-minutes/build-registry.mjs', '{input:volumes}', '{input:manifest}'],
      network: false,
      note: 'Lists only volumes whose every file the Archive reports with our MD5.',
    },
  },
});
