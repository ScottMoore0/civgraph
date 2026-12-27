// Where a source is used on the site, and the month's unused ones, on an invented list and site:
// the real list is private and is not in the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openSqlite } from '@civgraph/storage/node';
import { inWords, sourceUse, unusedPicks } from '../../scripts/lib/source-use.mjs';
import { citationsIn, readSite, shownMaps, statisticsIn } from '../../scripts/lib/source-use-site.mjs';

const row = (id, match, more = {}) => ({
  id, name: `Invented ${id}`, rights: { class: 'public', terms: 't', decisions: [] }, replaceable: 'yes',
  stage: { reached: 'raw', extracted: 'none', live: 'none', amounts: 'none', scripts: [], feeds: [] },
  upkeep: { lastChecked: '2026-12-01', how: 'h', nextStep: 'Read it' }, ...(match ? { match } : {}), ...more,
});
const live = (state) => ({ stage: { reached: 'live', extracted: 'all', live: state, amounts: 'a', scripts: [], feeds: [] } });
const site = {
  citations: [{ id: 'a/1', text: 'https://a.example Book A' }, { id: 'a/1', text: 'Book A, p. 2' }, { id: 'b/1', text: 'Book A' }],
  facts: [{ id: 'person 7', text: 'Book A' }],
  maps: [{ id: 'm1', text: '{"id":"m1","provider":"Mapper"}' }],
  statistics: [{ id: 's#1', text: '{"source":"Counter"}' }],
  records: [{ id: 'r1', text: 'r1|Lister|maps|A file' }],
  counts: { many: { n: 1200, what: 'things' }, none: { n: 0, what: 'things' } },
};

test('a source that contests, people, maps, statistics or a count rest on is used, with how often and an example', () => {
  const use = sourceUse(row('a', { citations: 'book a' }, live('part')), site);
  assert.deepEqual(use, { id: 'a', state: 'used', found: { citations: 3, contests: 2, facts: 1 }, examples: ['citations: a/1', 'facts: person 7'] });
  assert.equal(inWords(use), '2 contests; 1 citation on people, offices and party totals');
  assert.equal(sourceUse(row('m', { maps: 'mapper' }), site).state, 'used');
  assert.equal(sourceUse(row('s', { statistics: 'counter' }), site).state, 'used');
  assert.equal(inWords(sourceUse(row('c', { counts: ['many', 'none'] }), site)), '1,200 things');
});

test('being listed is not being used', () => {
  const use = sourceUse(row('l', { records: 'lister', maps: 'lister' }), site);
  assert.equal(use.state, 'listed');
  assert.equal(inWords(use), '1 listed record');
  assert.equal(sourceUse(row('b', { records: 'lister', citations: 'book a' }), site).state, 'used');
});

test('nowhere, nothing to find and no rule are three answers; a count of nought is not a use', () => {
  assert.equal(sourceUse(row('n', { citations: 'book z', counts: ['none'] }), site).state, 'nowhere');
  const none = sourceUse(row('p', { none: 'never public' }), site);
  assert.deepEqual([none.state, inWords(none)], ['nothing-to-find', 'never public']);
  assert.equal(sourceUse(row('q'), site).state, 'no-rule');
  assert.equal(sourceUse(row('q', {}), site).state, 'no-rule');
  assert.throws(() => sourceUse(row('q', { counts: ['nobody'] }), site), /names nobody, which nothing counts/);
});

test('a list that says otherwise is told, both ways, and one that agrees is not', () => {
  assert.match(sourceUse(row('a', { citations: 'book a' }), site).differs, /says live: none, but it is used/);
  assert.match(sourceUse(row('n', { citations: 'book z' }, live('all')), site).differs, /says live: all, but nothing was found/);
  assert.match(sourceUse(row('l', { records: 'lister' }, live('part')), site).differs, /only listed/);
  assert.equal(sourceUse(row('n', { citations: 'book z' }), site).differs, undefined);
  assert.equal(sourceUse(row('p', { none: 'private' }, live('part')), site).differs, undefined);
  assert.equal(sourceUse(row('a', { citations: 'book a' }, { citedOnly: { kind: 'book', noted: '2026-12-25' } }), site).differs, undefined, 'one that is only cited has nothing to be live');
});

