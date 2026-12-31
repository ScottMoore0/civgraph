/**
 * A person's election results page, /browse/persons/<slug>/results (packages/api/src/pages/browse-page.js,
 * packages/api/src/pages/person.js loadPersonResults, packages/ui/src/templates/records/person-results.js):
 * every candidacy, 50 a page, with the stage, the party and name as printed, server-rendered.
 *
 * D1 is node:sqlite built from the records migrations and filled through the loader's own writer,
 * so the page's SQL really runs against the tables production has.
 *
 *   node --test person-results.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';
import { resetDatasetVersionCache } from '@civgraph/api/respond.js';
import { migrationFiles, TableWriter, transaction } from '@civgraph/loader/db.mjs';
import { toD1 } from '@civgraph/storage/store.js';
import { openSqlite } from '@civgraph/storage/node';
import { personResultsPath, resultPartyAsPrinted, resultStage } from '@civgraph/ui/templates/records/person-results.js';

const PERSON = {
  id: '9001',
  slug: 'george-m-manus-9001',
  title: 'George McManus',
  name: 'George McManus',
  elections: [{ key: 'northern-ireland-assembly__1982-10-20', constituency: 'Area 00', share: 20.84 }],
};
const KEY = 'northern-ireland-assembly__1982-10-20';

function database() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of migrationFiles()) sqlite.exec(readFileSync(file, 'utf8'));
  transaction(sqlite, () => {
    new TableWriter(sqlite, 'person_cards').add({ slug: PERSON.slug, id: PERSON.id, title: PERSON.title, title_norm: 'george mcmanus', key_norm: 'george-m-manus', search_norm: 'george mcmanus', ord: 0, card: JSON.stringify(PERSON) });
    new TableWriter(sqlite, 'r_elections').add({ key: KEY, slug: 'northern-ireland-assembly-1982-10-20', body_slug: 'northern-ireland-assembly', display_title: '1982 Assembly election', body: 'Northern Ireland Assembly', date: '1982-10-20', voting_system: 'stv', ord: 0, meta: '{}' });
    const k = new TableWriter(sqlite, 'contests');
    const c = new TableWriter(sqlite, 'candidacies');
    // 60 contests, so the results run to two pages of 50.
    for (let seq = 0; seq < 60; seq += 1) {
      const name = `Area ${String(seq).padStart(2, '0')}`;
      k.add({ election_key: KEY, seq, name, slug: name.toLowerCase().replace(' ', '-'), meta: '{}' });
      c.add({
        election_key: KEY, contest_seq: seq, ord: 0, person_id: PERSON.id, name: 'George McManus',
        name_as_printed: seq === 0 ? "George M'Manus" : 'George McManus',
        party_label: 'No party recorded', party_as_printed: seq === 0 ? 'Ind. U.' : null,
        first_prefs: seq === 1 ? null : 1366, elected: seq === 0 || seq === 1 ? 1 : 0, elected_at: seq === 0 ? 2 : null,
        excluded: seq === 2 ? 1 : 0, excluded_at: seq === 2 ? 3 : null, status: seq === 1 ? 'Elected unopposed' : null,
        unopposed: seq === 1 ? 1 : 0, meta: '{}',
      });
    }
    // The first and third contests had five stages.
    const r = new TableWriter(sqlite, 'r_counts');
    for (const seq of [0, 2]) for (let n = 1; n <= 5; n += 1) r.add({ election_key: KEY, contest_seq: seq, ord: n - 1, count_number: n, total_votes: 100 });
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
const rowsOf = (html) => [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1].replace(/<\/t[hd]>\s*<t[hd][^>]*>/g, ' | ').replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").trim());

test('the results page: every candidacy with its stage, party and name as printed, the share and result', async () => {
  const res = await get(`${PERSON.slug}/results`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<title>George McManus: election results – Civgraph<\/title>/);
  assert.ok(html.includes(`<link rel="canonical" href="https://civgraph.net/browse/persons/${PERSON.slug}/results">`));
  assert.ok(!html.includes('noindex'), 'indexed as the rest of Browse');
  assert.ok(html.includes('<h1>George McManus: election results</h1>'));
  assert.ok(html.includes('60 contests'));
  assert.ok(html.includes(`href="/browse/persons/${PERSON.slug}"`), 'links back to the person');
  const rows = rowsOf(html);
  assert.equal(rows.length, 51, 'a header row and 50 rows');
  assert.equal(rows[0], 'Date | Election | Body | Area | Party as printed | Votes | % | Stage | Result');
  assert.equal(rows[1], "20 October 1982 | 1982 Assembly election | Northern Ireland Assembly | Area 00 (as printed: George M'Manus) | Ind. U. | 1,366 | 20.8% | Elected Stage 2 | Elected");
  assert.equal(rows[2], '20 October 1982 | 1982 Assembly election | Northern Ireland Assembly | Area 01 |  | Unopposed |  |  | Elected unopposed');
  assert.equal(rows[3], '20 October 1982 | 1982 Assembly election | Northern Ireland Assembly | Area 02 |  | 1,366 |  | Excluded Stage 4 of 5 | Not elected');
  assert.ok(html.includes('1–50 of 60'));
  assert.ok(html.includes(`<a href="/browse/persons/${PERSON.slug}/results?page=2" rel="next">Next</a>`));
});

test('page 2, a page past the end, a bad page number, another id, a missing person', async () => {
  const two = await get(`${PERSON.slug}/results?page=2`);
  assert.equal(two.status, 200);
  const html = await two.text();
  assert.equal(rowsOf(html).length, 11, 'a header row and the last 10');
  assert.ok(html.includes(`<link rel="canonical" href="https://civgraph.net/browse/persons/${PERSON.slug}/results?page=2">`));
  assert.ok(html.includes(`<a href="/browse/persons/${PERSON.slug}/results" rel="prev">Previous</a>`));
  assert.equal((await get(`${PERSON.slug}/results?page=3`)).status, 404);
  assert.equal((await get(`${PERSON.slug}/results?page=x`)).status, 404);
  const byId = await get(`${PERSON.id}/results?page=2`);
  assert.equal(byId.status, 301);
  assert.equal(byId.headers.get('location'), `https://civgraph.net/browse/persons/${PERSON.slug}/results?page=2`);
  assert.equal((await get('nobody-1/results')).status, 404);
  // The person's own page is untouched by the route.
  assert.equal((await get(PERSON.slug)).status, 200);
});

test('without a database the reader is sent to the person page', async () => {
  resetDatasetVersionCache();
  const request = new Request(`https://civgraph.net/browse/persons/${PERSON.slug}/results`);
  const res = await browsePageHandler('persons')({ request, env: { ASSETS } });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), `https://civgraph.net/browse/persons/${PERSON.slug}`);
});

/** A contest of the records with its counts: [name, elected at, excluded at, [count, total, transfer][]]. */
const CONTESTS = [
  // Galway, 27 August 1923: counts 1, 2, 3, 4, 15 and 19 are held (the numbers are its own, the votes simplified).
  { key: 'dail-eireann__1923-08-27', body: 'dail-eireann', name: 'Galway', word: 'Count', quota: 1000, candidates: [
    ['Pádraic Ó Máille', 1, null, [[1, 1200, 0], [2, 1000, -200], [3, 1000, 0], [4, 1000, 0], [15, 1000, 0], [19, 1000, 0]]],
    ['Martin Egan', null, 4, [[1, 300, 0], [2, 350, 50], [3, 360, 10], [4, 370, 10], [15, 0, -370]]],
    ['Thomas Sloyan', null, 4, [[1, 250, 0], [2, 300, 50], [3, 310, 10], [4, 320, 10], [15, 0, -320]]],
    ['George Nicolls', 19, null, [[1, 600, 0], [2, 650, 50], [3, 660, 10], [4, 670, 10], [15, 900, 230], [19, 990, 90]]],
  ] },
  // An ordinary council contest: every stage held (Antrim Area A, 30 May 1973; three of its candidates).
  { key: 'local-government-local-government-districts__1973-05-30', body: 'local-government-local-government-districts', name: 'Antrim Area A', word: 'Stage', quota: 771, candidates: [
    ['Stewart Dunlop', 3, null, [[1, 748, 0], [2, 756, 8], [3, 836, 80], [4, 771, -65], [5, 771, 0]]],
    ['John Blakeley', null, 2, [[1, 410, 0], [2, 423, 13], [3, 0, -423]]],
    ['John Heffron', 5, null, [[1, 584, 0], [2, 632, 48], [3, 634, 2], [4, 634.81, 0.81], [5, 939.81, 305]]],
  ] },
];

