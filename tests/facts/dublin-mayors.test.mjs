import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The Lord Mayors and sheriffs of Dublin 1787 to 1883 in the years the other sets lack (w85-gaps-1):
// scripts/ingest/facts/import_books_offices.py --set dublin-mayors, from the committed rows.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const { tenures } = readJson('data/offices/tenures/dublin-mayors-1787-1883.json');
const others = ['books-old-mayors', 'council-directories'].flatMap((f) => readJson(`data/offices/tenures/${f}.json`).tenures);
const { persons } = readJson('data/elections/persons/non-candidate-persons.json');
const OFFICES = ['mayor-dublin-corporation', 'sheriff-dublin-city', 'high-sheriff-dublin-city'];
const own = (t) => +t.personId >= 965001 && +t.personId <= 965999;
const slot = (t) => `${t.officeId.startsWith('mayor') ? 'mayor' : 'sheriff'} ${t.startBy}`;
const holders = (role, y) => [...others, ...tenures].filter((t) => OFFICES.includes(t.officeId) && slot(t) === `${role} ${y}`).map((t) => t.personId);

test('every term is in a year the other sets lack, and has a year of office, a note and the page', () => {
  assert.equal(tenures.length, 185);
  const mayors = new Set(others.filter((t) => t.officeId === OFFICES[0]).map((t) => t.startBy));
  for (const t of tenures) {
    assert.ok(OFFICES.includes(t.officeId) && t.start === null && t.end === null && /^1[78]\d\d$/.test(t.startBy), t.id);
    assert.ok(t.note.includes(` for ${t.startBy}`), t.id);
    assert.deepEqual(t.citations.map((c) => c.page), ['1328'], t.id);
    if (t.officeId === OFFICES[0]) assert.ok(!mayors.has(t.startBy), t.id);
  }
});

test('from 1787 to 1884 every year has its Lord Mayor and its sheriffs: two to the pair of 1840, then one', () => {
  for (let y = 1787; y <= 1884; y += 1) {
    if (y === 1842) continue; // the list goes from 1841-42 to 1843
    assert.equal(holders('mayor', y).length, [1799, 1871].includes(y) ? 2 : 1, `Lord Mayor ${y}`);
    const sheriffs = holders('sheriff', y);
    assert.equal(sheriffs.length, y < 1841 ? 2 : 1, `sheriffs ${y}`);
    assert.equal(new Set(sheriffs).size, sheriffs.length, `one man twice in ${y}`);
  }
});

test('a person Civgraph already had is used only with the reason written; the others are registered here', () => {
  const ids = new Set(persons.map((p) => p.personId));
  for (const t of tenures) {
    if (own(t)) assert.ok(ids.has(t.personId), t.id);
    else assert.ok(!t.matchedBy.startsWith('registered by this step') && t.matchedBy.length > 40, t.id);
  }
  assert.equal(new Set(tenures.filter(own).map((t) => t.personId)).size, 102);
});

test('members of parliament and men who served twice are one person', () => {
  const mayor = (y) => holders('mayor', y)[0];
  assert.deepEqual([1815, 1841, 1844, 1849, 1850, 1851, 1864, 1874, 1880, 1882].map(mayor),
    ['125407', '123772', '124016', '124016', '124799', '127158', '124919', '124164', '122834', '124391']);
  for (const [a, b] of [[1809, 1819], [1812, 1820], [1821, 1840], [1864, 1875], [1865, 1879], [1866, 1873], [1868, 1869], [1877, 1878]]) assert.equal(mayor(a), mayor(b), `${a} and ${b}`);
});

test('men of one name with nothing else to join them stay apart', () => {
  assert.notEqual(holders('mayor', 1843)[0], holders('sheriff', 1847)[0]); // George Roe
  assert.notEqual(holders('mayor', 1855)[0], holders('sheriff', 1865)[0]); // Joseph Boyce
  assert.notEqual(holders('mayor', 1839)[0], holders('sheriff', 1820)[1]); // Sir R. W. Brady, Sir N. W. Brady
});
