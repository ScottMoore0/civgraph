/**
 * The record pages' templates in the phase-2 anatomy (Browse review, 28 Nov 2026): person,
 * election, contest, party, source, register entry, office and map. Each page has its heading,
 * infobox rows and sections in order; its facts' [n] marks link to the numbered references, and
 * Civgraph's own index is never one; a constituency or publisher is linked only when the record's
 * links name it; tables become cards on a phone; the JSON-LD parses with the page's type; and no
 * sentence is made from the facts. The pure helpers (page-facts.js) and the loaders' queries
 * (record-pages.js, run on an in-memory database from the migrations) are tested here too.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { toHtmlString } from '@civgraph/core/html.js';
import { personBody } from '@civgraph/ui/templates/records/person.js';
import { electionBody } from '@civgraph/ui/templates/records/election.js';
import { partyBody, partyLeaders, profileDateText, profileDateWithEvent } from '@civgraph/ui/templates/records/party.js';
import { catalogueDescription, relatedRecords, sourceBody } from '@civgraph/ui/templates/records/source.js';
import { registerInterestBody } from '@civgraph/ui/templates/records/register-interest.js';
import { holdersByDate, officeBody } from '@civgraph/ui/templates/records/office.js';
import { downloadName, mapBody, mapFiles, mapYears } from '@civgraph/ui/templates/records/map.js';
import {
  cardReferences, constituencyPath, countGrid, interestFields, orderedInterests, partySpans, profileIds, providerGroups,
  publisherLinks, registerSourceList, seatRuns, seriesNeighbours, repairedText,
} from '@civgraph/ui/templates/records/page-facts.js';
import { loadElectionPage } from '@civgraph/api/pages/election.js';
import { loadRegisterInterestPage } from '@civgraph/api/pages/register-interest.js';
import { loadPartyProfile } from '@civgraph/api/pages/party.js';
import { loadPersonVotes } from '@civgraph/api/pages/person.js';
import { RECORD_PAGE_QUERIES } from '@civgraph/api/queries/record-pages.js';
import { migrationFiles, TableWriter, transaction } from '@civgraph/loader/db.mjs';

const CANONICAL = 'https://civgraph.net/browse/x';
/** A body's markup, with the previous/next links renderRecordPage shows under the breadcrumbs. */
const render = (/** @type {{ body: unknown, prevNext?: unknown }} */ out) => toHtmlString(/** @type {never} */ ([out.prevNext || '', out.body]));

/** The phrases the old templates and heads made from facts: none may appear. */
const GENERATED = [/stood in/i, /on Civgraph/i, /a party or ballot-paper label/i, /Compiled in Civgraph/i, /elected \d+ times?/i];

/** The record's links as loadRecordLinks gives them. */
const links = (/** @type {Partial<import('@civgraph/api/pages/links.js').RecordLinks>} */ l = {}) => ({ incoming: [], outgoing: [], ...l });

/**
 * Structural checks every page passes.
 * @param {string} body
 * @param {object} jsonLd
 * @param {string} type  the JSON-LD @type
 */
function anatomy(body, jsonLd, type) {
  assert.equal((body.match(/<h1>/g) || []).length, 1, 'one h1');
  assert.ok(body.includes('<article class="cg-record">'), 'the record layout');
  for (const re of GENERATED) assert.doesNotMatch(body, re, `no generated phrase ${re}`);
  // Every table is a card list on a phone.
  const tables = body.match(/<table class="[^"]*"/g) || [];
  for (const t of tables) assert.match(t, /cg-table--cards/, 'cards: true');
  // Every reference mark points at an entry of the list.
  for (const [, n] of body.matchAll(/href="#ref-(\d+)"/g)) assert.ok(body.includes(`<li id="ref-${n}">`), `ref ${n} is listed`);
  const ld = JSON.parse(JSON.stringify(jsonLd));
  assert.equal(ld['@context'], 'https://schema.org');
  assert.equal(ld['@type'], type);
  return ld;
}

/** The ids of the main sections, in order. @param {string} body */
const sectionIds = (body) => [...body.matchAll(/<details class="cg-record-section" id="([^"]+)"/g)].map((m) => m[1]);

// ------------------------------------------------------------------------------------ fixtures

const PERSON = {
  id: '27771',
  slug: 'gerry-adams-27771',
  name: 'Gerry Adams',
  bodies: ['House of Commons of the United Kingdom', 'Dáil Éireann', 'Northern Ireland Forum for Political Dialogue'],
  totals: { stood: 4, elected: 3 },
  firstYear: 1983,
  lastYear: 2016,
  born: '1948-10-06',
  bornCitation: { works: [{ title: 'SNAC', url: 'https://snaccooperative.org/ark:/99166/w67j7g73' }], wikidata: 'https://www.wikidata.org/wiki/Q76139#P569' },
  wikidata: 'Q76139',
  knownAliases: ['Gerard Adams'],
  formalNames: [{ name: 'Gerard Adams', source: 'Belfast Gazette' }],
  alsoStoodAs: ['G. Adams'],
  interactiveUrl: '/maps/#layers=election-dail-eireann-2016-02-26',
  elections: [
    { key: 'dail-eireann__2016-02-26', title: '2016 Irish general election', date: '2016-02-26', party: 'Sinn Féin', constituency: 'Louth', status: 'Made Quota', elected: true, firstPrefs: 10661, share: 15.79 },
    { key: 'house-of-commons-of-the-united-kingdom__1992-04-09', title: '1992 UK general election', date: '1992-04-09', party: 'Sinn Féin', constituency: 'Belfast West', status: 'Not elected', elected: false, firstPrefs: 16826, share: 42.1 },
    { key: 'house-of-commons-of-the-united-kingdom__1983-06-09', title: '1983 UK general election', date: '1983-06-09', party: 'Sinn Féin', partyAsPrinted: 'Provisional Sinn Féin', constituency: 'Belfast West', status: 'Elected', elected: true, firstPrefs: 16379, share: 36.92 },
    { key: 'house-of-commons-of-the-united-kingdom__1997-05-01', title: '1997 UK general election', date: '1997-05-01', party: 'Sinn Féin', constituency: 'Belfast West', status: 'Elected', elected: true, firstPrefs: 25662, share: 55.9 },
  ],
  offices: [{ officeSlug: 'sinn-fein-president', office: 'President, Sinn Féin', institution: 'Sinn Féin', start: '1983', held: 'from 1983', citations: [{ title: 'Elliott and Flackes, p. 145' }] }],
  officialProfiles: [
    { source: 'UK Parliament', label: 'UK Parliament Members API', url: 'https://members.parliament.uk/member/645/career', licence: 'Open Parliament Licence' },
    { source: 'Bad', label: 'A javascript: link is dropped', url: 'javascript:alert(1)' },
  ],
  relatives: [{ relation: 'brother', name: 'Example <Relative>', slug: 'example-relative-1' }],
  contestSources: [
    { electionKey: 'dail-eireann__2016-02-26', constituency: 'Louth', citations: [{ title: null, publisher: null, url: 'https://electionsireland.org/result.cfm?election=2016&cons=150', host: 'electionsireland.org' }] },
    { electionKey: 'house-of-commons-of-the-united-kingdom__1983-06-09', constituency: 'Belfast West', citations: [
      { title: 'The Belfast Gazette, issue 4123', publisher: 'The Belfast Gazette', url: 'https://www.thegazette.co.uk/Belfast/issue/4123' },
      { title: 'Compiled in Civgraph’s election records', url: '/browse/elections/x' },
    ] },
  ],
};

const PERSON_LINKS = links({
  outgoing: [{ targetType: 'constituencies', targetSlug: 'house-of-commons-of-the-united-kingdom-belfast-west', relation: 'elected' }],
  incoming: [
    { relation: 'register-entry', fromType: 'register-interests', n: 2, items: [{ fromType: 'register-interests', fromSlug: 'r-1', fromLabel: 'Gerry Adams - House of Commons - 2010-01-06', relation: 'register-entry', year: 2010 }] },
    { relation: 'office-holder', fromType: 'offices', n: 1, items: [{ fromType: 'offices', fromSlug: 'sinn-fein-president', fromLabel: 'President, Sinn Féin', relation: 'office-holder', year: 1983 }] },
  ],
});

// ------------------------------------------------------------------------------------ person

test('person: header, infobox, sections in the phase-0 order, statements, references', () => {
  const out = personBody(PERSON, { canonical: CANONICAL, links: PERSON_LINKS });
  const body = render(out);
  const ld = anatomy(body, out.jsonLd, 'Person');
  assert.ok(body.includes('<h1>Gerry Adams</h1>'));
  assert.ok(body.includes('<p class="cg-kicker">Person</p>'));
  assert.match(body, /Also known as<\/span> Gerard Adams · Gerard Adams \(formal name\) · G\. Adams \(on ballot papers\)/);
  assert.ok(body.includes('Wikidata: <a href="https://www.wikidata.org/wiki/Q76139"'));
  assert.ok(body.includes('UK Parliament: <a href="https://members.parliament.uk/member/645/career"'));
  for (const label of ['Parties', 'Seats won', 'Offices', 'Years active', 'Contests']) assert.ok(body.includes(`<dt>${label}</dt>`), label);
  // The life dates stay above the elections on a phone, the other facts below them (owner, 15 Dec 2026).
  assert.ok(body.includes('<dt data-key>Born</dt>'));
  assert.match(body, /<div class="cg-record__main" data-narrow-lead="career"><aside class="cg-infobox" id="more-facts" aria-label="More facts" hidden><dl><\/dl><\/aside><details class="cg-record-section" id="career" open>/);
  assert.ok(body.includes('<dd>4 stood · 3 elected</dd>'));
  // The seat runs: elected 1983, beaten 1992, elected 1997.
  assert.match(body, /Belfast West <span class="cg-muted">\(House of Commons of the United Kingdom, 1983, 1997\)<\/span>/);
  assert.match(body, /Sinn Féin <span class="cg-muted">\(1983–2016\)<\/span>/);
  // The career table (w53-display-fixes, owner 13 Dec 2026): the body's short name and the party's
  // abbreviation, each with the full name on hover and for screen readers. The cells may wrap, so
  // that every column shows at 1280 px (browse-compact, 15 Dec 2026).
  assert.match(body, /<td data-label="Body"><abbr class="cg-abbr" title="House of Commons of the United Kingdom"><span aria-hidden="true">UK House of Commons<\/span><span class="visually-hidden">House of Commons of the United Kingdom<\/span><\/abbr><\/td>/);
  assert.match(body, /data-label="Body"><abbr class="cg-abbr" title="Dáil Éireann"><span aria-hidden="true">Dáil<\/span>/);
  assert.match(body, /<td data-label="Party"><abbr class="party-abbr" title="Sinn Féin"><span aria-hidden="true">SF<\/span><span class="visually-hidden">Sinn Féin<\/span><\/abbr> <span class="cg-muted">\(printed: Provisional Sinn Féin\)<\/span><\/td>/);
  assert.match(body, /<th scope="col" class="cg-cell--lead">Election<\/th>/);
  // Born cites the work Wikidata names, numbered and linked to the list.
  assert.match(body, /<dt data-key>Born<\/dt><dd data-key>6 October 1948<sup class="cg-ref"><a href="#ref-1">\[1\]<\/a><\/sup>/);
  assert.match(body, /<li id="ref-1"><a href="https:\/\/snaccooperative\.org[^"]*" rel="noopener">SNAC \(via Wikidata\)<\/a>/);
  assert.deepEqual(sectionIds(body), ['career', 'offices', 'relatives', 'register', 'sources']);
  assert.ok(body.indexOf('id="statements"') > body.indexOf('id="sources"'), 'statements after the sections');
  assert.ok(body.indexOf('id="references"') > body.indexOf('id="statements"'), 'references at the foot');
  assert.ok(body.includes('Example &lt;Relative&gt;'));
  assert.ok(!body.includes('href="javascript:'));
  assert.equal(ld.birthDate, '1948-10-06');
  assert.deepEqual(ld.sameAs, ['https://www.wikidata.org/wiki/Q76139', 'https://members.parliament.uk/member/645/career']);
  assert.deepEqual(ld.affiliation, [{ '@type': 'PoliticalParty', name: 'Sinn Féin' }]);
});

