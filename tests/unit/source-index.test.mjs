// The central index of sources, on an invented list and site: every credit is read one by one, tied
// to one row by a stated order, and counted; and a source we may not say we hold is found where it
// is named. The real list is private and is not in the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openSqlite } from '@civgraph/storage/node';
import { disclosureOf, masterErrors, toPublicLedger } from '../../scripts/lib/holdings.mjs';
import { WHOLE_MAP, creditsIn, isLicenceStatement, listedFileOf, mapCredits, noticesOf, readCredits, statisticCredits } from '../../scripts/lib/source-credits.mjs';
import { againstKnown, buildIndex, disclosures, sourcesOf, tieCredits } from '../../scripts/lib/source-index.mjs';
import { readKnown } from '../../scripts/lib/source-index-site.mjs';

const row = (id, match, more = {}) => ({
  id, name: `Invented ${id}`, category: 'elections', publisher: 'Nobody', url: null,
  rights: { class: 'public', terms: 'Invented', licence: 'OGL-3.0', decisions: [] },
  locations: [], hosting: 'private', replaceable: 'yes',
  completeness: { held: '1', exists: '1', gaps: 'none' },
  stage: { reached: 'raw', extracted: 'none', live: 'none', amounts: 'none', scripts: [], feeds: [] },
  upkeep: { lastChecked: '2026-12-01', how: 'invented', nextStep: 'None' },
  ...(match ? { match } : {}), ...more,
});
const cited = (id, match, more = {}) => row(id, match, {
  replaceable: 'not-held', hosting: 'linked', citedOnly: { kind: 'website', noted: '2026-12-25' },
  stage: { reached: 'not-held', extracted: 'not-applicable', live: 'not-applicable', amounts: 'Cited', scripts: [], feeds: [] }, ...more,
});
const list = (...sources) => ({ schemaVersion: 1, asOf: '2026-12-01', staleAfterDays: 30, roots: [], folders: [], sources });
const cite = (id, text) => ({ kind: 'citations', id, text });
const rights = (cls) => ({ rights: { class: cls, terms: 't', decisions: [] } });
const words = { category: 'c', access: 'a', mirrored: { status: 'none', approxSize: null, asOf: null }, extracted: { status: 's', what: 'w', counts: {}, targets: [] }, remaining: 'r', nextStep: 'n' };

test('where several rows fit: held before cited, then the rule that fits least, then the id', () => {
  const credits = [cite('x/1/a', 'Archive: Book A'), cite('x/1/b', 'Archive: Book B'), cite('x/1/c', 'Site of A')];
  const rows = [cited('site', { citations: 'book a|site' }), row('archive', { citations: 'archive' }), row('book-a', { citations: 'book a' }), row('twin', { citations: 'book a' })];
  const ties = tieCredits(rows, credits);
  assert.deepEqual(ties.map((t) => t.row), ['book-a', 'archive', 'site']);
  assert.deepEqual(ties[0].also, ['twin', 'archive', 'site']);
  assert.deepEqual(tieCredits([...rows].reverse(), credits), ties, 'the order of the list does not matter');
});

test('a credit no rule fits leans on the thing it is on, and only where it may', () => {
  const credits = [
    { kind: 'maps', id: 'm', text: 'Book A' }, { kind: 'maps', id: 'm', text: 'A council', of: 'maps:m' }, { kind: 'maps', id: 'm', text: 'A council' },
    cite('x/2000-01-01/a.json', 'Book A'), { kind: 'records', id: 'r', text: 'our file', of: 'contests:x/2000-01-01' },
  ];
  assert.deepEqual(tieCredits([row('a', { maps: 'book a', citations: 'book a' })], credits).map((t) => [t.row, t.by]),
    [['a', 'rule'], ['a', 'of'], [null, undefined], ['a', 'rule'], ['a', 'of']]);
});

test('the index goes both ways and counts what is covered, what overlaps and what leads nowhere', () => {
  const credits = [cite('x/1/a.json', 'Book A'), cite('x/1/a.json', 'Nobody knows'), cite('x/1/b.json', 'Book A'), { kind: 'maps', id: 'm', text: '{"id":"m"}', part: WHOLE_MAP }];
  const index = buildIndex([row('a', { citations: 'book' }), row('b', { citations: 'book a|z' })], credits, [{ ...cite('x/1/a.json', 'Nobody knows'), why: 'a title only' }]);
  assert.deepEqual(index.coverage.citations, { credits: 3, resolved: 2, things: 2, thingsResolved: 1 });
  assert.equal(index.coverage.maps.credits, 0, 'a map itself is not a credit where no rule names it');
  assert.deepEqual(index.sources, { a: { citations: { credits: 2, on: ['x/1/a.json', 'x/1/b.json'] } } });
  assert.deepEqual(index.overlaps.map((o) => [o.chosen, o.over, o.credits]), [['a', ['b'], 2]]);
  assert.deepEqual(index.unresolved, [{ ...cite('x/1/a.json', 'Nobody knows'), why: 'a title only' }]);
  assert.deepEqual(sourcesOf(index, 'x/1'), [{ source: 'a', kind: 'citations', on: ['x/1/a.json', 'x/1/b.json'] }]);
  assert.deepEqual(sourcesOf(index, 'x/1/b.json').map((s) => s.on), [['x/1/b.json']]);
  assert.deepEqual(sourcesOf(index, 'x/10'), []);
});

