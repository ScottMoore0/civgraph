// Election literature (w40-leaflets, owner decision 23; per-contest design of 4 Dec 2026): the file's
// checks against the records, its rows, the named queries that read them, the helpers that shape the
// answers and the record-page section that shows them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSqliteHandle } from '@civgraph/storage/node';
import { ingestLiterature, literatureProblems } from '../../packages/loader/src/ingest-literature.mjs';
import { ELECTIONS_API } from '../../packages/api/src/queries/elections.js';
import { LITERATURE_TEXT, literatureByCandidacy, literatureItem, literatureItems } from '../../packages/core/src/election-literature.mjs';
import { contestLiteratureSection, electionLiteratureSection, personLiteratureSection } from '../../packages/ui/src/templates/records/literature.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ARCHIVE = { id: 'irish-election-literature', name: 'Irish Election Literature', url: 'https://irishelectionliterature.com/' };
const KEY = 'dail-eireann__1943-06-22';
const LOUTH = 'dail-eireann/1943-06-22/louth.json';

/** A records database with one election, two contests and their candidacies. */
function miniDb() {
  const db = openSqliteHandle(':memory:');
  db.exec(`CREATE TABLE r_elections (key TEXT PRIMARY KEY);
    CREATE TABLE contests (election_key TEXT, seq INTEGER, name TEXT, source_file TEXT);
    CREATE TABLE candidacies (election_key TEXT, contest_seq INTEGER, ord INTEGER, name TEXT, person_id TEXT);
    INSERT INTO r_elections VALUES ('${KEY}');
    INSERT INTO contests VALUES ('${KEY}', 0, 'Louth', 'data/elections-source/data/elections/${LOUTH}'),
      ('${KEY}', 1, 'Meath', 'data/elections-source/data/elections/dail-eireann/1943-06-22/meath.json');
    INSERT INTO candidacies VALUES ('${KEY}', 0, 0, 'Frank Aiken', '100001'), ('${KEY}', 0, 1, 'Eoin O Coigligh', '103250'),
      ('${KEY}', 1, 0, 'Somebody Else', '100002');`);
  db.exec(readFileSync(path.join(ROOT, 'packages', 'schema', 'migrations', '0009_election_literature.sql'), 'utf8'));
  return db;
}

const records = () => ({
  elections: new Set([KEY]),
  contests: new Map([[LOUTH, { electionKey: KEY, names: new Set(['Frank Aiken', 'Eoin O Coigligh']) }]]),
});
const item = (over = {}) => ({ post: 22032, title: 'Eoin O Coigligh 1943', url: 'https://irishelectionliterature.com/2014/x/', election: KEY, contest: LOUTH, candidates: ['Eoin O Coigligh'], ...over });

test('literatureProblems: a file that fits the records has none; each misfit is named', () => {
  assert.deepEqual(literatureProblems({ archive: ARCHIVE, items: [item(), item({ post: 1, contest: undefined, candidates: undefined })] }, records()), []);
  const bad = literatureProblems({
    archive: ARCHIVE,
    items: [
      item({ election: 'dail-eireann__1944-05-30' }),
      item({ candidates: ['Frank Aikens'] }),
      item({ contest: 'dail-eireann/1943-06-22/nowhere.json' }),
      item({ url: 'https://elsewhere.example/x' }),
      item({ post: 2, contest: undefined }),
      item({ post: 3, title: ' ' }),
      item(), item(),
    ],
  }, records());
  for (const want of ['no election dail-eireann__1944-05-30', 'Frank Aikens is not a candidate', 'nowhere.json is not a contest', 'url is not at', 'candidates named without a contest', 'post 3: no title', 'listed twice']) {
    assert.ok(bad.some((p) => p.includes(want)), want);
  }
  assert.ok(literatureProblems({ archive: { ...ARCHIVE, url: 'http://x/' }, items: [] }, records())[0]?.startsWith('archive:'));
});

