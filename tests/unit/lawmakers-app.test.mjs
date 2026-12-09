// The Lawmakers app (site/apps/lawmakers/, 28 Nov 2026): its addresses (route.js), derivations
// (lib.js), markup (views.js, rendered as strings), config and state machines, without a DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEGISLATURES, legislature, PAGE, SECTIONS } from '../../site/apps/lawmakers/config.js';
import {
  chamberPath, emptySearch, isAppHref, legacySearch, parseRoute, parseSearch, robotsFor, searchAsks, searchPath, searchQuery, speechIdOf, wordsPath,
} from '../../site/apps/lawmakers/route.js';
import { chamberTerms, divisionOutcome, findTerms, memberSummary, paging, highlightTerms, snippetRuns, termsFrom } from '../../site/apps/lawmakers/lib.js';
import {
  chamberPage, divisionsHtml, homePage, membersHtml, resultHtml, searchPage, speechPage, statusText, termsHtml,
} from '../../site/apps/lawmakers/views.js';
import { RESULTS, ROUTE } from '../../site/apps/lawmakers/state-machines.js';
import { searchUrl } from '../../site/apps/lawmakers/api.js';

const SEANAD = /** @type {import('../../site/apps/lawmakers/config.js').Legislature} */ (legislature('seanad'));

test('config: six legislatures with unique ids, each fully described', () => {
  assert.deepEqual(LEGISLATURES.map((l) => l.id), ['dail', 'seanad', 'ni-assembly', 'stormont', 'commons', 'lords']);
  for (const l of LEGISLATURES) {
    assert.ok(l.name && l.theName && l.lede && l.years && l.holdings.length, l.id);
    for (const h of l.holdings) assert.ok(['oireachtas', 'opl', 'ogl', 'expired'].includes(h.rights), `${l.id}: ${h.what}`);
  }
  assert.equal(legislature('nope'), null);
  // Rights: no speech search where the text may not be published.
  assert.equal(/** @type {any} */ (legislature('ni-assembly')).speeches, null);
  assert.equal(/** @type {any} */ (legislature('stormont')).speeches, null);
  assert.equal(SEANAD.speeches, 'seanad');
  assert.ok(SECTIONS.length === 6 && PAGE.speeches > 0);
});

test('routes: home, chamber, search and speech, from either base; anything else is missing', () => {
  assert.deepEqual(parseRoute('/lawmakers/'), { view: 'home' });
  assert.deepEqual(parseRoute('/apps/lawmakers/index.html'), { view: 'home' });
  assert.deepEqual(parseRoute('/lawmakers/seanad/', '?year=1990'), { view: 'chamber', chamber: 'seanad', year: '1990' });
  assert.deepEqual(parseRoute('/lawmakers/dail', '?year=19x'), { view: 'chamber', chamber: 'dail', year: '' });
  const s = parseRoute('/lawmakers/seanad/speeches', '?q=home+rule&speaker=p1&speech=ga&from=1922&sort=relevance');
  assert.equal(s.view, 'search');
  assert.deepEqual(/** @type {any} */ (s).search, { q: 'home rule', speaker: 'p1', party: '', speech: 'ga', from: '1922', to: '', sort: 'relevance' });
  assert.deepEqual(parseRoute('/lawmakers/seanad/speeches/2020-01-21/spk_4-ga'), { view: 'speech', chamber: 'seanad', id: 'seanad/2020-01-21/spk_4#ga' });
  assert.equal(parseRoute('/lawmakers/seanad/speeches/2020-01-21/x').view, 'missing');
  assert.equal(parseRoute('/lawmakers/westminster/').view, 'missing');
  // The word counts (Words in parliament until 9 Dec 2026): every chamber, or one the counts hold.
  assert.deepEqual(parseRoute('/lawmakers/words', '?q=partition&b=dail'), { view: 'words', chamber: null });
  assert.deepEqual(parseRoute('/lawmakers/words/'), { view: 'words', chamber: null });
  assert.deepEqual(parseRoute('/lawmakers/ni-assembly/words'), { view: 'words', chamber: 'ni-assembly' });
  assert.deepEqual(parseRoute('/apps/lawmakers/dail/words/'), { view: 'words', chamber: 'dail' });
  assert.equal(parseRoute('/lawmakers/stormont/words').view, 'missing', 'the counts hold no Stormont debates');
  assert.equal(parseRoute('/lawmakers/words/dail').view, 'missing');
  assert.equal(robotsFor(parseRoute('/lawmakers/words', '?q=partition')), '');
  assert.equal(wordsPath('seanad'), '/lawmakers/seanad/words');
  assert.equal(wordsPath('seanad', 'home rule, partition'), '/lawmakers/seanad/words?q=home%20rule%2C%20partition');
  assert.ok(isAppHref('/lawmakers/words?q=x', 'https://civgraph.net'));
  assert.equal(speechIdOf('seanad', '2020-1-1', 'spk_1'), null);
  assert.deepEqual(parseRoute('/lawmakers/dail/speeches/1919-04-10/spk_22a'), { view: 'speech', chamber: 'dail', id: 'dail/1919-04-10/spk_22a' });
  assert.equal(speechIdOf('dail', '1919-04-10', 'spk_22ab'), null);
});