test('a person\'s results page and the contest page give one number, though the counts held skip some', async () => {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of migrationFiles()) sqlite.exec(readFileSync(file, 'utf8'));
  transaction(sqlite, () => {
    const [cards, elections, contests, candidacies, counts] = ['person_cards', 'r_elections', 'contests', 'candidacies', 'r_counts'].map((t) => new TableWriter(sqlite, t));
    let id = 0;
    for (const k of CONTESTS) {
      elections.add({ key: k.key, slug: k.key.replace('__', '-'), body_slug: k.body, display_title: k.name, body: k.body, date: k.key.slice(-10), kind: 'general', voting_system: 'stv-hare', meta: JSON.stringify({ bodySlug: k.body }), ord: id });
      contests.add({ election_key: k.key, seq: 0, name: k.name, slug: k.name.toLowerCase().replaceAll(' ', '-'), quota: k.quota, meta: '{}' });
      let row = 0;
      k.candidates.forEach(([name, electedAt, excludedAt, stages], ord) => {
        id += 1;
        const slug = `person-${id}`;
        cards.add({ slug, id: String(id), title: name, title_norm: name, key_norm: slug, search_norm: name, ord: id, card: JSON.stringify({ id: String(id), slug, title: name, name, elections: [] }) });
        candidacies.add({ election_key: k.key, contest_seq: 0, ord, person_id: String(id), name, party_label: 'Independent', first_prefs: stages[0][1], elected: electedAt ? 1 : 0, elected_at: electedAt, excluded: excludedAt ? 1 : 0, excluded_at: excludedAt, status: electedAt ? 'Elected' : 'Excluded', meta: '{}' });
        for (const [n, total, transfers] of stages) { counts.add({ election_key: k.key, contest_seq: 0, ord: row, candidacy_ord: ord, count_number: n, total_votes: total, transfers }); row += 1; }
      });
    }
  });
  const page = async (type, rest) => {
    resetDatasetVersionCache();
    const res = await browsePageHandler(type)({ request: new Request(`https://civgraph.net/browse/${type}/${rest}`), env: { ELECTIONS_DB: toD1(openSqlite(sqlite)), ASSETS } });
    assert.equal(res.status, 200, rest);
    return res.text();
  };
  const want = { 'Martin Egan': 'Excluded Count 15 of 19', 'Thomas Sloyan': 'Excluded Count 15 of 19', 'George Nicolls': 'Elected Count 19', 'John Blakeley': 'Excluded Stage 3 of 5', 'Stewart Dunlop': 'Elected Stage 3' };
  let id = 0;
  for (const k of CONTESTS) {
    const contest = rowsOf(await page('elections', `${k.key.replace('__', '-')}-${k.name.toLowerCase().replaceAll(' ', '-')}`));
    for (const [name] of k.candidates) {
      id += 1;
      const stage = rowsOf(await page('persons', `person-${id}/results`))[1].split(' | ')[7];
      assert.ok(stage.includes(k.word), `${name}: ${stage}`);
      if (want[name]) assert.equal(stage, want[name]);
      assert.ok(contest.some((r) => r.includes(name) && r.includes(stage)), `${name}: the contest page says ${stage}`);
    }
  }
});

