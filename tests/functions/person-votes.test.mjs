/**
 * A person's votes in the chamber, /browse/persons/<slug>/votes (packages/api/src/pages/browse-page.js,
 * packages/api/src/pages/person.js loadPersonDivisionVotes, packages/ui/src/templates/records/person-votes.js):
 * every division the person voted in, 50 a page, newest first, filtered by chamber and year,
 * server-rendered; and the words of the votes (packages/core/src/division-votes.mjs) and the
 * licences' attribution statements (packages/core/src/licence-rights.mjs).
 *
 * D1 is node:sqlite built from the records migrations and filled through the loader's own writer,
 * so the page's SQL really runs against the tables production has.
 *
 *   node --test person-votes.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';
import { resetDatasetVersionCache } from '@civgraph/api/respond.js';
import { loadPersonDivisionVotes } from '@civgraph/api/pages/person.js';
import { migrationFiles, TableWriter, transaction } from '@civgraph/loader/db.mjs';
import { toD1 } from '@civgraph/storage/store.js';
import { openSqlite } from '@civgraph/storage/node';
import { divisionQuestionText, divisionTotals, divisionVoteText } from '@civgraph/core/division-votes.mjs';
import { attributionStatement } from '@civgraph/core/licence-rights.mjs';
import { personVotesPath, votesFacetLists, votesQuery, votesTotal } from '@civgraph/ui/templates/records/person-votes.js';

const PERSON = { id: '9002', slug: 'mary-example-9002', title: 'Mary Example', name: 'Mary Example' };
const OTHER = { id: '9003', slug: 'no-votes-9003', title: 'No Votes', name: 'No Votes' };

const INDEX = {
  schemaVersion: 1,
  bodies: { dail: { label: 'Dáil Éireann' }, niassembly: { label: 'Northern Ireland Assembly' }, commons: { label: 'House of Commons' } },
  sources: [
    { body: 'dail', title: 'Houses of the Oireachtas Open Data: divisions', url: 'https://api.oireachtas.ie/', licence: 'Oireachtas (Open Data) PSI Licence', licenceUrl: 'https://www.oireachtas.ie/en/open-data/license/' },
    { body: 'commons', title: 'UK Parliament Commons Votes API', url: 'https://votes.parliament.uk/', licence: 'Open Parliament Licence v3.0', licenceUrl: 'https://www.parliament.uk/site-information/copyright-parliament/open-parliament-licence/' },
    { body: 'niassembly', title: 'Northern Ireland Assembly Open Data: divisions', url: 'https://data.niassembly.gov.uk/', licence: 'Open Government Licence v3.0', licenceUrl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/' },
  ],
  notes: ['House of Commons divisions hold only the votes of members for Irish (to 1922) and Northern Ireland (from 1922) constituencies.', 'A vote\'s party is the party the member was elected for.'],
};

function database() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of migrationFiles()) sqlite.exec(readFileSync(file, 'utf8'));
  transaction(sqlite, () => {
    const cards = new TableWriter(sqlite, 'person_cards');
    cards.add({ slug: PERSON.slug, id: PERSON.id, title: PERSON.title, title_norm: 'mary example', key_norm: 'mary-example', search_norm: 'mary example', ord: 0, card: JSON.stringify(PERSON) });
    cards.add({ slug: OTHER.slug, id: OTHER.id, title: OTHER.title, title_norm: 'no votes', key_norm: 'no-votes', search_norm: 'no votes', ord: 1, card: JSON.stringify(OTHER) });
    new TableWriter(sqlite, 'documents').add({ name: 'votes/index.json', body: JSON.stringify(INDEX) });
    const d = new TableWriter(sqlite, 'divisions');
    const v = new TableWriter(sqlite, 'division_votes');
    /** @param {string} id @param {Record<string, unknown>} record @param {unknown[]} entry */
    const division = (id, record, entry) => {
      d.add({ division_id: id, shard: 0, ord: 0, body: record.body, date: record.date, number: record.number ?? '', title: record.title ?? '', record: JSON.stringify({ ...record, votes: '$votes' }) });
      v.add({ division_id: id, ord: 0, person_id: String(entry[1]), vote: entry[2], party: entry[4], entry: JSON.stringify(entry) });
    };
    // 60 Dáil divisions: 30 in 2019 (vote_1 the latest) and 30 in 2018.
    for (let i = 0; i < 60; i += 1) {
      const year = i < 30 ? 2019 : 2018;
      const j = i % 30;
      const date = `${year}-${j < 28 ? '02' : '01'}-${String(28 - (j % 28)).padStart(2, '0')}`;
      division(`oireachtas:dail/32/${date}/vote_${i + 1}`, {
        body: 'dail', date, number: `vote_${i + 1}`, title: `Bill ${i + 1}: Second Stage`, question: i === 0 ? 'Question put: "That the Bill be now read a Second Time."' : 'Question put: ',
        result: 'Carried', ayes: '79', noes: '71', abstain: '0', source: 'Oireachtas Open Data API', sourceUrl: `https://data.oireachtas.ie/akn/ie/debateRecord/dail/${date}/debate/main`,
      }, ['Mary Example', Number(PERSON.id), i % 3 === 0 ? 'no' : 'aye', 0, 'Sinn Féin']);
    }
    // Three Assembly divisions in 2005, one an abstention.
    for (let i = 0; i < 3; i += 1) {
      division(`niassembly:${100 + i}`, {
        body: 'niassembly', date: `2005-03-0${i + 1}`, number: String(100 + i), title: `Motion ${i + 1}`, question: `Motion ${i + 1} [Mr A Member]`,
        result: 'The Motion Was Negatived', ayes: '25', noes: '28', abstain: i === 2 ? '2' : '0', source: 'NI Assembly Open Data (OGL v3)', sourceUrl: `https://data.niassembly.gov.uk/plenary.asmx/GetDivisionResult?documentId=${100 + i}`,
      }, ['Mary Example', Number(PERSON.id), i === 2 ? 'abstain' : 'aye', 0, 'Sinn Féin']);
    }
    // One Commons division told by her, its lobby not recorded, with an archive reference for a source.
    division('hansard:S5CV0005P0-01058', {
      body: 'commons', date: '1999-05-18', number: '', title: 'STAMPS.—DUTIES ON CONVEYANCES.', question: '', result: 'Ayes', ayes: '120', noes: '80', abstain: '',
      source: 'Hansard archive XML (Open Parliament Licence)', sourceUrl: 'hansard-archive:S5CV/S5CV0005P0.zip#S5CV0005P0-01058',
    }, ['Example, Mary', Number(PERSON.id), '', 1, 'Sinn Féin']);
    new TableWriter(sqlite, 'vote_persons').add({ person_id: PERSON.id, record: JSON.stringify({
      terms: [], titles: ['Bill 1: Second Stage'], columns: ['divisionId', 'date', 'body', 'titleIndex', 'vote', 'teller', 'result', 'partyMajority'],
      divisions: [['oireachtas:dail/32/2019-02-28/vote_1', '2019-02-28', 'dail', 0, 'no', 0, 'Carried', 'no']],
    }) });
  });
  return sqlite;
}

