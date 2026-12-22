/**
 * The live bugs of the Elections benchmark review of 29 Nov 2026 (stream w33-elections-bugs):
 * one section per fix of its "Top 10 fixes".
 *
 *   node --test elections-benchmark-fixes.test.mjs (in the unit tests folder)
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { NEUTRAL_PARTY_COLOUR, buildPartySummary, isPlaceholderPartyColour, partyColourForId, summaryPartyColour } from '@civgraph/core/election-domain.mjs';
import { importsOf, moduleGraph, pageParts, token } from '../../scripts/lib/import-map.mjs';
import { FAILURE_TEXT, failureHtml, isStaleModuleError } from '../../site/apps/elections/lib/lifecycle.js';
import { esc } from '../../site/apps/elections/lib/format.js';

// ------------------------------------------------------------------ 1. party colours by id

// Every party that won a seat in Northern Ireland since 1973 (Assembly, Convention, Forum,
// Westminster, European Parliament and the 1973- district councils), as the records' party
// resolver ids them: taken from the election records of 29 Nov 2026.
const NI_PARTIES_WITH_SEATS_SINCE_1973 = ['uup', 'dup', 'sdlp', 'sinn-fein', 'alliance', 'independent',
  'vanguard-unionist-progressive-party', 'tuv', 'pup', 'green', 'workers-party', 'iip', 'united-loyalist',
  'ulster-popular-unionist-party', 'independent-unionist', 'ukup', 'loyalist', 'conservative', 'uuup',
  'unionist-party-of-northern-ireland', 'united-unionist-coalition', 'pbp', 'nationalist-party', 'ni-labour',
  'unity', 'ulster-democratic-party', 'newtownabbey-labour', 'ni-womens-coalition', 'protestant-unionist',
  'newtownabbey-ratepayers', 'ukip', 'loyalist-coalition', 'independent-nationalist', 'anti-h-block',
  'people-s-democracy', 'irsp', 'democratic-left', 'labour-coalition', 'independent-other',
  'united-loyalist-coalition', 'labour-87', 'ni21', 'aontu', 'cross-community-labour-alternative'];

// Wikipedia's own colour for the party is a grey (owner, 20 Dec 2026: Wikipedia's colours, unadjusted).
const WIKIPEDIA_GREYS = new Set(['united-unionist-coalition']);

test('fix 1: every NI party with seats since 1973 has a colour of its own by party id', () => {
  const missing = NI_PARTIES_WITH_SEATS_SINCE_1973.filter((id) => {
    const colour = partyColourForId(id);
    return !colour || colour === NEUTRAL_PARTY_COLOUR || (isPlaceholderPartyColour(colour) && !/^independent/.test(id) && !WIKIPEDIA_GREYS.has(id));
  });
  assert.deepEqual(missing, []);
});

test('fix 1: the big NI parties are drawn in their own colours, not grey', () => {
  const colours = Object.fromEntries(['dup', 'uup', 'sdlp', 'alliance', 'tuv', 'pbp', 'sinn-fein'].map((id) => [id, partyColourForId(id)]));
  assert.equal(colours['dup'], '#d46a4c');
  assert.equal(colours['uup'], '#6ca8c9');
  assert.equal(colours['sdlp'], '#2aa82c');
  assert.equal(colours['alliance'], '#f6cb2f');
  assert.equal(colours['tuv'], '#201863');
  assert.equal(colours['sinn-fein'], '#326760');
  assert.ok(colours['pbp'] && colours['pbp'] !== NEUTRAL_PARTY_COLOUR);
  assert.equal(new Set(Object.values(colours)).size, 7, 'seven parties, seven colours');
});

test('fix 1: a summary row named as the registry names it takes its colour by id', () => {
  const results = [{ candidates: [
    { party: 'DUP', partyId: 'dup', partyName: 'Democratic Unionist Party', elected: true, firstPrefs: 100, colour: '#d46a4c' },
    { party: 'Alliance', partyId: 'alliance', partyName: 'Alliance Party of Northern Ireland', elected: true, firstPrefs: 90 },
    { party: 'Workers Party', partyId: 'workers-party', partyName: "Workers' Party", elected: false, firstPrefs: 10 }
  ] }];
  const rows = Object.fromEntries(buildPartySummary(/** @type {any} */ (results)).map((r) => [r.partyId, r.colour]));
  assert.equal(rows['dup'], '#d46a4c');
  assert.equal(rows['alliance'], '#f6cb2f');
  assert.equal(rows['workers-party'], '#930c1a');
});