test('a credit that leads nowhere needs a reason, and how many there are only falls', () => {
  const [one, two] = [cite('a', 'one'), cite('a', 'two')];
  const before = { most: 2, known: [{ ...one, why: 'w' }, { ...two, why: 'w' }] };
  assert.deepEqual(againstKnown({ unresolved: [one, two] }, before), { fresh: [], over: 0, settled: [], after: before });
  const fewer = againstKnown({ unresolved: [one] }, before);
  assert.deepEqual([fewer.settled.length, fewer.after.most, fewer.after.known.length], [1, 1, 1]);
  const more = againstKnown({ unresolved: [one, two] }, fewer.after);
  assert.deepEqual([more.fresh.map((u) => u.text), more.over], [['two'], 1]);
  assert.equal(againstKnown({ unresolved: [one, two] }, { most: 1, known: before.known }).over, 1, 'a reason written by hand does not raise the count');
});

test('a source cited and not held has no copy, no stage and a rule to find it by', () => {
  assert.deepEqual(masterErrors(list(cited('site', { citations: 'a' }))), []);
  assert.match(masterErrors(list(cited('site', { citations: 'a' }, { replaceable: 'yes' }))).join(), /marked cited, not held, but has a copy/);
  assert.match(masterErrors(list(cited('site'))).join(), /no rule to find its credits by/);
});

test('whether we may say we hold a source: what the row says, never for private material, else undecided', () => {
  assert.equal(disclosureOf(row('a')), 'undecided');
  assert.equal(disclosureOf(row('a', undefined, rights('never-public'))), 'never');
  assert.equal(disclosureOf(row('a', undefined, rights('personal'))), 'never');
  assert.equal(disclosureOf(row('a', undefined, { ...rights('never-public'), disclosure: 'cite-only' })), 'cite-only');
  assert.match(masterErrors(list(row('a', undefined, { disclosure: 'perhaps' }))).join(), /a: disclosure/);
});

test('a source we may not say we hold has no public entry, and the public ledger refuses one', () => {
  const ledger = { ledger: { asOf: 'd', description: 'd', policy: 'p', liveStores: {} } };
  assert.deepEqual(masterErrors(list(row('a', undefined, { public: words, disclosure: 'named' }))), []);
  assert.equal(toPublicLedger({ ...list(row('a', undefined, { public: words })), ...ledger }, { sources: [] }).sources.length, 1, 'undecided is not refused');
  for (const more of [{ disclosure: 'never' }, { disclosure: 'cite-only' }, rights('never-public'), rights('personal')]) {
    const bad = list(row('a', undefined, { public: words, ...more }));
    assert.match(masterErrors(bad).join(), /a: has a public entry but its disclosure is/);
    assert.throws(() => toPublicLedger({ ...bad, ...ledger }, { sources: [] }), /a may not be said to be held/);
  }
});

test('where the site names a source it may not say is held, and whether it says so', () => {
  const quiet = row('quiet', { citations: 'secret', records: 'secret' }, { disclosure: 'cite-only' });
  const never = row('never', { none: 'private' }, rights('never-public'));
  const credits = [
    cite('c/1/a', 'Secret book, p. 1'), cite('c/1/b', 'Secret book, our copy'), { kind: 'records', id: 'r', text: 'secret|list' },
    cite('c/1/c', 'The Hidden List'), cite('c/1/d', 'Open book'), cite('c/1/e', 'https://data.site.example/data/secret.pdf'),
  ];
  const found = disclosures([row('open', { citations: 'open' }), quiet, never], credits, { never: 'hidden list', open: 'open' });
  assert.deepEqual(found.map((d) => [d.source, d.disclosure, d.says, d.on]), [
    ['quiet', 'cite-only', 'held', ['c/1/b']], ['quiet', 'cite-only', 'listed', ['r']],
    ['never', 'never', 'named', ['c/1/c']], ['quiet', 'cite-only', 'named', ['c/1/a', 'c/1/e']],
  ]);
});