test('ingestLiterature: rows by contest and election; a misfit is a build error; the named queries read them with person ids', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lit-'));
  try {
    const file = path.join(dir, 'lit.json');
    writeFileSync(file, JSON.stringify({ archive: ARCHIVE, items: [
      item(),
      item({ post: 5, title: 'Aiken and O Coigligh', candidates: ['Frank Aiken', 'Eoin O Coigligh'], published: '2015-02-03' }),
      item({ post: 7, title: 'The 1943 election', contest: undefined, candidates: undefined }),
    ] }));
    const db = miniDb();
    assert.deepEqual(ingestLiterature(db, { file }).counts, { election_literature: 3 });
    const contest = literatureItems(db.prepare(ELECTIONS_API.contestLiterature).all(KEY, 0));
    assert.deepEqual(contest.map((i) => i.title), ['Eoin O Coigligh 1943', 'Aiken and O Coigligh']);
    assert.deepEqual(contest[1]?.candidates, [{ name: 'Frank Aiken', personId: '100001' }, { name: 'Eoin O Coigligh', personId: '103250' }]);
    assert.equal(contest[1]?.published, '2015-02-03');
    assert.deepEqual(db.prepare(ELECTIONS_API.contestLiterature).all(KEY, 1), []);
    assert.deepEqual(literatureItems(db.prepare(ELECTIONS_API.electionLiterature).all(KEY)).map((i) => [i.title, i.candidates]), [['The 1943 election', []]]);
    const person = literatureByCandidacy(db.prepare(ELECTIONS_API.personLiterature).all('100001'));
    assert.deepEqual(person.map((c) => [c.electionKey, c.seq, c.constituency, c.literature.map((i) => i.title)]), [[KEY, 0, 'Louth', ['Aiken and O Coigligh']]]);
    assert.equal(literatureByCandidacy(db.prepare(ELECTIONS_API.personLiterature).all('103250'))[0]?.literature.length, 2);

    writeFileSync(file, JSON.stringify({ archive: ARCHIVE, items: [item({ candidates: ['Frank Aikens'] })] }));
    assert.throws(() => ingestLiterature(miniDb(), { file }), /1 item\(s\) do not fit the records/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('literature helpers: https links with titles only; candidates parsed; grouped by candidacy', () => {
  assert.equal(literatureItem({ url: 'javascript:alert(1)', title: 'x' }), null);
  assert.equal(literatureItem({ url: 'https://a/', title: '  ' }), null);
  assert.deepEqual(literatureItem({ url: 'https://a/', title: ' T ', published: '', kind: null, archive: 'A', candidates: '[{"name":"N","personId":null},{"name":""}]' }),
    { title: 'T', url: 'https://a/', published: null, kind: null, archive: 'A', candidates: [{ name: 'N', personId: null }] });
  assert.deepEqual(literatureItem({ url: 'https://a/', title: 'T', candidates: 'not json' })?.candidates, []);
  assert.equal(literatureItems([{ url: 'http://a/', title: 'T' }, { url: 'https://a/', title: 'T' }]).length, 1);
  const grouped = literatureByCandidacy([
    { electionKey: 'e', seq: 1, constituency: 'A', url: 'https://a/1', title: '1' },
    { electionKey: 'e', seq: 1, constituency: 'A', url: 'https://a/2', title: '2' },
    { electionKey: 'e', seq: 2, constituency: 'B', url: 'https://a/3', title: '3' },
  ]);
  assert.deepEqual(grouped.map((g) => [g.seq, g.literature.length]), [[1, 2], [2, 1]]);
});

test('the Election literature section: the credit line, the titles linked, candidates linked to their pages; nothing for none', () => {
  const items = literatureItems([
    { url: 'https://irishelectionliterature.com/a/', title: 'Leaflet <1943>', published: '2014-01-05', archive: 'Irish Election Literature', candidates: JSON.stringify([{ name: 'Eoin O Coigligh', personId: '103250' }]) },
  ]);
  const contest = String(contestLiteratureSection(items));
  assert.ok(contest.includes(LITERATURE_TEXT.heading));
  assert.ok(contest.includes('Civgraph keeps no copy.'));
  assert.ok(contest.includes('href="https://irishelectionliterature.com/a/"'));
  assert.ok(contest.includes('Leaflet &lt;1943&gt;') && !contest.includes('<1943>'), 'the title is escaped');
  assert.match(contest, /href="[^"]*103250[^"]*"/);
  assert.equal(String(contestLiteratureSection([])), '');
  assert.ok(!String(electionLiteratureSection(items)).includes('103250'), 'the election section has no candidates column');
  const person = String(personLiteratureSection([{ constituency: 'Louth', contestHref: '/elections/x/louth/', year: '1943', literature: items }]));
  assert.ok(person.includes('href="/elections/x/louth/"') && person.includes('Louth 1943'));
});
