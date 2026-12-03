// The ARK (Access Research Knowledge) Northern Ireland local government election results: the
// ARK spreadsheets (1985-2005) to the per-DEA election JSON.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'ark',
  title: 'ARK Northern Ireland local government elections',
  kinds: ['elections'],
  personalData: { contains: true, handling: 'names-only', note: 'Candidate names and results only.' },
  sources: [{ id: 'ark-elections', title: 'ARK Northern Ireland Elections: local government results spreadsheets', publisher: "ARK (Queen's University Belfast and Ulster University)", url: 'https://www.ark.ac.uk/elections/', rights: 'owner-permission', note: 'Used with credit to ARK Northern Ireland Elections (Nicholas Whyte) (owner, 29 Nov 2026); every contest that uses it names it among its sources.' }],
  steps: {
    'election-json': {
      title: "Convert one year's ARK XLS files into data/elections-source local-government JSON (give YEAR [DATE] after --)",
      argv: ['python', 'scripts/ingest/ark/ark_to_election_json.py'],
      needs: ['_tmp_xls2rar_extract/xls/lgov'],
    },
  },
  research: ['convert_old26_to_markdown.py', 'compare_ark.py', 'ark_web_checks.py'],
  note: 'compare_ark.py compares the ARK results, parsed per contest from a local copy of its pages and count spreadsheets, with the built records; ark_web_checks.py writes the web-check records (batch ark-2026-11-29) and a review list from its report. convert_old26_to_markdown.py turns the EONI SPN and agent documents into markdown under _tmp_gazette_markdown/ for reading; it writes nothing the site uses.',
});
