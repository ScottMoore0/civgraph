// The pre-1801 rows of the w58-academic ledger (scripts/ingest/facts/import_academic_pre1801.py; owner approval of
// 18 Dec 2026, stream w59-pre1801): Irish Commons seats of 1692-1797 and one Chief Secretary, each cited to its article
// and page; 18 members registered from 907001 that History of Parliament and Civgraph did not hold; the article cited
// on the held tenures it agrees with; the Drogheda by-election of 14-16 March 1798 as a poll of the body.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
const TAG = '@w59-pre1801';
const own = json('data/offices/tenures/academic-w59-pre1801.json').tenures;
const held = [...json('data/offices/tenures/irish-parliament.json').tenures, ...json('data/offices/tenures/irish-parliament-offices.json').tenures];
const persons = json('data/elections/persons/non-candidate-persons.json').persons;
const DOIS = ['10.2307/27729587', '10.2307/27729806', '10.2307/27729790', '10.1080/02606755.2013.845346'];

test('24 tenures, each cited to one of the four articles by page and tagged', () => {
  assert.equal(own.length, 24);
  for (const t of own) {
    // the later papers that agree with a tenure are cited on it too (papers-agreements, 23 Dec 2026)
    const mine = t.citations.filter((c) => !c.fact.endsWith('@w64-papers'));
    assert.ok(mine.length >= 1, t.id);
    for (const c of mine) {
      assert.ok(c.fact.endsWith(TAG), t.id);
      assert.ok(DOIS.some((d) => c.url === `https://doi.org/${d}`), t.id);
      assert.match(String(c.page), /^\d+$/, t.id);
    }
  }
  const ids = new Set(held.map((t) => t.id));
  for (const t of own) assert.ok(!ids.has(t.id), `${t.id} is new`);
});

test('the 18 registered members are 907001-907018, each with a seat of this file', () => {
  const block = persons.filter((p) => +p.personId >= 907001 && +p.personId <= 907099);
  assert.deepEqual(block.map((p) => p.personId), Array.from({ length: 18 }, (_, i) => String(907001 + i)));
  for (const p of block) {
    assert.ok(own.some((t) => t.personId === p.personId), p.personId);
    assert.ok(p.citations.every((c) => c.fact.endsWith(TAG)), p.personId);
  }
  assert.equal(new Set(own.filter((t) => t.personId === '907009').map((t) => t.officeId)).size, 2, 'Thomas Knox: Newry 1692 and Dungannon 1695, one man');
});

test('the members known from a parliament are in post by its year; the 1697 petition is in both seats', () => {
  const upton = own.filter((t) => t.personId === '907005').map((t) => [t.officeId, t.start, t.startBy]);
  assert.deepEqual(upton, [['irish-commons-county-antrim', null, '1692'], ['irish-commons-county-antrim', null, '1695']]);
  const lenox = own.find((t) => t.id === 'irish-commons-county-londonderry:907013:1697');
  const jackson = own.find((t) => t.id === 'irish-commons-county-londonderry:907014:1697-08-21');
  assert.equal(lenox?.end, '1697-08-21');
  assert.equal(jackson?.start, '1697-08-21');
});

test('the article is cited on the 25 rows of held tenures it agrees with, once each', () => {
  const tagged = held.flatMap((t) => t.citations.filter((c) => String(c.fact || '').endsWith(TAG)).map((c) => `${t.id} ${c.fact}`));
  assert.equal(tagged.length, 26);
  assert.equal(new Set(tagged).size, 26);
});

test('the Drogheda by-election of 1798: Hardman 203, Smyth 155, 358 voted, in the index', () => {
  const poll = json('data/elections-source/data/elections/irish-house-of-commons/1798-03-16/drogheda.json');
  const g = poll.Constituency.countGroup.map((c) => [c.candidateName, c.Total_Votes, c.Status]);
  assert.deepEqual(g, [['Edward Hardman', '203', 'Elected'], ['Ralph Smyth', '155', 'Not elected']]);
  assert.equal(poll.Constituency.countInfo.Total_Poll, '358');
  assert.equal(poll.kind, 'by-election');
  const body = json('data/elections-source/data/elections_index.json').bodies.find((b) => b.slug === 'irish-house-of-commons');
  assert.deepEqual(body.dates.map((d) => d.date), ['1798-03-16', '1768-07-06', '1767-11-11', '1761-05-19', '1755-10-20', '1749-11-11']);
});

