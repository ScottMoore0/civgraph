// The Houses of the Oireachtas: the open-data API harvest and the official Dail election archive.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'oireachtas',
  title: 'Houses of the Oireachtas open data and Dail election results',
  kinds: ['elections', 'persons'],
  personalData: { contains: true, handling: 'names-only', note: 'Members and candidates by name only.' },
  sources: [
    { id: 'oireachtas-open-data', title: 'Houses of the Oireachtas Open Data API', publisher: 'Houses of the Oireachtas', url: 'https://api.oireachtas.ie/', rights: 'CC-BY', licence: 'Oireachtas (Open Data) PSI Licence (CC BY 4.0)' },
    { id: 'dail-official-results', title: 'Dail election results, official archive', publisher: 'Houses of the Oireachtas', rights: 'facts-with-citation' },
    { id: 'dail-results-volumes', title: 'Election Results and Transfer of Votes, 1954-97 (Dail Eireann)', publisher: 'Houses of the Oireachtas', rights: 'CC-BY', licence: 'Oireachtas (Open Data) PSI Licence (CC BY 4.0)' },
    { id: 'returning-officers-2019', title: 'Dail by-elections of 29 November 2019: result sheets of Dublin Fingal, Dublin Mid-West and Cork North-Central', publisher: 'Dublin County Returning Officer and Cork City Returning Officer', url: 'https://dublincountyreturningofficer.com/', rights: 'facts-with-citation' },
  ],
  inputs: { harvestDir: { description: 'folder for the raw API harvest (outside the repository)' } },
  steps: {
    harvest: {
      title: 'Harvest the Oireachtas API endpoints into a local folder',
      argv: ['node', 'scripts/ingest/oireachtas/harvest-oireachtas-opendata.mjs', '--out', '{input:harvestDir}'],
      network: true,
    },
    'governments-harvest': {
      title: 'Fetch the Dail and Seanad members with their offices (from 1997), the Official Report days and divisions the governments supplement and appointments cite, and the department rename orders, into .cache/oireachtas-governments/',
      argv: ['python', 'scripts/ingest/oireachtas/harvest_government_offices.py'],
      network: true,
    },
    governments: {
      title: 'Write the Irish governments from 1997 (Taoiseach, Tanaiste, ministers, Ministers of State, Government Chief Whip, Attorney General, Ceann Comhairle) as office tenures (data/offices/tenures/ireland-governments.json), joined by member code or registered name',
      argv: ['python', 'scripts/ingest/oireachtas/build_government_tenures.py'],
      note: 'Reads data/offices/ie-government-official-report.json, ie-government-appointments.json and tenure-extra-citations.json; may register holders never members in non-candidate-persons.json; then check:facts.',
    },
    'department-renames': {
      title: 'Join the Irish ministers’ titles into lineages: one rename per Alteration of Name of Department and Title of Minister Order (data/offices/offices.json renames), each order cited',
      argv: ['python', 'scripts/ingest/oireachtas/build_department_renames.py'],
      note: 'Reads the orders governments-harvest caches in .cache/oireachtas-governments/statutes/; then check:facts.',
    },
    'dail-terms': {
      title: 'Write the terms of the Dail (house number, polling day, first meeting, dissolution, the divisions on choosing the Taoiseach at the opening) as the legislature terms registry, data/registries/legislature-terms.json',
      argv: ['python', 'scripts/ingest/oireachtas/build_dail_terms.py'],
      note: 'Reads the houses, debates index, first sittings and divisions governments-harvest caches, and the general elections in data/catalogue/catalogue.json; then node packages/registries/src/check.mjs.',
    },
    'dail-official-counts': {
      title: 'Compare every Dail count with the Oireachtas results volumes listed in data/elections/dail-official-volumes.json; write count sidecars (data/elections/dail-wikipedia-counts/), web-checked citations and dail-official-crosscheck.json (give --sources DIR --bundles DIR --write after --)',
      argv: ['python', 'scripts/ingest/oireachtas/dail_official_counts.py'],
      note: 'The volumes are read from a local folder (--sources); --bundles is the records build from before the batch, so a rerun compares like with like.',
    },
    'dail-count-sheets': {
      title: 'Count sheets from the 1973-97 Dail result volumes into the count sidecars and oireachtas-dail-count-sheets.json',
      argv: ['python', 'scripts/ingest/oireachtas/import_dail_count_sheets.py'],
      note: 'Reads the page cache dail_sheets_ocr.py (research: run by hand with --pdf-dir or DAIL_SHEETS_PDF_DIR) writes in tmp/oireachtas-dail-ocr/. With --transcripts-only it needs no cache: it re-reads only the sheets transcribed by eye (data/elections/oireachtas-dail-sheet-transcripts/) and keeps the other records.',
    },
    'dail-byelection-sheets': {
      title: 'Count sheets of the 1952-68 Dail bye-elections, transcribed by eye from the 1954-69 volumes, and three of 29 November 2019 from the returning officers\' sheets (data/elections/oireachtas-dail-byelection-transcripts/), into the count sidecars and oireachtas-dail-byelection-sheets.json',
      argv: ['python', 'scripts/ingest/oireachtas/import_dail_byelection_sheets.py'],
      note: 'Stops at a sheet that does not close by its own arithmetic.',
    },
    'dail-official': {
      title: 'Import the official Dail election archive into data/elections/dail-official-results.json and missing by-election stubs',
      argv: ['python', 'scripts/ingest/oireachtas/import-dail-official-zip.py'],
      network: true,
    },
  },
  helpers: ['official_count_sheets.py', 'dail_sheets_read.py', 'dail_sheets_solve.py', 'dail_sheets_volumes.py', 'dail_sheet_transcripts.py'],
  // writes only the local OCR page cache (tmp/, untracked) from the volumes held outside the repository.
  research: ['dail_sheets_ocr.py'],
});