test('fix 1: an id the registry does not colour falls back to its name, then to its files, then to neutral', () => {
  assert.equal(summaryPartyColour({ partyId: 'not-a-party', party: 'DUP' }), '#d46a4c', 'the short-name palette');
  assert.equal(summaryPartyColour({ partyId: 'not-a-party', party: 'Nobody', labels: ['SDLP'] }), '#2aa82c', 'a label as printed');
  assert.equal(summaryPartyColour({ partyId: 'not-a-party', party: 'Nobody' }, new Map([['#888888', 9], ['#123456', 2]])), '#123456', 'the files, placeholders aside');
  assert.equal(summaryPartyColour({ party: 'Nobody' }), NEUTRAL_PARTY_COLOUR);
});

// ------------------------------------------------------------------ 3. versioned modules, reload

test('fix 3: a dynamic import with a literal path is an import; a JSDoc type is not', () => {
  const source = [
    "const VIEWS = { home: () => import('./views/home.js') };",
    "/** @typedef {import('./lib/route.js').Route} Route */",
    "const x = /** @type {import('./lib/api.js').Row} */ (y);",
    " *   & { results?: import('../core.mjs').Result[] }",
    "import('./lib/party-links.js').then((m) => m.go());",
    "obj.import('./not-a-module.js');",
  ].join('\n');
  assert.deepEqual(importsOf(source), ['./views/home.js', './lib/party-links.js']);
});

test('fix 3: the Elections page versions every module its views reach, and its entry script', () => {
  const html = readFileSync('site/apps/elections/index.html', 'utf8');
  const { entry, map } = pageParts(html);
  assert.equal(entry, '/apps/elections/app.js');
  assert.ok(map);
  const graph = moduleGraph('/apps/elections/app.js');
  for (const path of ['/apps/elections/views/election.js', '/apps/elections/views/home.js', '/pkg/registries/src/browser/election-group-lists.mjs']) {
    assert.ok(graph.has(path), `${path} is in the module graph`);
    assert.equal(map[path], `${path}?v=${token(path.slice(1))}`, `${path} is versioned by the import map`);
  }
  assert.ok(html.includes(`src="/apps/elections/app.js?v=${token('apps/elections/app.js')}"`), 'the entry script carries its token');
  assert.match(html, /href="\/build\/elections\.css\?v=[0-9a-f]{12}"/);
});

test('fix 3: the failure panel says the site was updated after a deploy, and offers a reload', () => {
  const stale = new SyntaxError("The requested module '../../../pkg/registries/src/browser/election-group-lists.mjs' does not provide an export named 'UNDER_REVIEW_TEXT'");
  assert.ok(isStaleModuleError(stale));
  assert.ok(isStaleModuleError(new TypeError('Failed to fetch dynamically imported module: https://x/apps/elections/views/election.js')));
  assert.ok(!isStaleModuleError(new Error('HTTP 500')));
  const html = failureHtml(stale, esc);
  assert.ok(html.includes(esc(FAILURE_TEXT.updated)) && !html.includes('UNDER_REVIEW_TEXT'));
  assert.match(html, /<button type="button" class="cg-button" data-reload>Reload the page<\/button>/);
  assert.ok(failureHtml(new Error('HTTP 500 <b>'), esc).includes('HTTP 500 &lt;b&gt;'), 'any other error is shown, escaped');
});

// ------------------------------------------------------------------ 2. "On the map"

