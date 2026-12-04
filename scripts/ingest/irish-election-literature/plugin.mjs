// Irish Election Literature (irishelectionliterature.com): links to the leaflets, posters and other
// election literature it holds, matched to Civgraph's contests and candidates (owner decision 23, 30 Nov
// 2026; the per-contest design approved 4 Dec 2026). Titles and links only: no image or post text is copied.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'irish-election-literature',
  title: 'Irish Election Literature: links to election literature, by contest and candidate',
  kinds: ['elections'],
  personalData: { contains: true, handling: 'names-only', note: 'Candidates by name, as the archive titles its posts.' },
  sources: [
    { id: 'irish-election-literature', title: 'Irish Election Literature', publisher: 'Irish Election Literature', url: 'https://irishelectionliterature.com/', rights: 'facts-with-citation' },
  ],
  inputs: {
    harvestDir: { description: 'folder for the post index (outside the repository)' },
    db: { description: 'the records build to match against (read only)' },
    outDir: { description: 'folder for mapping.csv and unmatched.csv (outside the repository)' },
  },
  steps: {
    harvest: {
      title: 'Harvest the post index (id, link, title, date, categories, tags) through the WordPress.com REST API into a local folder',
      argv: ['node', 'scripts/ingest/irish-election-literature/harvest.mjs', '{input:harvestDir}'],
      network: true,
    },
    match: {
      title: 'Match the posts to elections, contests and candidacies; write data/elections/election-literature.json (high, medium and researched matches) and the review lists',
      argv: ['python', 'scripts/ingest/irish-election-literature/match.py', '--db', '{input:db}', '--harvest', '{input:harvestDir}',
        '--out', '{input:outDir}', '--research', 'data/elections/election-literature-research.csv', '--write', 'data/elections/election-literature.json'],
      note: 'Pass --harvested YYYY-MM-DD after -- to record the harvest date. Posts re-checked by hand are in data/elections/election-literature-research.csv.',
    },
  },
});