test('five unused sources a month: free to use, held, not blocked, and the list goes round', () => {
  const named = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const sources = [
    ...named.map((id) => row(id)),
    row('private', undefined, { rights: { class: 'never-public', terms: 't', decisions: [] } }),
    row('unclear', undefined, { rights: { class: 'unknown', terms: 't', decisions: [] } }),
    row('wanted', undefined, { stage: { ...row('x').stage, reached: 'not-held' } }),
    row('blocked', undefined, { blockedBy: { who: 'rights', since: '2026-12-01', why: 'w' } }),
    row('waiting'), row('inuse'),
  ];
  const uses = sources.map((s) => ({ id: s.id, state: s.id === 'inuse' ? 'used' : s.id === 'b' ? 'listed' : 'nowhere', found: {}, examples: [] }));
  const unused = { suggestions: [{ id: 'g', use: 'First', size: 'S', needs: 'x' }, { id: 'waiting', use: 'u', size: 'S', needs: 'n', skip: 'a branch' }], shown: {} };
  const pick = (month) => { const p = unusedPicks({ sources, uses, unused, month }); unused.shown[month] = p.map((x) => x.id); return p; };
  const first = pick('2026-12');
  assert.deepEqual(first.map((p) => p.id), ['g', 'a', 'b', 'c', 'd']);
  assert.deepEqual(first[0], { id: 'g', use: 'First', size: 'S', needs: 'x' });
  assert.deepEqual(first[1], { id: 'a', use: 'No use suggested yet', size: '?', needs: 'Read it' });
  assert.deepEqual(pick('2027-01').map((p) => p.id), ['e', 'f', 'g', 'a', 'b']);
  uses.find((u) => u.id === 'e').state = 'used';
  assert.deepEqual(unusedPicks({ sources, uses, unused, month: '2027-01' }).map((p) => p.id), ['f', 'g', 'a', 'b'], 'the same month answers as before, less what is now used');
  assert.deepEqual(unusedPicks({ sources, uses, unused, month: '2027-02' }).map((p) => p.id), ['c', 'd', 'g', 'a', 'b']);
});

test('what is read: hidden and replaced maps are left out, offices are not citations, each statistic is one', () => {
  assert.deepEqual(shownMaps([{ id: 'a', provider: 'P', colour: 'red' }, { id: 'b', hidden: true }, { id: 'c', replacedBy: 'a' }, { id: 'd', retired: true }]),
    [{ id: 'a', text: '{"id":"a","provider":"P"}' }]);
  const found = [];
  citationsIn({ offices: [{ title: 'Mayor', holders: [{ sources: [{ title: 'Book', author: 'A. Writer', url: 'https://x.example' }] }] }], sources: [{ cite: 'Paper, p. 1' }] }, 'f', found);
  assert.deepEqual(found.map((f) => f.text), ['https://x.example A. Writer Book', 'Paper, p. 1']);
  assert.deepEqual(statisticsIn({ about: 'x', entries: [{ id: 'one' }, {}] }, 'f').map((s) => s.id), ['f#one', 'f#1']);
});

test('a whole made-up checkout and its records build are read', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'source-use-'));
  const put = (rel, value) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), JSON.stringify(value)); };
  const store = openSqlite(':memory:');
  try {
    put('data/database/maps.json', { maps: [{ id: 'm1', description: 'Some words' }, { id: 'm2', hidden: true }] });
    put('data/database/data-entries/one.json', [{ id: 'e1' }]);
    put('data/census/explorer-roi-2026-01-01.json', { edition: 'old' });
    put('data/census/explorer-roi-2026-02-01.json', { edition: 'new' });
    put('data/offices/offices.json', { offices: [{ title: 'Mayor', tenures: [{ sources: [{ title: 'Book' }] }] }] });
    put('data/database/source-ledger.json', { sources: [{ id: 'proni-ecatalogue', extracted: { counts: { records: 5 } } }] });
    put('site/_routes.json', { include: ['/qub'] });
    store._db.exec(`CREATE TABLE citations (subject_key, ord, url, archive_url, title, publisher); CREATE TABLE person_facts (person_id, value); CREATE TABLE sources (slug, id, provider, category, title);
      CREATE TABLE contests (election_key); CREATE TABLE divisions (body); CREATE TABLE election_literature (url); CREATE TABLE layers (layer_id); CREATE TABLE register_entries (elected_body, date);
      INSERT INTO citations VALUES ('ireland-local/1999/x.json', 0, 'https://www.housing.gov.ie/1', NULL, 'Results', NULL);
      INSERT INTO person_facts VALUES (7, '{"sources":[{"title":"Life"}]}'); INSERT INTO sources VALUES ('s', 'r1', 'P', 'c', 'T');
      INSERT INTO contests VALUES ('local-government-larne__1973'), ('dail-eireann__1922'); INSERT INTO divisions VALUES ('dail'), ('stormont');`);
    const read = await readSite(root, store);
    assert.deepEqual(read.citations, [{ id: 'ireland-local/1999/x.json', text: 'https://www.housing.gov.ie/1 Results' }]);
    assert.deepEqual(read.facts.map((f) => f.text), ['Book', 'Life']);
    assert.deepEqual(read.maps.map((m) => m.id), ['m1']);
    assert.deepEqual(read.statistics.map((s) => s.id), ['data/database/data-entries/one.json#e1', 'data/census/explorer-roi-2026-02-01.json']);
    assert.deepEqual(read.records, [{ id: 'r1', text: 'r1|P|c|T' }]);
    const n = (name) => read.counts[name].n;
    assert.deepEqual(['contests', 'contestsNorthernIreland', 'divisions', 'divisionsOireachtas', 'volumesLocal', 'proniCatalogueRecords', 'qubCatalogue', 'describedMaps', 'portraits'].map(n), [2, 1, 2, 1, 1, 5, 1, 1, 0]);
  } finally { store._db.close(); rmSync(root, { recursive: true, force: true }); }
});
