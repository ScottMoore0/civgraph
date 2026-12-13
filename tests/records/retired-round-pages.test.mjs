// The round pages of the years whose pre-1973 council polls are all by-elections (owner's decision
// and redirect approval, 13 Dec 2026): each old address answers 301, a year with one by-election
// with that by-election's page, a year with several with the Elections list of that year's council
// by-elections. Read from the built records database; skipped when there is none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';
import { resetDatasetMemo } from '@civgraph/api/handlers/_records.js';
import { onRequestGet as electionsApi } from '@civgraph/api/handlers/elections/index.js';
import { onRequestGet as listsApi } from '@civgraph/api/handlers/lists/index.js';
import { context, d1, installCaches } from './d1-shim.mjs';

const DB = path.join(REPO_ROOT, 'tmp/records/civgraph-records.sqlite');
const built = existsSync(DB);
const BY_ELECTIONS = JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/elections/corrections/council-by-elections.json'), 'utf8'))
  .records.map((/** @type {{ electionKey: string }} */ record) => record.electionKey);

// The old addresses: the 19 years with no round, and the key the island's 1919 year had before.
const ONE = [['ireland-local-1919', 1919], ['ni-local-1919', 1919], ['ni-local-1940', 1940], ['ni-local-1953', 1953],
  ['ni-local-1956', 1956], ['ni-local-1965', 1965], ['ni-local-1966', 1966]];
const SEVERAL = [1921, 1935, 1950, 1951, 1954, 1957, 1959, 1960, 1968, 1969, 1970, 1971, 1972];

test('every retired round address answers 301: its one by-election, or the list of its by-elections', { skip: !built && 'no records build' }, async () => {
  const env = { ELECTIONS_DB: d1(DB) };
  const handler = browsePageHandler('elections');
  try {
    installCaches();
    resetDatasetMemo();
    const card = (/** @type {string} */ slug) => env.ELECTIONS_DB._db.prepare('SELECT slug FROM election_cards WHERE slug = ?').get(slug);
    const at = async (/** @type {string} */ slug) => {
      const response = await handler(/** @type {any} */ (context(`https://example.test/browse/elections/${slug}`, env)));
      return [response.status, response.headers.get('location')];
    };
    for (const [slug, year] of ONE) {
      const polls = BY_ELECTIONS.filter((key) => key.split('__')[1]?.startsWith(String(year)));
      assert.equal(polls.length, 1, `${year} has one by-election`);
      const target = String(polls[0]).replace('__', '-');
      assert.deepEqual(await at(String(slug)), [301, `https://example.test/browse/elections/${target}`], String(slug));
      assert.ok(card(target), `${target} has its Browse card`);
    }
    for (const year of SEVERAL) {
      const polls = BY_ELECTIONS.filter((key) => key.split('__')[1]?.startsWith(String(year)));
      assert.ok(polls.length > 1, `${year} has several by-elections`);
      assert.deepEqual(await at(`ni-local-${year}`),
        [301, `https://example.test/browse/#/elections?group=Northern%20Ireland%20councils%20before%201973&kind=by-election&from=${year}&to=${year}`], String(year));
    }
    // A year that keeps its round keeps its page.
    assert.ok(card('ni-local-1949'), 'ni-local-1949 has its Browse card');
    for (const [slug] of ONE) assert.equal(card(String(slug)), undefined, `${slug} has no card`);
    for (const year of SEVERAL) assert.equal(card(`ni-local-${year}`), undefined, `ni-local-${year} has no card`);
    // The list each years' address opens holds exactly that year's council by-elections.
    const rows = /** @type {{ y: number, n: number }[]} */ (env.ELECTIONS_DB._db.prepare(
      "SELECT year_from AS y, COUNT(*) AS n FROM browse_list_rows WHERE type = 'elections' AND grouping = 'Northern Ireland councils before 1973' AND kind = 'by-election' AND entry = 'election' GROUP BY year_from").all());
    for (const year of SEVERAL) {
      const polls = BY_ELECTIONS.filter((key) => key.split('__')[1]?.startsWith(String(year))).length;
      assert.equal(rows.find((row) => Number(row.y) === year)?.n, polls, `${year}: the list holds its ${polls} by-elections`);
    }
  } finally {
    env.ELECTIONS_DB._db.close();
  }
});

// The in-app gap (13 Dec 2026): the elections API answers an old round key with its one
// by-election's record, or with /_api/lists of its by-elections, and that list answers.
test('the elections API moves each retired round key to its by-election, or to a list that holds its by-elections', { skip: !built && 'no records build' }, async () => {
  const env = { ELECTIONS_DB: d1(DB) };
  try {
    installCaches();
    resetDatasetMemo();
    /** @param {string} url */
    const follow = async (url) => {
      const moved = await electionsApi(/** @type {any} */ (context(url, env)));
      assert.equal(moved.status, 301, url);
      return String(moved.headers.get('location'));
    };
    for (const [slug, year] of ONE) {
      const target = String(BY_ELECTIONS.find((key) => key.split('__')[1]?.startsWith(String(year)))).replace('__', '-');
      const location = await follow(`https://civgraph.net/_api/elections?view=record&slug=${slug}`);
      assert.equal(new URL(location).searchParams.get('slug'), target, String(slug));
      const record = await electionsApi(/** @type {any} */ (context(location, env)));
      assert.equal(record.status, 200, target);
      assert.ok((await record.json()).item, `${target} answers its record`);
    }
    for (const year of SEVERAL) {
      const location = await follow(`https://civgraph.net/_api/elections?view=record&key=ni-local__${year}`);
      assert.equal(new URL(location).pathname, '/_api/lists', String(year));
      const list = await listsApi(/** @type {any} */ (context(location, env)));
      assert.equal(list.status, 200, String(year));
      // The list as its Browse address shows it: the year's by-elections and their contests' results.
      const rows = /** @type {{ n: number }} */ (env.ELECTIONS_DB._db.prepare(
        "SELECT COUNT(*) AS n FROM browse_list_rows WHERE type = 'elections' AND grouping = 'Northern Ireland councils before 1973' AND kind = 'by-election' AND year_from = ?").get(year));
      const body = await list.json();
      assert.equal(body.total, Number(rows.n), `${year}: the list holds the year's by-elections and their results`);
      assert.ok(body.total >= BY_ELECTIONS.filter((key) => key.split('__')[1]?.startsWith(String(year))).length, String(year));
    }
  } finally {
    env.ELECTIONS_DB._db.close();
  }
});