test('robots: a speech search is never indexed or followed; the other pages carry no robots tag', () => {
  assert.equal(robotsFor(parseRoute('/lawmakers/seanad/speeches', '?q=neutrality')), 'noindex, nofollow');
  assert.equal(robotsFor(parseRoute('/lawmakers/seanad/speeches')), 'noindex, nofollow');
  assert.equal(robotsFor(parseRoute('/lawmakers/seanad/speeches/2020-01-21/spk_4')), '');
  assert.equal(robotsFor(parseRoute('/lawmakers/seanad/')), '');
  assert.equal(robotsFor(parseRoute('/lawmakers/')), '');
});

test('search state: parse and serialise round-trip, defaults left out', () => {
  const s = { ...emptySearch(), q: 'neutrality', party: 'Fianna Fáil', to: '2000', sort: /** @type {const} */ ('oldest') };
  assert.deepEqual(parseSearch(searchQuery(s)), s);
  assert.equal(searchQuery(emptySearch()), '');
  assert.equal(parseSearch('?sort=bogus&lang=fr&from=abc').sort, 'newest');
  assert.equal(searchPath('seanad', s), '/lawmakers/seanad/speeches?q=neutrality&party=Fianna+F%C3%A1il&to=2000&sort=oldest');
  assert.equal(chamberPath('dail', '1990'), '/lawmakers/dail/?year=1990');
  assert.equal(searchAsks(emptySearch()), false);
  assert.equal(searchAsks({ ...emptySearch(), speaker: 'p1' }), true);
  assert.ok(isAppHref('/lawmakers/dail/', 'https://civgraph.net'));
  assert.ok(!isAppHref('/apps/words/?b=dail', 'https://civgraph.net'));
  assert.ok(!isAppHref('https://example.org/lawmakers/', 'https://civgraph.net'));
  assert.equal(searchUrl('seanad', s, 40), '/_api/speeches/search?body=seanad&q=neutrality&party=Fianna+F%C3%A1il&to=2000&sort=oldest&limit=20&offset=40');
  // The API keeps its own name for the speeches' language (lang): the page's ?speech= maps onto it.
  assert.equal(searchUrl('dail', { ...emptySearch(), q: 'x', speech: 'ga' }, 0), '/_api/speeches/search?body=dail&q=x&lang=ga&limit=20&offset=0');
});

