/**
 * The Lawmakers app's config (architecture rule R6: one config.js per app): its addresses, its
 * limits and the legislatures it has a page for. A legislature is a row of LEGISLATURES: what
 * Civgraph holds for it and under what rights, and the keys the shared data files it on (the
 * word-count shards, the divisions, the People list, the elections). A new chamber is a
 * new row. No DOM: the unit tests import it.
 *
 * Owner, 28 Nov 2026: one app, "Lawmakers" (not "Parliament"), with its own page for each
 * legislature. Owner, 9 Dec 2026: Words in parliament, its own app at /apps/words/ until then, is
 * folded in as the word counts, /lawmakers/words and /lawmakers/<chamber>/words (site/_redirects
 * sends the old addresses there with their query).
 */

export const APP_NAME = 'Lawmakers';

/** The app's own addresses: the short route (a _redirects rewrite) and the file's own. */
export const BASES = Object.freeze(['/lawmakers', '/apps/lawmakers']);
export const HOME = '/lawmakers/';

export const API = Object.freeze({
  speechSearch: '/_api/speeches/search',
  speech: '/_api/speeches/speech',
  speechMeta: '/_api/speeches/meta',
  votes: '/_api/votes',
  persons: '/_api/persons',
  elections: '/_api/elections',
});

/** Rows per page: speeches found, divisions, members. */
export const PAGE = Object.freeze({ speeches: 20, divisions: 50, members: 50 });

/** The word counts for every chamber; a chamber's own are wordsPath(id) (route.js). */
export const WORDS_HOME = '/lawmakers/words';

/**
 * The word counts (the shards on data.civgraph.net under `data`): at most `maxTerms` terms at once;
 * a year with fewer than `lowWords` words is drawn dotted; the speakers' rate ranks only those with
 * `rateFloor` words or more. `parties` folds the counts' party labels to Civgraph's party records.
 */
export const WORDS = Object.freeze({
  data: 'data/parliament/words/',
  parties: '/apps/lawmakers/words-parties.json',
  maxTerms: 7,
  lowWords: 100000,
  rateFloor: 20000,
});

/**
 * The chambers the word counts hold, by their code in the shards (a legislature's `words` key), in
 * the order the view lists them; `slot` is the colour of the chamber's line.
 */
export const WORDS_CHAMBERS = Object.freeze([
  { code: 'dail', label: 'Dáil', name: 'Dáil Éireann', slot: 1 },
  { code: 'seanad', label: 'Seanad', name: 'Seanad Éireann', slot: 2 },
  { code: 'commons', label: 'Commons', name: 'House of Commons (Irish and NI members)', slot: 3 },
  { code: 'nia', label: 'NI Assembly', name: 'Northern Ireland Assembly', slot: 4 },
  { code: 'lords', label: 'Lords', name: 'House of Lords (NI-linked peers)', slot: 5 },
]);

/** The licences the pages credit, by the publisher's name for each. */
export const LICENCES = Object.freeze({
  oireachtas: Object.freeze({ name: 'Oireachtas (Open Data) PSI Licence', url: 'https://www.oireachtas.ie/en/open-data/license/' }),
  opl: Object.freeze({ name: 'Open Parliament Licence v3.0', url: 'https://www.parliament.uk/site-information/copyright-parliament/open-parliament-licence/' }),
  ogl: Object.freeze({ name: 'Open Government Licence v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/' }),
  expired: Object.freeze({ name: 'Crown copyright expired', url: '' }),
});

/**
 * @typedef {object} Holding  one thing Civgraph holds for a legislature
 * @property {string} what      what it is
 * @property {string} span      the years it covers
 * @property {string} rights    the licence, or why it is withheld
 * @property {string} [note]
 * @property {string} [href]    where to read it
 *
 * @typedef {object} Legislature
 * @property {string} id          the app's address for it (/lawmakers/<id>/)
 * @property {string} name        its full name
 * @property {string} theName     its name as a sentence uses it (“Seanad Éireann”, “the House of Commons”)
 * @property {string} short       its short name
 * @property {string} jurisdiction
 * @property {string} years       the years it sat (or the years Civgraph's scope covers)
 * @property {string} scope       who is in scope, where that is not every member
 * @property {string} lede        one sentence on it
 * @property {string | null} words     its chamber code in the word-count shards (WORDS_CHAMBERS), or null
 * @property {string | null} votes     its body in the divisions (/_api/votes), or null
 * @property {string | null} speeches  its body in the speech search (/_api/speeches), or null
 * @property {string | null} personsBody   its name in the People list's body filter (/_api/persons?body=), or null
 * @property {string | null} electionsBody its election body slug (/_api/elections?body=), or null
 * @property {keyof typeof LICENCES} textLicence  the licence of its debate text
 * @property {string} [textNote]  where that licence stops short of the whole run
 * @property {Holding[]} holdings
 * @property {string[]} [gaps]    what is not held, and why
 */

