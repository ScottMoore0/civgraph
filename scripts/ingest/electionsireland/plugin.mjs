// ElectionsIreland.org: Dail and local election results (through Wayback captures) and the
// candidate ids the site publishes.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'electionsireland',
  title: 'ElectionsIreland.org results and candidate ids',
  kinds: ['elections', 'persons'],
  personalData: { contains: true, handling: 'names-only', note: 'Candidate names, results and the site\'s candidate ids.' },
  sources: [{ id: 'electionsireland', title: 'ElectionsIreland.org', publisher: 'ElectionsIreland.org', url: 'https://electionsireland.org/', rights: 'owner-permission', note: 'Used with credit to ElectionsIreland.org (owner, 29 Nov 2026); every contest that uses it names it among its sources. Fetched through Wayback Machine captures.' }],
  steps: {
    'dail-recent': { title: 'Dail elections 2002-2024 into data/elections-source', argv: ['python', 'scripts/ingest/electionsireland/scrape_ei_dail.py'], network: true },
    'dail-old': { title: 'Dail elections 1918-1992 into data/elections-source', argv: ['python', 'scripts/ingest/electionsireland/scrape_ei_dail_old.py'], network: true },
    local: { title: 'Local elections 1979-2024 into data/elections-source/data/elections/ireland-local', argv: ['python', 'scripts/ingest/electionsireland/scrape_ei_local.py'], network: true },
    'count-sidecars': {
      title: 'Count sidecars (europe-counts, president-counts) from saved ElectionsIreland count pages (give URLS_TSV PAGES_DIR after --)',
      argv: ['python', 'scripts/ingest/electionsireland/ei_count_sidecars.py'],
      note: 'The pages are saved one at a time from the Internet Archive captures of counts.cfm; the script only reads them.',
    },
    'seanad-fills': {
      title: 'Seanad 1993 and 1997 panels held as winners only: first preferences from saved ElectionsIreland pages, as source-checked fixes (give PAGES_DIR after --)',
      argv: ['python', 'scripts/ingest/electionsireland/ei_seanad_fills.py'],
    },
    'candidate-ids': {
      title: 'Recover the per-person candidate ids (sourcePersonId) and, with --relatives, the relatives pages',
      argv: ['python', 'scripts/ingest/electionsireland/harvest_ei_candidate_ids.py'],
      network: true,
      note: 'Part of the person-id rebuild order (memory note project_ei_person_ids.md).',
    },
  },
});
