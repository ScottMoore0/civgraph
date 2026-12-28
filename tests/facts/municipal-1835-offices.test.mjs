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
  assert.equal(tenures.length, 548);
  for (const t of tenures) {
    assert.ok(t.start || t.startBy || t.end, t.id);
    assert.ok(!(t.start && t.startBy), t.id);
    for (const d of [t.start, t.startBy, t.stillInPostOn, t.end]) if (d) assert.ok(d >= '1700' && d < '1837', `${t.id} ${d}`);
    for (const c of t.citations) {
      assert.match(c.title, new RegExp(`^Municipal Corporations \\(Ireland\\): .+ \\(183[56]\\), p\\. ${c.page}$`), t.id);
      if (/ Part I \(1835\)/.test(c.title) && +c.page >= 445 && +c.page <= 800) assert.equal(c.url, null, `${t.id}: the scan linked for Part I lacks pp. 445-800`);
      else assert.match(c.url, / Part III \(1836\)/.test(c.title) ? /^https:\/\/archive\.org\/details\/reportsfromcommi0024grea_g3r4$/ : /^https:\/\/archive\.org\/details\/op1245\d{3}-1001$/, t.id);
      assert.match(c.fact, /@w69-municipal-1835$/, t.id);
    }
  }
});

test('people the report alone names are registered in their block; the others are joined with the evidence', () => {
  assert.deepEqual(Object.values(register), Array.from({ length: 421 }, (_, i) => String(955001 + i)));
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
  for (const n of added) assert.match(n, /^(Member of .+ Corporation \(before 1841\)|(Mayor|Alderman) of (Coleraine|Carrickfergus|Cashel) Corporation \(before 1841\)|Deputy Mayor of Carrickfergus Corporation \(before 1841\)|Sheriff of the Town of Carrickfergus|(Recorder|Deputy Recorder|Bailiff|Sovereign|Vice-Sovereign|Provost|Vice-Provost|Portreeve|Burgomaster) of .+|(Town Clerk|Deputy Town Clerk|Treasurer|Chamberlain), .+ Corporation( \(before (1841|1921|1922)\))?)$/);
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

test('no join crosses from Parliament or another corporation: eleven likely ones are people of their own until the owner decides', () => {
  const candidates = new Set(readJson('data/elections/persons/person_registry.json').entities.filter((/** @type {any} */ e) => e.keyedBy !== 'registered').map((/** @type {any} */ e) => String(e.personId)));
  const across = [...new Set(tenures.map((t) => t.personId))].filter((id) => candidates.has(id));
  // John Claudius Beresford was Lord Mayor of Dublin on the site before the report was read
  assert.deepEqual(across, ['125480']);
  for (const [id, office] of Object.entries({ 955411: 'recorder-of-dublin', 955412: 'alderman-dublin-corporation', 955413: 'recorder-of-londonderry', 955414: 'alderman-londonderry-corporation', 955415: 'councillor-londonderry-corporation',
    955416: 'councillor-coleraine-corporation', 955417: 'councillor-coleraine-corporation', 955418: 'councillor-coleraine-corporation', 955419: 'councillor-enniskillen-corporation', 955420: 'councillor-sligo-corporation', 955421: 'councillor-sligo-corporation' })) {
    assert.ok(tenures.some((t) => t.personId === id && t.officeId === office), `${id} ${office}`);
  }
});

test('the mayors of Londonderry follow one another, 1811 to 1833, as the accounts print them', () => {
  const mayors = tenures.filter((t) => t.officeId === 'mayor-londonderry-corporation');
  assert.deepEqual(mayors.map((t) => `${nameOf(t.personId)} ${t.startBy}`), ['Thomas Scott 1811-02-02', 'John Curry 1813-02-02', 'Marcus Samuel Hill 1814-12-31', 'William Alexander 1817-02-02', 'William Scott 1819-02-02',
    'Sir John Maginniss 1821-02-02', 'John Dysart 1822', 'John Rea 1824-02-14', 'Richard Young 1826', 'Conolly Skipton 1828', 'John Dysart 1830', 'Richard Young 1831', 'George Hill 1832-11-02']);
});

test('Part I, pp. 445-800: three sovereigns of Belfast are joined to the burgesses of their names; two fathers and sons, and two William Pennefathers, stay apart', () => {
  const pages = tenures.filter((t) => t.citations.some((c) => / Part I \(1835\)/.test(c.title) && +c.page >= 445 && +c.page <= 800));
  assert.equal(pages.length, 115);
  const by = (/** @type {string} */ id) => pages.filter((t) => t.personId === id).length;
  const joined = { 930070: 1, 930075: 2, 930078: 1 };
  for (const [id, n] of Object.entries(joined)) assert.equal(by(id), n, id);
  assert.deepEqual([...new Set(pages.map((t) => t.personId))].filter((id) => +id < 955001 || +id > 955999).sort(), Object.keys(joined).sort());
  const held = (/** @type {string} */ office, /** @type {string} */ name) => new Set(pages.filter((t) => t.officeId === office && nameOf(t.personId) === name).map((t) => t.personId)).size;
  assert.equal(pages.some((t) => /ardee/.test(t.officeId)), false, 'the officers of Ardee come from the corporation’s own minutes');
  assert.equal(held('alderman-cashel-corporation', 'William Pennefather'), 2);
  assert.equal(held('alderman-kilkenny-corporation', 'Sir John Blunden'), 2);
  assert.equal(new Set(pages.filter((t) => nameOf(t.personId) === 'Rev. Richard Dobbs').map((t) => t.personId)).size, 2);
});

test('sovereigns of Belfast from the Town Book: the report is a second source only where its date falls in the term', () => {
  const cited = readJson('data/offices/tenures/books-old-mayors.json').tenures.filter((t) => t.officeId === 'sovereign-belfast' && t.citations.length > 1);
  assert.equal(cited.length, 20);
  for (const t of cited) assert.match(t.citations[1].title, / Part I \(1835\), p\. 7[23]\d$/, t.id);
});