test('the Ardee poll of 6 July 1768: two seats, the poll book and two articles cited, Sibthorpe by surname', () => {
  const poll = json('data/elections-source/data/elections/irish-house-of-commons/1768-07-06/ardee.json');
  assert.deepEqual(poll.Constituency.countGroup.map((c) => [c.candidateName, c.Total_Votes, c.Status, c.Candidate_Id]), [
    ['John Ruxton', '94', 'Elected', ''], ['George Lowther', '94', 'Elected', ''], ['Thomas Tisdall', '33', 'Not elected', ''], ['Sibthorpe', '27', 'Not elected', '']]);
  assert.equal(poll.Constituency.countInfo.Number_Of_Seats, '2');
  // the two elected are the members for Ardee the offices already had: one person each
  const seats = json('data/offices/tenures/irish-parliament.json').tenures.filter((t) => t.officeId === 'irish-commons-ardee');
  const candidates = json('data/elections/persons/person_registry.json').entities.filter((e) => e.bodies.includes('irish-house-of-commons'));
  for (const [id, name, terms, old] of [['180789', 'John Ruxton', 3, '900790'], ['180790', 'George Lowther', 1, '900515']]) {
    assert.deepEqual(candidates.filter((e) => e.displayName === name).map((e) => String(e.personId)), [id]);
    assert.equal(seats.filter((t) => t.personId === id).length, terms, name);
    assert.equal(seats.some((t) => t.personId === old), false, name);
  }
  assert.equal(poll.sources.length, 3);
});

test('reference dates of 12 held persons cite their article and page; none overrides another date', () => {
  const ref = json('data/elections/persons/reference-dates.json');
  const mine = Object.entries(ref.people).filter(([, e]) => (e.facts || []).some((f) => String(f).endsWith(TAG)));
  assert.equal(mine.length, 12);
  for (const [pid, e] of mine) {
    assert.ok(ref.sources[e.source]?.doi && DOIS.includes(ref.sources[e.source].doi), pid);
    assert.ok(e.page, pid);
    assert.equal(e.preferOver, undefined, pid);
  }
  assert.equal(ref.people['900669'].born, undefined, "James Fortescue's birth is left out: the article and the registration differ");
});

test("the owner's answers of 20 Dec 2026: Hardman sat for Drogheda, the Chief Secretary is the member for Louth", () => {
  const hardman = held.filter((t) => t.personId === '126008').map((t) => [t.id, t.start, t.end]);
  assert.deepEqual(hardman, [['irish-commons-drogheda:126008:1797', '1797', '1800']]);
  assert.ok(![...held, ...own].some((t) => t.personId === '900332'));
  assert.ok(!persons.some((p) => p.personId === '900332'));
  const chief = [...held, ...own].filter((t) => t.personId === '123823' && t.officeId === 'chief-secretary-ireland').map((t) => t.start);
  assert.deepEqual(chief.sort(), ['1865', '1868-12-16']);
  assert.match(readFileSync('data/elections/persons/person_id_confirmed_merges.csv', 'utf8'), /^123823,900332,/m);
});

test('the articles are cited on the 14 Westminster contests their 11 post-Union rows name, once each', () => {
  const doc = json('data/elections/web-checked-sources.json');
  const mine = doc.records.filter((r) => r.batch === 'academic-pre1801-2026-12-20');
  assert.equal(mine.length, 14);
  assert.equal(new Set(mine.map((r) => r.file)).size, 14);
  assert.equal(doc.batches.filter((b) => b.id === 'academic-pre1801-2026-12-20').length, 1);
  for (const r of mine) {
    assert.ok(DOIS.some((d) => r.url === `https://doi.org/${d}`), r.file);
    assert.ok(r.checked && r.disagreements.length === 0, r.file);
  }
  assert.deepEqual(mine[0].compared, ['candidate votes', 'who was elected', 'number voted']);
});
