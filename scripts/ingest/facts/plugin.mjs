// Facts about people, parties and offices: the Elliott & Flackes (1999) directory extraction, the
// Wikidata links for non-candidate persons, the references of Wikidata's life dates, and the
// persons' gender and Dictionary of Irish Biography ids (owner, 28 Nov 2026), written to
// data/facts/, which no person-id re-stamp reads.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

export default definePlugin({
  id: 'facts',
  title: 'Elliott & Flackes facts and non-candidate person links',
  kinds: ['persons', 'parties'],
  personalData: { contains: true, handling: 'names-only', note: 'Names, offices, parties and dates; birth and death years from Wikidata.' },
  sources: [
    { id: 'elliott-flackes-1999', title: 'Sydney Elliott and W. D. Flackes, Northern Ireland: A Political Directory 1968-1999 (Blackstaff, 1999)', rights: 'facts-with-citation', note: 'Names, offices, parties and dates only, each cited to its page; no text is copied.' },
    { id: 'wikidata', title: 'Wikidata', publisher: 'Wikimedia Foundation', url: 'https://www.wikidata.org/', rights: 'public-domain', licence: 'CC0' },
    { id: 'uk-parliament-members', title: 'UK Parliament Members API', publisher: 'UK Parliament', url: 'https://members-api.parliament.uk/', rights: 'OGL', licence: 'Open Parliament Licence v3.0' },
    { id: 'ni-assembly-members', title: 'Northern Ireland Assembly Open Data: GetAllMembers', publisher: 'Northern Ireland Assembly', url: 'https://data.niassembly.gov.uk/members.asmx', rights: 'OGL', licence: 'Open Government Licence v3.0' },
    { id: 'democracy-club-candidates', title: 'Democracy Club candidates (CSV export, gender field)', publisher: 'Democracy Club', url: 'https://candidates.democracyclub.org.uk/data/', rights: 'CC-BY', licence: 'CC BY 4.0', note: 'Their API terms (read 28 Nov 2026) give CC BY 4.0; the owner accepted CC BY-SA should it apply. Only values their data stores; photos are excluded by their terms and not used.' },
  ],
  inputs: {
    facts: { env: 'CIVGRAPH_EF_FACTS', description: 'the staged extraction (facts.jsonl)' },
    unmapped: { env: 'CIVGRAPH_FACTS_UNMAPPED', description: 'where the unmapped office strings are written for review' },
  },
  steps: {
    'elliott-flackes': {
      title: 'Load the offices, tenures, party events and affiliations (data/offices, data/elections/persons, data/elections/parties)',
      argv: ['python', 'scripts/ingest/facts/import_elliott_flackes_facts.py', '--facts', '{input:facts}', '--unmapped', '{input:unmapped}', '--write'],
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
  helpers: ['ef_offices.py', 'polite-fetch.mjs'],
});
