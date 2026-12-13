// B. M. Walker's Parliamentary Election Results in Ireland (1801-1922, 1918-92), Michael
// Gallagher's Irish Elections 1922-44, and the Wikipedia election boxes and lists they are
// checked against. Scans are read from WALKER_DIR (with TESSERACT_CMD for OCR), set in the
// environment as the scripts have always read them.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

const W = 'scripts/ingest/walker';

export default definePlugin({
  id: 'walker',
  title: 'Walker and Gallagher election results, with the Wikipedia checks',
  kinds: ['elections', 'persons'],
  personalData: { contains: true, handling: 'names-only', note: 'Candidates and members by name, with results.' },
  sources: [
    { id: 'walker-1801-1922', title: 'B. M. Walker, Parliamentary Election Results in Ireland, 1801-1922 (Royal Irish Academy, 1978)', rights: 'facts-with-citation' },
    { id: 'walker-1918-92', title: 'B. M. Walker, Parliamentary Election Results in Ireland, 1918-92 (Royal Irish Academy, 1992)', rights: 'facts-with-citation' },
    { id: 'walker-ihs-1973', title: "B. M. Walker, 'The Irish electorate, 1868-1915', Irish Historical Studies 18 (71) (1973), pp. 359-406", url: 'https://doi.org/10.1017/s0021121400025864', rights: 'facts-with-citation', note: 'Held privately by the owner (the journal articles); figures only, each cited to its table and page; no text is copied (owner, 12 Dec 2026).' },
    { id: 'hc-1864-350', title: 'Number of electors, according to the registers of 1862 and 1863, in every county, city and borough in Ireland, H.C. 1864 (350), xlviii, 235', url: 'https://archive.org/details/op1248875-1001', rights: 'public-domain', note: 'Its 1863 column is cited on the nine 1863 contests (owner, 13 Dec 2026).' },
    { id: 'dod-1881', title: "Dod's Parliamentary Companion (1881)", url: 'https://archive.org/details/dodsparliamenta13dodgoog', rights: 'public-domain', note: 'Cited beside the 1880 electorates where Walker 1973 and Walker 1978 differ.' },
    { id: 'census-ireland-1891-ulster', title: 'Census of Ireland 1891, vol. III (Ulster)', url: 'https://archive.org/details/op1252987-1001', rights: 'public-domain', note: "Cited where Walker's 1891 Donegal electors differ from the county report's." },
    { id: 'gallagher-1922-44', title: 'Michael Gallagher, Irish Elections 1922-44: Results and Analysis (PSAI Press, 1993)', rights: 'facts-with-citation' },
    { id: 'wikipedia', title: 'Wikipedia election and constituency articles', publisher: 'Wikimedia Foundation', url: 'https://en.wikipedia.org/', rights: 'CC-BY-SA', licence: 'CC BY-SA 4.0' },
  ],
  inputs: {
    gallagherPdf: { description: 'the Gallagher 1922-44 PDF' },
    articles: { description: 'the constituency article list JSON' },
    walker1973: { env: 'CIVGRAPH_WALKER_1973_STAGED', description: 'the staged extraction of Walker\'s electorate tables, IHS 1973 (core-pdfs-catalogue stage3/import/walker-electorates.csv)' },
    walker1973T13: { env: 'CIVGRAPH_WALKER_1973_T13_STAGED', description: 'the staged Tables 1-3 of the same article (core-pdfs-catalogue stage3/import/walker-electorates-t1-3.csv)' },
    walker1973Checks: { env: 'CIVGRAPH_WALKER_1973_CHECKS', description: 'the second sources and the owner\'s decisions for those tables (core-pdfs-catalogue stage3/import/walker-1973-checks.json)' },
    recordsDb: { env: 'CIVGRAPH_RECORDS_DB', description: 'a records build (its SQLite file), for the contest electorates held' },
    walker1973Report: { env: 'CIVGRAPH_WALKER_1973_REPORT', description: 'where the low-confidence, differing and unmatched rows are written for review' },
  },
  steps: {
    // Walker's scans (OCR, local).
    'pre1885': { title: 'Harvest the 1802-1880 elections from Walker', argv: ['python', `${W}/harvest_pre1885.py`] },
    'constituency-section': { title: 'Harvest the constituency section of the 1801-1922 volume (give --pages after --)', argv: ['python', `${W}/harvest_constituency_section.py`] },
    byelections: { title: 'Harvest the 1885-1922 by-election tables', argv: ['python', `${W}/harvest_byelections.py`] },
    electorates: { title: 'Harvest the pre-1918 elector counts (give --pages and --out after --)', argv: ['python', `${W}/harvest_electorates.py`] },
    // Walker's electorate tables, IHS 1973 (owner, 12 Dec 2026; Tables 1-3 and decisions D1-D4,
    // 12-13 Dec 2026): contest electorates filled or cited
    // (data/elections/corrections/walker-1973-electorates.json, the article and H.C. 1864 (350) in
    // walker-volumes.json) and the tables' full series (data/elections/walker-1973-electorate-series.json).
    'ihs-1973-electorates': {
      title: 'Load the electorates of Walker\'s tables in Irish Historical Studies 1973 (Tables 1-10)',
      argv: ['python', `${W}/import_walker_1973_electorates.py`, '--staged', '{input:walker1973}', '--staged-t13', '{input:walker1973T13}', '--checks', '{input:walker1973Checks}', '--records', '{input:recordsDb}', '--report', '{input:walker1973Report}', '--write'],
    },
    'record-verified': { title: 'Record which contests were checked against Walker and agreed', argv: ['python', `${W}/record_verified.py`] },
    'import-1801-1831': { title: 'Import the 1801-1831 results read from Walker (with the HoP overlay)', argv: ['python', `${W}/import_walker_1801_1831.py`, '--write'] },
    'crosscheck-1801-1831': { title: 'Check the 1801-1831 results against Wikipedia', argv: ['python', `${W}/crosscheck_walker_1801_1831.py`] },
    // Gallagher.
    gallagher: { title: 'Harvest Gallagher 1922-44 into Civgraph', argv: ['python', `${W}/harvest_gallagher.py`, '{input:gallagherPdf}'] },
    'gallagher-ge': { title: 'Gallagher\'s general-election tables compared with Civgraph (a review deliverable)', argv: ['python', `${W}/harvest_gallagher_ge.py`] },
    'crosscheck-gallagher-byelections': { title: 'Check Gallagher\'s by-elections against ElectionsIreland and Wikipedia', argv: ['python', `${W}/crosscheck_gallagher_byelections.py`, '--write'], network: true },
    // Wikipedia: harvests (network) and the local checks and imports.
    'wikipedia-elections': { title: 'Harvest the Wikipedia UK general election articles for Ireland', argv: ['python', `${W}/harvest_wikipedia_elections.py`], network: true },
    'wikipedia-full': { title: 'Harvest everything usable from those articles', argv: ['python', `${W}/harvest_wikipedia_full.py`], network: true },
    'wikipedia-mp-lists': { title: 'Harvest the Irish seats from the lists of MPs elected, 1802-1918', argv: ['python', `${W}/harvest_wikipedia_mp_lists.py`], network: true },
    'wikipedia-constituency-boxes': { title: 'Harvest the constituency articles\' election boxes, 1832-1922', argv: ['python', `${W}/harvest_wikipedia_constituency_boxes.py`, '{input:articles}'], network: true },
    'wikipedia-byelection-lists': { title: 'Harvest the Irish rows of the UK by-election lists, 1832-1922', argv: ['python', `${W}/harvest_wikipedia_byelection_lists.py`], network: true },
    'wikipedia-byelection-lists-pre1832': { title: 'Harvest the Irish rows of the UK by-election lists, 1801-1831', argv: ['python', `${W}/harvest_wikipedia_byelection_lists_pre1832.py`], network: true },
    'wikipedia-member-links-pre1832': { title: 'Harvest the Wikipedia article each 1801-1831 member links to', argv: ['python', `${W}/harvest_wikipedia_member_links_pre1832.py`], network: true },
    'crosscheck-constituency-boxes': { title: 'Check the constituency boxes against Walker and the MP lists', argv: ['python', `${W}/crosscheck_constituency_boxes.py`] },
    'crosscheck-byelection-boxes': { title: 'Pair each by-election on the lists with its constituency box and check it', argv: ['python', `${W}/crosscheck_byelection_boxes.py`] },
    'crosscheck-wikipedia-members': { title: 'Check the 1802-1880 winners against the MP lists', argv: ['python', `${W}/crosscheck_wikipedia_members.py`] },
    'import-wikipedia-boxes': { title: 'Import the cross-checked Wikipedia boxes as source files', argv: ['python', `${W}/import_wikipedia_boxes.py`, '--write'] },
    'stamp-wikipedia-person-ids': { title: 'Give each 1832-1922 candidacy its Wikipedia article as source person id', argv: ['python', `${W}/stamp_wikipedia_person_ids.py`, '--write'] },
  },
  // check_against_civgraph.py: the readers harvest_electorates.py and record_verified.py import, and
  // a check run by hand (--volume --pages --body) that only prints, so not a step.
  helpers: ['check_against_civgraph.py', 'extract.py', 'gallagher.py', 'wiki_tables.py'],
  research: ['spot_check.py'],
  data: ['README.md'],
});
