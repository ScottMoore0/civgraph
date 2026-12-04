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

test('the pure parts: the address, the stage words, the party as printed', () => {
  assert.equal(personResultsPath('a-1'), '/browse/persons/a-1/results');
  assert.equal(personResultsPath('a-1', 3), '/browse/persons/a-1/results?page=3');
  // One stage: no stage shown. Irish bodies count, NI ones stage.
  assert.equal(resultStage({ electionKey: 'x', stages: 1, elected: 1, electedAt: 1 }), '');
  assert.equal(resultStage({ electionKey: 'x', bodySlug: 'dail-eireann', contest: 'Cork Borough', stages: 9, elected: 1, electedAt: 4 }), 'Elected Count 4');
  assert.equal(resultStage({ electionKey: 'x', bodySlug: 'northern-ireland-assembly', contest: 'Strangford', stages: 9, elected: 0, excluded: 1, excludedAt: 2 }), 'Excluded Stage 3 of 9');
  assert.equal(resultStage({ electionKey: 'x', bodySlug: 'dail-eireann', stages: 9, elected: 0, excluded: 0 }), '');
  assert.equal(resultPartyAsPrinted({ electionKey: 'x', ballotDescription: 'Sinn Féin', partyAsPrinted: 'SF', party: 'Sinn Féin' }), 'Sinn Féin');
  assert.equal(resultPartyAsPrinted({ electionKey: 'x', partyAsPrinted: 'Ind. U.', party: 'Independent Unionist' }), 'Ind. U.');
  assert.equal(resultPartyAsPrinted({ electionKey: 'x', party: 'Labour' }), 'Labour');
  assert.equal(resultPartyAsPrinted({ electionKey: 'x', party: 'No party recorded' }), '', 'nothing printed');
});