test('person: the contests table, oldest first, links a constituency only when the record links it', () => {
  const body = render(personBody(PERSON, { links: PERSON_LINKS }));
  const table = body.slice(body.indexOf('id="career"'), body.indexOf('id="offices"'));
  assert.ok(table.indexOf('9 June 1983') < table.indexOf('9 April 1992') && table.indexOf('9 April 1992') < table.indexOf('26 February 2016'));
  assert.ok(table.includes('<a href="/browse/constituencies/house-of-commons-of-the-united-kingdom-belfast-west">Belfast West</a>'));
  assert.ok(!table.includes('/browse/constituencies/dail-eireann-louth'), 'Louth is not linked: the record has no link to it');
  assert.ok(table.includes('data-label="Constituency">Louth</td>'));
  // The result links to the contest page, with its sources' marks.
  assert.match(table, /<a href="\/browse\/elections\/dail-eireann-2016-02-26-louth">Elected \(reached the quota\)<\/a>/);
  assert.ok(table.includes('(printed: Provisional Sinn Féin)'));
  assert.ok(table.includes('<td class="cg-num" data-label="Votes">10,661</td><td class="cg-num" data-label="%">15.8%</td>'));
  // The timeline: one point a contest, won or lost, linked to the contest.
  assert.equal((table.match(/cg-timeline__point--won/g) || []).length, 3);
  assert.equal((table.match(/cg-timeline__point--lost/g) || []).length, 1);
  assert.ok(table.includes('href="/browse/elections/house-of-commons-of-the-united-kingdom-1992-04-09-belfast-west"'));
  // Without links nothing is linked to a constituency page.
  assert.ok(!render(personBody(PERSON)).includes('/browse/constituencies/'));
});

test('person: sources grouped by publisher; Civgraph’s own index is never a reference', () => {
  const body = render(personBody(PERSON, { links: PERSON_LINKS }));
  const sources = body.slice(body.indexOf('id="sources"'), body.indexOf('id="statements"'));
  assert.ok(sources.includes('<th scope="row" data-label="Publisher">The Belfast Gazette</th><td class="cg-num" data-label="Contests">1 of 4</td>'));
  assert.ok(sources.includes('<th scope="row" data-label="Publisher">electionsireland.org</th>'));
  assert.ok(sources.includes('Contests citing a source: 2 of 4'));
  assert.ok(!body.includes('/browse/elections/x'), 'the compiled-records line is not cited');
  const refs = body.slice(body.indexOf('id="references"'));
  assert.ok(refs.includes('The Belfast Gazette, issue 4123'));
  // The register entries are a section; the offices are a section: neither is repeated under what links here.
  assert.ok(body.includes('<a href="/browse/register-interests/r-1">Gerry Adams - House of Commons - 2010-01-06</a>'));
  assert.ok(body.includes('<p class="cg-record-section__note">1 of 2</p>'));
  assert.ok(!body.includes('id="what-links-here"'));
  // Statements: born, party with its years, position held, each value with its reference.
  const statementsHtml = body.slice(body.indexOf('id="statements"'), body.indexOf('id="references"'));
  for (const p of ['date of birth', 'member of political party or label', 'position held', 'candidacy in election']) assert.ok(statementsHtml.includes(`>${p}</h3>`), p);
  assert.match(statementsHtml, /President, Sinn Féin<\/a><\/span><sup class="cg-ref"><a href="#ref-\d+">/);
});

test('person: a malformed record still throws, so the route falls back to the shell', () => {
  assert.throws(() => personBody({ id: '1', slug: 'broken-1', name: 'Broken', relatives: /** @type {never} */ ('not-an-array') }));
});

// ------------------------------------------------------------------------------------ elections

const ELECTION = {
  key: 'dail-eireann__1927-09-15', slug: 'dail-eireann-1927-09-15', body: 'Dáil Éireann', date: '1927-09-15', kind: 'general',
  title: 'September 1927 Irish general election', votingSystem: 'stv-hare', meta: { bodySlug: 'dail-eireann' },
};

const ELECTION_PAGE = {
  kind: /** @type {const} */ ('election'),
  election: ELECTION,
  contests: [
    { seq: 1, name: 'Cork Borough', slug: 'cork-borough', seatsTotal: 5, electorate: 65961, turnoutPct: 67.8, winnerName: 'W T Cosgrave', winnerParty: 'Cumann na nGaedheal' },
    { seq: 2, name: 'Louth', slug: 'louth', seatsTotal: 3, electorate: null, turnoutPct: null, winnerName: 'Frank Aiken', winnerParty: 'Fianna Fáil' },
  ],
  elected: [
    { seq: 1, name: 'W T Cosgrave', personId: '10', personSlug: 'w-t-cosgrave-10', party: 'Cumann na nGaedheal', colour: '#f39c12' },
    { seq: 1, name: 'Seán French', personId: null, personSlug: null, party: 'Fianna Fáil', colour: null },
  ],
  sources: [
    { title: null, publisher: null, url: 'https://electionsireland.org/result.cfm?cons=50', host: 'electionsireland.org', contests: 1 },
    { title: null, publisher: null, url: 'https://electionsireland.org/result.cfm?cons=51', host: 'electionsireland.org', contests: 1 },
    { title: 'Parliamentary Election Results in Ireland, 1918-92', publisher: 'Royal Irish Academy', url: null, host: null, contests: 2 },
  ],
  card: {
    description: 'Election for the 6th Dáil.',
    descriptionBy: 'Phelim Birch',
    totals: { seats: 153, validPoll: 1170856 },
    partySummary: [{ party: 'Cumann na nGaedheal', stood: 88, seats: 62, votes: 453013, share: 38.7, colour: '#f39c12' }],
    references: [
      { label: 'Wikipedia overview: September 1927 Irish general election', url: 'https://en.wikipedia.org/wiki/September_1927_Irish_general_election', role: 'election-overview' },
      { label: '30 constituency/result source pages are cited on the result sub-entries', role: 'primary-result-source', note: 'The parent election uses per-result references.' },
      { label: 'Parliamentary Election Results in Ireland, 1918-92 — Brian M. Walker (ed.)', role: 'corroboration', note: 'Printed source, 1992. Not reproduced here; consult the volume.' },
    ],
  },
  previous: { slug: 'dail-eireann-1927-06-09', title: 'June 1927 Irish general election', date: '1927-06-09' },
  next: { slug: 'dail-eireann-1932-02-16', title: '1932 Irish general election', date: '1932-02-16' },
};

test('election: infobox, previous and next of the same body, result, constituencies, grouped sources', () => {
  const out = electionBody(ELECTION_PAGE, { canonical: CANONICAL, links: links({ outgoing: [{ targetType: 'bodies', targetSlug: 'dail-eireann', relation: 'election' }] }) });
  const body = render(out);
  const ld = anatomy(body, out.jsonLd, 'Event');
  assert.ok(body.includes('<h1>September 1927 Irish general election</h1>'));
  assert.ok(body.includes('<a class="cg-prev-next__link cg-prev-next__link--prev" href="/browse/elections/dail-eireann-1927-06-09" rel="prev">'));
  assert.ok(body.includes('href="/browse/elections/dail-eireann-1932-02-16" rel="next"'));
  assert.ok(body.includes('<dt>Body</dt><dd><a href="/browse/bodies/dail-eireann">Dáil Éireann</a></dd>'));
  assert.ok(body.includes('<dt>Electoral system</dt><dd>single transferable vote</dd>'));
  assert.match(body, /<dt>Seats<\/dt><dd>153<sup class="cg-ref">/);
  assert.ok(!body.includes('<dt>Electorate</dt>'), 'not every contest has an electorate');
  assert.deepEqual(sectionIds(body), ['description', 'result', 'constituencies', 'sources', 'nai', 'data']);
  assert.ok(body.includes('href="/elections/data/?key='), 'the open data section links the downloads of the election');
  assert.ok(body.includes('<p class="cg-record-section__note">By Phelim Birch</p>'));
  assert.ok(body.includes('<a href="/browse/persons/w-t-cosgrave-10">W T Cosgrave</a>'));
  assert.ok(body.includes('<a href="/browse/elections/dail-eireann-1927-09-15-cork-borough">Cork Borough</a>'));
  // One row a publisher: the two untitled electionsireland.org pages are one, its site.
  assert.ok(body.includes('data-label="Publisher">electionsireland.org</th><td class="cg-num" data-label="Contests">2 of 2</td>'));
  assert.ok(body.includes('<a href="https://electionsireland.org/" rel="noopener">electionsireland.org</a> – 2 pages'));
  // The card's placeholder and its build-written notes are not references; the printed work is
  // numbered once although the card names it with its editor.
  assert.ok(!body.includes('sub-entries') && !body.includes('consult the volume'));
  assert.equal((body.match(/Parliamentary Election Results in Ireland/g) || []).length, 1);
  assert.equal(ld.startDate, '1927-09-15');
  assert.deepEqual(ld.organizer, { '@type': 'Organization', name: 'Dáil Éireann' });
  // Without a link to the body, the body is text.
  assert.ok(render(electionBody(ELECTION_PAGE)).includes('<dt>Body</dt><dd>Dáil Éireann</dd>'));
  assert.ok(!body.includes('id="context"'), 'no Context heading without a text');
});