test("each part of a map's credits is a credit of its own; a licence statement is not one", () => {
  const credits = mapCredits({ id: 'm', provider: ['P', 'Q'], references: [{ url: 'https://a.example', label: 'A' }], attribution: 'Contains Irish Public Sector Data licensed under CC BY 4.0.' });
  assert.deepEqual(credits.filter((c) => c.part !== WHOLE_MAP).map((c) => [c.part, c.text]), [['provider', 'P'], ['provider', 'Q'], ['references', 'https://a.example A']]);
  assert.ok(isLicenceStatement('Released under a Creative Commons CC0 1.0 Public Domain Dedication.'));
  assert.ok(!isLicenceStatement('© Mapper contributors, ODbL. Contains Irish Public Sector Data licensed under CC BY.'));
});

test("a statistic's credits, and what a listing in Browse is a file of", () => {
  assert.deepEqual(statisticCredits([{ id: 's', source: { url: 'https://a.example', title: 'T' } }], 'f').map((c) => [c.id, c.text]), [['s', 'https://a.example T']]);
  assert.equal(listedFileOf('map-source:m-1'), 'maps:m-1');
  assert.equal(listedFileOf('election-source:a-body__2000-01-01'), 'contests:a-body/2000-01-01');
  assert.equal(listedFileOf('election-source:local-government-some-town__2000-01-01'), 'contests:local-government/2000-01-01', 'a council\'s by-election is filed under local government');
  assert.equal(listedFileOf('book:x'), undefined);
});

test('the credits of a checkout are read from its records build and its files', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'source-index-'));
  const put = (rel, value) => { mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); writeFileSync(path.join(dir, rel), JSON.stringify(value)); };
  const store = openSqlite(path.join(dir, 'r.sqlite'));
  try {
    await store.run('CREATE TABLE citations (subject_key, ord, url, archive_url, title, publisher, origin)');
    await store.run('CREATE TABLE person_facts (person_id, kind, ord, value)');
    await store.run('CREATE TABLE sources (id, provider, category, title, card, slug)');
    await store.run("INSERT INTO citations VALUES ('b/2000/x.json', 1, 'https://a.example', NULL, 'Book A', 'Nobody', 'results'), ('b/2000/x.json', 2, NULL, NULL, 'Book B', NULL, 'correction')");
    put('data/database/maps.json', { maps: [{ id: 'm', provider: 'P' }, { id: 'gone', provider: 'Q', hidden: true }] });
    const credits = await readCredits(dir, store);
    assert.deepEqual(credits.filter((c) => c.id === 'b/2000/x.json').map((c) => [c.kind, c.text]), [['citations', 'https://a.example Book A Nobody'], ['corrections', 'Book B']]);
    assert.deepEqual(credits.filter((c) => c.kind === 'maps' && c.part === 'provider').map((c) => c.id), ['m']);
  } finally { await store.close?.(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});

test("a term's title and notes are no source, and a broken credit under it still leads nowhere", () => {
  const term = (more) => ({ person: '900001', officeId: 'resident-magistrate', startBy: '1930', title: 'County Tyrone', notes: ['Named in the notice as Captain'], matchedBy: 'the full name', ...more });
  const lost = (value) => {
    const out = [];
    creditsIn(value, { kind: 'people', id: 'invented-bodies', notices: noticesOf(value) }, out);
    return buildIndex(list(row('gazette', { citations: 'Belfast Gazette' })).sources, out).unresolved.map((u) => u.text);
  };
  const good = { title: 'Belfast Gazette, issue 1', url: 'https://example.org/1' };
  const broken = { title: 'A book nobody has listed', url: 'https://example.org/2' };
  assert.deepEqual(lost({ people: { x: { notes: ['Died young'] } }, tenures: [term({ citations: [good] })] }), []);
  assert.deepEqual(lost({ tenures: [term({ citations: [good, broken] })] }), ['https://example.org/2 A book nobody has listed']);
  assert.equal(againstKnown({ unresolved: [{ kind: 'people', id: 'x', text: 'A book nobody has listed' }] }, { most: 0, known: [] }).over, 1);
  const keyed = (key) => ({ notices: { 'bg-1': good }, tenures: [term({ citations: [key] })] });
  assert.deepEqual(lost(keyed('bg-1')), []);
  assert.deepEqual(lost(keyed('bg-2')), ['bg-2'], 'a key the file has no notice for');
  assert.deepEqual(lost({ tenures: [term({})] }), ['County Tyrone'], 'a term with no source says so');
  assert.deepEqual(lost({ tenures: [term({ citations: [{}] })] }), ['County Tyrone'], 'an empty citation is no source');
  assert.deepEqual(lost({ tenures: [term({ citations: [good], url: 'https://example.org/3' })] }), ['https://example.org/3 County Tyrone'], 'an address of its own is a credit');
});

test('with no file of reasons, no credit may lead nowhere', () => {
  assert.deepEqual(readKnown(path.join(os.tmpdir(), 'no-such-folder')), { known: { most: 0, known: [] }, words: {} });
});