const DB = database();
const ASSETS = { async fetch() { return new Response('nf', { status: 404 }); } };

/** @param {string} rest  the path after /browse/persons/ */
async function get(rest, env = {}) {
  resetDatasetVersionCache();
  const request = new Request(`https://civgraph.net/browse/persons/${rest}`);
  return browsePageHandler('persons')({ request, env: { ELECTIONS_DB: toD1(openSqlite(DB)), ASSETS, ...env } });
}

/** The table's rows as text, cells joined by " | ". @param {string} html */
const rowsOf = (html) => [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1].replace(/<br>/g, ' / ').replace(/<\/t[hd]>\s*<t[hd][^>]*>/g, ' | ').replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim());

test('the votes page: every division with the vote in the chamber\'s words, the result and totals, the source', async () => {
  const res = await get(`${PERSON.slug}/votes`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<title>Mary Example: votes in the chamber – Civgraph<\/title>/);
  assert.ok(html.includes(`<link rel="canonical" href="https://civgraph.net/browse/persons/${PERSON.slug}/votes">`));
  assert.ok(!html.includes('noindex'), 'indexed as the rest of Browse');
  assert.ok(html.includes('<h1>Mary Example: votes in the chamber</h1>'));
  assert.ok(html.includes('64 votes in divisions'));
  assert.ok(html.includes(`href="/browse/persons/${PERSON.slug}"`), 'links back to the person');
  const rows = rowsOf(html);
  assert.equal(rows.length, 51, 'a header row and 50 rows');
  assert.equal(rows[0], 'Date | Chamber | Division | Vote | Result | Source');
  assert.equal(rows[1], '28 February 2019 | Dáil Éireann | Bill 1: Second Stage / Question put: "That the Bill be now read a Second Time." | Níl (No) | Carried / Tá 79, Níl 71 | Oireachtas Open Data API');
  assert.equal(rows[2], '27 February 2019 | Dáil Éireann | Bill 2: Second Stage | Tá (Aye) | Carried / Tá 79, Níl 71 | Oireachtas Open Data API');
  assert.ok(html.includes('<span lang="ga">Níl</span>'), 'the Irish word is marked as Irish');
  assert.ok(html.includes('href="/browse/#/divisions/oireachtas%3Adail%2F32%2F2019-02-28%2Fvote_1"'), 'the division links to its page');
  assert.ok(html.includes('href="https://data.oireachtas.ie/akn/ie/debateRecord/dail/2019-02-28/debate/main"'), 'the source links to the official record');
  assert.ok(html.includes('1–50 of 64'));
  assert.ok(html.includes(`<a href="/browse/persons/${PERSON.slug}/votes?page=2" rel="next">Next</a>`));
  // The filters, as links with their counts; the current one unlinked.
  assert.ok(html.includes('<span class="cg-badge" aria-current="true">All (64)</span>'));
  assert.ok(html.includes(`<a href="/browse/persons/${PERSON.slug}/votes?chamber=niassembly">Northern Ireland Assembly (3)</a>`));
  assert.ok(html.includes(`<a href="/browse/persons/${PERSON.slug}/votes?year=2018">2018 (30)</a>`));
  // Each chamber's source, its licence and the attribution statement the licence asks for.
  assert.ok(html.includes('Contains Oireachtas information licensed under the Oireachtas (Open Data) PSI Licence.'));
  assert.ok(html.includes('Contains Parliamentary information licensed under the Open Parliament Licence v3.0.'));
  assert.ok(html.includes('Contains public sector information licensed under the Open Government Licence v3.0.'));
  assert.ok(html.includes('href="https://www.oireachtas.ie/en/open-data/license/"'));
  assert.ok(html.includes('House of Commons divisions hold only the votes of members for Irish'), 'the Commons note');
  assert.ok(!html.includes('A vote&#39;s party'), 'a note on no chamber of hers is left out');
});

