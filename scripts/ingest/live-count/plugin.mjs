// Election night (owner decision O-D, 29 Nov 2026: built, not public): the importer of official
// count sheets into the live store, the server-side dry run and the freeze into a staged archive
// file. Tools for the night: nothing here writes what the site serves.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'live-count',
  title: 'Election-night counts (official count sheets into the live store; not public)',
  kinds: ['research-only'],
  personalData: { contains: true, handling: 'names-only', note: 'Candidate names and their votes as the official count sheets print them; no address or other personal value.' },
  sources: [{ id: 'eoni-result-sheets', title: 'EONI result sheets (count software form AE 113)', publisher: 'Electoral Office for Northern Ireland', url: 'https://www.eoni.org.uk/results-data/', rights: 'facts-with-citation' }],
  research: ['eoni-sheet.mjs', 'replay.mjs', 'freeze.mjs'],
});
