// How Ireland Voted 2020 (Gallagher, Marsh and Reidy, eds, 2021) on Civgraph (stream w34-hiv2020):
// the Dáil and Seanad 2020 contests read against the volume (data/elections/hiv2020-checks.json),
// the TDs' occupations from its Appendix B (reference-occupations.json, shown on person pages and
// loaded into person_facts), their birth months where Civgraph had none or only the year
// (reference-dates.json), and the book cited on the eleven Taoiseach's nominees of 27 June 2020.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { toHtmlString } from '@civgraph/core/html.js';
import { personBody } from '@civgraph/ui/templates/records/person.js';
import { referenceOccupations } from '../../scripts/lib/reference-person-facts.mjs';

const at = (/** @type {string} */ file) => new URL(`../../${file}`, import.meta.url);
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(at(file), 'utf8'));
const registryIds = new Set(json('data/elections/persons/person_registry.json').entities.map((/** @type {{ personId: number | string }} */ e) => String(e.personId)));

test('HIV-01 every contest read against the volume exists, and only agreement marks it checked', () => {
  const doc = json('data/elections/hiv2020-checks.json');
  const dail = doc.records.filter((/** @type {{ file: string }} */ r) => r.file.includes('/dail-eireann/2020-02-08/'));
  const seanad = doc.records.filter((/** @type {{ file: string }} */ r) => r.file.includes('/seanad-eireann/2020-03-30/'));
  assert.equal(dail.length, 39);
  assert.equal(seanad.length, 7);
  for (const r of doc.records) {
    assert.ok(existsSync(at(r.file)), r.file);
    assert.ok(['agrees', 'differs'].includes(r.status), r.file);
    assert.ok(r.check && r.figuresAgreed > 0, r.file);
    // a difference is only ever noted, with the volume's page; a Dáil contest that agrees has none
    for (const d of r.differences ?? []) assert.match(d.note, /\(.*p\. \d+/, `${r.file}: ${d.field}`);
    if (r.status === 'agrees' && dail.includes(r)) assert.equal((r.differences ?? []).length, 0, r.file);
  }
  assert.deepEqual(doc.counts, { contests: 46, agrees: doc.records.filter((/** @type {{ status: string }} */ r) => r.status === 'agrees').length, differs: doc.records.filter((/** @type {{ status: string }} */ r) => r.status === 'differs').length });
  const volume = json('data/elections/walker-volumes.json').volumes.find((/** @type {{ id: string }} */ v) => v.id === 'hiv-2020');
  assert.deepEqual(volume.rules.map((/** @type {{ body: string }} */ r) => r.body), ['dail-eireann', 'seanad-eireann']);
});

test('HIV-02 occupations: one cited phrase a TD, every person in the registry', () => {
  const doc = json('data/elections/persons/reference-occupations.json');
  const ids = Object.keys(doc.people);
  assert.equal(ids.length, 159);
  for (const id of ids) {
    assert.ok(registryIds.has(id), `${id} is not in the registry`);
    const rows = referenceOccupations(doc, id);
    assert.equal(rows.length, 1, id);
    assert.ok(rows[0]?.occupation, id);
    assert.match(String(rows[0]?.source), /^Michael Gallagher, Michael Marsh and Theresa Reidy \(eds\), How Ireland Voted 2020: The End of an Era \(2021\), p\. 3(4[89]|5[0-4])$/, id);
  }
  assert.deepEqual(referenceOccupations(doc, 'no-such-person'), []);
  assert.deepEqual(referenceOccupations({ people: { 1: [{ value: ' ' }] } }, 1), []);
});

test('HIV-03 birth months from the volume only where Civgraph had no date, or only the year', () => {
  const doc = json('data/elections/persons/reference-dates.json');
  assert.ok(doc.sources['hiv-2020']);
  const rows = Object.entries(doc.people).filter(([, r]) => /** @type {{ source: string }} */ (r).source === 'hiv-2020');
  assert.equal(rows.length, 8);
  for (const [id, r] of rows) {
    const row = /** @type {{ born: string, page: string, preferOver?: { born: string } }} */ (r);
    assert.ok(registryIds.has(id), id);
    assert.match(row.born, /^\d{4}-\d{2}$/, id);
    assert.match(row.page, /^3(4[89]|5[0-4])$/, id);
    // a preferred month is in the year Wikidata gives, never another
    if (row.preferOver) assert.ok(row.preferOver.born.includes(row.born.slice(0, 4)), id);
  }
});

test('HIV-04 the book is cited on the eleven Taoiseach nominees of 2020, after their member records', () => {
  const extra = Object.fromEntries(Object.entries(json('data/offices/tenure-extra-citations.json').tenures)
    .filter(([id]) => id.startsWith('seanad-taoiseach-nominee:')));
  const { tenures } = json('data/offices/tenures/seanad.json');
  const byId = new Map(tenures.map((/** @type {{ id: string }} */ t) => [t.id, t]));
  assert.equal(Object.keys(extra).length, 11);
  for (const [id, cites] of Object.entries(extra)) {
    const tenure = byId.get(id);
    assert.ok(tenure, id);
    assert.equal(tenure.start, '2020-06-29');
    assert.equal(tenure.citations[0].kind, 'official');
    assert.deepEqual(tenure.citations.slice(1), cites);
    for (const c of /** @type {{ kind: string, page: string }[]} */ (cites)) assert.deepEqual([c.kind, c.page], ['book', '289-290']);
  }
});

test('HIV-05 the record page shows the occupation in its infobox, with its reference', () => {
  const html = toHtmlString(personBody({
    id: '1', slug: 'jane-doe-1', name: 'Jane Doe',
    occupations: [{ occupation: 'Teacher', source: 'How Ireland Voted 2020 (2021), p. 348' }],
  }).body);
  assert.match(html, /Occupation/);
  assert.match(html, /Teacher/);
  assert.ok(html.includes('How Ireland Voted 2020 (2021), p. 348'));
});