test("the speeches' language is ?speech=; ?lang= is the interface language, and an old ?lang= link is read and rewritten", () => {
  // The page's own parameter, round-tripped.
  const ga = { ...emptySearch(), q: 'teanga', speech: /** @type {const} */ ('ga') };
  assert.equal(searchQuery(ga), '?q=teanga&speech=ga');
  assert.deepEqual(parseSearch(searchQuery(ga)), ga);
  assert.equal(parseSearch('?speech=fr').speech, '');
  // An old link (before 29 Nov 2026), runtime off: ?lang=ga is the speeches' language, and the
  // address is rewritten to the new form, without the old ?lang=.
  assert.equal(parseSearch('?q=teanga&lang=ga').speech, 'ga');
  assert.equal(parseSearch('?lang=en').speech, 'en');
  assert.equal(legacySearch('?q=teanga&lang=ga'), true);
  assert.equal(searchQuery(parseSearch('?q=teanga&lang=ga&sort=oldest')), '?q=teanga&speech=ga&sort=oldest');
  const old = parseRoute('/lawmakers/dail/speeches', '?q=teanga&lang=ga');
  assert.equal(/** @type {any} */ (old).search.speech, 'ga');
  // ?speech= wins over ?lang=, and an address with ?speech= is not an old one.
  assert.equal(parseSearch('?speech=en&lang=ga').speech, 'en');
  assert.equal(legacySearch('?speech=en&lang=ga'), false);
  assert.equal(legacySearch('?q=teanga'), false);
  // With the interface-language runtime on, ?lang= is the interface's: never the speeches'.
  assert.equal(parseSearch('?q=teanga&lang=ga', true).speech, '');
  assert.equal(legacySearch('?q=teanga&lang=ga', true), false);
  assert.equal(/** @type {any} */ (parseRoute('/lawmakers/dail/speeches', '?lang=ga', true)).search.speech, '');
  assert.equal(parseSearch('?lang=ga&speech=ga', true).speech, 'ga');
});

test('terms: one per general election day, newest first, the last one sitting', () => {
  const terms = termsFrom([
    { key: 'x__2016-02-26', date: '2016-02-26', kind: 'general', displayTitle: '2016' },
    { key: 'x__2018-01-01', date: '2018-01-01', kind: 'by-election' },
    { key: 'x__2020-02-08', date: '2020-02-08', kind: 'general', displayTitle: '2020' },
    { key: 'x__2020-02-08b', date: '2020-02-08', kind: 'general', displayTitle: '2020 again' },
    { key: 'x__2011-02-25', date: '2011-02-25', kind: 'general', displayTitle: '2011' },
  ]);
  assert.deepEqual(terms.map((t) => [t.from, t.to]), [['2020-02-08', ''], ['2016-02-26', '2020-02-08'], ['2011-02-25', '2016-02-26']]);
});

test('terms: the registry’s numbered Dáil terms, joined to their elections, with the votes on the Taoiseach at the opening', () => {
  const fromElections = termsFrom([{ key: 'dail-eireann__2020-02-08', date: '2020-02-08', kind: 'general', displayTitle: '2020 general election' }]);
  const terms = chamberTerms([
    { house: 32, name: '32nd Dáil', pollingDay: '2016-02-26', election: 'dail-eireann__2016-02-26', firstMeeting: '2016-03-10', dissolution: '2020-01-14' },
    { house: 33, name: '33rd Dáil', pollingDay: '2020-02-08', election: 'dail-eireann__2020-02-08', firstMeeting: '2020-02-20', dissolution: '2024-11-08',
      openingDivisions: [
        { division: 'oireachtas:dail/33/2020-02-20/vote_1', date: '2020-02-20', outcome: 'Lost', ta: 36, nil: 107, staon: 16, question: 'That Deputy Leo Varadkar be nominated' },
        { division: 'oireachtas:dail/33/2020-06-27/vote_17', date: '2020-06-27', outcome: 'Carried', ta: 93, nil: 63, staon: 3, debate: 'Nomination of Taoiseach' },
      ] },
  ], fromElections);
  assert.deepEqual(terms.map((t) => [t.number, t.from, t.to, t.title]), [['33rd Dáil', '2020-02-08', '2024-11-08', '2020 general election'],
    ['32nd Dáil', '2016-02-26', '2020-01-14', 'General election, 2016-02-26']]);
  assert.equal(chamberTerms(null, fromElections), fromElections, 'no registry terms: the elections’ own');
  const table = String(termsHtml(terms, /** @type {any} */ (legislature('dail'))));
  assert.match(table, /<th scope="row" class="lm-nowrap">33rd Dáil<\/th>/);
  assert.match(table, /href="\/browse\/elections\/dail-eireann-2020-02-08"/);
  assert.match(table, /href="\/browse\/#\/divisions\/oireachtas%3Adail%2F33%2F2020-02-20%2Fvote_1"/);
  assert.match(table, /lost, Tá 36, Níl 107, abstained 16/);
  assert.match(table, /carried, Tá 93, Níl 63, abstained 3/);
});