test('page 2 holds the older votes: the Assembly in its words, the Commons teller, a source with no web address', async () => {
  const res = await get(`${PERSON.slug}/votes?page=2`);
  assert.equal(res.status, 200);
  const html = await res.text();
  const rows = rowsOf(html);
  assert.equal(rows.length, 15, 'a header row and the last 14');
  assert.ok(html.includes(`<link rel="canonical" href="https://civgraph.net/browse/persons/${PERSON.slug}/votes?page=2">`));
  assert.ok(html.includes(`<a href="/browse/persons/${PERSON.slug}/votes" rel="prev">Previous</a>`));
  assert.equal(rows[11], '3 March 2005 | Northern Ireland Assembly | Motion 3 / Motion 3 [Mr A Member] | Abstained | The Motion Was Negatived / Ayes 25, Noes 28, Abstained 2 | NI Assembly Open Data (OGL v3)');
  assert.equal(rows[14], '18 May 1999 | House of Commons | STAMPS.—DUTIES ON CONVEYANCES. | Teller | Ayes / Ayes 120, Noes 80 | Hansard archive XML (Open Parliament Licence)');
  assert.ok(!html.includes('href="hansard-archive:'), 'an archive reference is not a link');
});

test('the filters: by chamber, by year, both; filtered pages are canonical to themselves and not indexed', async () => {
  const ni = await get(`${PERSON.slug}/votes?chamber=niassembly`);
  assert.equal(ni.status, 200);
  const html = await ni.text();
  assert.equal(rowsOf(html).length, 4);
  assert.ok(html.includes('<meta name="robots" content="noindex">'));
  assert.ok(html.includes(`<link rel="canonical" href="https://civgraph.net/browse/persons/${PERSON.slug}/votes?chamber=niassembly">`));
  assert.match(html, /<title>Mary Example: votes in the chamber \(Northern Ireland Assembly\) – Civgraph<\/title>/);
  // Only that chamber's source.
  assert.ok(html.includes('Open Government Licence v3.0.'));
  assert.ok(!html.includes('PSI Licence.'));
  const year = await get(`${PERSON.slug}/votes?chamber=dail&year=2018`);
  assert.equal(year.status, 200);
  const yearRows = rowsOf(await year.text());
  assert.equal(yearRows.length, 31);
  assert.ok(yearRows.slice(1).every((row) => row.includes('2018 | Dáil Éireann')));
  // A chamber or a year she never voted in, or a malformed one, is not a page.
  assert.equal((await get(`${PERSON.slug}/votes?chamber=seanad`)).status, 404);
  assert.equal((await get(`${PERSON.slug}/votes?chamber=niassembly&year=2019`)).status, 404);
  assert.equal((await get(`${PERSON.slug}/votes?year=19`)).status, 404);
  assert.equal((await get(`${PERSON.slug}/votes?chamber=Dail%20Eireann`)).status, 404);
});