test('fix 2: an election layer id in the map\'s form or the accent-folded one names the election', async () => {
  const { electionLayerId, isElectionLayerId } = await import('@civgraph/map/election/layer-id.mjs');
  const dail = { body: 'Dáil Éireann', date: '2024-11-29' };
  assert.equal(electionLayerId(dail), 'election-dil-ireann-2024-11-29', 'the map writes what it always wrote');
  assert.ok(isElectionLayerId(dail, 'election-dil-ireann-2024-11-29'));
  assert.ok(isElectionLayerId(dail, 'election-dail-eireann-2024-11-29'), 'Browse and the records link with this');
  assert.ok(!isElectionLayerId(dail, 'election-dail-eireann-2020-02-08'));
  const ni = { body: 'Northern Ireland Assembly', date: '2022-05-05' };
  assert.equal(electionLayerId(ni), 'election-northern-ireland-assembly-2022-05-05');
  assert.ok(isElectionLayerId(ni, 'election-northern-ireland-assembly-2022-05-05'));
  assert.equal(electionLayerId({ body: '', date: '2022-05-05' }), '');
});

// ------------------------------------------------------------------ 4. one party, one name

test('fix 4: the area page counts a candidacy under its party id and shows the registry name, the label as printed beside it', async () => {
  const { contestModel, partyKeyFor } = await import('../../site/apps/elections/lib/area.js');
  const cand = (/** @type {string} */ name, /** @type {string} */ party, /** @type {string | null} */ partyId, /** @type {string | null} */ partyName) => ({ name, party, partyId, partyName, elected: true, firstPrefs: 100 });
  const m = contestModel(/** @type {any} */ ({ contestStatus: 'contested', seatsTotal: 3, candidates: [
    cand('A', 'Non party/Independent', 'independent', 'Independent'),
    cand('B', 'Non-party', 'independent', 'Independent'),
    cand('C', 'Lab.', 'irish-labour', 'Irish Labour'),
  ] }), partyKeyFor({}));
  assert.deepEqual(m.candidates.map((c) => [c.party, c.printed, c.partyKey]), [
    ['Independent', 'Non party/Independent', 'independent'], ['Independent', 'Non-party', 'independent'], ['Irish Labour', 'Lab.', 'irish-labour']]);
  assert.deepEqual(m.parties.map((p) => [p.key, p.label, p.seats]).sort(), [['independent', 'Independent', 2], ['irish-labour', 'Irish Labour', 1]]);
  // A record without party ids (an older build) keeps the label, as before.
  const old = contestModel(/** @type {any} */ ({ contestStatus: 'contested', candidates: [{ name: 'D', party: 'DUP', elected: true }] }), partyKeyFor({ dup: 'dup' }));
  assert.equal(old.candidates[0]?.party, 'DUP');
});

test('fix 4: a person\'s career names the party, with the label as printed where it differs', async () => {
  const { careerRows } = await import('../../site/apps/elections/lib/career.js');
  const { asPrintedHtml } = await import('../../site/apps/elections/lib/party.js');
  const rows = careerRows(/** @type {any} */ ([
    { date: '1970-04-16', electionKey: 'k1', contest: 'Bannside', party: 'Protestant Unionist', partyName: 'Protestant Unionist Party', elected: true },
    { date: '1973-06-28', electionKey: 'k2', contest: 'North Antrim', party: 'DUP', partyName: 'Democratic Unionist Party', elected: true },
    { date: '1975-05-01', electionKey: 'k3', contest: 'North Antrim', party: 'DUP', elected: true },
  ]));
  assert.deepEqual(rows.map((r) => r.party), ['Protestant Unionist Party', 'Democratic Unionist Party', 'DUP']);
  assert.match(asPrintedHtml(rows[1]?.party, rows[1]?.printed, esc), /as printed: DUP/);
});

test('fix 4: the pivot\'s Party filter lists parties by id under their names; an old ballot-label filter still applies', async () => {
  const { PARTY_LIST_SQL, stateFromQuery, queryFromState, whereSql } = await import('../../site/apps/elections/lib/pivot.js');
  assert.match(PARTY_LIST_SQL, /SELECT party_slug AS p, first\(party_name ORDER BY n DESC, party_name\) AS name/);
  const s = stateFromQuery(new URLSearchParams('f.pf=dup&f.pf=uup'));
  assert.equal(whereSql(s), "WHERE party_slug IN ('dup', 'uup')");
  assert.match(queryFromState(s), /f\.pf=dup&f\.pf=uup/);
  assert.equal(whereSql(stateFromQuery(new URLSearchParams('f.party=DUP'))), "WHERE party IN ('DUP')");
});

