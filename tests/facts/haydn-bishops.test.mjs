import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Bishops of the Church of Ireland from Haydn and Ockerby, The Book of Dignities (1890) (w80-bishops):
// scripts/ingest/facts/import_books_offices.py --set haydn-bishops, from the committed rows.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const { tenures } = readJson('data/offices/tenures/haydn-bishops.json');
const { persons } = readJson('data/elections/persons/non-candidate-persons.json');
const others = readdirSync(path.join(ROOT, 'data/offices/tenures')).filter((f) => f.endsWith('.json') && f !== 'haydn-bishops.json')
  .flatMap((f) => readJson(`data/offices/tenures/${f}`).tenures || []).filter((t) => t.officeId.startsWith('church-of-ireland-'));
const see = (t) => t.officeId.replace('church-of-ireland-', '');
const year = (d) => Number(String(d).slice(0, 4));

test('every term cites Haydn, and a second book that gives the year of appointment or an end that Haydn prints', () => {
  assert.equal(tenures.length, 196);
  assert.equal(tenures.filter((t) => t.citations.length > 1).length, 101);
  for (const t of tenures) {
    assert.match(t.citations[0].title, /^Haydn, J\.; Ockerby, H\., The Book of Dignities \(London, 1890\), pp?\. \d/, t.id);
    assert.match(t.start, /^\d{4}$/, t.id);
    assert.ok((t.citations.length > 1 || t.end) && t.citations.every((c) => c.page && /^https:\/\/(archive\.org\/details|doi\.org)\//.test(c.url)), t.id);
  }
});

test('a term has an end a source prints, or the last year an almanack shows the bishop in post; the page never leaves both out', () => {
  for (const t of tenures) {
    assert.ok(Boolean(t.end) !== Boolean(t.stillInPostOn), t.id);
    assert.ok((t.end || t.stillInPostOn) >= t.start, t.id);
  }
});

test('five deaths of 1803 to 1807 come from Parliamentary History', () => {
  const dead = tenures.filter((t) => t.citations.some((c) => c.kind === 'academic')).map((t) => `${see(t)} ${t.start}-${t.end} ${t.ended}`).sort();
  assert.deepEqual(dead, ['bishop-cork-and-ross 1794-1805 died', 'bishop-derry 1768-1803 died', 'bishop-down-and-connor 1783-1804 died', 'bishop-kildare 1790-1804 died', 'bishop-raphoe 1780-1807 died']);
});

test('no term lies across the term of another bishop of the same see', () => {
  const all = [...tenures, ...others];
  for (const t of tenures) {
    const last = year(t.end || t.stillInPostOn);
    for (const o of all) {
      if (o.officeId !== t.officeId || o.personId === t.personId) continue;
      const from = year(o.start || o.startBy);
      assert.ok(from <= year(t.start) || from >= last, `${t.id} and ${o.id}`);
      const to = o.end || o.stillInPostOn;
      if (from < year(t.start) && to) assert.ok(year(to) <= year(t.start), `${t.id} and ${o.id}`);
    }
  }
});

test('terms on which the sources differ stay out', () => {
  const has = (office, start) => tenures.some((t) => see(t) === office && t.start === start);
  for (const [office, start] of [['archbishop-armagh', '1800'], ['archbishop-dublin-and-glendalough', '1660'], ['archbishop-dublin-and-glendalough', '1663'], ['archbishop-dublin-and-glendalough', '1831'],
    ['bishop-meath', '1610'], ['bishop-kilmore', '1774'], ['bishop-cloyne', '1794'], ['bishop-clonfert', '1802'], ['bishop-killaloe', '1746'],
    ['bishop-limerick', '1551'], ['bishop-meath', '1554'], ['bishop-ross', '1563'], ['bishop-kildare', '1732'], ['bishop-derry', '1634']]) assert.ok(!has(office, start), `${office} ${start}`);
  assert.ok(!tenures.some((t) => year(t.start) >= 1640 && year(t.start) < 1660), 'the vacancies of the 1640s and 1650s');
});

test('a bishop who moved is one person, and a person the site had keeps his number', () => {
  const at = (/** @type {string} */ id) => tenures.filter((t) => t.personId === id).map((t) => `${see(t)} ${t.start}`).sort();
  const named = (/** @type {string} */ name) => persons.filter((p) => p.displayName === name && Number(p.personId) >= 954001 && Number(p.personId) <= 954999).map((p) => p.personId);
  assert.deepEqual(named('William FitzGerald').map(at), [['bishop-cork-cloyne-and-ross 1857', 'bishop-killaloe-kilfenora-clonfert-and-kilmacduagh 1862']]);
  assert.equal(named('Robert Fowler').length, 2, 'the archbishop of Dublin and the later bishop of Ossory');
  assert.equal(new Set(named('Edward Synge')).size, 2, 'neither is the archbishop of Tuam');
  assert.deepEqual(at('900441'), ['bishop-raphoe 1714'], 'the archbishop of Tuam');
  assert.ok(at('920071').includes('bishop-clonfert 1782'), 'John Law');
  for (const t of tenures.filter((x) => Number(x.personId) < 954001)) assert.equal(t.matchedBy, 'the person Civgraph holds: the name, the see and the years agree');
});
