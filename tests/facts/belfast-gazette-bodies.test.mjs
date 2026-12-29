import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The other public offices the Belfast Gazette prints (w80-gazette, scripts/ingest/facts/import_books_offices.py --set
// belfast-gazette-bodies, from the committed rows data/facts/belfast-gazette-bodies.json).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const TAG = '@w80-gazette';
const rows = readJson('data/facts/belfast-gazette-bodies.json');
const { tenures } = readJson('data/offices/tenures/belfast-gazette-bodies.json');
const { offices } = readJson('data/offices/offices.json');
const { texts } = readJson('data/facts/belfast-gazette-bodies-wording.json');
const { persons: register } = readJson('data/facts/belfast-gazette-bodies-register.json');
const mine = (id) => +id >= 958001 && +id <= 960999;
const persons = readJson('data/elections/persons/non-candidate-persons.json').persons.filter((p) => mine(p.personId));
const of = (officeId, personId) => tenures.filter((t) => t.officeId === officeId && (!personId || t.personId === personId));

test('every term has its notice, and the address names the same issue and page', () => {
  assert.equal(tenures.length, rows.tenures.length);
  assert.equal(new Set(tenures.map((t) => t.id)).size, tenures.length);
  for (const t of tenures) for (const c of t.citations) {
    const [, issue, page] = c.title.match(/^Belfast Gazette, issue (\d+), \d{1,2} [A-Z][a-z]+ \d{4}, p\. (\d+)$/) || [];
    assert.ok(issue, `${t.id}: ${c.title}`);
    assert.equal(c.url, `https://www.thegazette.co.uk/Belfast/issue/${issue}/page/${page}`);
    assert.equal(c.fact, `bg-${issue}-p${page}${TAG}`);
  }
});

test('a term has a first day or an "in post by" date, never both, and nobody is in post after the last notice cited', () => {
  for (const t of tenures) {
    assert.notEqual(!!t.start, !!t.startBy, t.id);
    const years = t.citations.map((c) => +c.title.match(/ (\d{4}), p\./)[1]);
    assert.ok(+(t.start || t.startBy).slice(0, 4) <= Math.max(...years), t.id);
    if (t.stillInPostOn) {
      assert.ok(t.stillInPostOn > (t.start || t.startBy), t.id);
      assert.equal(+t.stillInPostOn.slice(0, 4), Math.max(...years), t.id);
    }
  }
});

test('nobody is joined on the name alone, and everybody registered holds an office here', () => {
  for (const t of tenures) assert.match(t.matchedBy, mine(t.personId) ? /^registered by this step: / : /^the person Civgraph holds: .{40}/, t.id);
  assert.deepEqual(persons.map((p) => p.personId), Object.values(register).map(String).sort((a, b) => a - b));
  const holders = new Set(tenures.map((t) => t.personId));
  for (const p of persons) assert.ok(holders.has(p.personId), p.displayName);
});

test('no address, honours letters or rank is taken with a name', () => {
  assert.doesNotMatch(JSON.stringify(rows), /\b(Road|Street|Avenue|Terrace|Drive|Lane|BT\d{1,2})\b/);
  for (const p of persons) assert.doesNotMatch(p.displayName, /\b(Esq|D\.L|J\.P|O\.B\.E|M\.B\.E|Colonel|Major|Captain|Dr|Mr|Mrs|Miss|Ms)\b/, p.displayName);
});

test('the notes and the names of the offices are the registered texts', () => {
  const notes = new Set(Object.entries(texts).filter(([k]) => k.startsWith('note_')).map(([, v]) => v));
  for (const t of tenures) if (t.note) assert.ok(notes.has(t.note), `${t.id}: ${t.note}`);
  const nameOf = new Map(offices.map((o) => [o.id, o.name]));
  for (const o of rows.offices) assert.equal(texts[`office_${o.id}`], nameOf.get(o.id));
  const at = new Set(readJson('data/owner-wording.json').items.flatMap((i) => i.at));
  for (const k of Object.keys(texts)) assert.ok(at.has(`facts-text:belfast-gazette-bodies-wording:${k}`), k);
});

test('resident magistrates read on the page', () => {
  assert.equal(of('ni-resident-magistrate').length, 62);
  assert.equal(of('ni-deputy-resident-magistrate').length, 19);
  // John Martin Mark M.P., solicitor, issue 671; the magistrate and the member are one man (issue 588)
  assert.deepEqual(of('ni-resident-magistrate', '103895').map((t) => [t.start, t.note]), [['1934-05-01', 'County Antrim']]);
  // William Weatherup: temporary from 1943, on every yearly notice held to 1968
  assert.deepEqual(of('ni-deputy-resident-magistrate').filter((t) => t.citations.length === 26).map((t) => [t.start, t.stillInPostOn]), [['1943-04-30', '1968-04-05']]);
});