test('a page past the end, a bad page number, another id, a missing person, a person with no votes', async () => {
  assert.equal((await get(`${PERSON.slug}/votes?page=3`)).status, 404);
  assert.equal((await get(`${PERSON.slug}/votes?page=0`)).status, 404);
  assert.equal((await get(`${PERSON.slug}/votes?page=x`)).status, 404);
  const byId = await get(`${PERSON.id}/votes?page=2`);
  assert.equal(byId.status, 301);
  assert.equal(byId.headers.get('location'), `https://civgraph.net/browse/persons/${PERSON.slug}/votes?page=2`);
  assert.equal((await get('nobody-1/votes')).status, 404);
  assert.equal((await get(`${OTHER.slug}/votes`)).status, 404);
});

test('the person page links to the votes page where the person has votes', async () => {
  const res = await get(PERSON.slug);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes(`<a href="/browse/persons/${PERSON.slug}/votes">Votes in the chamber</a>`));
  assert.ok(html.includes('<span lang="ga">Níl</span> (No)'), 'the latest votes in the Dáil\'s words');
  const other = await (await get(OTHER.slug)).text();
  assert.ok(!other.includes('/votes"'), 'no link for a person with no votes');
});

test('without a database, or with one that cannot answer, the reader is sent to the person page', async () => {
  resetDatasetVersionCache();
  const request = new Request(`https://civgraph.net/browse/persons/${PERSON.slug}/votes`);
  const res = await browsePageHandler('persons')({ request, env: { ASSETS } });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), `https://civgraph.net/browse/persons/${PERSON.slug}`);
  const empty = new DatabaseSync(':memory:');
  for (const file of migrationFiles()) empty.exec(readFileSync(file, 'utf8'));
  empty.exec('DROP TABLE division_votes');
  new TableWriter(empty, 'person_cards').add({ slug: PERSON.slug, id: PERSON.id, title: PERSON.title, title_norm: 'mary example', key_norm: 'mary-example', search_norm: 'mary example', ord: 0, card: JSON.stringify(PERSON) });
  const broken = await browsePageHandler('persons')({ request, env: { ELECTIONS_DB: toD1(openSqlite(empty)), ASSETS } });
  assert.equal(broken.status, 302);
});

test('one batch per page: the counts, the rows and the index together', async () => {
  let batches = 0;
  let singles = 0;
  const store = openSqlite(DB);
  const counting = { ...store, kind: store.kind, batch: (/** @type {any} */ s) => { batches += 1; return store.batch(s); }, first: (/** @type {any[]} */ ...a) => { singles += 1; return store.first(...a); }, all: (/** @type {any[]} */ ...a) => { singles += 1; return store.all(...a); } };
  const out = await loadPersonDivisionVotes(counting, PERSON.id, { page: 1, chamber: 'dail', year: 2019 });
  assert.equal(batches, 1);
  assert.equal(singles, 0);
  assert.equal(out.rows.length, 30);
  assert.deepEqual(out.facets.map((f) => `${f.body} ${f.year} ${f.n}`), ['dail 2019 30', 'dail 2018 30', 'niassembly 2005 3', 'commons 1999 1']);
  assert.equal(out.index?.bodies?.dail?.label, 'Dáil Éireann');
  assert.deepEqual(await loadPersonDivisionVotes(counting, 'not-a-number', { page: 1 }), { facets: [], rows: [], index: null });
});

