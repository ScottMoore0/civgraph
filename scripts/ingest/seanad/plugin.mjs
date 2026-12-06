// Seanad Eireann: the general elections' panel and university counts (IrelandElection.com's parsed
// contests, 2002-2025), each winner joined to the Houses of the Oireachtas member list of that
// Seanad; the general elections of 1938-1997 and the by-elections, winners only, from the member
// lists (winners_only.py), with Wikipedia's by-election list and counts.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'seanad',
  title: 'Seanad Eireann general elections and by-elections',
  kinds: ['elections', 'persons'],
  personalData: { contains: true, handling: 'names-only', note: 'Candidates and senators by name, with their counts and official member codes.' },
  sources: [
    { id: 'oireachtas-open-data', title: 'Houses of the Oireachtas Open Data API: houses and members', publisher: 'Houses of the Oireachtas', url: 'https://api.oireachtas.ie/', rights: 'CC-BY', licence: 'Oireachtas (Open Data) PSI Licence (CC BY 4.0)' },
    { id: 'oireachtas-seanad-volumes', title: 'Seanad General Election result volumes, July 2002 and April 2016', publisher: 'Houses of the Oireachtas', url: 'https://data.oireachtas.ie/ie/oireachtas/electoralProcess/electionResults/seanad/', rights: 'CC-BY', licence: 'Oireachtas (Open Data) PSI Licence (CC BY 4.0)', note: "Two counts IrelandElection.com's figures do not add up for (data/elections/seanad-official-counts.json, official_counts.py)." },
    { id: 'irelandelection', title: 'IrelandElection.com Seanad election results', publisher: 'IrelandElection.com', url: 'https://irelandelection.com/', rights: 'facts-with-citation', note: 'Read from the parsed copy of an earlier crawl, kept outside the repository (input ieDir).' },
    { id: 'wikipedia', title: 'Wikipedia articles on each Seanad and its election, and the List of Seanad by-elections with its by-election articles', publisher: 'Wikimedia Foundation', url: 'https://en.wikipedia.org/', rights: 'CC-BY-SA', licence: 'CC BY-SA 4.0' },
  ],
  helpers: ['winners_only.py', 'free_state.py', 'official_counts.py'],
  inputs: { ieDir: { env: 'CIVGRAPH_IRELANDELECTION_DIR', description: "IrelandElection.com's parsed contests (the folder holding index.jsonl and contests/), kept outside the repository" } },
  steps: {
    harvest: {
      title: 'Fetch the Seanad terms and members (Oireachtas API) and the Seanad articles (Wikipedia) into .cache/seanad/',
      argv: ['python', 'scripts/ingest/seanad/harvest_seanad.py'],
      network: true,
    },
    build: {
      title: 'Write the seanad-eireann election files, its elections index entry and the winners\' Oireachtas member codes',
      argv: ['python', 'scripts/ingest/seanad/build_seanad.py', '--ie', '{input:ieDir}'],
      note: 'Then the person-id rebuild order (memory note project_ei_person_ids.md) and the records build.',
    },
    'free-state': {
      title: 'Gather the Seanad of the Irish Free State (1922-1936) into data/elections/seanad-free-state.json: the 1922 nominations and elections, the 1925 popular election, the 1928-34 elections by the Oireachtas and the by-elections, from the cache',
      argv: ['python', 'scripts/ingest/seanad/free_state_sources.py'],
    },
    nominees: {
      title: "Write the senators nominated by the Taoiseach as tenures of the office seanad-taoiseach-nominee, joined by member code or by seanad-nominee-checks.csv",
      argv: ['python', 'scripts/ingest/seanad/build_seanad_nominees.py'],
      note: 'Run after the person-id rebuild has stamped the Seanad member codes; then the person-id rebuild again (registers any new non-candidate) and check:facts.',
    },
  },
});
