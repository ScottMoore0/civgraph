/**
 * A voting system is shown in words on every page, never by its id: the election page of the
 * Seanad's repeated ballots read "repeated-ballot" on the live site (29 Dec 2026).
 *
 * Every id the data can hold (the election-types registry, the election bodies' schema and
 * registry, the election files, the manifest builder's own answers and, where one is built, the
 * records database) is put through what each page writes: the server's election and body pages,
 * the Elections app's election and contest pages, and its pivot tables.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { toHtmlString } from '@civgraph/core/html.js';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { votingSystemIds } from '@civgraph/registries/election-types.mjs';
import { votingSystemNames, votingSystemWords } from '@civgraph/registries/browser/election-type-names.mjs';
import { bodyBody } from '@civgraph/ui/templates/records/body.js';
import { electionBody } from '@civgraph/ui/templates/records/election.js';
import * as served from '../../site/pkg/registries/src/browser/election-type-names.mjs';
import { kindName, systemName } from '../../site/apps/elections/lib/format.js';
import { pivotSql, stateFromQuery } from '../../site/apps/elections/lib/pivot.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
/** git grep's lines, none when it finds nothing. */
const grep = (...args) => {
  try { return execFileSync('git', ['grep', ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter(Boolean); } catch (error) {
    if (error.status === 1) return [];
    throw error;
  }
};
const DB = path.join(ROOT, 'tmp', 'records', 'civgraph-records.sqlite');

/** Every voting system id anything in the repository can give a page. */
async function idsInUse() {
  const ids = new Set(votingSystemIds(loadRegistry('election-types')));
  // the bodies' registry (a body's system, its contests' and its dates') and its schema
  for (const body of Object.values(loadRegistry('election-bodies').bodies)) {
    for (const id of [body.votingSystem, ...(body.contestVotingSystems || []).map((c) => c.votingSystem), ...Object.values(body.votingSystemsByDate || {})]) if (id) ids.add(id);
  }
  const schema = read('packages/registries/schemas/election-bodies.schema.json');
  for (const m of schema.matchAll(/"enum":\s*(\[[^\]]*"fptp"[^\]]*\])/g)) for (const id of JSON.parse(m[1])) ids.add(id);
  // the election files, and the manifest builder's answers for the bodies no registry names
  for (const line of grep('-ohE', '"votingSystem": *"[^"]*"', '--', 'data')) ids.add(JSON.parse(`{${line}}`).votingSystem);
  const builder = read('scripts/build/election-manifest/classify.mjs');
  const answers = builder.slice(builder.indexOf('function votingSystemForElection('));
  for (const m of answers.slice(0, answers.indexOf('\n}\n')).matchAll(/return [^;]*;/g)) for (const s of m[0].matchAll(/(?:return|[?:])\s*'([^']+)'/g)) ids.add(s[1]);
  if (existsSync(DB)) {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(DB, { readOnly: true });
    for (const row of db.prepare('SELECT DISTINCT voting_system AS id FROM r_elections WHERE voting_system IS NOT NULL').all()) ids.add(row.id);
    db.close();
  }
  return [...ids];
}

/** The value of a row of a page's facts. */
const fact = (page, label) => new RegExp(`<dt>${label}</dt>\\s*<dd[^>]*>(.*?)</dd>`, 's').exec(page)?.[1].replaceAll('&#39;', "'") ?? null;
const electionPage = (votingSystem) => toHtmlString(electionBody({
  kind: 'election', card: null, contests: [],
  election: { key: 'x__1925-03-05', slug: 'x-1925-03-05', title: 'An election', body: 'A body', date: '1925-03-05', votingSystem, meta: { bodySlug: 'x' } },
}).body);
const bodyPage = (votingSystem) => toHtmlString(bodyBody({ slug: 'x', title: 'A body', firstYear: 1921, lastYear: 1970, votingSystem }).body);

test('every voting system in the data has words, and each page writes them', async () => {
  const ids = await idsInUse();
  assert.ok(['fptp', 'block-vote', 'stv-gregory', 'stv-hare', 'party-list-dhondt', 'repeated-ballot', 'ordinal'].every((id) => ids.includes(id)), ids.join(', '));
  const sql = pivotSql(stateFromQuery(new URLSearchParams('rows=voting_system&cols=none')));
  for (const id of ids) {
    const words = votingSystemNames[id];
    assert.ok(words && words !== id, `${id} has no words in data/registries/election-types.json`);
    assert.equal(fact(electionPage(id), 'Electoral system'), words, `the server's election page, ${id}`);
    assert.equal(fact(bodyPage(id), 'Voting system'), words, `the server's body page, ${id}`);
    assert.equal(systemName(id), words, `the Elections app's election and contest pages, ${id}`);
    assert.equal(served.votingSystemWords(id), words, `the module the browser is served, ${id}`);
    assert.ok(sql.includes(`WHEN '${id}' THEN '${words.replaceAll("'", "''")}'`), `the pivot tables, ${id}`);
  }
});

test('a system no table names is left out, never shown by its id', () => {
  for (const id of ['a-new-system', 'constructor']) {
    assert.equal(votingSystemWords(id), '');
    assert.equal(systemName(id), '');
    assert.doesNotMatch(electionPage(id) + bodyPage(id), new RegExp(id));
  }
  assert.equal(systemName(null), 'unknown system');
});

test('no page keeps a table of voting systems of its own', () => {
  assert.deepEqual(grep('-lE', 'votingSystemNames\\[', '--', 'site', 'packages'), ['packages/registries/src/browser/election-type-names.mjs']);
  assert.deepEqual(grep('-lE', "['\"]?stv-(hare|gregory)['\"]? *: *['\"]", '--', 'site/*.js', 'site/*.mjs', 'packages/*/src/*.js', 'packages/*/app/*.js'), []);
});

test('the kind of an election is spelt as its body spells it, by its key, its slug or its name', () => {
  for (const body of ['seanad-eireann__1923-02-21', 'Seanad Éireann', 'dail-eireann', 'irish-house-of-commons__1749-10-01']) assert.equal(kindName('by-election', body), 'bye-election', body);
  for (const body of ['house-of-commons-of-the-united-kingdom__2011-06-09', 'Northern Ireland Assembly', 'parliament-of-northern-ireland']) assert.equal(kindName('by-election', body), 'by-election', body);
  // a table of several bodies: the word they share, else the site's own
  assert.equal(kindName('by-election', 'northern-ireland-assembly', 'house-of-commons-of-the-united-kingdom'), 'by-election');
  assert.equal(kindName('by-election', 'northern-ireland-assembly', 'seanad-eireann'), 'bye-election');
  assert.deepEqual([kindName('general', 'seanad-eireann'), kindName(null, 'seanad-eireann')], ['general', '']);
  // no page of the app writes the record's own word (ids and comparisons are not writing)
  assert.deepEqual(grep('-nE', "(detail|el|e)\\.kind \\|\\| ''", '--', 'site/apps/elections/views'), []);
});
