import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The heads, officers, aldermen and burgesses of Irish boroughs in the reports of the Commissioners on Municipal Corporations in
// Ireland, 1835 and 1836 (w69-municipal-1835, scripts/ingest/facts/import_books_offices.py --set municipal-1835, from data/facts/municipal-1835-offices.json).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const { tenures } = readJson('data/offices/tenures/municipal-corporations-1835.json');
const rows = readJson('data/facts/municipal-1835-offices.json');
const register = readJson('data/facts/municipal-1835-register.json').persons;
const { offices, institutions } = readJson('data/offices/offices.json');
const people = new Map(readJson('data/elections/persons/non-candidate-persons.json').persons.map((p) => [p.personId, p]));
const nameOf = (id) => people.get(id)?.displayName;

test('every term is cited to a page of the report, with the date it prints or the date the page puts the person in post by', () => {
  assert.equal(tenures.length, 433);
  for (const t of tenures) {
    assert.ok(t.start || t.startBy || t.end, t.id);
    assert.ok(!(t.start && t.startBy), t.id);
    for (const d of [t.start, t.startBy, t.stillInPostOn, t.end]) if (d) assert.ok(d >= '1700' && d < '1837', `${t.id} ${d}`);
    for (const c of t.citations) {
      assert.match(c.title, new RegExp(`^Municipal Corporations \\(Ireland\\): .+ \\(183[56]\\), p\\. ${c.page}$`), t.id);
      assert.match(c.url, / Part III \(1836\)/.test(c.title) ? /^https:\/\/archive\.org\/details\/reportsfromcommi0024grea_g3r4$/ : /^https:\/\/archive\.org\/details\/op1245\d{3}-1001$/, t.id);
      assert.match(c.fact, /@w69-municipal-1835$/, t.id);
    }
  }
});

test('people the report alone names are registered in their block; the others are joined with the evidence', () => {
  assert.deepEqual(Object.values(register), Array.from({ length: 324 }, (_, i) => String(955001 + i)));
  for (const t of tenures) {
    if (+t.personId >= 955001 && +t.personId <= 955999) assert.ok(nameOf(t.personId), t.personId);
    else assert.ok(t.matchedBy.length > 40, `${t.id}: ${t.matchedBy}`);
  }
});

test('the doubtful pairs stay apart: two of the name each', () => {
  for (const [a, b] of [['931858', '932299'], ['931852', '932300'], ['932983', '932301'], ['931572', '932287']]) {
    assert.ok(nameOf(a) && nameOf(b), `${a} ${b}`);
  }
});

test('nobody is entered by a title of rank or a surname alone', () => {
  for (const id of Object.values(register)) assert.match(nameOf(id), /^\S+ .*\S/, id);
  for (const p of rows.persons) assert.doesNotMatch(p.name, /^(the |Lord |Mr\.? \S+$|General \S+$|Colonel \S+$)/i, p.name);
});

test('a new office is named as the site names its others, and every body of the report is a council of before 1841', () => {
  const names = new Map(offices.map((o) => [o.id, o.name]));
  const added = rows.offices.filter((o) => names.get(o.id) === o.name).map((o) => o.name);
  assert.equal(added.length, rows.offices.length);
  for (const n of added) assert.match(n, /^(Member of .+ Corporation \(before 1841\)|(Mayor|Alderman) of Coleraine Corporation \(before 1841\)|(Recorder|Deputy Recorder|Bailiff|Sovereign|Vice-Sovereign|Provost|Vice-Provost|Portreeve|Burgomaster) of .+|(Town Clerk|Treasurer|Chamberlain), .+ Corporation( \(before (1841|1921|1922)\))?)$/);
  const known = new Map(institutions.map((i) => [i.id, i.name]));
  for (const i of rows.institutions) assert.equal(known.get(i.id), i.name);
});

test('three terms the directory of 1820 only showed now have the years the report prints', () => {
  const by = new Map(readJson('data/offices/tenures/council-directories.json').tenures.map((t) => [`${t.officeId} ${t.personId}`, t]));
  assert.equal(by.get('alderman-dublin-corporation 919649').start, '1818');
  assert.equal(by.get('alderman-dublin-corporation 919650').start, '1800');
  const { start, end } = by.get('sovereign-athlone 919654');
  assert.deepEqual([start, end], ['1816', '1826']);
});

test('part III: seven people are joined to members of Parliament, each with what proves it, and a likely one is kept apart', () => {
  const by = (id) => tenures.filter((t) => t.personId === id && t.citations.some((c) => c.title.includes('Part III')));
  const joined = { 123776: 2, 123895: 1, 124119: 1, 125209: 1, 125383: 2, 125393: 3, 125666: 1 };
  for (const [id, n] of Object.entries(joined)) assert.equal(by(id).length, n, id);
  assert.equal(by('125484').length, 0, 'Richard Magennis, member for Enniskillen, died in 1831: the burgess of 1833 is another man');
});

test('the mayors of Londonderry follow one another, 1811 to 1833, as the accounts print them', () => {
  const mayors = tenures.filter((t) => t.officeId === 'mayor-londonderry-corporation');
  assert.deepEqual(mayors.map((t) => `${nameOf(t.personId)} ${t.startBy}`), ['Thomas Scott 1811-02-02', 'John Curry 1813-02-02', 'Marcus Samuel Hill 1814-12-31', 'William Alexander 1817-02-02', 'William Scott 1819-02-02',
    'Sir John Maginniss 1821-02-02', 'John Dysart 1822', 'John Rea 1824-02-14', 'Richard Young 1826', 'Conolly Skipton 1828', 'John Dysart 1830', 'Richard Young 1831', 'George Hill 1832-11-02']);
});
