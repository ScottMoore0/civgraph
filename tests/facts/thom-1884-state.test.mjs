import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The Lords Lieutenant, commanders, judges and law officers of Thom's Official Directory for 1884 (w85-gaps-1):
// scripts/ingest/facts/import_books_offices.py --set thom-1884-state, from the committed rows.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const OUT = 'thom-1884-state-offices.json';
const { tenures } = readJson(`data/offices/tenures/${OUT}`);
const others = readdirSync(path.join(ROOT, 'data/offices/tenures')).filter((f) => f.endsWith('.json') && f !== OUT).flatMap((f) => readJson(`data/offices/tenures/${f}`).tenures);
const { persons } = readJson('data/elections/persons/non-candidate-persons.json');
const own = (t) => +t.personId >= 966001 && +t.personId <= 966999;
const at = (office, start) => tenures.filter((t) => t.officeId === office && t.start === start).map((t) => t.personId);

test('every term has a start, a page of the list or a second source, and no end before its start', () => {
  assert.equal(tenures.length, 294);
  for (const t of tenures) {
    assert.ok(/^\d{4}(-\d\d(-\d\d)?)?$/.test(t.start) && t.citations.length > 0, t.id);
    if (t.end) assert.ok(t.end.slice(0, 4) >= t.start.slice(0, 4), t.id);
    const thom = t.citations.filter((c) => c.title.startsWith("Thom's"));
    if (thom.length) assert.ok(['750', '751', '753'].includes(thom[0].page), t.id);
    else assert.ok(t.citations.length > 1, t.id);
  }
});

test('a term another step holds is not entered again', () => {
  const span = (t) => [(t.start ?? t.startBy ?? t.end).slice(0, 4), (t.end ?? t.start ?? t.startBy).slice(0, 4)];
  for (const t of tenures) {
    const [a, b] = span(t);
    for (const o of others.filter((x) => x.officeId === t.officeId && x.personId === t.personId)) {
      const [c, d] = span(o);
      assert.ok(b < c || d < a || (b === c && t.id !== o.id), `${t.id} and ${o.id}`);
    }
  }
});

test('before 1692 a Lord Lieutenant stands on two sources', () => {
  const early = tenures.filter((t) => t.officeId === 'lord-lieutenant-of-ireland' && t.start < '1692');
  assert.equal(early.length, 10);
  for (const t of early) assert.equal(t.citations.length, 2, t.id);
});

test('a person Civgraph already had is used only with the reason written; the others are registered here', () => {
  const ids = new Set(persons.map((p) => p.personId));
  for (const t of tenures) {
    if (own(t)) assert.ok(ids.has(t.personId) && t.matchedBy.startsWith('registered by this step'), t.id);
    else assert.ok(!t.matchedBy.startsWith('registered by this step') && t.matchedBy.length > 60, t.id);
  }
});

test('one man of several offices is one person, and men of one name are not joined on it', () => {
  const plunket = ['solicitor-general-for-ireland 1803', 'attorney-general-for-ireland 1805', 'chief-justice-of-the-irish-common-pleas 1827', 'lord-chancellor-of-ireland 1830-12-23'];
  for (const k of plunket) assert.deepEqual(at(...k.split(' ')), ['125434'], k);
  assert.ok(!at('attorney-general-for-ireland', '1850').includes('124758')); // John Hatchell: the member for Wexford is his son
  assert.ok(!at('attorney-general-for-ireland', '1803').includes('124313')); // Standish O'Grady: the member for Limerick is his son
  assert.ok(!at('baron-of-the-irish-exchequer', '1821').includes('125854')); // Richard Pennefather: the member for Cashel died in 1831
});
