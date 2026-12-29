import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Judges of the later courts, serjeants, recorders of Dublin and lieutenants of counties and cities from Thom's directories (w85-gaps-1):
// scripts/ingest/facts/import_books_offices.py --set thom-lieutenants-judges, from the committed rows.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const OUT = 'thom-lieutenants-judges.json';
const { tenures } = readJson(`data/offices/tenures/${OUT}`);
const others = readdirSync(path.join(ROOT, 'data/offices/tenures')).filter((f) => f.endsWith('.json') && f !== OUT).flatMap((f) => readJson(`data/offices/tenures/${f}`).tenures);
const { persons } = readJson('data/elections/persons/non-candidate-persons.json');
const own = (t) => +t.personId >= 968001 && +t.personId <= 968999;
const year = (t) => (t.start ?? t.startBy ?? t.end).slice(0, 4);
const at = (office, start) => tenures.filter((t) => t.officeId === office && (t.start ?? t.startBy) === start).map((t) => t.personId);

test('every term has a start or a year in post, a printed page and no end before its start', () => {
  assert.equal(tenures.length, 201);
  for (const t of tenures) {
    assert.ok(t.start || t.startBy, t.id);
    assert.ok(t.citations.some((c) => (c.title.startsWith("Thom's") || c.title.startsWith('The Treble Almanack')) && c.page), t.id);
    if (t.end) assert.ok(t.end.slice(0, 4) >= year(t), t.id);
  }
});

test('a term another step holds is not entered again', () => {
  for (const t of tenures) {
    for (const o of others.filter((x) => x.officeId === t.officeId && x.personId === t.personId)) {
      assert.ok((o.end ?? o.stillInPostOn ?? year(o)).slice(0, 4) < year(t) || year(o) > (t.end ?? year(t)).slice(0, 4), `${t.id} and ${o.id}`);
    }
  }
});

test('a person Civgraph already had is used only with the reason written; the others are registered here', () => {
  const ids = new Set(persons.map((p) => p.personId));
  for (const t of tenures) {
    if (own(t)) assert.ok(ids.has(t.personId) && t.matchedBy.startsWith('registered by this step'), t.id);
    else assert.ok(!t.matchedBy.startsWith('registered by this step') && t.matchedBy.length > 60, t.id);
  }
});

test('the recorders of Dublin have the dates of the Assembly Rolls, not those of Thom’s list', () => {
  const recorders = tenures.filter((t) => t.officeId === 'recorder-dublin-corporation');
  assert.equal(recorders.length, 31);
  assert.deepEqual(at('recorder-dublin-corporation', '1623-01'), ['901220']); // Nathaniel Catelyn: Thom prints 1627
  assert.deepEqual(at('recorder-dublin-corporation', '1766-07-14'), ['966090']); // Sir Samuel Bradstreet: Thom prints 1767
  const morgan = persons.find((p) => p.personId === at('recorder-dublin-corporation', '1749-09-08')[0]);
  assert.equal(morgan.displayName, 'Thomas Morgan'); // Thom prints Francis Morgan, 1750
  for (const t of recorders.filter((x) => x.start?.length > 4)) assert.ok(t.citations.some((c) => c.title.includes('Calendar of Ancient Records of Dublin')), t.id);
});

test('two men of one name stay two: the serjeant of 1859 is not the lord justice of 1878, nor the lieutenant of 1857 the member for Galway', () => {
  assert.notDeepEqual(at('third-serjeant-at-law-ireland', '1859').sort(), []);
  assert.ok(!at('second-serjeant-at-law-ireland', '1859').includes('966089'));
  assert.deepEqual(at('lord-justice-of-appeal-in-ireland', '1878').sort(), ['123967', '966089']);
  assert.ok(!at('lord-lieutenant-county-galway', '1857').includes('125078'));
  assert.ok(!at('third-serjeant-at-law-ireland', '1822').includes('124200'));
});

test('the 30 lords lieutenant of counties in 1832 (Treble Almanack, p. 86): one a county, Louth and Sligo blank there', () => {
  const list = tenures.filter((t) => t.startBy === '1832');
  assert.equal(list.length, 30);
  assert.equal(new Set(list.map((t) => t.officeId)).size, 30);
  assert.equal(new Set(list.map((t) => t.personId)).size, 30);
  assert.ok(!list.some((t) => /-(louth|sligo)$/.test(t.officeId)));
  for (const t of list) {
    assert.ok(t.citations.some((c) => c.title.startsWith('The Treble Almanack, 1832') && c.page === '86'), t.id);
    assert.ok(t.citations.length === 2, `${t.id}: a second source says who the man of the title was`);
  }
  assert.equal(list.filter(own).length, 8);
  // Lord Oxmantown of 1832 is the 3rd Earl of Rosse of 1857 and the representative peer of 1845
  assert.deepEqual(at('lord-lieutenant-kings-county', '1832'), ['126478']);
  assert.deepEqual(others.filter((t) => t.personId === '126478').map((t) => t.officeId).sort(), ['irish-representative-peer', 'lord-lieutenant-kings-county']);
  assert.ok(!others.some((t) => t.personId === '901124') && !persons.some((p) => p.personId === '901124'));
});