test('the pure parts: the address, the query, the counts', () => {
  assert.equal(personVotesPath('a-1'), '/browse/persons/a-1/votes');
  assert.equal(personVotesPath('a-1', { page: 3 }), '/browse/persons/a-1/votes?page=3');
  assert.equal(personVotesPath('a-1', { chamber: 'dail', year: 2019, page: 2 }), '/browse/persons/a-1/votes?chamber=dail&year=2019&page=2');
  assert.deepEqual(votesQuery(new URLSearchParams('')), { filter: { chamber: '', year: null }, page: 1 });
  assert.deepEqual(votesQuery(new URLSearchParams('chamber=niassembly&year=2005&page=2')), { filter: { chamber: 'niassembly', year: 2005 }, page: 2 });
  assert.equal(votesQuery(new URLSearchParams('page=0')), null);
  assert.equal(votesQuery(new URLSearchParams('year=20055')), null);
  assert.equal(votesQuery(new URLSearchParams('chamber=DAIL')), null);
  const facets = [{ body: 'dail', year: 2019, n: 30 }, { body: 'dail', year: 2018, n: 30 }, { body: 'niassembly', year: 2018, n: 3 }];
  assert.equal(votesTotal(facets, { chamber: '', year: null }), 63);
  assert.equal(votesTotal(facets, { chamber: '', year: 2018 }), 33);
  assert.equal(votesTotal(facets, { chamber: 'niassembly', year: 2019 }), 0);
  assert.deepEqual(votesFacetLists(facets, { chamber: 'niassembly', year: null }), { chambers: [{ body: 'dail', n: 60 }, { body: 'niassembly', n: 3 }], years: [{ year: 2018, n: 3 }] });
});

test('a vote and the totals in the chamber\'s words; the question where it says more than a lead-in', () => {
  assert.deepEqual(divisionVoteText('dail', 'aye'), { word: 'Tá', lang: 'ga', english: 'Aye', teller: false });
  assert.deepEqual(divisionVoteText('seanad', 'abstain'), { word: 'Staon', lang: 'ga', english: 'Abstained', teller: false });
  assert.deepEqual(divisionVoteText('commons', 'no', 1), { word: 'No', lang: '', english: '', teller: true });
  assert.deepEqual(divisionVoteText('commons', '', 1), { word: 'Teller', lang: '', english: '', teller: true });
  assert.deepEqual(divisionVoteText('stormont', 'both'), { word: 'both', lang: '', english: '', teller: false }, 'an unknown vote as stored');
  assert.deepEqual(divisionTotals('dail', { ayes: '79', noes: '71', abstain: '0' }).map((t) => `${t.label} ${t.count}`), ['Tá 79', 'Níl 71']);
  assert.deepEqual(divisionTotals('niassembly', { ayes: '25', noes: '28', abstain: '2' }).map((t) => `${t.label} ${t.count}`), ['Ayes 25', 'Noes 28', 'Abstained 2']);
  assert.deepEqual(divisionTotals('stormont', { ayes: '9', noes: '13', abstain: '' }).map((t) => t.label), ['Ayes', 'Noes']);
  assert.deepEqual(divisionTotals('commons', {}), []);
  for (const lead of ['Question put: ', 'Question put.', 'Amendment put: ', 'Amendment again put: ', 'Motion put.', 'The Dáil divided: Tá, ', 'The Committee divided: Tá, ', '']) {
    assert.equal(divisionQuestionText('A Bill', lead), '', lead);
  }
  assert.equal(divisionQuestionText('Motion 3', 'Motion 3'), '', 'the title again');
  assert.equal(divisionQuestionText('Motion 3', 'Motion 3 [Mr A Member]'), 'Motion 3 [Mr A Member]');
  assert.equal(divisionQuestionText('', 'That those words be there inserted.'), 'That those words be there inserted.');
  assert.equal(attributionStatement('Oireachtas (Open Data) PSI Licence'), 'Contains Oireachtas information licensed under the Oireachtas (Open Data) PSI Licence.');
  assert.equal(attributionStatement('Open Parliament Licence v3.0'), 'Contains Parliamentary information licensed under the Open Parliament Licence v3.0.');
  assert.equal(attributionStatement('Open Government Licence v3.0'), 'Contains public sector information licensed under the Open Government Licence v3.0.');
  assert.equal(attributionStatement('Crown copyright expired'), '');
  assert.equal(attributionStatement(''), '');
});