test('snippets and marked words', () => {
  assert.deepEqual(snippetRuns('a b c', [[2, 3]]), [{ text: 'a ', mark: false }, { text: 'b', mark: true }, { text: ' c', mark: false }]);
  assert.deepEqual(snippetRuns('abc', [[5, 9], [1, 1]]), [{ text: 'abc', mark: false }]);
  assert.deepEqual(highlightTerms('"home rule" OR partition -nato x hous*'), ['home rule', 'partition', 'hous']);
  assert.deepEqual(findTerms('Dáil and dail, dailies', ['dail']), [[0, 4], [9, 13]]);
  assert.deepEqual(findTerms('Home Rule now', ['home rule']), [[0, 9]]);
  assert.deepEqual(findTerms('', ['x']), []);
});

test('members, divisions and paging', () => {
  const m = memberSummary({ elections: [
    { key: 'seanad-eireann__2016-04-25', date: '2016-04-25', party: 'Fine Gael', elected: true, constituency: 'Labour Panel' },
    { key: 'dail-eireann__2020-02-08', date: '2020-02-08', party: 'Fine Gael', elected: true, constituency: 'Mayo' },
    { key: 'seanad-eireann__2020-03-30', date: '2020-03-30', party: 'Fine Gael', elected: false },
  ] }, 'seanad-eireann');
  assert.deepEqual(m, { years: [2016], party: 'Fine Gael', constituency: 'Labour Panel' });
  assert.equal(divisionOutcome({ result: 'Lost (derived)', ayes: 1, noes: 2 }), 'Lost');
  assert.equal(divisionOutcome({ result: '', ayes: 3, noes: 2 }), 'Carried');
  assert.equal(divisionOutcome({ result: '', ayes: 2, noes: 2 }), '');
  assert.deepEqual(paging(0, 50, 120), { page: 1, pages: 3, prev: null, next: 50 });
  assert.deepEqual(paging(100, 50, 120), { page: 3, pages: 3, prev: 50, next: null });
});