// ------------------------------------------------------------------ 5. the 1986 by-elections

test('fix 5: the fifteen contests of 23 January 1986 are by-elections, not a general election', async () => {
  const { canonicalElectionTitle, isElectionByElectionScope } = await import('../../scripts/lib/election-names.mjs');
  const seats = ['East Antrim', 'East Belfast', 'East Londonderry', 'Fermanagh and South Tyrone', 'Lagan Valley', 'Mid Ulster', 'Newry and Armagh',
    'North Antrim', 'North Belfast', 'North Down', 'South Antrim', 'South Belfast', 'South Down', 'Strangford', 'Upper Bann'];
  const scope = { body: 'House of Commons of the United Kingdom', bodySlug: 'house-of-commons-of-the-united-kingdom', date: '1986-01-23', constituencies: seats };
  assert.ok(isElectionByElectionScope(scope));
  assert.equal(canonicalElectionTitle(scope), '1986 Northern Ireland by-elections');
  const general = { ...scope, date: '1987-06-11', constituencies: [...seats, 'Foyle', 'West Belfast'] };
  assert.ok(!isElectionByElectionScope(general));
  assert.equal(canonicalElectionTitle(general), '1987 UK general election in Northern Ireland');
});

// ------------------------------------------------------------------ 6. the 1996 Forum's lists

test('fix 6: a list contest shows each list\'s seats and members; a list with no seat is not elected, whatever its flag', async () => {
  const { countSheet, listContestRows } = await import('../../site/apps/elections/lib/count.js');
  const candidates = [
    { name: 'Sinn Féin list', party: 'Sinn Féin', partyName: 'Sinn Féin', firstPrefs: 2579, elected: true, seats: 0 },
    { name: 'DUP list', party: 'DUP', partyName: 'Democratic Unionist Party', firstPrefs: 16448, elected: true, seats: 2 },
    { name: 'SDLP list', party: 'SDLP', partyName: 'Social Democratic and Labour Party', firstPrefs: 7185, elected: true, seats: 1 },
  ];
  const forum = { rows: [
    { party: 'DUP', list_candidates: [
      { rank: 2, name: 'Ian Paisley Jr', person_id: 58794, is_exact_outcome_elected: true },
      { rank: 1, name: 'Ian Paisley', person_id: 48601, is_exact_outcome_elected: true },
      { rank: 3, name: 'Gardiner Kane', person_id: 31603, is_exact_outcome_elected: false }] },
    { party: 'SDLP', list_candidates: [{ rank: 1, name: 'Sean Farren', person_id: 39111, counted_as_elected: true }] },
    { party: 'Sinn Féin', list_candidates: [{ rank: 1, name: 'James McCarry', person_id: 96132, is_exact_outcome_elected: false }] },
  ] };
  const rows = listContestRows(candidates, forum);
  assert.deepEqual(rows.map((r) => [r.party, r.seats, r.members.map((m) => m.name)]), [
    ['Democratic Unionist Party', 2, ['Ian Paisley', 'Ian Paisley Jr']],
    ['Social Democratic and Labour Party', 1, ['Sean Farren']],
    ['Sinn Féin', 0, []],
  ]);
  assert.equal(rows[0]?.members[0]?.personId, '48601');
  assert.equal(rows[0]?.partyAsPrinted, 'DUP');
  assert.equal(Math.round(Number(rows[0]?.share)), 63);
  // No STV note on a list contest; an STV contest of the same body keeps its note.
  const body = { bodySlug: 'northern-ireland-forum-for-political-dialogue', name: 'North Antrim' };
  assert.equal(countSheet(candidates, { ...body, votingSystem: 'party-list-dhondt' }).ntNote, null);
  assert.equal(countSheet([], { bodySlug: 'northern-ireland-assembly', votingSystem: 'stv-gregory', name: 'North Antrim' }).ntNote, 'ni');
});