/** The legislatures, in the order the home page lists them. @type {readonly Legislature[]} */
export const LEGISLATURES = Object.freeze([
  {
    id: 'dail', name: 'Dáil Éireann', theName: 'Dáil Éireann', short: 'Dáil', jurisdiction: 'Ireland', years: '1919–2026', scope: '',
    lede: 'The lower house of the Oireachtas, from the First Dáil of January 1919.',
    words: 'dail', votes: 'dail', speeches: 'dail', personsBody: 'Dáil Éireann', electionsBody: 'dail-eireann',
    textLicence: 'oireachtas',
    holdings: [
      { what: 'Official Report of debates, searchable', span: '1919–2026', rights: 'oireachtas', href: '/lawmakers/dail/speeches', note: '4,511,098 speeches on 8,886 sitting days, searchable by word, speaker, party and year. The 26,415 Oireachtas debate transcripts (both houses) are mirrored on data.civgraph.net.' },
      { what: 'Word and phrase counts', span: '1919–2026', rights: 'oireachtas', note: '565.6 million spoken words, by year, party and speaker.', href: '/lawmakers/dail/words' },
      { what: 'Divisions (votes)', span: '1922–2026', rights: 'oireachtas', note: '10,021 divisions with how each member voted.' },
      { what: 'Members', span: '1918–2026', rights: 'oireachtas', note: 'Every member Civgraph’s register of people holds, with their elections.' },
    ],
  },
  {
    id: 'seanad', name: 'Seanad Éireann', theName: 'Seanad Éireann', short: 'Seanad', jurisdiction: 'Ireland', years: '1922–2026', scope: '',
    lede: 'The upper house of the Oireachtas: the Free State Senate of 1922–36 and the Seanad since 1938.',
    words: 'seanad', votes: 'seanad', speeches: 'seanad', personsBody: 'Seanad Éireann', electionsBody: 'seanad-eireann',
    textLicence: 'oireachtas',
    holdings: [
      { what: 'Official Report of debates, searchable', span: '1922–2026', rights: 'oireachtas', href: '/lawmakers/seanad/speeches', note: '958,034 speeches on 5,185 sitting days, searchable by word, speaker, party and year.' },
      { what: 'Word and phrase counts', span: '1922–2026', rights: 'oireachtas', note: '183.8 million spoken words, by year, party and speaker.', href: '/lawmakers/seanad/words' },
      { what: 'Divisions (votes)', span: '1923–2026', rights: 'oireachtas', note: '4,893 divisions with how each senator voted.' },
      { what: 'Members', span: '1922–2026', rights: 'oireachtas', note: 'Senators in Civgraph’s register of people. 308 Seanad-only speakers are known only by their Oireachtas member code so far.' },
    ],
  },
  {
    id: 'ni-assembly', name: 'Northern Ireland Assembly', theName: 'the Northern Ireland Assembly', short: 'NI Assembly', jurisdiction: 'Northern Ireland', years: '1998–2026', scope: '',
    lede: 'The devolved legislature at Stormont since the Belfast/Good Friday Agreement of 1998.',
    words: 'nia', votes: 'niassembly', speeches: null, personsBody: 'Northern Ireland Assembly', electionsBody: 'northern-ireland-assembly',
    textLicence: 'ogl', textNote: 'from September 2012; the text before is Parliamentary copyright',
    holdings: [
      { what: 'Word and phrase counts', span: '1998–2026', rights: 'ogl', note: '56.6 million spoken words. For July 1998 to August 2012 these are counts only: that text is Parliamentary copyright and is not reproduced.', href: '/lawmakers/ni-assembly/words' },
      { what: 'Divisions (votes)', span: '2000–2026', rights: 'ogl', note: '1,326 divisions with how each member voted.' },
      { what: 'Members', span: '1998–2026', rights: 'ogl', note: 'Members in Civgraph’s register of people, with their elections.' },
    ],
    gaps: [
      'Debate text from July 1998 to August 2012 is © Northern Ireland Assembly Commission (Parliamentary copyright) with no open licence: Civgraph shows word counts only, never the text.',
      'The Assembly’s own open data (Open Government Licence) has the Official Report from September 2012; it is not yet searchable here.',
    ],
  },
  {
    id: 'stormont', name: 'Parliament of Northern Ireland', theName: 'the Parliament of Northern Ireland', short: 'Stormont', jurisdiction: 'Northern Ireland', years: '1921–1972', scope: 'House of Commons and Senate',
    lede: 'The Parliament of Northern Ireland, from its opening in June 1921 to its prorogation in March 1972.',
    words: null, votes: 'stormont', speeches: null, personsBody: 'Parliament of Northern Ireland', electionsBody: 'parliament-of-northern-ireland',
    textLicence: 'expired', textNote: 'the printed volumes of 1921–1945',
    holdings: [
      { what: 'Parliamentary Debates (Official Report), scanned volumes', span: '1921–1945', rights: 'expired', note: '49 volumes of the House of Commons and Senate debates, scanned from printed copies, with their OCR text.', href: 'https://archive.org/details/civgraph-ni-hansard-1921-1945' },
      { what: 'Divisions (votes)', span: '1921–1945', rights: 'expired', note: '549 House of Commons divisions read from the OCR of the printed volumes.' },
      { what: 'Members', span: '1921–1972', rights: 'expired', note: 'Members of the House of Commons in Civgraph’s register of people, with their elections.' },
    ],
    gaps: [
      'The debates of 1945–1972 are not held: their digitised text is with Queen’s University Belfast, and its terms of reuse are not yet agreed.',
    ],
  },
  {
    id: 'commons', name: 'House of Commons', theName: 'the House of Commons', short: 'Commons', jurisdiction: 'United Kingdom', years: '1801–2026', scope: 'Members for Irish seats to 1922 and Northern Ireland seats since',
    lede: 'The House of Commons at Westminster, for the members it held for Irish seats from the Union of 1801 and for Northern Ireland seats since 1922.',
    words: 'commons', votes: 'commons', speeches: 'commons', personsBody: 'House of Commons of the United Kingdom', electionsBody: 'house-of-commons-of-the-united-kingdom',
    textLicence: 'opl',
    holdings: [
      { what: 'Hansard speeches, searchable', span: '1803–2026', rights: 'opl', href: '/lawmakers/commons/speeches', note: '216,217 speeches by members for Irish and Northern Ireland seats on 17,496 sitting days, searchable by word, speaker, party and year.' },
      { what: 'Word and phrase counts', span: '1803–2026', rights: 'opl', note: '46.2 million words spoken by Irish and Northern Ireland members. Before 1919 a lower bound: 167 Hansard volumes are missing and only speeches clearly by an Irish member are counted.', href: '/lawmakers/commons/words' },
      { what: 'Divisions (votes)', span: '1811–2026', rights: 'opl', note: '30,181 divisions, with the votes of the members for Irish and Northern Ireland seats.' },
      { what: 'Members', span: '1801–2026', rights: 'opl', note: 'Members for Irish and Northern Ireland seats in Civgraph’s register of people.' },
    ],
  },
  {
    id: 'lords', name: 'House of Lords', theName: 'the House of Lords', short: 'Lords', jurisdiction: 'United Kingdom', years: '1999–2026', scope: '36 peers linked to Northern Ireland',
    lede: 'The House of Lords, for the peers linked to Northern Ireland, from 1999.',
    words: 'lords', votes: null, speeches: null, personsBody: null, electionsBody: null,
    textLicence: 'opl',
    holdings: [
      { what: 'Word and phrase counts', span: '1999–2026', rights: 'opl', note: '2.76 million words spoken by 36 peers linked to Northern Ireland, with party from the UK Parliament Members API.', href: '/lawmakers/lords/words' },
    ],
    gaps: [
      'No Lords divisions are held.',
      'The peers are not yet in Civgraph’s register of people (they have UK Parliament member pages), and Irish representative peers before 1922 are not yet built.',
    ],
  },
]);

/** @param {string} id @returns {Legislature | null} */
export const legislature = (id) => LEGISLATURES.find((l) => l.id === id) || null;

/** The sections of a chamber page, in order: [id, heading]. */
export const SECTIONS = Object.freeze([
  ['holdings', 'What Civgraph holds'],
  ['terms', 'Terms'],
  ['members', 'Members'],
  ['divisions', 'Divisions'],
  ['words', 'Words'],
  ['speeches', 'Speeches'],
]);

/** The speech search's orders: [value, label]. */
export const SORTS = Object.freeze([['newest', 'Newest first'], ['oldest', 'Oldest first'], ['relevance', 'Most relevant']]);