test('views: pages render escaped, with the rights and the credit', () => {
  const home = String(homePage());
  for (const l of LEGISLATURES) assert.ok(home.includes(`href="/lawmakers/${l.id}/"`), l.id);
  const page = String(chamberPage(/** @type {any} */ (legislature('ni-assembly'))));
  assert.match(page, /Parliamentary copyright/);
  assert.match(page, /Open Government Licence v3\.0/);
  assert.match(page, /href="\/lawmakers\/ni-assembly\/words"/);
  assert.match(page, /action="\/lawmakers\/ni-assembly\/words"/);
  assert.doesNotMatch(page, /data-lm-search/, 'no speech search for the NI Assembly');
  assert.doesNotMatch(String(chamberPage(/** @type {any} */ (legislature('lords')))), /data-lm-slot="divisions"/);
  assert.match(String(termsHtml([{ from: '2020-03-30', to: '', election: 'seanad-eireann__2020-03-30', title: '2020 Seanad election' }], SEANAD)),
    /href="\/browse\/elections\/seanad-eireann-2020-03-30"/);
  const members = String(membersHtml(/** @type {any} */ ({ persons: [
    { name: 'A <b>', title: 'A', browseUrl: '/browse/persons/a-1', elections: [{ key: 'seanad-eireann__2020-03-30', date: '2020-03-30', elected: true, party: 'X' }] },
    { name: 'B', title: 'B', browseUrl: '/browse/persons/b-2', elections: [{ key: 'dail-eireann__2020-02-08', date: '2020-02-08', elected: true }] },
  ], total: 2, count: 2, limit: 50, offset: 0 }), SEANAD));
  assert.match(members, /A &lt;b&gt;/);
  assert.match(members, /1 candidate on this page who stood here but were elected only elsewhere is left out/);
  const divisions = String(divisionsHtml(/** @type {any} */ ({ body: 'seanad', year: null, offset: 0, limit: 50, total: 1,
    divisions: [{ id: 'oireachtas:seanad/1/x', date: '1990-01-01', number: '1', title: 'Bill', question: 'Question put.', result: 'Carried', ayes: 20, noes: 10 }],
    years: [{ year: 1990, divisions: 1 }] }), SEANAD));
  assert.match(divisions, /href="\/browse\/#\/divisions\/oireachtas%3Aseanad%2F1%2Fx"/);
  assert.match(divisions, />Tá</);
  const cited = String(divisionsHtml(/** @type {any} */ ({ body: 'dail', year: null, offset: 0, limit: 50, total: 1,
    divisions: [{ id: 'oireachtas:dail/33/2020-06-27/vote_17', date: '2020-06-27', number: '17', title: 'Nomination of Taoiseach', question: 'Q', result: 'Carried', ayes: 93, noes: 63,
      citations: [{ kind: 'book', title: 'How Ireland Voted 2020', citation: 'How Ireland Voted 2020 (2021), p. 355', url: null, note: 'gives 93 to 63' }] }],
    years: [{ year: 2020, divisions: 1 }] }), /** @type {any} */ (legislature('dail'))));
  assert.match(cited, /Also cited: How Ireland Voted 2020 \(2021\), p\. 355 \(gives 93 to 63\)/);
  const result = String(resultHtml(/** @type {any} */ ({ id: 'seanad/2020-01-21/spk_4', url: '/lawmakers/seanad/speeches/2020-01-21/spk_4', title: 'T', date: '2020-01-21',
    speaker: 'S', personUrl: '/browse/#/persons/1', party: 'P', lang: 'en', snippet: 'a <x> b', marks: [[2, 5]] }), '?q=x'));
  assert.match(result, /<mark>&lt;x&gt;<\/mark>/);
  assert.match(result, /href="\/lawmakers\/seanad\/speeches\/2020-01-21\/spk_4\?q=x"/);
  assert.equal(statusText(/** @type {any} */ ({ total: 10000, totalCapped: true })), 'More than 10,000 speeches match.');
  assert.equal(statusText(/** @type {any} */ ({ total: 1, totalCapped: false })), '1 speech match.');
  const search = String(searchPage(SEANAD, { ...emptySearch(), speaker: 'p1' }, /** @type {any} */ ({ speeches: 18, speakers: [{ key: 'p1', name: 'N', party: 'P' }],
    parties: [], years: [{ year: 1922 }, { year: 2026 }], credit: 'Contains Oireachtas information', licence: 'L', licenceUrl: 'https://www.oireachtas.ie/x' })));
  assert.match(search, /<option value="p1" selected>N \(P\)<\/option>/);
  assert.match(search, /Contains Oireachtas information/);
  const speech = String(speechPage(SEANAD, /** @type {any} */ ({ id: 'seanad/2020-01-21/spk_4', date: '2020-01-21', title: 'Debate', sourceUrl: 'https://www.oireachtas.ie/d',
    truncated: false, credit: 'C', licence: 'L', licenceUrl: 'https://x.example/l',
    section: [{ id: 'seanad/2020-01-21/spk_3', speaker: 'A', text: 'housing\nmore', lang: 'en', personUrl: null },
      { id: 'seanad/2020-01-21/spk_4', speaker: 'B', text: 'Housing is key', lang: 'en', personUrl: '/browse/#/persons/2' }] }), ['housing'], '/lawmakers/seanad/speeches?q=housing'));
  assert.match(speech, /class="lm-speech lm-speech--this" id="s-spk_4"/);
  assert.match(speech, /<mark>Housing<\/mark> is key/);
  assert.doesNotMatch(speech, /<mark>housing<\/mark>/, 'only the speech found is marked');
});

test('state machines: every forbidden move throws', () => {
  for (const machine of [ROUTE, RESULTS]) {
    for (const from of machine.states) {
      for (const to of machine.states) {
        if (machine.can(from, to)) machine.assertTransition(from, to);
        else assert.throws(() => machine.assertTransition(from, to), /is not a transition/);
      }
    }
  }
  assert.equal(ROUTE.name, 'lawmakers route');
  assert.ok(ROUTE.can('loading', 'loading'), 'a newer navigation supersedes one still loading');
  assert.equal(ROUTE.can('idle', 'rendered'), false);
  assert.equal(RESULTS.can('done', 'loading'), false);
});