// ------------------------------------------------------------------ 7. the exclusion count

test('fix 7: an exclusion is badged at the count whose column passes the votes on, "N of M"', async () => {
  const { exclusionShownAt } = await import('@civgraph/core/stv-stages.mjs');
  assert.equal(exclusionShownAt(1, [1, 2, 3, 11]), 2, 'lowest after count 1: count 2 passes the votes on');
  assert.equal(exclusionShownAt(3, [1, 2, 3, 5]), 5, 'the next count the sheet has');
  assert.equal(exclusionShownAt(4, [1, 2, 3, 4]), 4, 'no count follows: the count itself');
  assert.equal(exclusionShownAt(null, [1, 2]), null);
  const { COUNT_WORD_TEXT, fill } = await import('../../site/apps/elections/lib/stv.js');
  assert.equal(fill(COUNT_WORD_TEXT.count.excludedBadge, { count: 2, total: 11 }), 'Excluded Count 2 of 11');
  assert.equal(fill(COUNT_WORD_TEXT.stage.excludedBadge, { count: 3, total: 6 }), 'Excluded Stage 3 of 6');
});

// ------------------------------------------------------------------ 8. the leftovers

test('the spelling goes by the body: "bye-election", and "by-election" for the United Kingdom and Northern Ireland (Phelim Birch, 21 Dec 2026)', async () => {
  const { byeElectionWord, spellByeElection } = await import('@civgraph/core/bye-election.mjs');
  for (const body of ['Dáil Éireann', 'dail-eireann', 'dail-eireann__1956-04-30', 'Seanad Éireann', 'seanad-eireann', 'Irish House of Commons', 'irish-house-of-commons__1798-01-01']) assert.equal(byeElectionWord(body), 'bye-election', body);
  for (const body of ['House of Commons of the United Kingdom', 'parliament-of-northern-ireland', 'Belfast County Borough Council', 'northern-ireland-assembly__1983-04-20', '', null]) assert.equal(byeElectionWord(body), 'by-election', String(body));
  assert.equal(spellByeElection('Elected at the bye-election of 2011', 'house-of-commons-of-the-united-kingdom'), 'Elected at the by-election of 2011');
  assert.equal(spellByeElection('1923 Dublin South by-election', 'dail-eireann'), '1923 Dublin South bye-election');
  assert.equal(spellByeElection('Bye-elections', 'northern-ireland-assembly'), 'By-elections');
  assert.equal(spellByeElection('Results by election', 'dail-eireann'), 'Results by election');
});

test('search reads the two spellings as one word', async () => {
  const { foldSearchText, slugify } = await import('@civgraph/core/format.js');
  assert.equal(foldSearchText('1923 Dublin South bye-election'), '1923 dublin south by-election');
  assert.equal(foldSearchText('Bye elections'), 'by elections');
  assert.equal(slugify('1923 bye-election'), '1923-bye-election', 'an address keeps the spelling it has');
});

test('fix 8: the census section starts hidden and stays hidden where nothing is held', async () => {
  const { areaContextSection } = await import('../../site/apps/elections/views/area-context.js');
  assert.match(areaContextSection(), /<section [^>]*data-el-census hidden>/);
});

test('fix 8: the by-elections Body filter lists bodies, then each body\'s councils, then the other councils', async () => {
  const { bodyGroups, bodyOptions } = await import('../../site/apps/elections/lib/byelections.js');
  const table = /** @type {any} */ ({
    units: {
      'dail-eireann': { name: 'Dáil Éireann', body: 'dail-eireann', bodyName: 'Dáil Éireann', council: false },
      'ie-2014-carlow': { name: 'Carlow', body: 'ireland-local', bodyName: 'Local Authorities of Ireland', council: true },
      'ni-1973-antrim': { name: 'Antrim', body: 'local-government', bodyName: 'Local Government Districts', council: true },
      'armagh-county-council': { name: 'Armagh County Council', body: 'armagh-county-council', bodyName: 'Armagh County Council', council: true },
    },
    rows: ['dail-eireann', 'ie-2014-carlow', 'ni-1973-antrim', 'armagh-county-council', 'dail-eireann'].map((unit) => ({ unit })),
  });
  const groups = bodyGroups(bodyOptions(table));
  assert.deepEqual(groups.map((g) => [g.group, g.options.map((o) => `${o.name} (${o.count})`)]), [
    ['', ['Dáil Éireann (2)']],
    ['Local Authorities of Ireland', ['Carlow (1)']],
    ['Local Government Districts', ['Antrim (1)']],
    ['councils', ['Armagh County Council (1)']],
  ]);
});