test('election: a results text is credited to the records, and the Context section to its author', () => {
  const card = { ...ELECTION_PAGE.card, description: 'Northern Ireland elected 18 MPs.', descriptionBy: undefined, descriptionCredit: "Generated from Civgraph's records", context: { text: ['Why it was called.', 'What followed.'], by: 'Phelim Birch' } };
  const body = render(electionBody({ ...ELECTION_PAGE, card })).replaceAll('&#39;', "'");
  const [description, context] = [/<details[^>]*id="description"[\s\S]*?<\/details>/, /<details[^>]*id="context"[\s\S]*?<\/details>/].map((re) => body.match(re)?.[0] || '');
  assert.match(description || '', /Generated from Civgraph's records/);
  assert.match(description || '', /<p>Northern Ireland elected 18 MPs\.<\/p>/);
  assert.doesNotMatch(description || '', /blockquote|By /, 'the program is nobody quoted');
  assert.match(context || '', /Context/);
  assert.match(context || '', /By Phelim Birch/);
  assert.match(context || '', /<blockquote class="cg-citation-block"><p>Why it was called\.<\/p><p>What followed\.<\/p><\/blockquote>/);
  assert.ok(body.indexOf('id="description"') < body.indexOf('id="context"'));
  // Context alone still shows.
  assert.match(render(electionBody({ ...ELECTION_PAGE, card: { ...card, description: undefined } })), /id="context"/);
});

test('election: a quotation stands over its source line, Wikipedia credited with its revision and licence', () => {
  const quotations = [
    { source: 'wikipedia', text: 'It was held … early.', by: 'Wikipedia contributors', work: 'An election', revision: 7, url: 'https://en.wikipedia.org/w/index.php?title=An_election&oldid=7', licence: { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' } },
    { source: 'ni-commons', text: 'I say <so>.', by: 'A member', role: 'Nationalist', work: 'House of Commons of Northern Ireland debates', date: '1925-09-02', column: '1039–1040', url: 'https://example.org/d', licence: { name: 'Crown copyright expired' } },
    { source: 'book', text: 'As printed.', by: 'An author', work: 'A book', editor: 'An editor (ed.)', publisher: 'A press', date: '1987', page: 'xiii', licence: { name: 'In copyright, quoted briefly' } },
  ];
  const body = render(electionBody({ ...ELECTION_PAGE, card: { ...ELECTION_PAGE.card, context: { quotations } } }));
  const context = body.match(/<details[^>]*id="context"[\s\S]*?<\/details>/)?.[0] || '';
  assert.doesNotMatch(context, /By undefined|cg-record-section__note/);
  assert.match(context, /<blockquote class="cg-citation-block" cite="[^"]+oldid=7"><p>It was held … early\.<\/p><\/blockquote><figcaption class="cg-quotation__source">Wikipedia, “<a href="[^"]+oldid=7" rel="noopener">An election<\/a>”, <span>revision<\/span> 7\. <span class="cg-quotation__licence"><a href="https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/" rel="license noopener">CC BY-SA 4\.0<\/a>/);
  assert.match(context, /I say &lt;so&gt;\./);
  assert.match(context, /A member \(Nationalist\), <a [^>]+>House of Commons of Northern Ireland debates<\/a>, 2 September 1925, <span>columns<\/span> 1039–1040\. <span class="cg-quotation__licence"><span>Crown copyright expired<\/span>/);
  assert.match(context, /<blockquote class="cg-citation-block"><p>As printed\.<\/p><\/blockquote><figcaption class="cg-quotation__source">An author, A book, An editor \(ed\.\), A press, 1987, <span>page<\/span> xiii\. /, 'a book without an address is named, not linked');
});

// The 1996 Forum's regional list is the whole electorate again (w55-carried): the infobox showed
// 2,332,212, twice the 1,166,106 of its 18 constituencies.
test("election: the 1996 Forum's electorate counts its regional list once", () => {
  const forum = {
    ...ELECTION_PAGE,
    election: { ...ELECTION, key: 'northern-ireland-forum-for-political-dialogue__1996-05-30', slug: 'northern-ireland-forum-for-political-dialogue-1996-05-30', votingSystem: 'party-list-dhondt' },
    contests: [
      { seq: 1, name: 'Belfast East', slug: 'belfast-east', seatsTotal: 5, electorate: 62161, turnoutPct: 61.81, winnerName: '5 elected', winnerParty: 'DUP' },
      { seq: 2, name: 'Upper Bann', slug: 'upper-bann', seatsTotal: 5, electorate: 70000, turnoutPct: 60, winnerName: '5 elected', winnerParty: 'UUP' },
      { seq: 3, name: 'Northern Ireland', slug: 'regional-list', seatsTotal: 20, electorate: 132161, turnoutPct: 60.9, winnerName: '20 elected', winnerParty: 'UUP' },
    ],
    card: { ...ELECTION_PAGE.card, totals: { seats: 30, validPoll: 80000 } },
  };
  assert.match(render(electionBody(forum)), /<dt>Electorate<\/dt><dd>132,161<\/dd>/);
});

const CONTEST_PAGE = {
  kind: /** @type {const} */ ('contest'),
  election: ELECTION,
  contest: { seq: 1, name: 'Cork Borough', slug: 'cork-borough', seatsTotal: 2, electorate: 65961, quota: 7450, turnoutPct: 67.8, sourceFile: 'dail-eireann/1927-09-15/cork-borough.json', meta: null },
  candidates: [
    { ord: 0, name: 'W T Cosgrave', personId: '10', personSlug: 'w-t-cosgrave-10', party: 'Cumann na nGaedheal', partyAsPrinted: null, colour: '#f39c12', firstPrefs: 600, finalVotes: null, elected: 1, status: 'Elected' },
    { ord: 1, name: 'Seán French', personId: '11', personSlug: 'sean-french-11', party: 'Fianna Fáil', partyAsPrinted: 'F.F.', colour: null, firstPrefs: 300, finalVotes: null, elected: 1, status: 'Elected' },
    { ord: 2, name: 'John Horgan', personId: null, personSlug: null, party: 'Independent', partyAsPrinted: null, colour: null, firstPrefs: 100, finalVotes: null, elected: 0, status: 'Excluded' },
  ],
  citations: [{ title: null, publisher: null, url: 'https://electionsireland.org/result.cfm?cons=50', host: 'electionsireland.org' }],
  counts: [
    { ord: 0, countNumber: 1, totalVotes: 600 }, { ord: 1, countNumber: 1, totalVotes: 300 }, { ord: 2, countNumber: 1, totalVotes: 100 },
    { ord: 1, countNumber: 2, totalVotes: 380 }, { ord: 2, countNumber: 2, totalVotes: null },
  ],
  constituency: {
    slug: 'dail-eireann-cork-borough', title: 'Cork Borough',
    previous: { slug: 'dail-eireann-1927-06-09-cork-borough', title: 'June 1927 Irish general election' },
    next: { slug: 'dail-eireann-1932-02-16-cork-borough', title: '1932 Irish general election' },
  },
  card: { references: [{ label: 'ElectionsIreland: Cork Borough', url: 'https://electionsireland.org/result.cfm?cons=50', role: 'primary-result-source', note: 'Source URL carried by the underlying election result data.' }] },
};

test('contest: candidates with shares, count by count, this seat over time, previous and next contest', () => {
  const out = electionBody(CONTEST_PAGE, { canonical: CANONICAL });
  const body = render(out);
  const ld = anatomy(body, out.jsonLd, 'Event');
  assert.ok(body.includes('<h1>Cork Borough</h1>'));
  assert.ok(body.includes('<p class="cg-kicker">Contest</p>'));
  assert.ok(body.includes('href="/browse/elections/dail-eireann-1927-06-09-cork-borough" rel="prev"'));
  assert.ok(body.includes('href="/browse/elections/dail-eireann-1932-02-16-cork-borough" rel="next"'));
  assert.ok(body.includes('<dt>Constituency</dt><dd><a href="/browse/constituencies/dail-eireann-cork-borough">Cork Borough</a></dd>'));
  assert.ok(body.includes('<dt>Election</dt><dd><a href="/browse/elections/dail-eireann-1927-09-15">September 1927 Irish general election</a></dd>'));
  assert.match(body, /<dt>Valid poll<\/dt><dd>1,000<sup/);
  assert.ok(body.includes('<dt>Counts</dt><dd>2</dd>'));
  assert.deepEqual(sectionIds(body), ['candidates', 'counts', 'seat', 'sources']);
  assert.ok(body.includes('data-label="Votes">600</td><td class="cg-num" data-label="%">60.0%</td>'));
  assert.ok(body.includes('<a href="/browse/persons/w-t-cosgrave-10">W T Cosgrave</a>'));
  assert.ok(body.includes('<details class="cg-record-section" id="counts">'), 'count by count is folded');
  assert.ok(body.includes('data-label="Count 2">380</td>'));
  // The card's reference has the citation's URL: numbered once, without the build's note.
  assert.equal((body.match(/<li id="ref-/g) || []).length, 1);
  assert.ok(!body.includes('underlying election result data'));
  assert.deepEqual(ld.location, { '@type': 'Place', name: 'Cork Borough' });
  assert.equal(ld.name, 'Cork Borough – September 1927 Irish general election');
});

test('contest: no share where a voter has several votes; a contest returned unopposed says so', () => {
  const block = { ...CONTEST_PAGE, election: { ...ELECTION, votingSystem: 'fptp' }, counts: [] };
  const body = render(electionBody(block));
  assert.ok(!body.includes('data-label="%"'), 'two seats by first past the post: no share');
  const unopposed = render(electionBody({
    ...CONTEST_PAGE, counts: [],
    contest: { ...CONTEST_PAGE.contest, meta: JSON.stringify({ contestStatus: 'uncontested' }) },
    candidates: CONTEST_PAGE.candidates.slice(0, 2).map((c) => ({ ...c, firstPrefs: null, status: 'Unopposed' })),
  }));
  assert.ok(unopposed.includes('<dt>Poll</dt><dd>None: returned unopposed</dd>'));
  assert.ok(!unopposed.includes('<dt>Turnout</dt>'));
});

/** An STV contest of two seats with real count figures: elected at stages 1 and 3, one excluded, one continuing. */
const STAGED_PAGE = {
  ...CONTEST_PAGE,
  election: { ...ELECTION, votingSystem: 'stv-gregory', meta: { bodySlug: 'northern-ireland-assembly' } },
  contest: { ...CONTEST_PAGE.contest, quota: 300 },
  candidates: [
    { ...CONTEST_PAGE.candidates[0], ord: 0, firstPrefs: 400, elected: 1, electedAt: 1, excluded: 0, excludedAt: null },
    { ...CONTEST_PAGE.candidates[1], ord: 1, firstPrefs: 250, elected: 1, electedAt: 3, excluded: 0, excludedAt: null },
    { ...CONTEST_PAGE.candidates[2], ord: 3, firstPrefs: 200, elected: 0, electedAt: null, excluded: 0, excludedAt: null, status: '' },
    { ...CONTEST_PAGE.candidates[2], ord: 2, name: 'Mary Kelly', firstPrefs: 150, elected: 0, electedAt: null, excluded: 1, excludedAt: 2 },
  ],
  counts: [
    { ord: 0, countNumber: 1, totalVotes: 400 }, { ord: 1, countNumber: 1, totalVotes: 250 }, { ord: 3, countNumber: 1, totalVotes: 200 }, { ord: 2, countNumber: 1, totalVotes: 150 },
    { ord: 0, countNumber: 2, totalVotes: 300, transfers: -100 }, { ord: 1, countNumber: 2, totalVotes: 280, transfers: 30 }, { ord: 3, countNumber: 2, totalVotes: 220, transfers: 20 }, { ord: 2, countNumber: 2, totalVotes: 150, transfers: 0 },
    { ord: 0, countNumber: 3, totalVotes: 300 }, { ord: 1, countNumber: 3, totalVotes: 330, transfers: 50 }, { ord: 3, countNumber: 3, totalVotes: 290, transfers: 70 }, { ord: 2, countNumber: 3, totalVotes: 0, transfers: -150 },
  ],
};

test('contest: an STV outcome gives its stage in the body’s word and the order of election (core contest-outcomes)', () => {
  const body = render(electionBody(STAGED_PAGE));
  const result = (/** @type {string} */ name) => {
    const row = body.slice(body.indexOf(name));
    return (row.slice(0, row.indexOf('</tr>')).match(/data-label="Result">(.*?)<\/td>/) || [])[1];
  };
  assert.equal(result('W T Cosgrave'), '<span class="cg-elected-mark" aria-hidden="true">&#10003;</span> Elected Stage 1 · 1st elected');
  assert.equal(result('Seán French'), '<span class="cg-elected-mark" aria-hidden="true">&#10003;</span> Elected Stage 3 · 2nd elected');
  assert.equal(result('Mary Kelly'), 'Excluded Stage 3 of 3');
  assert.equal(result('John Horgan'), 'Not elected');
  assert.ok(body.includes('data-order-note>The order of election is derived from the count'), 'the derived order is noted');
  assert.ok(body.includes('data-label="Stage 2">280</td>'), 'the rounds are stages for a Northern Ireland body');
  // An Irish body counts: the same contest says Count.
  const irish = render(electionBody({ ...STAGED_PAGE, election: { ...STAGED_PAGE.election, meta: { bodySlug: 'dail-eireann' } } }));
  assert.ok(irish.includes('Excluded Count 3 of 3') && irish.includes('data-label="Count 2">280</td>'));
  // The order as the source prints it: no note.
  const printed = render(electionBody({ ...STAGED_PAGE, candidates: STAGED_PAGE.candidates.map((c) => ({ ...c, electedOrder: c.elected ? 2 - c.ord : null, electedOrderBasis: c.elected ? 'source' : null })) }));
  assert.ok(printed.includes('Elected Stage 3 · 1st elected') && !printed.includes('data-order-note'));
});

test('contest: a seat filled without a poll says how, never a stage (as the Elections app does)', () => {
  /** @param {string} status */
  const result = (status) => {
    const candidates = STAGED_PAGE.candidates.map((c, i) => (i === 0 ? { ...c, status, firstPrefs: null } : c));
    const body = render(electionBody({ ...STAGED_PAGE, candidates }));
    return /<tr class="cg-elected">[\s\S]*?&#10003;<\/span> ([^<]*)</.exec(body)?.[1].trim();
  };
  assert.equal(result('Elected unopposed'), 'Returned unopposed');
  assert.equal(result('Elected (auto returned)'), 'Returned automatically');
  assert.equal(result('Elected'), 'Elected Stage 1 · 1st elected');
});

test('contest: a Seanad panel shows votes, with its printed values behind a switch that needs no script', () => {
  const seanad = { ...STAGED_PAGE, election: { ...STAGED_PAGE.election, meta: { bodySlug: 'seanad-eireann' } }, contest: { ...STAGED_PAGE.contest, quota: 300500 } };
  seanad.candidates = seanad.candidates.map((c) => ({ ...c, firstPrefs: Number(c.firstPrefs) * 1000 }));
  const body = render(electionBody(seanad));
  assert.ok(body.includes('<label class="cg-toggle"><input type="checkbox" data-paper-values> Show values (1,000 per vote)</label>'));
  assert.ok(body.includes('<span class="cg-as-votes">400</span><span class="cg-as-values">400,000</span>'));
  assert.ok(body.includes('<dt>Quota</dt><dd>300.5 (300,500 as printed)</dd>'));
  // One vote a paper (the Dáil): figures as they are, no switch.
  const dail = render(electionBody({ ...STAGED_PAGE, election: { ...STAGED_PAGE.election, meta: { bodySlug: 'dail-eireann' } } }));
  assert.ok(!dail.includes('data-paper-values') && !dail.includes('cg-as-votes'));
});

// ------------------------------------------------------------------------------------ party, source, register

test('party: header with its names, infobox with the colour, elections and spellings', () => {
  const out = partyBody({
    slug: 'sinn-fein', title: 'Sinn Féin', colour: '#326760', observedNames: ['Sinn Féin', 'Provisional Sinn Féin'], knownAliases: ['Sinn Fein'],
    totals: { stood: 4107, seats: 2111, votes: 13708130 }, firstYear: 1908, lastYear: 2026,
    relatedElections: [
      { key: 'dail-eireann__2020-02-08', title: '2020 Irish general election', date: '2020-02-08', stood: 42, seats: 37, votes: 535595, share: 24.5 },
      { key: 'dail-eireann__2024-11-29', title: '2024 Irish general election', date: '2024-11-29', stood: 71, seats: 39, votes: 418627, share: 19.0 },
    ],
  }, { canonical: CANONICAL });
  const body = render(out);
  const ld = anatomy(body, out.jsonLd, 'PoliticalParty');
  assert.match(body, /<h1><span class="cg-party"><span class="cg-party__swatch" style="--party-colour:#326760"><\/span>Sinn Féin<\/span><\/h1>/);
  assert.match(body, /Also known as<\/span> Sinn Fein · Provisional Sinn Féin/);
  assert.ok(body.includes('<dt>Candidacies</dt><dd>4,107</dd>') && body.includes('<dt>Elected</dt><dd>2,111</dd>'));
  assert.ok(body.includes('<dt>Colour</dt>'));
  assert.deepEqual(sectionIds(body), ['elections', 'labels']);
  assert.ok(body.includes('<div class="cg-record__main" data-narrow-lead="elections">'), 'on a phone the elections lead');
  assert.ok(body.indexOf('2024 Irish general election') < body.indexOf('2020 Irish general election'), 'newest first');
  assert.ok(body.includes('<a href="/browse/elections/dail-eireann-2024-11-29">'));
  assert.ok(body.includes('data-label="Kind">On ballot papers</td>'));
  assert.deepEqual(ld.alternateName, ['Sinn Fein']);
});

test('party: founding and dissolution dates shown to their precision, each with its reference', () => {
  assert.equal(profileDateText({ date: '1977-01-01', precision: 'year' }), '1977');
  assert.equal(profileDateText({ date: '1984-05', precision: 'day' }), 'May 1984');
  assert.equal(profileDateText({ date: '1905-11-28', precision: 'day' }), '28 November 1905');
  assert.equal(profileDateText(null), '');
  // What the source records follows the date (owner, 29 Nov 2026).
  assert.equal(String(profileDateWithEvent({ date: '2007-12-07', precision: 'day', kind: 'launched' })), '7 December 2007 <small>(launched)</small>');
  assert.equal(String(profileDateWithEvent({ date: '1978-01-01', precision: 'year', kind: 'founded', name: 'Independent Unionist Group' })), '1978 <small>(as Independent Unionist Group)</small>');
  assert.equal(profileDateWithEvent({ date: '1905-03-03', kind: 'founded' }), '3 March 1905');
  assert.equal(profileDateWithEvent(null), '');
  const body = render(partyBody({
    slug: 'sinn-fein', title: 'Sinn Féin',
    profile: { founded: { date: '1905-11-28', precision: 'day', citations: [{ title: 'Civgraph party registry (x)' }, { title: 'National Library of Ireland', url: 'https://www.nli.ie/x.pdf' }] } },
  }, { canonical: CANONICAL }));
  assert.match(body, /<dt data-key>Founded<\/dt><dd data-key>28 November 1905<sup/);
  assert.ok(body.includes('National Library of Ireland') && !body.includes('Civgraph party registry'), 'the published source, never the registry');
});

test('source: publisher linked only when the record links it, description without the pipeline’s sentences', () => {
  const record = {
    slug: 'breastfeeding', title: 'Breastfeeding welcome here certificate holders', provider: ['Public Health Agency'], date: '2017', category: 'Open data',
    license: 'OGL v3.0', downloadCount: 2, referenceCount: 1, url: 'https://www.opendatani.gov.uk/dataset/breastfeeding',
    description: 'Open data dataset published on Open Data NI (opendatani.gov.uk) by Public Health Agency, licensed UK Open Government Licence (OGL). Catalogue reference record; the data is served from Open Data NI. The register of premises in the scheme.',
    viewport: { waybackUrl: 'https://web.archive.org/web/*/https://www.opendatani.gov.uk/dataset/breastfeeding' },
  };
  const out = sourceBody(record, { canonical: CANONICAL, links: links({ outgoing: [{ targetType: 'publishers', targetSlug: 'public-health-agency', relation: 'source' }] }) });
  const body = render(out);
  const ld = anatomy(body, out.jsonLd, 'Dataset');
  assert.ok(body.includes('<dt>Publisher</dt><dd><a href="/browse/publishers/public-health-agency">Public Health Agency</a></dd>'));
  assert.ok(body.includes('<dt>Downloads</dt><dd>2</dd>'));
  assert.ok(body.includes('<p>The register of premises in the scheme.</p>'));
  assert.ok(!body.includes('Catalogue reference record'));
  assert.ok(body.includes('data-label="Link">Internet Archive</th>'));
  assert.equal(ld.license, 'OGL v3.0');
  assert.deepEqual(ld.publisher, [{ '@type': 'Organization', name: 'Public Health Agency' }]);
  assert.ok(!render(sourceBody(record)).includes('/browse/publishers/'), 'no links: the publisher is text');
  assert.equal(anatomy(render(sourceBody({ title: 'A book' })), sourceBody({ title: 'A book' }).jsonLd, 'CreativeWork')['@type'], 'CreativeWork');
});

test('register entry: member linked, interests in the register’s order with their fields, sources once at the foot', () => {
  const ref = (category) => ({ sourceTitle: 'Register of Members’ Interests, 14 November 2014', sourceUrl: 'https://example.org/register.pdf', date: '2014-11-14', category });
  const record = {
    slug: 'ni-register-record-1', title: 'Cathal Boylan - Assembly - 2014-11-14', memberName: 'Cathal Boylan', personSlug: 'cathal-boylan-97831',
    chamber: 'Northern Ireland Assembly', date: '2014-11-14', constituency: 'Newry and Armagh', interestCount: 3, nonNilInterestCount: 2,
    categories: ['Directorships', 'Land and Property'],
    interests: [
      { category: 'Land and Property', interestText: 'Location: County Armagh Land Use: Farm', isNone: false, sourceRefs: [ref('Land and Property')] },
      { category: 'Directorships', interestText: 'None', isNone: true, sourceRefs: [ref('Directorships')] },
      { category: 'land and property', interestText: 'Location: Newry Land Use: House', isNone: false, sourceRefs: [{ sourceTitle: 'Register (web page)', sourceUrl: 'https://example.org/register.html' }] },
    ],
  };
  const out = registerInterestBody(record, { canonical: CANONICAL });
  const body = render(out);
  const ld = anatomy(body, out.jsonLd, 'CreativeWork');
  assert.ok(body.includes('<dt>Member</dt><dd><a href="/browse/persons/cathal-boylan-97831">Cathal Boylan</a></dd>'));
  assert.ok(body.indexOf('>Directorships <') < body.indexOf('>Land and Property <'), 'the register’s order');
  assert.equal((body.match(/<article id="interest-/g) || []).length, 2, 'case variants are one category');
  assert.ok(body.includes('<dt>Land Use</dt><dd>Farm</dd>'));
  assert.ok(body.includes('<h2 id="references">Sources</h2>'));
  assert.equal((body.match(/<li id="ref-/g) || []).length, 2, 'each source once');
  assert.ok(body.includes('(PDF') || body.includes('– PDF'), 'the link says it opens a PDF');
  assert.equal(ld.about.url, 'https://civgraph.net/browse/persons/cathal-boylan-97831');
  // A card without interests lists its categories.
  const card = render(registerInterestBody({ title: 'X', categories: ['Gifts'] }));
  assert.ok(card.includes('Categories declared') && card.includes('<li>Gifts</li>'));
});

test('register entry: an interest whose only text was a donor’s address has no heading; a nil return keeps its own', () => {
  const body = render(registerInterestBody({
    title: 'A Member - House of Commons - 2010-04-12', categories: ['Land and Property', 'Sponsorships', 'Gifts'],
    interests: [
      { category: 'Land and Property', interestText: 'Part-owner of a health centre' },
      { category: 'Sponsorships', interestText: 'Address of donor: 2 Some Street, Draperstown, BT45 7AL.' },
      { category: 'Gifts', interestText: '', isNone: true },
    ],
  }));
  assert.ok(body.includes('Land and Property <') && body.includes('Gifts <'));
  assert.ok(!body.includes('Sponsorships') && !body.includes('Some Street'));
  assert.equal((body.match(/<article id="interest-/g) || []).length, 2);
});

test('register entry: a payer’s postal address is never shown; the rest of the entry is', () => {
  const body = render(registerInterestBody({
    title: 'X - House of Commons - 2026-06-15',
    interests: [{
      category: 'Employment and earnings - Ongoing paid employment',
      interestText: 'Summary: Agreement - £2,500.00 Regularity Of Payment: Yearly Payer Name: A and B Payer Public Address: 5 Some Park, Clabby, BT75 0LT Published Date: 18 March 2024',
    }],
  }));
  assert.ok(body.includes('<dt>Payer Name</dt><dd>A and B</dd>'));
  assert.ok(body.includes('<dt>Published Date</dt><dd>18 March 2024</dd>'));
  assert.ok(!body.includes('Payer Public Address') && !body.includes('Some Park') && !body.includes('BT75'));
});

// ------------------------------------------------------------------------------------ office, map

test('a post held jointly names the others on both pages, linked and escaped', () => {
  const sharedWith = [{ personSlug: 'ann-bell-900001', name: 'Ann Bell' }, { name: 'Tom Roe <x>' }];
  const want = /Shared with: <a href="\/browse\/persons\/ann-bell-900001">Ann Bell<\/a>, Tom Roe &lt;x&gt;<\/span>/;
  assert.match(render(officeBody({ slug: 'x', title: 'Leader', holders: [{ name: 'Joe Day', inPostBy: 'in post by 2002', sharedWith }] })), want);
  assert.match(render(personBody({ ...PERSON, offices: [{ office: 'Leader', held: 'in post by 2002', sharedWith }] })), want);
});

test('office: infobox, holders oldest first linked to persons and cited, other names', () => {
  const record = {
    slug: 'ni-attorney-general', title: 'Attorney General for Northern Ireland', institution: 'Government of Northern Ireland', jurisdiction: 'Northern Ireland',
    kind: 'Law officer', holderCount: 2, firstYear: 1968, lastYear: 1972,
    holders: [
      { personSlug: 'basil-kelly-104581', name: 'Basil Kelly', start: '1968', end: '1972', citations: [{ title: 'Elliott and Flackes, p. 304' }] },
      { name: 'Edward Jones', start: '1964', end: '1968', began: 'appointed', citations: [{ title: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Edward_Jones' }] },
    ],
    nameHistory: [{ name: 'Attorney-General', note: 'to 1921' }],
    sources: [{ title: 'Elliott and Flackes, p. 304' }],
  };
  const out = officeBody(record, { canonical: CANONICAL, links: links({ incoming: [{ relation: 'office-holder', fromType: 'offices', n: 1, items: [] }] }) });
  const body = render(out);
  const ld = anatomy(body, out.jsonLd, 'WebPage');
  for (const label of ['Institution', 'Jurisdiction', 'Kind', 'Holders', 'Coverage']) assert.ok(body.includes(`<dt>${label}</dt>`), label);
  assert.ok(body.includes('<dt>Coverage</dt><dd>1968–1972</dd>'));
  assert.ok(body.indexOf('Edward Jones') < body.indexOf('Basil Kelly'), 'oldest first');
  assert.ok(body.includes('<a href="/browse/persons/basil-kelly-104581">Basil Kelly</a>'));
  assert.ok(body.includes('data-label="Began / ended">appointed</td>'));
  assert.equal((body.match(/<li id="ref-/g) || []).length, 2, 'the office’s source is the holder’s, numbered once');
  assert.deepEqual(sectionIds(body), ['holders', 'names']);
  assert.equal(ld.about['@type'], 'Role');
  assert.deepEqual(holdersByDate([{ name: 'b' }, { name: 'a', start: '1990' }]).map((h) => h.name), ['a', 'b']);
});

test('office: the dissolutions of its council, with the commissioner a source names or that none is named', () => {
  const body = render(officeBody({
    slug: 'chair-kerry', title: 'Chairman of Kerry County Council',
    dissolutions: [
      { dissolved: '1923-05', until: '1926', replacedBy: 'commissioner', commissioners: [{ name: 'Philip Monahan', personSlug: 'philip-monahan-918540' }], citations: [{ title: 'Potter, p. 444' }] },
      { dissolved: '1930', until: '1932', replacedBy: 'commissioner', citations: [{ title: 'Potter, p. 444' }] },
      { dissolved: '1936', until: '1994', abolished: true, replacedBy: 'county-council', citations: [{ title: 'Potter, p. 445' }] },
    ],
  }, { canonical: CANONICAL }));
  assert.ok(sectionIds(body).includes('dissolutions'));
  assert.ok(body.includes('Commissioner: <a href="/browse/persons/philip-monahan-918540">Philip Monahan</a>'));
  assert.ok(body.includes('Commissioner, not named in the source'));
  assert.ok(body.includes('1994 <span class="cg-muted">(abolished)</span>'));
  assert.ok(body.includes('County council'));
});

test('office: the department renames that join a minister’s title to the titles before and after it, each order cited', () => {
  const record = {
    slug: 'ie-minister-for-health-and-children', title: 'Minister for Health and Children (Ireland)', institution: 'Government of Ireland',
    holders: [{ name: 'Brian Cowen', start: '1997-07-12', end: '2000-01-27', citations: [{ title: 'Houses of the Oireachtas, member record: Brian Cowen' }] }],
    renames: [
      { relation: 'from', name: 'Minister for Health', officeSlug: 'ie-minister-for-health', date: '1997-07-12',
        citations: [{ title: 'Health (Alteration of Name of Department and Title of Minister) Order, 1997 (S.I. No. 308 of 1997)', url: 'https://www.irishstatutebook.ie/eli/1997/si/308/made/en/html' }] },
      { relation: 'to', name: 'Minister for Health', date: '2011-06-04', citations: [{ title: 'Health and Children (Alteration of Name of Department and Title of Minister) Order 2011 (S.I. No. 219 of 2011)' }] },
    ],
  };
  const body = render(officeBody(record, { canonical: CANONICAL }));
  assert.deepEqual(sectionIds(body), ['holders', 'renames']);
  const table = body.slice(body.indexOf('id="renames"'));
  assert.ok(table.includes('<a href="/browse/offices/ie-minister-for-health">Minister for Health</a>'), 'a title with a page links to it');
  assert.ok(table.indexOf('earlier title') < table.indexOf('later title'));
  assert.equal((body.match(/<li id="ref-/g) || []).length, 3, 'the holder’s source and each order, numbered once');
});

test('office: a see that two churches had a bishop of names the other church\u2019s offices, each linked', () => {
  const record = {
    slug: 'catholic-bishop-kildare', title: 'Bishop of Kildare (Catholic Church)', institution: 'Catholic Church in Ireland', holders: [{ name: 'Mark Forstall', start: '1676-10-08' }],
    sameSee: [{ name: 'Bishop of Kildare (Church of Ireland)', officeSlug: 'church-of-ireland-bishop-kildare' }, { name: 'Bishop of Meath and Kildare (Church of Ireland)', officeSlug: 'church-of-ireland-bishop-meath-and-kildare' }],
  };
  const body = render(officeBody(record, { canonical: CANONICAL }));
  assert.ok(body.includes('Same see'));
  assert.ok(body.includes('<a href="/browse/offices/church-of-ireland-bishop-kildare">Bishop of Kildare (Church of Ireland)</a><br><a href="/browse/offices/church-of-ireland-bishop-meath-and-kildare">'));
  assert.ok(!render(officeBody({ ...record, sameSee: undefined }, { canonical: CANONICAL })).includes('Same see'), 'no row where one church had the see');
});

test('map: preview, credit linked to its publisher page, licence, downloads, constituencies drawn on it', () => {
  const record = {
    id: 'pc-2008', slug: 'pc-2008', title: 'Parliamentary Constituencies 2008', category: 'Parliamentary Constituencies', date: 2008, years: [2008],
    provider: ['OSNI'], parentCard: 'UK Parliament', interactiveUrl: '/maps/#layers=pc-2008',
    thumbnail: { kind: 'asset', url: 'https://data.civgraph.net/assets/thumbnails/pc-2008.webp', alt: 'Parliamentary Constituencies 2008' },
    sourceFiles: [{ label: 'fgb', url: 'https://data.civgraph.net/data/maps/parliamentary/PC2008.fgb' }],
    downloads: [{ label: 'GeoJSON', url: 'https://admin.opendatani.gov.uk/download/pc2008.geojson' }, { label: 'fgb', url: 'https://data.civgraph.net/data/maps/parliamentary/PC2008.fgb' }],
    references: [{ label: 'OSNI Open Data - Parliamentary Constituencies (2008)', url: 'https://admin.opendatani.gov.uk/dataset/pc-2008' }],
    licence: { name: 'OGL v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/', page: '/pages/about#rights-ogl' },
  };
  const mapLinks = links({
    outgoing: [{ targetType: 'publishers', targetSlug: 'osni', relation: 'map' }],
    incoming: [{ relation: 'constituency', fromType: 'constituencies', n: 18, items: [{ fromType: 'constituencies', fromSlug: 'house-of-commons-of-the-united-kingdom-belfast-west', fromLabel: 'Belfast West', relation: 'constituency', year: 2017 }] }],
  });
  const out = mapBody(record, { canonical: CANONICAL, links: mapLinks });
  const body = render(out);
  const ld = anatomy(body, out.jsonLd, 'Dataset');
  assert.ok(body.includes('<img src="https://data.civgraph.net/assets/thumbnails/pc-2008.webp" alt="Parliamentary Constituencies 2008" loading="lazy" decoding="async">'));
  assert.match(body, /<dt>Credit<\/dt><dd><a href="\/browse\/publishers\/osni">OSNI<\/a><sup class="cg-ref"><a href="#ref-1">\[1\]<\/a><\/sup><\/dd>/);
  assert.ok(body.includes('<dt>Licence</dt><dd><a href="/pages/about#rights-ogl">OGL v3.0</a>'));
  assert.ok(body.includes('<a class="cg-button cg-button--primary" href="/maps/#layers=pc-2008">Open in the map app</a>'));
  assert.deepEqual(sectionIds(body), ['downloads', 'constituencies']);
  assert.equal((body.match(/data-label="Download">/g) || []).length, 2, 'each file once');
  assert.ok(body.includes('<a href="/browse/constituencies/house-of-commons-of-the-united-kingdom-belfast-west">Belfast West</a>'));
  assert.ok(body.includes('<p class="cg-record-section__note">1 of 18</p>'));
  assert.ok(!body.includes('id="what-links-here"'), 'the constituencies are not repeated');
  assert.equal(ld.temporalCoverage, '2008');
  assert.equal(ld.license, 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/');
  assert.equal(ld.distribution.length, 2);
  // A map with no licence points at the Licence page.
  assert.ok(render(mapBody({ title: 'X' })).includes('<dt>Licence</dt><dd><a href="/pages/about#licence">Not recorded</a></dd>'));
  // A map under two licences shows each with whom it covers; a credited source keeps its own.
  const multi = mapBody({
    title: 'Townlands',
    licences: [
      { name: 'Open Government Licence v3.0', page: '/pages/about#standing-osni', credit: ['OSNI'] },
      { name: 'CC BY 4.0', page: '/pages/about#standing-tailte-eireann', credit: ['Tailte Éireann'] },
    ],
    sourceLicences: [{ name: 'CC BY 4.0', page: '/pages/about#standing-paddy-matthews', credit: ['Paddy Matthews'] }],
  });
  const multiHtml = render(multi);
  assert.ok(multiHtml.includes('<dt>Licence</dt><dd>OSNI: <a href="/pages/about#standing-osni">Open Government Licence v3.0</a>; Tailte Éireann: <a href="/pages/about#standing-tailte-eireann">CC BY 4.0</a></dd>'), multiHtml);
  assert.ok(multiHtml.includes('<dt>Source licence</dt><dd>Paddy Matthews: <a href="/pages/about#standing-paddy-matthews">CC BY 4.0</a></dd>'));
  assert.deepEqual(multi.jsonLd.license, ['Open Government Licence v3.0', 'CC BY 4.0']);
  // A description is credited to whoever wrote it; a plain fact about the data has its own row
  // (owner, 29 Nov 2026).
  const credited = render(mapBody({ title: 'Place Names Gazetteer', description: 'Geographical index of 336 towns.', descriptionBy: 'OSNI', dataNote: '5 of the 93,754 defects have no location.' }));
  assert.ok(credited.includes('<p class="cg-record-section__note">By OSNI</p>'), credited);
  assert.ok(credited.includes('<dt>Data note</dt><dd>5 of the 93,754 defects have no location.</dd>'));
  assert.ok(render(mapBody({ title: 'X', description: 'Text.' })).includes('<p class="cg-record-section__note">From the catalogue record</p>'));
  assert.equal(downloadName('https://x.org/a/PC%202008.fgb?x=1'), 'PC 2008.fgb');
  assert.equal(mapYears({ years: [1936, 1921] }), '1921–1936');
  assert.equal(mapFiles(record).length, 2);
});

// ------------------------------------------------------------------------------------ helpers

test('page facts: seats, parties, identifiers, constituency paths', () => {
  const runs = seatRuns(PERSON.elections, PERSON.bodies);
  assert.deepEqual(runs.map((s) => [s.constituency, s.body, s.runs]), [
    ['Belfast West', 'House of Commons of the United Kingdom', [[1983, 1983], [1997, 1997]]],
    ['Louth', 'Dáil Éireann', [[2016, 2016]]],
  ]);
  assert.deepEqual(seatRuns([
    { key: 'a__1983', date: '1983', constituency: 'X', elected: true },
    { key: 'a__1987', date: '1987', constituency: 'X', elected: true },
    { key: 'a__1992', date: '1992', constituency: 'X', elected: false },
  ], [])[0]?.runs, [[1983, 1987]]);
  const spans = partySpans([{ party: 'A', date: '1990' }, { party: 'B', date: '1995' }, { party: 'A', date: '2001' }]);
  assert.deepEqual(spans.map((s) => [s.party, s.from, s.to, s.contests]), [['A', 1990, 2001, 2], ['B', 1995, 1995, 1]]);
  assert.deepEqual(profileIds([
    { source: 'Houses of the Oireachtas', url: 'https://www.oireachtas.ie/en/members/member/Gerry-Adams.D.2011-03-09/' },
    { source: 'NI Assembly', url: 'https://aims.niassembly.gov.uk/mlas/details.aspx?per=1&sel=1' },
    { source: 'Wikidata', url: 'https://www.wikidata.org/wiki/Q76139' },
  ], { wikidata: 'Q76139' }), [{ label: 'Houses of the Oireachtas', value: 'Gerry-Adams.D.2011-03-09', href: 'https://www.oireachtas.ie/en/members/member/Gerry-Adams.D.2011-03-09/' }]);
  assert.equal(constituencyPath({ key: 'dail-eireann__2016-02-26', constituency: 'Cork North-Central' }, ['dail-eireann-cork-north-central']), '/browse/constituencies/dail-eireann-cork-north-central');
  assert.equal(constituencyPath({ key: 'dail-eireann__2016-02-26', constituency: 'Louth' }, []), '');
});

test('page facts: sources by publisher, card references, neighbours, publisher links', () => {
  const groups = providerGroups([
    { url: 'https://www.electionsireland.org/a', host: 'www.electionsireland.org', contests: 3 },
    { url: 'https://electionsireland.org/b', contests: 2 },
    { title: 'Belfast Gazette 4123', publisher: 'The Belfast Gazette', url: 'https://thegazette.co.uk/4123', contests: 1 },
  ], { total: 4 });
  assert.deepEqual(groups, [
    { provider: 'electionsireland.org', contests: 4, items: [{ label: 'electionsireland.org', url: 'https://electionsireland.org/', note: '2 pages' }] },
    { provider: 'The Belfast Gazette', contests: 1, items: [{ label: 'Belfast Gazette 4123', url: 'https://thegazette.co.uk/4123', note: 'The Belfast Gazette' }] },
  ]);
  assert.deepEqual(cardReferences([
    { label: 'Wikidata: Q1', url: 'https://www.wikidata.org/wiki/Q1', note: 'build words' },
    { label: '30 pages are cited on the sub-entries', role: 'primary-result-source' },
    { label: 'Irish Elections 1922-44 — Michael Gallagher', role: 'corroboration' },
  ], ['Irish Elections 1922-44']), [{ label: 'Wikidata: Q1', url: 'https://www.wikidata.org/wiki/Q1' }]);
  const list = [{ slug: 'c' }, { slug: 'b' }, { slug: 'a' }];
  assert.deepEqual(seriesNeighbours(list, 'b'), { previous: { slug: 'a' }, next: { slug: 'c' } });
  assert.deepEqual(seriesNeighbours(list, 'z'), { previous: null, next: null });
  assert.deepEqual(publisherLinks(['Central Statistics Office', 'Someone Else'], ['cso']), [
    { name: 'Central Statistics Office', href: '/browse/publishers/cso' },
    { name: 'Someone Else', href: '' },
  ]);
  assert.deepEqual(publisherLinks(['OSNI Open Data'], ['osni']), [{ name: 'OSNI Open Data', href: '/browse/publishers/osni' }], 'one provider, one link');
});

test('related records: each once, the linked one kept, and no guess by word match (No. of Children Referred for Domestic Adoption: Ulsterbus routes)', () => {
  const map = { kind: 'browse-map', id: 'a', title: 'Adult Learning Centres' };
  assert.deepEqual(relatedRecords([{ ...map, kind: 'database-map' }, map, { kind: 'browse-map', id: 'b', title: 'Ulsterbus & Goldliner Bus Routes', score: 0.18 }]), [map]);
  assert.deepEqual(relatedRecords(undefined), []);
});

test('a map\'s tile address is shown to copy, and is neither a link nor a file to download', () => {
  const tiles = 'https://data.civgraph.net/data/maps/x/{z}/{x}/{y}.png';
  const page = (downloads) => mapBody({ title: 'X', downloads }, { canonical: CANONICAL });
  const both = page([{ label: 'xyz', url: tiles }, { label: 'GeoJSON', url: 'https://data.civgraph.net/x.geojson' }]);
  assert.ok(render(both).includes(`<td data-label="File">${tiles}</td>`));
  assert.ok(!render(both).includes(`href="${tiles}"`));
  assert.deepEqual(both.jsonLd.distribution.map((d) => d.contentUrl), ['https://data.civgraph.net/x.geojson']);
  assert.equal(page([{ label: 'xyz', url: tiles }]).jsonLd.distribution, undefined);
});

test('page facts: register text, order and sources; counts; description and text repairs', () => {
  assert.deepEqual(interestFields('Summary: Agreement - &pound;2,500.00 Regularity Of Payment: Yearly Payer Name: A and B'), {
    leading: '',
    fields: [['Summary', 'Agreement - £2,500.00'], ['Regularity of Payment', 'Yearly'], ['Payer Name', 'A and B']],
  });
  assert.deepEqual(interestFields('Governor of a school.'), { leading: 'Governor of a school.', fields: [] });
  const ordered = orderedInterests([{ category: 'B', interestText: 'one' }, { category: 'a', interestText: 'two' }, { category: 'b', interestText: 'three', isNone: true }], ['A', 'B']);
  assert.deepEqual(ordered.map((i) => [i.category, i.interestText, Boolean(i.isNone)]), [['a', 'two', false], ['B', 'one three', false]]);
  assert.deepEqual(registerSourceList({
    sourceRefs: [{ sourceTitle: 'Register', sourceUrl: 'https://x.org/r.pdf', date: '2014' }],
    interests: [{ sourceRefs: [{ sourceTitle: 'Register', sourceUrl: 'https://x.org/r.pdf' }, { sourceTitle: 'Register', sourceUrl: 'https://x.org/r.html' }] }],
  }), [
    { title: 'Register', url: 'https://x.org/r.pdf', date: '2014', format: 'PDF' },
    { title: 'Register', url: 'https://x.org/r.html', date: '', format: 'web page' },
  ]);
  assert.deepEqual(countGrid([{ ord: 0 }, { ord: 1 }], [{ ord: 0, countNumber: 1, totalVotes: 5 }, { ord: 1, countNumber: 2, totalVotes: 7 }]), {
    counts: 2, rows: [{ ord: 0, totals: [5, null] }, { ord: 1, totals: [null, 7] }],
  });
  assert.equal(repairedText('F&eacute;ile 9th � 16th �9,600 Members� Interests'), 'Féile 9th – 16th £9,600 Members’ Interests');
  assert.equal(catalogueDescription('Generated election bundle for 1801 Carlow by-election.'), '');
  assert.equal(catalogueDescription('Ambient Sound Monitoring Network DCC is published as a source record.'), '');
  assert.equal(catalogueDescription('A map of the baronies of Ulster, 1830.'), 'A map of the baronies of Ulster, 1830.');
});

// ------------------------------------------------------------------------------------ loaders

const sqlite = new DatabaseSync(':memory:');
for (const file of migrationFiles()) sqlite.exec(readFileSync(file, 'utf8'));

/** D1 over node:sqlite, as the record-pages test has it. */
const d1 = {
  prepare(/** @type {string} */ sql) {
    const api = (/** @type {unknown[]} */ args) => ({
      async first() { return sqlite.prepare(sql).get(.../** @type {never[]} */ (args)) ?? null; },
      async all() { return { results: sqlite.prepare(sql).all(.../** @type {never[]} */ (args)) }; },
    });
    return { bind: (/** @type {unknown[]} */ ...args) => api(args), ...api([]) };
  },
};

test('the record-page queries prepare on the schema the migrations write', () => {
  const failures = [];
  for (const [name, sql] of Object.entries(RECORD_PAGE_QUERIES)) {
    try { sqlite.prepare(sql); } catch (error) { failures.push(`${name}: ${/** @type {Error} */ (error).message}`); }
  }
  assert.deepEqual(failures, []);
});

test('loadElectionPage reads the card, the neighbours of the same body and kind, the elected, the counts and the constituency', async () => {
  transaction(sqlite, () => {
    const e = new TableWriter(sqlite, 'r_elections');
    const row = (key, date, kind, ord) => ({ key, slug: key.replace('__', '-'), body_slug: 'dail-eireann', body: 'Dáil Éireann', display_title: `${date} election`, kind, date, year: Number(date.slice(0, 4)), ord, meta: JSON.stringify({ bodySlug: 'dail-eireann' }) });
    e.add(row('dail-eireann__1927-06-09', '1927-06-09', 'general', 0));
    e.add(row('dail-eireann__1927-09-15', '1927-09-15', 'general', 1));
    e.add(row('dail-eireann__1929-01-01', '1929-01-01', 'by-election', 2));
    e.add(row('dail-eireann__1932-02-16', '1932-02-16', 'general', 3));
    const k = new TableWriter(sqlite, 'contests');
    k.add({ election_key: 'dail-eireann__1927-09-15', seq: 3, name: 'Cork Borough', slug: 'cork-borough', seats_total: 5, electorate: 65961, turnout_pct: 67.8, meta: '{}' });
    const c = new TableWriter(sqlite, 'candidacies');
    c.add({ election_key: 'dail-eireann__1927-09-15', contest_seq: 3, ord: 0, name: 'W T Cosgrave', person_id: '10', party_label: 'Cumann na nGaedheal', first_prefs: 17395, elected: 1, meta: '{}' });
    c.add({ election_key: 'dail-eireann__1927-09-15', contest_seq: 3, ord: 1, name: 'John Horgan', party_label: 'Independent', first_prefs: 2452, elected: 0, meta: '{}' });
    new TableWriter(sqlite, 'person_cards').add({ slug: 'w-t-cosgrave-10', id: '10', key_norm: 'w t cosgrave', ord: 0, card: '{}' });
    const n = new TableWriter(sqlite, 'r_counts');
    n.add({ election_key: 'dail-eireann__1927-09-15', contest_seq: 3, ord: 0, row_id: 0, candidacy_ord: 0, count_number: 1, total_votes: 17395 });
    n.add({ election_key: 'dail-eireann__1927-09-15', contest_seq: 3, ord: 1, row_id: 1, candidacy_ord: 1, count_number: 1, total_votes: 2452 });
    n.add({ election_key: 'dail-eireann__1927-09-15', contest_seq: 3, ord: 2, row_id: 2, candidacy_ord: 1, count_number: 2, total_votes: 2618 });
    const card = new TableWriter(sqlite, 'election_cards');
    card.add({ slug: 'dail-eireann-1927-09-15', id: 'dail-eireann__1927-09-15', key: 'dail-eireann__1927-09-15', entry_kind: 'election', election_key: 'dail-eireann__1927-09-15', title: 'September 1927', ord: 0, card: JSON.stringify({ totals: { seats: 153 }, bodySlug: 'dail-eireann' }) });
    new TableWriter(sqlite, 'browse_entities').add({
      type: 'constituencies', slug: 'dail-eireann-cork-borough', title: 'Cork Borough', ord: 0, card: '{}',
      detail: JSON.stringify({ slug: 'dail-eireann-cork-borough', title: 'Cork Borough', body: { slug: 'dail-eireann' }, contests: [
        { slug: 'dail-eireann-1932-02-16-cork-borough', title: '1932 election' },
        { slug: 'dail-eireann-1927-09-15-cork-borough', title: 'September 1927' },
        { slug: 'dail-eireann-1927-06-09-cork-borough', title: 'June 1927' },
      ] }),
    });
  });
  const election = await loadElectionPage(d1, { slug: 'dail-eireann-1927-09-15', electionKey: 'dail-eireann__1927-09-15' });
  assert.equal(election?.kind, 'election');
  assert.equal(election?.previous?.slug, 'dail-eireann-1927-06-09');
  assert.equal(election?.next?.slug, 'dail-eireann-1932-02-16', 'the by-election of 1929 is another series');
  assert.equal(election?.card?.totals?.seats, 153);
  assert.ok(election && election.kind !== 'contest');
  if (election && election.kind !== 'contest') {
    assert.deepEqual(election.elected?.map((r) => [r.seq, r.name, r.personSlug]), [[3, 'W T Cosgrave', 'w-t-cosgrave-10']]);
    assert.equal(election.contests[0]?.electorate, 65961);
  }
  const contest = await loadElectionPage(d1, { slug: 'dail-eireann-1927-09-15-cork-borough', electionKey: 'dail-eireann__1927-09-15', contestSeq: 3 });
  assert.equal(contest?.kind, 'contest');
  if (contest?.kind === 'contest') {
    assert.deepEqual(contest.counts?.map((r) => [r.ord, r.countNumber, r.totalVotes]), [[0, 1, 17395], [1, 1, 2452], [1, 2, 2618]]);
    assert.deepEqual(contest.constituency, {
      slug: 'dail-eireann-cork-borough', title: 'Cork Borough',
      previous: { slug: 'dail-eireann-1927-06-09-cork-borough', title: 'June 1927', date: null },
      next: { slug: 'dail-eireann-1932-02-16-cork-borough', title: '1932 election', date: null },
    });
    assert.equal(contest.electionCard?.totals?.seats, 153);
    // The page renders from what the loader read.
    const body = render(electionBody(contest));
    assert.ok(body.includes('rel="prev"') && body.includes('/browse/constituencies/dail-eireann-cork-borough'));
  }
});

test('loadElectionPage without the entity tables still gives the page', async () => {
  const bare = new DatabaseSync(':memory:');
  bare.exec("CREATE TABLE r_elections (key TEXT, slug TEXT, body TEXT, date TEXT, kind TEXT, display_title TEXT, voting_system TEXT, meta TEXT);"
    + "CREATE TABLE contests (election_key TEXT, seq INTEGER, name TEXT, slug TEXT, seats_total INTEGER, winner_party TEXT, winner_name TEXT, source_file TEXT);"
    + "CREATE TABLE citations (title TEXT, publisher TEXT, url TEXT, host TEXT, kind TEXT, archive_url TEXT, citation TEXT, subject_type TEXT, subject_key TEXT, scope TEXT, ord INTEGER);"
    + "INSERT INTO r_elections VALUES ('x__2000', 'x-2000', 'X', '2000-01-01', 'general', 'X 2000', 'fptp', '{}');"
    + "INSERT INTO contests VALUES ('x__2000', 1, 'A', 'a', 1, 'P', 'N', NULL);");
  const store = {
    prepare(/** @type {string} */ sql) {
      const api = (/** @type {unknown[]} */ args) => ({
        async first() { return bare.prepare(sql).get(.../** @type {never[]} */ (args)) ?? null; },
        async all() { return { results: bare.prepare(sql).all(.../** @type {never[]} */ (args)) }; },
      });
      return { bind: (/** @type {unknown[]} */ ...args) => api(args), ...api([]) };
    },
  };
  const page = await loadElectionPage(store, { slug: 'x-2000', electionKey: 'x__2000' });
  assert.equal(page?.kind, 'election');
  assert.equal(page?.card, null);
  assert.equal(page?.previous, null);
  if (page && page.kind !== 'contest') assert.equal(page.contests.length, 1, 'the older contests query answers');
});

test('loadRegisterInterestPage merges the full record over the card', async () => {
  transaction(sqlite, () => {
    new TableWriter(sqlite, 'register_entries').add({
      slug: 'r-1', id: 'r:1', title: 'X - Assembly - 2014', key_norm: 'r 1', ord: 0,
      card: JSON.stringify({ slug: 'r-1', title: 'X - Assembly - 2014' }),
      detail: JSON.stringify({ title: 'X - Assembly - 2014', interests: [{ category: 'Gifts', interestText: 'None' }] }),
    });
  });
  const record = await loadRegisterInterestPage(d1, { slug: 'r-1', title: 'X - Assembly - 2014' });
  assert.equal(record.slug, 'r-1');
  assert.deepEqual(record.interests, [{ category: 'Gifts', interestText: 'None' }]);
  assert.deepEqual(await loadRegisterInterestPage(d1, { slug: 'nobody' }), { slug: 'nobody' });
});

// ------------------------------------------------------------------------------------ party profile, person votes

const PROFILE = {
  founded: { date: '1905-11-28', citations: [{ title: 'Civgraph party registry (supplied by repository owner, 2026-07-26)' }, { title: 'Irish Times, 29 November 1905', url: 'https://example.org/it-1905' }] },
  status: 'active',
  ideologies: [{ label: 'Irish republicanism', qid: 'Q517372' }],
  alignment: [{ label: 'left-wing', qid: 'Q164597' }],
  wikidata: { qid: 'Q76382', retrieved: '2026-11-01' },
  timeline: [
    { date: '1905-11-28', kind: 'founded', text: 'Founded.', citations: [{ title: 'Civgraph party registry' }] },
    { date: '1970-01-11', kind: 'split', text: 'Sinn Féin split at its Ard Fheis of January 1970.', related: [{ slug: 'workers-party', title: 'Workers Party', relation: 'split into' }], citations: [{ title: 'Irish Press, 12 January 1970', url: 'https://example.org/ip-1970' }] },
    { date: '1950', kind: 'note', text: 'In 1950 a candidate stood for Sinn Féin as a Republican.', citations: [{ title: 'A note’s source, p. 1' }] },
    { date: '1908-02-21', kind: 'first-contest', text: '1908 North Leitrim by-election', electionKey: 'house-of-commons-of-the-united-kingdom__1908-02-21' },
    { date: '1982-04-25', kind: 'renamed', text: 'An account of the rename.', formerName: 'Sinn Féin & Co', name: "Workers' Party", citations: [{ title: 'CAIN chronology 1982' }] },
  ],
  relations: [{ relation: 'successor', slug: 'workers-party', title: 'Workers Party', label: 'split into' }],
  officers: [
    { office: 'President, Sinn Féin', officeSlug: 'sinn-fein-president', personSlug: 'gerry-adams-27771', name: 'Gerry Adams', start: '1983', citations: [{ title: 'Elliott and Flackes, p. 145' }] },
  ],
  leaders: [
    { name: 'Gerry Adams', personSlug: 'gerry-adams-27771', start: '1983-11-13', end: '2018-02-10', office: 'Leader of Sinn Féin' },
    { name: 'Mary Lou McDonald', personSlug: 'mary-lou-mcdonald-100204', start: '2018-02-10', office: 'Leader of Sinn Féin' },
  ],
  bodies: [{ id: 'dail', label: 'Dáil Éireann', totals: { elections: 53, candidates: 809, seats: 379, votes: 3192103 }, series: [{ date: '2024-11-29', candidates: 71, seats: 39, votes: 418627, share: 19.0 }] }],
  notableMembers: [{ slug: 'gerry-adams-27771', name: 'Gerry Adams', elected: 13, contests: 15, firstYear: 1982, lastYear: 2016, bodies: ['Dáil Éireann'] }],
  sources: [{ title: 'Civgraph election records', use: 'contests' }, { title: 'Wikidata Q76382, Sinn Féin (CC0, retrieved 2026-11-01)', url: 'https://www.wikidata.org/wiki/Q76382' }],
};

test('party profile: founded, ideology, history, leaders merged, lineage, bodies, members; Civgraph’s own records never cited', () => {
  const out = partyBody({ slug: 'sinn-fein', title: 'Sinn Féin', colour: '#326760', profile: PROFILE }, { canonical: CANONICAL });
  const body = render(out);
  const ld = anatomy(body, out.jsonLd, 'PoliticalParty');
  assert.match(body, /<dt data-key>Founded<\/dt><dd data-key>28 November 1905<sup class="cg-ref"><a href="#ref-\d+">/);
  assert.match(body, /<dt>Ideology<\/dt><dd>Irish republicanism<sup/);
  assert.ok(body.includes('<dt>Wikidata</dt><dd><a href="https://www.wikidata.org/wiki/Q76382"'));
  assert.deepEqual(sectionIds(body), ['history', 'leaders', 'lineage', 'bodies', 'results-by-election', 'members']);
  // Dated facts only (owner, 29 Nov 2026): the split is its date, label, party and reference; no
  // event's text, and a note (only text) is left out with its reference.
  const history = body.slice(body.indexOf('id="history"'), body.indexOf('id="leaders"'));
  assert.ok(!body.includes('Ard Fheis') && !body.includes('In 1950'), 'no research note text');
  assert.ok(!history.includes('>Note<'), 'no Note column or label');
  assert.ok(history.includes('<td data-label="Event">Split</td><td data-label="Election or party"><a href="/browse/parties/workers-party">Workers Party</a></td><td data-label="Source"><sup class="cg-ref">'));
  assert.ok(!body.includes('A note’s source'), 'a left-out note is not cited');
  assert.equal((history.match(/<tr>/g) || []).length - 1, 4, 'founded, first contest, split, rename');
  // A rename keeps the id: its fact is the names it records, escaped, with its reference.
  assert.ok(history.includes('<td data-label="Event">Renamed</td><td data-label="Election or party">Sinn Féin &amp; Co → Workers&#39; Party</td><td data-label="Source"><sup class="cg-ref">'), 'rename names');
  assert.ok(!body.includes('An account of the rename'));
  assert.ok(body.includes('<a href="/browse/elections/house-of-commons-of-the-united-kingdom-1908-02-21">1908 North Leitrim by-election</a>'));
  // The timeline is facts: the event's label, never the build's sentence.
  assert.ok(body.includes('<td data-label="Event">First contest on record</td>'));
  assert.ok(body.includes('<td data-label="Event">Founded</td>') && !body.includes('Founded.'));
  const leaders = body.slice(body.indexOf('id="leaders"'), body.indexOf('id="lineage"'));
  assert.equal((leaders.match(/<tr>/g) || []).length - 1, 2, 'Adams is one row: the officer and the Wikidata leader');
  assert.ok(leaders.includes('<a href="/browse/offices/sinn-fein-president">President, Sinn Féin</a>'));
  assert.ok(leaders.includes('data-label="To">10 February 2018</td>'), 'the end Wikidata gives');
  assert.match(leaders, /data-label="Source">Wikidata<sup/);
  assert.ok(body.includes('<a href="/browse/parties/workers-party">Workers Party</a>'));
  assert.ok(body.includes('<details class="cg-record-section" id="results-by-election">'), 'the series is folded');
  assert.ok(body.includes('<a href="/browse/persons/gerry-adams-27771">Gerry Adams</a>'));
  const refs = body.slice(body.indexOf('id="references"'));
  assert.ok(!/Civgraph (party registry|election records)/.test(refs), 'Civgraph’s own records are not references');
  assert.ok(refs.includes('Irish Times, 29 November 1905') && refs.includes('Wikidata Q76382'));
  for (const p of ['inception', 'political ideology', 'leader']) assert.ok(body.includes(`>${p}</h3>`), p);
  assert.equal(ld.foundingDate, '1905-11-28');
  assert.deepEqual(ld.sameAs, ['https://www.wikidata.org/wiki/Q76382']);
  assert.deepEqual(partyLeaders(PROFILE).map((l) => [l.name, l.wikidata]), [['Gerry Adams', true], ['Mary Lou McDonald', true]]);
  // A party with no profile renders as before.
  assert.deepEqual(sectionIds(render(partyBody({ title: 'X', relatedElections: [{ key: 'a__2000', title: 'A' }] }))), ['elections']);
});

test('party profile: the party it is a subsidiary of and its subsidiaries, linked, with dates and references (owner, 15 Dec 2026)', () => {
  const cited = (/** @type {string} */ t) => [{ title: t, url: `https://example.org/${t}` }];
  const child = render(partyBody({ slug: 'child', title: 'Child', profile: { subsidiaryOf: [{ partyId: 'parent', slug: 'parent', title: 'Parent Party', from: '2006', citations: cited('a') }] } }));
  assert.match(child, /<dt>Subsidiary of<\/dt><dd><a href="\/browse\/parties\/parent">Parent Party<\/a> <small>from 2006<\/small><sup class="cg-ref"><a href="#ref-1">/);
  assert.ok(!child.includes('<dt>Subsidiaries</dt>'));
  assert.match(child, /id="p-subsidiary-of"><h3 class="cg-statement__property">subsidiary of<\/h3>/);
  assert.match(child, /<dt>start time<\/dt><dd>2006<\/dd>/);
  const parent = render(partyBody({ slug: 'parent', title: 'Parent', profile: { subsidiaries: [
    { partyId: 'child', slug: 'child', title: 'Child Party', from: '2006', until: '2010-05', citations: cited('b') },
    { partyId: 'same-page', title: 'A Party on this Page', from: '2012-03-04', citations: cited('c') },
  ] } }));
  assert.match(parent, /<dt>Subsidiaries<\/dt><dd><a href="\/browse\/parties\/child">Child Party<\/a> <small>from 2006 to May 2010<\/small><sup.+?<\/sup>, A Party on this Page <small>from 4 March 2012<\/small><sup/);
  assert.match(parent, /id="p-subsidiaries"><h3 class="cg-statement__property">subsidiaries<\/h3>/);
  assert.ok(!parent.includes('<dt>Subsidiary of</dt>'));
});

test('party profile: each date says what its source records (registered, launched, deregistered; founded as a name)', () => {
  const profile = {
    founded: { date: '2007-12-07', precision: 'day', kind: 'launched', citations: [{ title: 'The Irish Times, 8 December 2007', url: 'https://example.org/it-2007' }] },
    registered: { date: '2007-10-10', precision: 'day', citations: [{ title: 'The Electoral Commission, PP680', url: 'https://example.org/pp680' }] },
    dissolved: { date: '2008-09-04', precision: 'day', kind: 'deregistered-voluntarily', citations: [{ title: 'The Electoral Commission, PP107', url: 'https://example.org/pp107' }] },
    timeline: [
      { date: '1978-01-01', precision: 'year', kind: 'founded', name: 'Independent Unionist Group', citations: [{ title: 'Elliott and Flackes, p. 399' }] },
      { date: '1979', precision: 'year', kind: 'renamed', formerName: 'Independent Unionist Group', name: 'Progressive Unionist Party', citations: [{ title: 'Elliott and Flackes, p. 399' }] },
      { date: '2007-10-10', precision: 'day', kind: 'registered', citations: [{ title: 'The Electoral Commission, PP680', url: 'https://example.org/pp680' }] },
    ],
  };
  const body = render(partyBody({ slug: 'x', title: 'X', profile }, { canonical: CANONICAL }));
  assert.match(body, /<dt data-key>Founded<\/dt><dd data-key>7 December 2007 <small>\(launched\)<\/small><sup class="cg-ref">/);
  assert.match(body, /<dt>Registered<\/dt><dd>10 October 2007<sup class="cg-ref">/);
  assert.match(body, /<dt data-key>Dissolved<\/dt><dd data-key>4 September 2008 <small>\(voluntarily deregistered\)<\/small><sup class="cg-ref">/);
  const history = body.slice(body.indexOf('id="history"'));
  assert.ok(history.includes('<td data-label="Event">Founded</td><td data-label="Election or party">Independent Unionist Group</td>'));
  assert.ok(history.includes('<td data-label="Event">Renamed</td><td data-label="Election or party">Independent Unionist Group → Progressive Unionist Party</td>'));
  assert.ok(history.includes('<td data-label="Event">Registered</td>'));
  assert.ok(!history.includes('1 January 1978') && history.includes('>1978<'), 'a year-precise date is a year');
});

const VOTES_RECORD = {
  terms: [{ body: 'dail', bodyLabel: 'Dáil Éireann', term: '2016-02-26', voted: 372, aye: 179, no: 186, abstain: 7, againstParty: 0, first: '2016-03-10', last: '2019-12-03', heldInPeriod: 665 }],
  titles: ['Confidence in the Minister', 'Finance Bill 2019'],
  columns: ['divisionId', 'date', 'body', 'titleIndex', 'vote', 'teller', 'result', 'partyMajority'],
  divisions: [
    ['oireachtas:dail/32/2019-12-03/vote_152', '2019-12-03', 'dail', 0, 'aye', 0, 'Lost', 'aye'],
    ['oireachtas:dail/32/2019-10-24/vote_140', '2019-10-24', 'dail', 1, 'abstain', 0, 'Carried', 'no'],
  ],
};

test('person: votes in divisions, folded, by term and the latest, each linked to its division', () => {
  const votes = { personId: '27771', total: 2, terms: VOTES_RECORD.terms, recent: [
    { divisionId: 'oireachtas:dail/32/2019-12-03/vote_152', date: '2019-12-03', body: 'dail', title: 'Confidence in the Minister', vote: 'aye', result: 'Lost', partyMajority: 'aye' },
  ] };
  const body = render(personBody({ ...PERSON, votes }, { links: PERSON_LINKS }));
  assert.deepEqual(sectionIds(body), ['career', 'offices', 'relatives', 'register', 'votes', 'sources']);
  assert.ok(body.includes('<details class="cg-record-section" id="votes">'), 'closed by default');
  assert.ok(body.includes('data-label="Term">10 March 2016 – 3 December 2019</td>'));
  assert.ok(body.includes('data-label="Divisions held in period">665</td>'));
  assert.ok(body.includes('<a href="/browse/#/divisions/oireachtas%3Adail%2F32%2F2019-12-03%2Fvote_152">Confidence in the Minister</a>'));
  assert.ok(body.includes('data-label="Vote"><span><span lang="ga">Tá</span> (Aye)</span></td>'), 'the Dáil word, with the English');
  assert.ok(!body.includes('/_api/votes'), 'no public link to the JSON of the API');
  assert.ok(body.includes(`<a href="/browse/persons/${PERSON.slug}/votes">Votes in the chamber</a>`), 'every vote, page by page');
  assert.ok(!render(personBody(PERSON)).includes('id="votes"'), 'no votes, no section');
});

test('loadPartyProfile and loadPersonVotes read their rows; a missing row is null', async () => {
  transaction(sqlite, () => {
    new TableWriter(sqlite, 'party_cards').add({ slug: 'sinn-fein', id: 'party:sinn-fein', title: 'Sinn Féin', ord: 0, card: '{}', detail: '{}', profile: JSON.stringify(PROFILE) });
    new TableWriter(sqlite, 'vote_persons').add({ person_id: '27771', record: JSON.stringify(VOTES_RECORD) });
  });
  assert.equal((await loadPartyProfile(d1, 'sinn-fein'))?.['status'], 'active');
  assert.equal(await loadPartyProfile(d1, 'nobody'), null);
  const votes = await loadPersonVotes(d1, 'person:27771', { recent: 1 });
  assert.equal(votes?.total, 2);
  assert.deepEqual(votes?.recent, [{ divisionId: 'oireachtas:dail/32/2019-12-03/vote_152', date: '2019-12-03', body: 'dail', title: 'Confidence in the Minister', vote: 'aye', result: 'Lost', partyMajority: 'aye' }]);
  assert.equal(votes?.terms[0]?.heldInPeriod, 665);
  assert.equal(await loadPersonVotes(d1, '424242'), null);
  assert.equal(await loadPersonVotes(d1, 'not-a-number'), null);
});

test('person: the gender a source gives, cited, and the portrait with its credit, in the infobox', () => {
  const record = {
    name: 'Sample Person', slug: 'sample-person-1', gender: 'F',
    genderCitations: [{ label: 'Dictionary of Irish Biography', url: 'https://www.dib.ie/biography/sample' }],
    portrait: {
      file: '0123456789abcdef.jpg', width: 330, height: 440, listWidth: 120, listHeight: 160, author: 'A Photographer',
      licence: 'CC BY 3.0', licenceUrl: 'https://creativecommons.org/licenses/by/3.0', source: 'https://commons.wikimedia.org/wiki/File:Sample.jpg',
    },
  };
  const body = String(personBody(record, {}).body);
  const box = body.slice(body.indexOf('<aside class="cg-infobox"'), body.indexOf('</aside>'));
  assert.match(box, /<dt>Gender<\/dt><dd>Female<sup class="cg-ref"><a href="#ref-\d+">/);
  assert.match(box, /<figure class="cg-portrait"[\s\S]*0123456789abcdef\.jpg[\s\S]*A Photographer/);
  assert.match(body, /Dictionary of Irish Biography/);
  const none = String(personBody({ name: 'No Gender', slug: 'x-2' }, {}).body);
  assert.ok(!none.includes('<dt>Gender</dt>') && !none.includes('cg-portrait'));
});

test('an office whose source shows only who was in post: no start or end, the post on a committee, and the source\'s note (w64-yearbooks)', () => {
  const record = {
    slug: 'council-committee-example-planning', title: 'Planning Committee (Example Council)', institution: 'Example Council', kind: 'Council committee',
    holders: [
      { personSlug: 'b', name: 'B', role: 'Vice-chair', startBy: '2004', held: 'in post by 2004', inPostBy: 'in post by 2004', citations: [{ title: 'Yearbook 2004, p. 1', note: 'A note.' }] },
      { personSlug: 'a', name: 'A', role: 'Chair', startBy: '2002', held: 'in post by 2002; still in post in 2003', inPostBy: 'in post by 2002', stillInPost: 'Still in post in 2003', citations: [{ title: 'Yearbook 2003, p. 1' }] },
      { personSlug: 'c', name: 'C', start: '1999', end: '2001' },
    ],
  };
  assert.deepEqual(holdersByDate(record.holders).map((h) => h.name), ['C', 'A', 'B']);
  const body = render(officeBody(record, { canonical: CANONICAL }));
  assert.match(body, /\(chair\)/);
  assert.match(body, /\(vice-chair\)/);
  assert.match(body, /in post by 2002/);
  assert.match(body, /Still in post in 2003/);
  assert.match(body, /Yearbook 2004, p\. 1 – A note\./);
});
