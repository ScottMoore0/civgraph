// The references printed in a private set of academic papers: reference lists, notes, and the archive files and official
// papers they name. The result is private working data for finding sources; nothing is written to the site's data.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'references',
  title: 'References printed in academic papers',
  kinds: ['research-only'],
  personalData: { contains: true, handling: 'names-only', note: 'Authors as cited. Email addresses and telephone numbers are left out of the finished tables.' },
  sources: [
    { id: 'crossref', title: 'Crossref reference lists', publisher: 'Crossref', url: 'https://www.crossref.org/', rights: 'facts-with-citation' },
    { id: 'openalex', title: 'OpenAlex reference lists', publisher: 'OurResearch', url: 'https://openalex.org/', rights: 'facts-with-citation' },
    { id: 'open-library', title: 'Open Library works file', publisher: 'Internet Archive', url: 'https://openlibrary.org/developers/dumps', rights: 'facts-with-citation' },
  ],
  research: ['run.sh', 'extract.py', 'build.py', 'join.py', 'openlib.py', 'tables.py', 'accuracy.py', 'references_test.py', 'README.md'],
  helpers: ['split.py', 'parse.py', 'rescue.py', 'classes.py', 'refs_norm.py', 'scope.py', 'held.py', 'settings.py'],
});