test('fix 8: the home page lists the latest general election of each body, not twelve of a few', async () => {
  const { latestPerBody } = await import('../../site/apps/elections/lib/body-list.js');
  const e = (/** @type {string} */ bodySlug, /** @type {string} */ date, kind = 'general', contestType = 'election') => /** @type {any} */ ({ key: `${bodySlug}__${date}`, bodySlug, date, kind, contestType });
  const all = [e('seanad-eireann', '2025-01-29'), e('seanad-eireann', '2025-01-30'), e('dail-eireann', '2024-11-29'), e('dail-eireann', '2020-02-08'),
    e('dail-eireann', '2025-05-01', 'by-election'), e('ireland-referendum', '2024-03-08', 'general', 'referendum'), e('fianna-fail-leadership', '2025-06-01')];
  const groupOf = (/** @type {string} */ s) => (/leadership/.test(s) ? 'Party contests' : 'Parliaments');
  assert.deepEqual(latestPerBody(all, groupOf, ['Parliaments']).map((x) => x.key), ['seanad-eireann__2025-01-30', 'dail-eireann__2024-11-29']);
});

// ------------------------------------------------------------------ 9. the pickers

test('fix 9: the map and the swingometer list only bodies where they mean something', async () => {
  const { fitsTool, toolBodySlugs } = await import('../../site/apps/elections/lib/body-list.js');
  const stats = (/** @type {Partial<import('../../site/apps/elections/lib/body-list.js').ToolStats>} */ s) => ({ generalElections: 5, votedElections: 5, maxContests: 18, maxSeats: 90, mapped: true, ...s });
  // One area: the presidency, a mayoralty, a single all-NI poll.
  for (const one of [stats({ maxContests: 1, maxSeats: 1 }), stats({ maxContests: 1, maxSeats: 3 })]) {
    assert.equal(fitsTool('map', one), false);
    assert.equal(fitsTool('swing', one), false);
  }
  // A council's aldermanic polls are on the council's own map.
  assert.equal(fitsTool('map', stats({ aldermen: true })), false);
  assert.equal(fitsTool('swing', stats({ aldermen: true })), false);
  assert.equal(fitsTool('compare', stats({ aldermen: true })), true);
  assert.equal(fitsTool('map', stats({})), true);
  const allowed = toolBodySlugs('map', [{ slug: 'ireland-president', tools: stats({ maxContests: 1, maxSeats: 1 }) }, { slug: 'dail-eireann', tools: stats({}) },
    { slug: 'belfast-county-borough-council-aldermen', tools: stats({ maxContests: 15, aldermen: true }) }]);
  assert.deepEqual([...(allowed || [])], ['dail-eireann']);
});

// ------------------------------------------------------------------ 10. sources, strongest first

test('fix 10: a contest lists its sources strongest first: official, book, then results websites', async () => {
  const { strongestFirst } = await import('../../site/apps/elections/lib/source-words.js');
  const list = [
    { url: 'https://electionsireland.org/x', kind: null, checked: 0 },
    { url: 'https://example.org/wiki', kind: 'web', checked: 1 },
    { url: 'https://www.oireachtas.ie/book', kind: 'official', checked: 0 },
    { url: 'book', kind: 'book', checked: 1 },
    { url: 'ark-unchecked', kind: 'results-compilation', checked: 0 },
    { url: 'ark-checked', kind: 'results-compilation', checked: 1 },
  ];
  assert.deepEqual(strongestFirst(list).map((c) => c.url), ['https://www.oireachtas.ie/book', 'book', 'ark-checked', 'ark-unchecked', 'https://example.org/wiki', 'https://electionsireland.org/x']);
});
