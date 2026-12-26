import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The heads, officers, aldermen and burgesses of Irish boroughs in the reports of the Commissioners on Municipal Corporations in
// Ireland, 1835 (w69-municipal-1835, scripts/ingest/facts/import_books_offices.py --set municipal-1835, from data/facts/municipal-1835-offices.json).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const { tenures } = readJson('data/offices/tenures/municipal-corporations-1835.json');
const rows = readJson('data/facts/municipal-1835-offices.json');
const register = readJson('data/facts/municipal-1835-register.json').persons;
const { offices, institutions } = readJson('data/offices/offices.json');
const people = new Map(readJson('data/elections/persons/non-candidate-persons.json').persons.map((p) => [p.personId, p]));
const nameOf = (id) => people.get(id)?.displayName;

test('every term is cited to a page of the report, with the date it prints or the date the page puts the person in post by', () => {
  assert.equal(tenures.length, 253);
  for (const t of tenures) {
    assert.ok(t.start || t.startBy || t.end, t.id);
    assert.ok(!(t.start && t.startBy), t.id);
    for (const d of [t.start, t.startBy, t.stillInPostOn, t.end]) if (d) assert.ok(d >= '1700' && d < '1837', `${t.id} ${d}`);
    for (const c of t.citations) {
      assert.match(c.title, new RegExp(`^Municipal Corporations \\(Ireland\\): .+ \\(183[56]\\), p\\. ${c.page}$`), t.id);
      assert.match(c.url, /^https:\/\/archive\.org\/details\/op1245\d{3}-1001$/, t.id);
      assert.match(c.fact, /@w69-municipal-1835$/, t.id);
    }
  }
});

test('people the report alone names are registered in their block; the others are joined with the evidence', () => {
  assert.deepEqual(Object.values(register), Array.from({ length: 199 }, (_, i) => String(955001 + i)));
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
  for (const n of added) assert.match(n, /^(Member of .+ Corporation \(before 1841\)|(Recorder|Bailiff|Sovereign|Vice-Sovereign|Provost|Vice-Provost|Portreeve|Burgomaster) of .+|(Town Clerk|Treasurer|Chamberlain), .+ Corporation( \(before (1841|1922)\))?)$/);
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
