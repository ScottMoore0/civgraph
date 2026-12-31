// Facts about people, parties and offices: the Elliott & Flackes (1999) directory extraction, the
// Wikidata links for non-candidate persons, the references of Wikidata's life dates, and the
// persons' gender and Dictionary of Irish Biography ids (owner, 28 Nov 2026), written to
// data/facts/, which no person-id re-stamp reads.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'facts',
  title: 'Elliott & Flackes facts, journal-article facts and non-candidate person links',
  kinds: ['persons', 'parties'],
  personalData: { contains: true, handling: 'names-only', note: 'Names, offices, parties and dates; birth and death years from Wikidata.' },
  sources: [
    { id: 'elliott-flackes-1999', title: 'Sydney Elliott and W. D. Flackes, Northern Ireland: A Political Directory 1968-1999 (Blackstaff, 1999)', rights: 'facts-with-citation', note: 'Names, offices, parties and dates only, each cited to its page; no text is copied.' },
    { id: 'irish-parliament-articles', title: 'Journal articles on the Parliament of Ireland, the Chief Secretaries and the Irish peerage (Irish Historical Studies, Parliamentary History, English Historical Review, County Louth Archaeological Journal and others)', rights: 'facts-with-citation', note: 'Names, seats, offices, dates and poll figures only, each cited to its page and DOI; no text is copied (owner approval 3 Dec 2026).' },
    { id: 'journal-articles-offices', title: 'Journal articles on Irish offices and parties (the Irish political data yearbooks of Irish Political Studies, 1988-2020; Irish Historical Studies and others)', rights: 'facts-with-citation', note: 'Names, offices, parties and dates only, each cited to its author, title, journal, volume, year, page and DOI; no text is copied (owner approval 4 Dec 2026; the stage-5 articles on the go the owner gave on 12 Dec 2026).' },
    { id: 'journal-articles-persons', title: 'Journal articles on Irish elections, parliaments and offices (Irish Historical Studies, Parliamentary History, Irish Political Studies, the County Louth Archaeological Journal, Clogher Record and others)', rights: 'facts-with-citation', note: 'Dates of birth and death, short occupations and office names, peerages and Privy Council swearings of persons Civgraph holds, each cited to its author, title, journal, volume, issue, year, page and DOI; no text is copied (the owner gave the go on 12 Dec 2026, re-using the journal extraction approved 3-5 Dec 2026).' },
    { id: 'academic-works-w58', title: 'Academic works on Irish elections, parties and offices read by stream w58-academic (How Ireland Voted 2002, 2007, 2011 and 2016; the Irish political data yearbooks of Irish Political Studies; journal articles)', rights: 'facts-with-citation', note: 'Names, occupations as the work prints them, offices, dates and figures only, each cited to its work and page; no text is copied (owner decisions of 18 Dec 2026).' },
    { id: 'ni-yearbooks', title: 'Northern Ireland Yearbook 2003, 2004 and 2008 (Lagan Consulting / bmf Publishing, Moira)', publisher: 'bmf Publishing', rights: 'facts-with-citation', note: 'The owner approved taking facts (23 Dec 2026); names, posts, parties and dates only, each cited to its edition and page; no text is copied and no scan is published.' },
    { id: 'ulster-year-books', title: 'Ulster Year Book 1960-62 and 1973 (HMSO, Belfast)', publisher: 'HMSO', rights: 'OGL', note: 'Crown copyright; the owner reads them under the Open Government Licence (23 Dec 2026).' },
    { id: 'irish-almanacs', title: 'Irish Almanac and Yearbook of Facts 1997, 1998 and 1999 (Artcam)', publisher: 'Artcam Ireland', rights: 'facts-with-citation', note: 'The owner approved taking facts and data (23 Dec 2026); no text is copied and no scan is published.' },
    { id: 'ireland-a-directory-1981', title: 'Ireland: A Directory 1981 (Institute of Public Administration, Dublin)', publisher: 'Institute of Public Administration', rights: 'facts-with-citation', note: 'The owner approved taking facts (23 Dec 2026); names, posts, parties and dates only, each cited to its page; no text is copied and no scan is published.' },
    { id: 'whos-who-ireland-1973', title: 'Who\'s Who, What\'s What and Where in Ireland (Geoffrey Chapman, in association with The Irish Times, 1973)', publisher: 'Geoffrey Chapman', rights: 'facts-with-citation', note: 'The owner approved taking facts (23 Dec 2026); names, posts, dates of office and dates of birth only, each cited to its page (dates of birth of office-holders: owner, 26 Dec 2026); no address, family detail or text is taken.' },
    { id: 'ulster-street-directories', title: 'Belfast and Ulster street directories, 1843-1900 (Henderson; the Belfast and Province of Ulster Directory)', publisher: 'Public Record Office of Northern Ireland', url: 'https://www.nidirect.gov.uk/services/search-street-directories', rights: 'facts-with-citation', note: 'Names, offices and dates of office-holders only; no scan, no text, no address and no ordinary resident.' },
    { id: 'council-directories', title: "Directories of Louth, Sligo, Cork, Newry and all Ireland, 1820-1925 (Tempest's Annual, Dundalk; Kilgannon's Almanac, Sligo; Thom's Directories 1857 and 1884; Guy's Cork Directory 1875-76; the Newry directory of 1868; Pigot's Directory 1820)", rights: 'facts-with-citation', note: 'Names, offices, wards and years only, each cited to its book and page; no scan, no text and no address is published. Tempest\'s Annual was read from the scans of Louth County Archives, the rest from the Internet Archive.' },
    { id: 'roi-council-minute-books', title: 'Minute books of Irish county councils, 1899 on (Limerick County Council, Limerick Archives; Wicklow County Council, Wicklow County Archives; Galway County Council, Galway County Council Archives; and others)', rights: 'facts-with-citation', note: 'Names, offices, electoral divisions and dates only, each cited to its meeting, volume and image (owner instruction of 26 Dec 2026); no scan and no text is published by this step.' },
    { id: 'academic-papers-stage6', title: 'Journal articles and chapters on Irish elections, parties, offices and census figures (the journal-articles extraction, stage 6)', rights: 'facts-with-citation', note: 'Facts and references only, each cited to its author, title, journal, volume, year, page and DOI; no text is copied (owner approval 23 Dec 2026).' },
    { id: 'dib-2009', title: 'James McGuire and James Quinn (eds), Dictionary of Irish Biography (9 volumes, Cambridge University Press for the Royal Irish Academy, 2009)', publisher: 'Cambridge University Press for the Royal Irish Academy', rights: 'facts-with-citation', note: 'Dates of birth and death only, each cited to its volume and page (owner, 26 Dec 2026); no text is copied.' },
    { id: 'potter-limerick-mayors', title: 'Matthew Potter, First Citizens of the Treaty City: The Mayors and Mayoralty of Limerick 1197-2007 (Limerick City Council, 2007)', rights: 'facts-with-citation', note: 'Names, terms, dates of birth and death and occupations only, each cited to its page; no text is copied. Dates of birth of holders who may be living are given in full (owner, 26 Dec 2026).' },
    { id: 'dublin-calendar-ancient-records', title: 'Calendar of Ancient Records of Dublin, vols. 1-4, 6-13, 16 and 18 (J. T. Gilbert, R. M. Gilbert and J. F. Weldrick, eds., Dublin, 1889-1922)', rights: 'public-domain', note: 'Names, offices and years only, each cited to its volume and page; the volumes held are texts read by machine.' },
    { id: 'irish-municipal-council-books', title: 'The council books of Cork (1876) and Youghal (1878), ed. Richard Caulfield, and the Town Book of Belfast (1892), ed. Robert M. Young', rights: 'public-domain', note: 'Names, offices and years only, each cited to its page.' },
    { id: 'belfast-gazette', title: 'Belfast Gazette, 1922 to 2026: notices of appointment and election', publisher: 'The Stationery Office', url: 'https://www.thegazette.co.uk/Belfast', rights: 'OGL', licence: 'Open Government Licence v3.0', note: 'Names, offices and dates only, each cited to its issue, date and page; no address, no text and no scan is published.' },
    { id: 'nealons-guides', title: "Nealon's Guide to the 28th Dáil & Seanad (Ted Nealon, 1997) and The Irish Times Nealon's Guides to the 29th (Geraldine Kennedy ed., 2002) and to the 31st Dáil & 24th Seanad (Stephen Collins ed., 2011), Gill & Macmillan", rights: 'facts-with-citation', note: 'Council service, offices, occupations, elected relatives and poll figures only, each cited to its book and page; no text is copied, and no address, birth date, education or family member who never stood is taken (owner, 23 Dec 2026).' },
    { id: 'history-of-parliament', title: 'The History of Parliament: the House of Commons 1660-1832 (member biographies)', publisher: 'History of Parliament Trust', url: 'https://www.historyofparliamentonline.org/', rights: 'facts-with-citation', note: 'The years of each member\'s seat in the Irish House of Commons ("MP [I]") and his election as a representative peer, cited to the biography (owner cleared 1 Oct 2026).' },
    { id: 'wikidata', title: 'Wikidata', publisher: 'Wikimedia Foundation', url: 'https://www.wikidata.org/', rights: 'public-domain', licence: 'CC0' },
    { id: 'uk-parliament-members', title: 'UK Parliament Members API', publisher: 'UK Parliament', url: 'https://members-api.parliament.uk/', rights: 'OGL', licence: 'Open Parliament Licence v3.0' },
    { id: 'ni-assembly-members', title: 'Northern Ireland Assembly Open Data: GetAllMembers', publisher: 'Northern Ireland Assembly', url: 'https://data.niassembly.gov.uk/members.asmx', rights: 'OGL', licence: 'Open Government Licence v3.0' },
    { id: 'democracy-club-candidates', title: 'Democracy Club candidates (CSV export, gender field)', publisher: 'Democracy Club', url: 'https://candidates.democracyclub.org.uk/data/', rights: 'CC-BY', licence: 'CC BY 4.0', note: 'Their API terms (read 28 Nov 2026) give CC BY 4.0; the owner accepted CC BY-SA should it apply. Only values their data stores; photos are excluded by their terms and not used.' },
  ],
  inputs: {
    facts: { env: 'CIVGRAPH_EF_FACTS', description: 'the staged extraction (facts.jsonl)' },
    irishParliamentFacts: { env: 'CIVGRAPH_IRISH_PARLIAMENT_FACTS', description: 'the staged extraction of the journal articles on the Parliament of Ireland before 1801 (facts.csv)' },
    irishParliamentCatalogue: { env: 'CIVGRAPH_JOURNAL_ARTICLES_CATALOGUE', description: 'the catalogue of those articles (catalogue.sqlite), for their DOIs' },
    hopArchive: { env: 'CIVGRAPH_HOP_ARCHIVE', description: 'the History of Parliament archive (archive.sqlite)' },
    recordsDb: { env: 'CIVGRAPH_RECORDS_DB', description: 'a records build (its SQLite file), for the published UK Commons members of 1801-59' },
    irishParliamentReport: { env: 'CIVGRAPH_IRISH_PARLIAMENT_REPORT', description: 'where the unmapped rows and the person links are written for review' },
    journalStage3: { env: 'CIVGRAPH_JOURNAL_STAGE3', description: 'the staged extraction of the Irish political data yearbooks (journal-articles-catalogue stage3: facts.csv, import/)' },
    journalStage4: { env: 'CIVGRAPH_JOURNAL_STAGE4', description: 'the staged OCR extraction of the stage-4 articles (journal-articles-catalogue stage4)' },
    journalOfficesDecisions: { env: 'CIVGRAPH_JOURNAL_OFFICES_DECISIONS', description: 'the filled list of unclear person matches (unclear-persons.csv with its decision column), which registers or links the men the matching leaves open' },
    journalOfficesIdMap: { env: 'CIVGRAPH_JOURNAL_OFFICES_ID_MAP', description: 'the owner-approved merges among the registered Irish Parliament persons (id-map-combined.csv: old id, surviving id)' },
    journalOfficesReport: { env: 'CIVGRAPH_JOURNAL_OFFICES_REPORT', description: 'where the unclear person matches, links and new persons are written for review' },
    journalStage5: { env: 'CIVGRAPH_JOURNAL_STAGE5', description: 'the stage-5 extraction of the next journal articles (journal-articles-catalogue stage5: facts.csv, comparison.csv)' },
    journalStage5Report: { env: 'CIVGRAPH_JOURNAL_STAGE5_REPORT', description: 'where the verdict on every stage-5 office fact, the unplaced persons and the conflicts are written for review' },
    journalStage2: { env: 'CIVGRAPH_JOURNAL_STAGE2', description: 'the staged extraction of the first journal articles (journal-articles-catalogue stage2: facts.csv, comparison.csv)' },
    journalPartiesReport: { env: 'CIVGRAPH_JOURNAL_PARTIES_REPORT', description: 'where every party fact and what became of it, and the conflicts for the owner, are written' },
    irishParliamentLinks: { env: 'CIVGRAPH_IRISH_PARLIAMENT_LINKS', description: 'the person links of the Irish Parliament import (links.csv in its report)' },
    journalPersonFactsReport: { env: 'CIVGRAPH_JOURNAL_PERSON_FACTS_REPORT', description: 'where the verdict on every person fact, the unclear persons and the conflicts are written for review' },
    academicLedger: { env: 'CIVGRAPH_ACADEMIC_LEDGER', description: 'the ledger of the first 34 academic works (w58-academic-ledger.csv: one row per fact, its work, page and status against Civgraph)' },
    academicPageChecks: { env: 'CIVGRAPH_ACADEMIC_PAGE_CHECKS', description: 'the ledger rows read again on the page images (checked-rows.csv of w59-page-images: fact_id, verdict)' },
    academicLedgerReport: { env: 'CIVGRAPH_ACADEMIC_LEDGER_REPORT', description: 'where every ledger row the academic-ledger step reads and what became of it is written' },
    academicPre1801: { env: 'CIVGRAPH_ACADEMIC_PRE1801', description: 'the pre-1801 rows of the w58-academic ledger, ranks 28-31, as w59-academic prepared them (pre1801-rows.csv)' },
    academicPre1801Report: { env: 'CIVGRAPH_ACADEMIC_PRE1801_REPORT', description: 'where every pre-1801 row and what became of it is written (pre1801-import-report.csv)' },
    stage6Papers: { env: 'CIVGRAPH_STAGE6_PAPERS', description: 'the staged extraction of 607 more papers and its comparison with the site (journal-articles-catalogue stage6: facts.csv, import/)' },
    stage6Images: { env: 'CIVGRAPH_STAGE6_IMAGES', description: 'the facts read on the page images of 28 of those papers, compared the same way (facts.csv, comparison_raw.csv)' },
    stage6Report: { env: 'CIVGRAPH_STAGE6_REPORT', description: 'where every row of those papers and what became of it is written (agreements-report.csv)' },
    academicProtectorate: { env: 'CIVGRAPH_ACADEMIC_PROTECTORATE', description: 'the Irish members of the Protectorate Parliaments as w60-data prepared them (protectorate-import.csv: rank 19 of the w58-academic ledger with the 12 seats the page images put right)' },
    niYearbooks: { env: 'CIVGRAPH_NI_YEARBOOKS', description: 'the rows of the Northern Ireland Yearbooks as w64-yearbooks prepared them (yearbooks-import.csv: one a printed fact, its person matched by council, party and seat)' },
    booksOffices: { env: 'CIVGRAPH_BOOKS_OFFICES', description: 'the office holders of the Northern Ireland Yearbooks (all but the councils), the Ulster Year Books and the Irish Almanacs as w64-yearbooks prepared them (books-offices-import.json: institutions, offices, persons, tenures)' },
    ulsterDirectories: { env: 'CIVGRAPH_ULSTER_DIRECTORIES', description: 'the office-holders of the Belfast and Ulster street directories as w64-directories prepared them (import.json: people, tenures and councils, read by eye)' },
    councilDirectories: { env: 'CIVGRAPH_COUNCIL_DIRECTORIES', description: 'the council members, guardians and office-holders of the Louth, Sligo, Cork, Newry and all-Ireland directories of 1820 to 1925 as w67-council-directories prepared them (import.json: people, tenures and councils, read by eye)' },
    councilMinutes: { env: 'CIVGRAPH_COUNCIL_MINUTES', description: 'the members, chairmen and secretaries named in county council minute books as w68-minute-books prepared them (import.json: people, tenures and councils, read by eye)' },
    directoryWhosWho: { env: 'CIVGRAPH_DIRECTORY_WHOSWHO', description: 'the office holders of Ireland: A Directory 1981 and Who\'s Who, What\'s What and Where in Ireland (1973) as w65-directory-whoswho prepared them, with the bishops and High Sheriffs of w68-offices (w68-directories-import.json: institutions, offices, persons, tenures)' },
    limerickSheriffs: { env: 'CIVGRAPH_LIMERICK_SHERIFFS', description: 'the bailiffs and sheriffs of Limerick as w68-offices prepared them from the list w65-books read (w68-limerick-import.json: offices, persons, tenures)' },
    oldMayors: { env: 'CIVGRAPH_OLD_MAYORS', description: 'the mayors, sovereigns, bailiffs and sheriffs of Dublin, Cork, Youghal and Belfast before 1842 as w68-old-mayors prepared them (old-mayors-import.json: institutions, offices, persons, tenures)' },
    countyHistories: { env: 'CIVGRAPH_COUNTY_HISTORIES', description: 'the yearly officers of Galway, Drogheda, Waterford, New Ross, Clonmel and Kilkenny and the High Sheriffs of five counties as w68-old-mayors read them in county and town histories (county-histories-import-2.json: institutions, offices, persons, tenures)' },
    droghedaMinutes: { env: 'CIVGRAPH_DROGHEDA_MINUTES', description: 'the mayors, sheriffs, aldermen, recorders and town clerks of Drogheda 1649-1842 as w75-drogheda read them in the minutes of the corporation (drogheda-1649-import.json: institutions, offices, persons, tenures)' },
    limerickMayorsPeople: { env: 'CIVGRAPH_LIMERICK_MAYORS_PEOPLE', description: 'the holders as w65-books prepared them (people.csv: name, the person Civgraph holds, dates, occupation, page)' },
    limerickMayorsTerms: { env: 'CIVGRAPH_LIMERICK_MAYORS_TERMS', description: 'their terms (terms.csv: name, office, start, end, how it began and ended, page)' },
    dibDates: { env: 'CIVGRAPH_DIB_DATES', description: 'the dates of birth and death of the Dictionary of Irish Biography as w68-offices prepared them (w68-dib-dates.json: people, also)' },
    dibBishops: { env: 'CIVGRAPH_DIB_BISHOPS', description: 'the bishops of the Dictionary of Irish Biography as w68-offices prepared them (w68-dib-bishops.json: offices, persons, tenures)' },
    whosWhoBirths: { env: 'CIVGRAPH_WHOS_WHO_BIRTHS', description: 'the dates of birth of office-holders and elected members in the 1973 Who\'s Who as w68-offices prepared them (w68-whos-who-births.json: people)' },
    officialsDates: { env: 'CIVGRAPH_OFFICIALS_DATES', description: 'dates of birth and death of office-holders from works published online, as w68-offices prepared them from the birth-dates stream (w68-officials-dates.json: sources, people, also)' },
    nealonRows: { env: 'CIVGRAPH_NEALON_ROWS', description: "the rows of Nealon's Guides 1997, 2002 and 2011 as w65-nealon prepared them (nealon-import.json)" },
    unmapped: { env: 'CIVGRAPH_FACTS_UNMAPPED', description: 'where the unmapped office strings are written for review' },
  },
  steps: {
    'elliott-flackes': {
      title: 'Load the offices, tenures, party events and affiliations (data/offices, data/elections/persons, data/elections/parties)',
      argv: ['python', 'scripts/ingest/facts/import_elliott_flackes_facts.py', '--facts', '{input:facts}', '--unmapped', '{input:unmapped}', '--write'],
    },
    // The Parliament of Ireland before 1801, the Chief Secretaries and the Irish representative peers
    // (owner approval 3 Dec 2026): offices, tenures, registered persons and the polls dated to the day.
    'irish-parliament': {
      title: 'Load the Irish House of Commons and Lords to 1800, the Chief Secretaries and the representative peers (data/offices, non-candidate persons, irish-house-of-commons elections)',
      argv: ['python', 'scripts/ingest/facts/import_irish_parliament.py', '--staging', '{input:irishParliamentFacts}', '--catalogue', '{input:irishParliamentCatalogue}',
        '--hop', '{input:hopArchive}', '--records', '{input:recordsDb}', '--report', '{input:irishParliamentReport}', '--write'],
    },
    // Offices, tenures and party facts from the journal articles (owner approvals of 4 Dec 2026): the
    // Irish governments 1988-97, front benches, party leaders, the Provisional Government of 1922 and the
    // national offices of Ireland before 1801. After 'irish-parliament', whose persons it links to.
    'journal-offices': {
      title: 'Load the offices and tenures of the journal articles (data/offices/tenures/journal-articles.json, irish-parliament-offices.json, non-candidate persons from 902001, party events)',
      argv: ['python', 'scripts/ingest/facts/import_journal_offices.py', '--stage3', '{input:journalStage3}', '--irish-parliament', '{input:irishParliamentFacts}',
        '--stage4', '{input:journalStage4}', '--catalogue', '{input:irishParliamentCatalogue}', '--records', '{input:recordsDb}',
        '--decisions', '{input:journalOfficesDecisions}', '--id-map', '{input:journalOfficesIdMap}', '--report', '{input:journalOfficesReport}', '--write'],
    },
    // The party facts of the same articles (owner's go of 12 Dec 2026): after journal-offices, whose
    // party facts it leaves alone. A conflict with a held fact is listed for the owner, never written.
    'journal-parties': {
      title: 'Load the party facts of the journal articles (party events, five label parties, party-leader tenures in data/offices/tenures/journal-parties.json, affiliations)',
      argv: ['python', 'scripts/ingest/facts/import_journal_parties.py', '--stage2', '{input:journalStage2}', '--stage3', '{input:journalStage3}',
        '--stage4', '{input:journalStage4}', '--stage5', '{input:journalStage5}', '--catalogue', '{input:irishParliamentCatalogue}', '--records', '{input:recordsDb}',
        '--report', '{input:journalPartiesReport}', '--write'],
    },
    // Person facts from the journal articles (owner's go of 12 Dec 2026): dates of birth and death where the
    // person page shows none, occupations, office names, peerages and Privy Council swearings. After
    // 'journal-offices', whose persons it links to. The unclear persons settled by research (w53-persons-resolve,
    // 13 Dec 2026) are joined through data/facts/journal-person-decisions.csv.
    'journal-person-facts': {
      title: 'Load the person facts of the journal articles (reference-dates, -occupations, -offices with peerages, data/offices/tenures/journal-person-facts.json)',
      argv: ['python', 'scripts/ingest/facts/import_journal_person_facts.py', '--stage2', '{input:journalStage2}', '--stage3', '{input:journalStage3}',
        '--stage4', '{input:journalStage4}', '--stage5', '{input:journalStage5}', '--catalogue', '{input:irishParliamentCatalogue}', '--records', '{input:recordsDb}',
        '--ip-links', '{input:irishParliamentLinks}', '--decisions', 'data/facts/journal-person-decisions.csv',
        '--report', '{input:journalPersonFactsReport}', '--write'],
    },
    // The election figures of the same articles, compared with the held contests (owner's go of 12 Dec
    // 2026): where every figure an article gives for a contest agrees, the article is cited for it in
    // web-checked-sources.json; a figure that differs is listed for the owner and changes nothing.
    'journal-election-figures': {
      title: 'Compare the election figures of the journal articles with the held contests (data/elections/web-checked-sources.json, batches journal-figures-2026-12-12 and, for stage 5, journal-figures-2026-12-13)',
      argv: ['python', 'scripts/ingest/facts/check_journal_election_figures.py', '--stage2', '{input:journalStage2}', '--stage4', '{input:journalStage4}',
        '--stage5', '{input:journalStage5}', '--catalogue', '{input:irishParliamentCatalogue}', '--records', '{input:recordsDb}', '--report', '{input:journalPersonFactsReport}', '--write'],
    },
    // The office facts of the stage-5 articles (owner's go of 12 Dec 2026): high-confidence tenures of
    // offices Civgraph holds or that fit its office kinds (front-bench spokespersons, committee chairs,
    // Executive ministers), in data/offices/tenures/journal-stage5.json; an agreeing fact is cited on the
    // held tenure. After journal-offices and journal-parties, which rewrite the tenure files it cites on.
    'journal-stage5-offices': {
      title: 'Load the office tenures of the stage-5 journal articles (data/offices/tenures/journal-stage5.json, offices, citations on held tenures)',
      argv: ['python', 'scripts/ingest/facts/import_journal_stage5_offices.py', '--stage5', '{input:journalStage5}', '--catalogue', '{input:irishParliamentCatalogue}',
        '--records', '{input:recordsDb}', '--report', '{input:journalStage5Report}', '--write'],
    },
    // The states of the parties the stage-5 articles print (owner's yes of 17 Dec 2026, w58-facts): the
    // seats each party held in a body on a date, each table taken only after a check against a second
    // record of the date (the checks are in the importer); the tables left out are in the report.
    'journal-party-strength': {
      title: 'Load the checked party-strength tables of the stage-5 journal articles (data/elections/parties/party-strength.json)',
      argv: ['python', 'scripts/ingest/facts/import_journal_party_strength.py', '--stage5', '{input:journalStage5}',
        '--catalogue', '{input:irishParliamentCatalogue}', '--report', '{input:journalStage5Report}', '--write'],
    },
    // The facts of the first 34 academic works (the w58-academic ledger; the owner's decisions of 18 Dec 2026,
    // w59-academic): the first occupations of TDs from How Ireland Voted 2002-2016, and the yearbooks' office
    // holders (snapshots: in post by, still in post on) with the offices and registered persons they need, and the
    // tenures two independent sources settle. After journal-person-facts (the same occupations file) and
    // journal-stage5-offices (it cites on that step's tenures and takes over two of them).
    'academic-ledger': {
      title: 'Load the facts of the w58-academic ledger (reference-occupations.json, data/offices/tenures/academic-w59.json, offices, non-candidate persons from 905001)',
      argv: ['python', 'scripts/ingest/facts/import_academic_ledger.py', '--ledger', '{input:academicLedger}', '--page-checks', '{input:academicPageChecks}', '--report', '{input:academicLedgerReport}', '--write'],
    },
    // An owner question of 18 Dec 2026 (w59-academic, droppable): the Lord Chancellors and Lords Justices of Appeal in
    // Chancery in Ireland, 1852-77, of the w58-academic ledger (rank 32). After academic-ledger.
    'academic-judges': {
      title: 'Load the Irish judicial terms of the w58-academic ledger (data/offices/tenures/academic-w59-judges.json, one office, persons 906001-906004)',
      argv: ['python', 'scripts/ingest/facts/import_academic_judges.py', '--ledger', '{input:academicLedger}', '--write'],
    },
    // An owner question of 18 Dec 2026 (w59-academic, droppable): party leader terms of Fianna Fail, Fine Gael and Labour
    // and two Fine Gael presidents, from the w58-academic ledger (rank 3). After academic-ledger.
    'academic-leaders': {
      title: 'Load the party leader terms of the w58-academic ledger (data/offices/tenures/academic-w59-leaders.json, the office fine-gael-president)',
      argv: ['python', 'scripts/ingest/facts/import_academic_leaders.py', '--ledger', '{input:academicLedger}', '--write'],
    },
    // The owner's approval of 18 Dec 2026 (w59-pre1801): the pre-1801 rows of the w58-academic ledger (ranks 28-31) and the
    // Drogheda by-election of 1798. After irish-parliament and journal-offices, which rewrite the tenure files it cites on
    // (irish-parliament keeps its tagged citations and its poll in any case), and after journal-person-facts (reference-dates).
    'academic-pre1801': {
      title: 'Load the pre-1801 rows of the w58-academic ledger (data/offices/tenures/academic-w59-pre1801.json, persons 907001-907018, citations on held Irish Parliament tenures, reference dates, the Drogheda poll of 1798)',
      argv: ['python', 'scripts/ingest/facts/import_academic_pre1801.py', '--ledger', '{input:academicPre1801}', '--report', '{input:academicPre1801Report}', '--write'],
    },
    // The owner's approvals of 18 and 20 Dec 2026 (w60-data): the Irish members of the Protectorate Parliaments, 1654-59.
    // After irish-parliament, journal-offices and academic-ledger, which rewrite the offices and the registered persons.
    'academic-protectorate': {
      title: 'Load the Irish members of the Protectorate Parliaments (data/offices/tenures/academic-w60-protectorate.json, 20 offices, persons 908001-908054)',
      argv: ['python', 'scripts/ingest/facts/import_academic_protectorate.py', '--rows', '{input:academicProtectorate}', '--write'],
    },
    // The owner's approvals of 23 Dec 2026 (w64-yearbooks): the heads, unelected members, committee chairs and chief
    // executives of the 26 councils in three yearbooks. After elliott-flackes and academic-ledger, which rewrite the
    // offices and the registered persons.
    'ni-yearbooks': {
      title: 'Load who led the 26 councils in the Northern Ireland Yearbooks (data/offices/tenures/ni-yearbooks.json, 2 institutions, 191 offices, persons 909001-909034)',
      argv: ['python', 'scripts/ingest/facts/import_ni_yearbooks.py', '--rows', '{input:niYearbooks}', '--write'],
    },
    // The same three yearbooks' other pages, with the Ulster Year Books and the Irish Almanacs (owner approvals of 23 Dec
    // 2026), prepared as one file so a person named in two books is one person. After 'ni-yearbooks', which adds
    // councils and offices this step uses.
    'books-offices': {
      title: 'Load the office holders of six reference books (data/offices/tenures/books-office-holders.json, offices.json, persons from 910001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--rows', '{input:booksOffices}', '--write'],
    },
    // The same importer, its second set of books. After books-offices, whose offices it uses and whose registered people it keeps.
    'directory-whoswho-offices': {
      title: 'Load the office holders of Ireland: A Directory 1981 and Who\'s Who ... in Ireland 1973 (data/offices/tenures/directory-1981-whos-who-1973.json: with the bishops and the High Sheriffs of Northern Ireland counties, owner, 26 Dec 2026; offices.json, persons from 916001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'directories', '--rows', '{input:directoryWhosWho}', '--write'],
    },
    // The owner's approval of 23 Dec 2026 (w64-directories): Belfast's council 1843-1900, the lieutenants and high sheriffs of the
    // nine Ulster counties and the district councils of 1899-1900, from PRONI's street directories. After every other step that writes
    // the offices and the registered persons.
    'ulster-directories': {
      title: 'Load the office-holders of the Belfast and Ulster street directories (data/offices/tenures/ulster-directories.json, 96 offices, persons from 912001)',
      argv: ['python', 'scripts/ingest/facts/import_ulster_directories.py', '--rows', '{input:ulsterDirectories}', '--write'],
    },
    // The owner's instruction of 25 Dec 2026 (w67-council-directories): the councils of Louth 1916-1925, Sligo 1906, the corporations,
    // towns, unions and county offices of all Ireland in 1857 and 1884, Cork's towns and unions in 1875 and the old corporations of 1820. After ulster-directories, whose institutions (the councils of Newry, the county offices) it uses.
    'council-directories': {
      title: 'Load the council members, guardians and office-holders of the Louth, Sligo, Cork, Newry and all-Ireland directories (data/offices/tenures/council-directories.json, 1,156 offices, persons from 918001 to 919999 and from 923001)',
      argv: ['python', 'scripts/ingest/facts/import_council_directories.py', '--rows', '{input:councilDirectories}', '--write'],
    },
    // The owner's instruction of 26 Dec 2026 (w68-minute-books): the members, chairmen and secretaries of county councils from 1899, from
    // the councils' minute books. After council-directories.
    'council-minutes': {
      title: 'Load the members, chairmen and secretaries of county councils from their minute books (data/offices/tenures/council-minute-books.json, persons from 940001)',
      argv: ['python', 'scripts/ingest/facts/import_council_minutes.py', '--rows', '{input:councilMinutes}', '--write'],
    },
    // The owner's answer of 27 Dec 2026 to question 133: the councils the state dissolved. After council-minutes, which registers a commissioner.
    'council-dissolutions': {
      title: 'Record the councils the state dissolved, and who took their place (data/facts/council-dissolutions.json, `dissolutions` of an institution in data/offices/offices.json)',
      argv: ['python', 'scripts/ingest/facts/import_council_dissolutions.py', '--write'],
    },
    // The owner's approvals of 23 Dec 2026 (w64-papers). First the heads of government and the Presidents of Ireland,
    // complete from the start, each term on two sources read for this step (the table is in the importer). After every
    // step above that writes a tenure file: it takes the held terms over under their published ids.
    'heads-of-government': {
      title: 'Load the heads of government and the Presidents of Ireland from the start (data/offices/tenures/heads-of-government.json, two offices, the rename of 1937)',
      argv: ['python', 'scripts/ingest/facts/import_heads_of_government.py', '--write'],
    },
    // Then the 607 papers of stage 6: the facts that agree with the site, as citations; then the new ones that fit a record it has.
    'papers-agreements': {
      title: 'Cite the stage-6 papers where they agree (data/elections/article-agreements.json, web-checked-sources.json batch journal-figures-2026-12-23, tenures, party events)',
      argv: ['python', 'scripts/ingest/facts/import_papers_agreements.py', '--stage6', '{input:stage6Papers}', '--images', '{input:stage6Images}', '--records', '{input:recordsDb}', '--report', '{input:stage6Report}', '--write'],
    },
    'papers-new-facts': {
      title: 'Load the new facts of the stage-6 papers (data/offices/tenures/academic-papers.json, party events, dates of birth and death)',
      argv: ['python', 'scripts/ingest/facts/import_papers_new_facts.py', '--stage6', '{input:stage6Papers}', '--images', '{input:stage6Images}', '--write'],
    },
    // The chairs of the two Houses of the Oireachtas from the start (28 Dec 2026, w79-gaps-votes), each election read in the Official
    // Report. After every step that writes a tenure of the four offices.
    'oireachtas-chairs': {
      title: 'Load the chairs and deputy chairs of Dáil Éireann and Seanad Éireann from the start (data/offices/tenures/oireachtas-chairs.json)',
      argv: ['python', 'scripts/ingest/facts/import_oireachtas_chairs.py', '--write'],
    },
    // The owner's answer of 26 Dec 2026 ("Fill in the gaps", w68-gaps): the leaders of the Green Party in Northern Ireland from
    // 2002 to 2007, on the one Green Party page. After elliott-flackes and journal-offices, which write that institution.
    'green-ni-leaders': {
      title: 'Load the leaders of the Green Party in Northern Ireland, 2002-07 (data/offices/tenures/green-ni-leaders.json, one office)',
      argv: ['python', 'scripts/ingest/facts/import_green_ni_leaders.py', '--write'],
    },
    // The mayors of Limerick (owner, 23 Dec 2026; w65-potter-boundary). After the steps above, whose offices and
    // persons it leaves alone.
    'limerick-mayors': {
      title: 'Load the mayors of Limerick 1842-2008 (data/offices/tenures/books-limerick-mayors.json, two offices, persons 915001-915063, dates and occupations)',
      argv: ['python', 'scripts/ingest/facts/import_limerick_mayors.py', '--people', '{input:limerickMayorsPeople}', '--terms', '{input:limerickMayorsTerms}', '--write'],
    },
    // The owner's approval of 26 Dec 2026 (w68-offices): the same book's list of bailiffs and sheriffs. After limerick-mayors, whose
    // people some of the later sheriffs are, and after council-directories, whose Thom entry for 1883 it takes over.
    'limerick-sheriffs': {
      title: 'Load the bailiffs, sheriffs and high sheriffs of the city of Limerick 1197-1921 (data/offices/tenures/books-limerick-sheriffs.json, three offices, persons from 921001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'limerick', '--rows', '{input:limerickSheriffs}', '--write'],
    },
    // The owner's approval of 26 Dec 2026 (w68-old-mayors): the yearly officers of four towns before 1842. After council-directories
    // and ulster-directories, whose corporations and mayors' offices it uses.
    'old-mayors': {
      title: 'Load the mayors, sovereigns, bailiffs and sheriffs of Dublin, Cork, Youghal and Belfast before 1842 (data/offices/tenures/books-old-mayors.json, eight new offices, persons from 930001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'old-mayors', '--rows', '{input:oldMayors}', '--write'],
    },
    // The same approval: the lists of nine county and town histories. After old-mayors, and after council-directories, whose terms of
    // 1883 and 1884 it does not enter again.
    'county-histories': {
      title: 'Load the yearly officers and High Sheriffs in the county and town histories (data/offices/tenures/books-county-histories.json, fourteen new offices, persons from 934001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'county-histories', '--rows', '{input:countyHistories}', '--write'],
    },
    // The corporation's own minutes (owner, 28 Dec 2026; w75-drogheda). After county-histories, whose people it uses and which leaves these terms
    // to it, and after council-minutes, which registers the town clerk of 1842 and the councillor of 1899.
    'drogheda-minutes': {
      title: 'Load the mayors, sheriffs, aldermen, recorders and town clerks of Drogheda 1649-1842 from its minutes (data/offices/tenures/drogheda-corporation-1649-1842.json, one new office, persons from 945001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'drogheda-minutes', '--rows', '{input:droghedaMinutes}', '--write'],
    },
    // Years D'Alton's list of the mayors of Drogheda leaves empty (w79-gaps-votes). After county-histories, one of whose mayors it uses. Its rows
    // are in the repository.
    'drogheda-articles': {
      title: 'Load the mayors of Drogheda named in three journal articles, 1354 to 1585, and two aldermen of 1664 (data/offices/tenures/journal-drogheda-mayors.json, persons from 953001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'drogheda-articles', '--rows', 'data/facts/drogheda-articles-offices.json', '--write'],
    },
    // Bishops of the Church of Ireland in Haydn and Ockerby (1890) and the almanacks (w80-bishops). After dib-bishops and the Irish Parliament steps,
    // whose people it uses. Its rows are in the repository.
    'haydn-bishops': {
      title: 'Load the bishops of the Church of Ireland in The Book of Dignities, 1890 (data/offices/tenures/haydn-bishops.json, persons from 954001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'haydn-bishops', '--rows', 'data/facts/haydn-bishops-offices.json', '--write'],
    },
    // The owner's approval of 26 Dec 2026 (w68-offices): the bishops of the Dictionary of Irish Biography. After directory-whoswho-offices,
    // whose people and offices it shares.
    'dib-bishops': {
      title: 'Load the bishops of the Dictionary of Irish Biography (data/offices/tenures/dictionary-of-irish-biography-2009.json, persons from 920001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'dib', '--rows', '{input:dibBishops}', '--write'],
    },
    // Bishops of the Catholic Church in Comerford (1883) and the directories (w80-bishops). After dib-bishops, whose people it uses and to whose
    // terms it gives a last year in post. Its rows are in the repository.
    'catholic-bishops': {
      title: 'Load the bishops of the Catholic Church in Comerford, 1883, and the directories of 1857 to 1923 (data/offices/tenures/catholic-bishops.json, persons from 956001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'catholic-bishops', '--rows', 'data/facts/catholic-bishops-offices.json', '--write'],
    },
    // Bishops of the Church of Ireland in Thom's Irish Who's Who, 1923 (w81-bishops). After dib-bishops, to two of whose terms it gives an end.
    // Its rows are in the repository.
    'church-of-ireland-bishops-1923': {
      title: 'Load the bishops of the Church of Ireland in Thom\'s Irish Who\'s Who, 1923 (data/offices/tenures/church-of-ireland-bishops-1923.json, persons from 957001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'church-of-ireland-bishops-1923', '--rows', 'data/facts/church-of-ireland-bishops-1923-offices.json', '--write'],
    },
    // Bishops of the Catholic Church in five histories of dioceses (w82-bishops). After catholic-bishops, to seven of whose terms it gives a start or an end.
    // Its rows are in the repository.
    'diocesan-histories': {
      title: 'Load the bishops of the Catholic Church in five histories of dioceses, 1867 to 1937, and the coadjutors and the bishops of other sees they name (data/offices/tenures/diocesan-histories.json, persons from 957501)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'diocesan-histories', '--rows', 'data/facts/diocesan-histories-offices.json', '--write'],
    },
    // The ends that the Dictionary of Irish Biography prints for bishops' terms (w82-bishops). After dib-bishops and catholic-bishops, whose terms
    // they are, and after the other sets that date a term of dib-bishops. Its rows are in the repository.
    'dib-bishops-ends': {
      title: 'Give 117 terms of bishops the end the Dictionary of Irish Biography prints (data/offices/tenures/dictionary-of-irish-biography-2009.json, catholic-bishops.json)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'dib-bishops-ends', '--rows', 'data/facts/dib-bishops-ends.json', '--write'],
    },
    // The appointments printed in the Belfast Gazette (w68-gazette). After every step above that writes the ministers, judges and high sheriffs of
    // Northern Ireland: it gives their terms the day the notice prints, in the file each term is in. Its rows are in the repository.
    'belfast-gazette': {
      title: 'Load the ministers, lieutenants, high sheriffs, senators, judges and council commissioners of Northern Ireland from the Belfast Gazette 1922-2026 (data/offices/tenures/belfast-gazette.json, 35 new offices, the dates of 142 terms held, the notices of seven senators in honours.json, persons from 950001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'belfast-gazette', '--rows', 'data/facts/belfast-gazette-offices.json', '--write'],
    },
    // The other public offices the Gazette prints (w80-gazette). After belfast-gazette, whose people it joins.
    // The years of Dublin's Lord Mayors and sheriffs that old-mayors and council-directories lack (w85-gaps-1). After both: it uses their people.
    'dublin-mayors': {
      title: 'Load the Lord Mayors and sheriffs of Dublin 1787 to 1883 from the list in Thom\'s Official Directory for 1884 (data/offices/tenures/dublin-mayors-1787-1883.json, persons from 965001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'dublin-mayors', '--rows', 'data/facts/dublin-mayors-1787-1883.json', '--write'],
    },
    // The viceroys, commanders, judges and law officers of Thom's lists that no other step holds (w85-gaps-1). After every step whose people it uses.
    'thom-1884-state': {
      title: 'Load the Lords Lieutenant, commanders of the forces, Lord Chancellors, judges and law officers of Ireland that no other step holds from the lists in Thom\'s Official Directory for 1884 (data/offices/tenures/thom-1884-state-offices.json, two new offices, persons from 966001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'thom-1884-state', '--rows', 'data/facts/thom-1884-state-offices.json', '--write'],
    },
    // The magistrates of the corporate towns in the Dublin almanacks (w85-gaps-1). After every step whose people and offices it uses.
    'almanacks-magistrates': {
      title: 'Load the sovereigns, mayors, portreeves, recorders, town clerks, sheriffs and bailiffs of the corporate towns of Ireland from the lists in the Dublin almanacks (data/offices/tenures/almanacks-magistrates.json, persons from 967001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'almanacks-magistrates', '--rows', 'data/facts/almanacks-magistrates.json', '--write'],
    },
    // Judges, serjeants, recorders of Dublin and lieutenants from Thom's directories (w85-gaps-1). After thom-1884-state and almanacks-magistrates, whose people it uses.
    'thom-lieutenants-judges': {
      title: 'Load the judges of the later Irish courts, the serjeants-at-law, the recorders of Dublin and the lieutenants of counties and cities that no other step holds from Thom\'s directories for 1857 and 1884 and the Treble Almanack for 1832 (data/offices/tenures/thom-lieutenants-judges.json, sixteen new offices, persons from 968001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'thom-lieutenants-judges', '--rows', 'data/facts/thom-lieutenants-judges.json', '--write'],
    },
    'belfast-gazette-bodies': {
      title: "Load the resident magistrates and District Judges (Magistrates' Courts) of Northern Ireland 1922-2025 and the members of thirteen public boards 1931-2001 from the Belfast Gazette (data/offices/tenures/belfast-gazette-bodies.json, persons from 958001)",
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'belfast-gazette-bodies', '--rows', 'data/facts/belfast-gazette-bodies.json', '--write'],
    },
    // The Commissioners on Municipal Corporations in Ireland, 1835 (w69-municipal-1835). After council-directories and old-mayors: it dates or
    // cites four of their terms and uses their people. Its rows are in the repository.
    'municipal-1835': {
      title: 'Load the heads, officers, aldermen and burgesses of Irish boroughs from the Municipal Corporations report of 1835 (data/offices/tenures/municipal-corporations-1835.json, 34 new offices, persons from 955001)',
      argv: ['python', 'scripts/ingest/facts/import_books_offices.py', '--set', 'municipal-1835', '--rows', 'data/facts/municipal-1835-offices.json', '--write'],
    },
    // Dates of birth and death (owner, 26 Dec 2026; w68-offices). After every step that loads offices: a date of birth of a person who may be
    // living needs an office or an election (birth_date_rule.py).
    'dib-dates': {
      title: 'Load the dates of birth and death of the Dictionary of Irish Biography (data/elections/persons/reference-dates.json, source dib-2009)',
      argv: ['python', 'scripts/ingest/facts/import_reference_dates.py', '--set', 'dib', '--rows', '{input:dibDates}', '--write'],
    },
    'whos-who-births': {
      title: 'Load the dates of birth of office-holders and members in the 1973 Who\'s Who (data/elections/persons/reference-dates.json, source whos-who-ireland-1973)',
      argv: ['python', 'scripts/ingest/facts/import_reference_dates.py', '--set', 'whos-who', '--rows', '{input:whosWhoBirths}', '--write'],
    },
    // After dib-dates and whos-who-births: a date joins an entry one of them wrote (owner, 26 Dec 2026: "Show dates of birth").
    'officials-dates': {
      title: 'Load the dates of birth and death of office-holders from works published online (data/elections/persons/reference-dates.json, each date with its own source)',
      argv: ['python', 'scripts/ingest/facts/import_reference_dates.py', '--set', 'officials', '--rows', '{input:officialsDates}', '--write'],
    },
    // The owner's words of 23 Dec 2026 (w65-nealon): front benches of 1997 and 2002, council heads and council seats, first
    // occupations, elected relatives, and the polls of 49 contests. After journal-offices (it cites on that step's front bench of
    // 1997), journal-person-facts and academic-ledger (the same reference files; an occupation only where they give none).
    'nealon-guides': {
      title: "Load the facts of Nealon's Guides 1997, 2002 and 2011 (data/offices/tenures/nealon-guides.json, offices, reference-offices, -occupations and -relations, data/elections/corrections/nealon-polls.json)",
      argv: ['python', 'scripts/ingest/facts/import_nealon_guides.py', '--rows', '{input:nealonRows}', '--write'],
    },
    // The references Wikidata gives for the birth and death dates Civgraph takes from it (owner,
    // 28 Nov 2026). Written to data/facts/, which is no input of the person-id re-stamp.
    'life-references': {
      title: 'Fetch the references of the Wikidata birth and death dates (data/facts/wikidata-life-references.json)',
      argv: ['node', 'scripts/ingest/facts/fetch-wikidata-life-references.mjs'],
      network: true,
    },
    // Sex or gender (P21), the DIB id (P6829) and official ids of every item the persons hold,
    // and the item check (redirects, deletions, items that are not people).
    'person-wikidata': {
      title: 'Fetch the gender, DIB ids and official ids of the Wikidata items the persons hold (data/facts/wikidata-person-facts.json)',
      argv: ['node', 'scripts/ingest/facts/fetch-wikidata-person-facts.mjs'],
      network: true,
    },
    // After person-wikidata, whose official ids it also reads.
    'official-gender': {
      title: 'Fetch the gender the UK Parliament, NI Assembly and Democracy Club registers hold (data/facts/official-gender.json)',
      argv: ['node', 'scripts/ingest/facts/fetch-official-gender.mjs'],
      network: true,
    },
    'noncandidate-wikidata': {
      title: 'Attach Wikidata and UK Parliament ids to the non-candidate persons',
      argv: ['python', 'scripts/ingest/facts/link_noncandidates_wikidata.py', '--write'],
      network: true,
    },
  },
  helpers: ['birth_date_rule.py', 'council_facts.py', 'ef_offices.py', 'journal_offices_evidence.py', 'journal_offices_national.py', 'polite-fetch.mjs'],
});