test('the pure parts: the address, the stage words, the party as printed', () => {
  assert.equal(personResultsPath('a-1'), '/browse/persons/a-1/results');
  assert.equal(personResultsPath('a-1', 3), '/browse/persons/a-1/results?page=3');
  // One stage: no stage shown. Irish bodies count, NI ones stage.
  assert.equal(resultStage({ electionKey: 'x', countNumbers: '[1]', elected: 1, electedAt: 1 }), '');
  assert.equal(resultStage({ electionKey: 'x', bodySlug: 'dail-eireann', contest: 'Cork Borough', countNumbers: '[1,2,3,4,5,6,7,8,9]', elected: 1, electedAt: 4 }), 'Elected Count 4');
  assert.equal(resultStage({ electionKey: 'x', bodySlug: 'northern-ireland-assembly', contest: 'Strangford', countNumbers: '[1,2,3,4,5,6,7,8,9]', elected: 0, excluded: 1, excludedAt: 2 }), 'Excluded Stage 3 of 9');
  assert.equal(resultStage({ electionKey: 'x', bodySlug: 'dail-eireann', countNumbers: '[1,2,3,4,5,6,7,8,9]', elected: 0, excluded: 0 }), '');
  // The counts' own numbers, in any order: Galway 1923 holds counts 1, 2, 3, 4, 15 and 19 (Martin Egan).
  assert.equal(resultStage({ electionKey: 'x', bodySlug: 'dail-eireann', contest: 'Galway', countNumbers: '[19,1,2,3,15,4]', elected: 0, excluded: 1, excludedAt: 4 }), 'Excluded Count 15 of 19');
  // No count held, only the order of election and exclusion (the Seanad of 1925): the source's own number.
  assert.equal(resultStage({ electionKey: 'x', bodySlug: 'seanad-eireann', countNumbers: '[1]', lastRecorded: 65, elected: 0, excluded: 1, excludedAt: 61 }), 'Excluded Count 61 of 65');
  assert.equal(resultPartyAsPrinted({ electionKey: 'x', ballotDescription: 'Sinn Féin', partyAsPrinted: 'SF', party: 'Sinn Féin' }), 'Sinn Féin');
  assert.equal(resultPartyAsPrinted({ electionKey: 'x', partyAsPrinted: 'Ind. U.', party: 'Independent Unionist' }), 'Ind. U.');
  assert.equal(resultPartyAsPrinted({ electionKey: 'x', party: 'Labour' }), 'Labour');
  assert.equal(resultPartyAsPrinted({ electionKey: 'x', party: 'No party recorded' }), '', 'nothing printed');
});
