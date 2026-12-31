// House of Commons returns of electors in Ireland, 1833 to 1884: the figures in electors-returns.csv, each read
// twice from its page, put on the Westminster contests they belong to.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

const TERMS = 'The papers are out of copyright; the scans (University of Southampton, CC BY-NC-ND 3.0) are private: figures and citations only.';

export default definePlugin({
  id: 'parliamentary-papers',
  title: 'House of Commons returns of electors in Ireland',
  kinds: ['elections'],
  personalData: { contains: false, handling: 'none', note: 'Numbers of electors by county and borough; no names.' },
  sources: [
    { id: 'uk-pp-ireland-electors', title: 'Parliamentary Papers: returns of electors in Ireland', publisher: 'House of Commons', rights: 'facts-with-citation', note: TERMS },
    { id: 'uk-pp-ireland-eppi', title: 'Parliamentary Papers on Ireland (EPPI series)', publisher: 'House of Commons', rights: 'facts-with-citation', note: TERMS },
    { id: 'uk-pp-ireland-eppi-2', title: 'Parliamentary Papers on Ireland (EPPI series): rest of the worklist', publisher: 'House of Commons', rights: 'facts-with-citation', note: TERMS },
    { id: 'lgb-ireland-reports-1883-1897', title: 'Annual reports of the Local Government Board for Ireland, 1883 to 1897', publisher: 'Local Government Board for Ireland', rights: 'facts-with-citation', note: TERMS },
  ],
  data: ['electors-returns.csv', 'electors-tables.txt', 'union-tables.txt', 'tenements-tables.txt', 'lgb-tables.txt', 'lgb-money-tables.txt', 'lgb-assets-tables.txt', 'lgb-small-tables.txt', 'lgb-dispensary-tables.txt', 'lgb-loans.txt', 'electors-baronies.csv', 'voters-returns.csv', 'ulster-seats-1881.csv', 'illiterate-voters-1885.csv'],
  helpers: ['electors-by-barony.mjs', 'fixes-text.mjs', 'lgb-loans.mjs', 'lgb-reports.mjs', 'table-names.mjs'],
  inputs: { recordsDb: { env: 'CIVGRAPH_RECORDS_DB', description: 'a records build (its SQLite file), for the electorate each contest shows' } },
  steps: {
    'electors-1833-84': {
      title: 'Cite the returns on the contests whose electorate they agree with (data/elections/web-checked-sources.json) and give their figure to the contests that hold none (data/elections/corrections/source-checked-fixes.json)',
      argv: ['node', 'scripts/ingest/parliamentary-papers/import-electors.mjs', '--records', '{input:recordsDb}', '--write'],
      note: 'Without --write it only checks. It stops where a contest shows another figure than the file says. Then the records build.',
    },
    'voters-1831-59': {
      title: 'Give 98 contests that show no total poll the number of people who voted (data/elections/corrections/source-checked-fixes.json)',
      argv: ['node', 'scripts/ingest/parliamentary-papers/import-voters.mjs', '--write'],
      note: 'Without --write it only checks. It stops where the figure does not fit the votes a contest holds. Then the records build.',
    },
    'seats-1885': {
      title: 'Write religion in the Ulster constituencies of 1885 and the illiterate voters of 1885 as tables and maps (data/database/data-entries/seats-1885.json)',
      argv: ['node', 'scripts/ingest/parliamentary-papers/build-seats-1885.mjs'],
      note: 'With --check it only compares. It stops where a row or a county does not add up. Then npm run build:data-entries.',
    },
    'electors-tables': {
      title: 'Write the tables of every return (data/census/derived/ireland-*-2026-12-27.csv) and the county and barony maps of them (data/database/data-entries/electors-1825-1884.json)',
      argv: ['node', 'scripts/ingest/parliamentary-papers/build-electors-tables.mjs'],
      note: 'With --check it only compares. It stops where a column does not add up to its printed total and nothing says why. Then npm run build:data-entries.',
    },
  },
});
