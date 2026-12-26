// Who led the 26 councils in the Northern Ireland Yearbook 2003, 2004 and 2008 (scripts/ingest/facts/import_ni_yearbooks.py;
// owner approvals of 23 Dec 2026, stream w64-yearbooks).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TENURE_ROLES, checkFactsModel, formatSpan, indexFactsModel, loadFactsModel, tenureTitle } from '../../scripts/lib/facts-model.mjs';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
/** @type {Array<{ id: string, personId: string, officeId: string, start: string | null, startBy: string, stillInPostOn?: string, end: string | null, role?: string, began: string | null, note?: string, citations: Array<{ title: string, page: string, readerNote: string }> }>} */
const tenures = json('data/offices/tenures/ni-yearbooks.json').tenures;
/** @type {Map<string, { id: string, name: string, kind: string, institution: string }>} */
const offices = new Map(json('data/offices/offices.json').offices.map((/** @type {any} */ o) => [o.id, o]));
const persons = json('data/elections/persons/non-candidate-persons.json').persons;
const words = json('data/facts/ni-yearbooks-wording.json').texts;
const kindOf = (/** @type {{ officeId: string }} */ t) => /** @type {{ kind: string }} */ (offices.get(t.officeId)).kind;
const of = (/** @type {string} */ officeId) => tenures.filter((t) => t.officeId === officeId);

test('the owner\'s 166 clearest entries, the committee chairs and the chief executives, and no other officer', () => {
  /** @type {Record<string, number>} */
  const n = {};
  for (const t of tenures) n[kindOf(t)] = (n[kindOf(t)] || 0) + 1;
  assert.equal(['mayor', 'deputy-mayor', 'council-chair', 'council-vice-chair', 'high-sheriff'].reduce((sum, k) => sum + (n[k] || 0), 0), 148);
  assert.equal(n['councillor'], 18);
  assert.equal(n['council-committee'], 331);
  assert.equal(n['council-chief-executive'], 34);
  assert.equal(tenures.length, 531);
});

const byGazette = (/** @type {any} */ t) => t.citations.some((/** @type {any} */ c) => (c.fact || '').endsWith('@w68-gazette'));

test('a yearbook gives no start and no end: every tenure is in post by its year, cited to the edition and page with the note on its date', () => {
  // the Belfast Gazette gives one term its year and a second source (tests/facts/belfast-gazette.test.mjs)
  assert.deepEqual(tenures.filter(byGazette).map((t) => t.id), ['high-sheriff-belfast:97296:by-2004']);
  for (const t of tenures) {
    if (byGazette(t)) continue;
    assert.equal(t.start, null, t.id);
    assert.equal(t.end, null, t.id);
    assert.match(t.startBy, /^(2002|2004|2007)$/, t.id);
    for (const c of t.citations) {
      const m = /^Northern Ireland Yearbook (2003|2004|2008), p\. (\d+)$/.exec(c.title);
      assert.ok(m, c.title);
      assert.equal(m[2], c.page);
      assert.equal(c.readerNote, words[`source_note_${m[1]}`]);
    }
  }
  const [mcNaney] = of('chief-executive-council-belfast');
  assert.equal(formatSpan(null, null, mcNaney), 'in post by 2002; still in post in 2007');
});

test('two editions make one tenure only for the same person in the same post', () => {
  const plans = of('council-committee-belfast-contract-services');
  assert.deepEqual(plans.map((t) => [t.startBy, t.role]).sort(), [['2002', 'chair'], ['2002', 'vice-chair'], ['2004', 'chair'], ['2004', 'deputy-chair']]);
  for (const t of tenures.filter((x) => !byGazette(x))) assert.equal(t.citations.length > 1, Boolean(t.stillInPostOn), t.id);
  // A council changes its head each year: the 2008 edition never extends an earlier term.
  for (const t of tenures) if (t.stillInPostOn === '2007') assert.equal(kindOf(t), 'council-chief-executive', t.id);
});

test('one office a committee, named with its council; its tenures say the post held, and no other tenure does', () => {
  for (const t of tenures) {
    assert.equal(Boolean(t.role), kindOf(t) === 'council-committee', t.id);
    if (t.role) assert.ok(TENURE_ROLES[t.role], t.role);
  }
  const committees = [...offices.values()].filter((o) => o.kind === 'council-committee');
  assert.equal(committees.length, 130);
  for (const o of committees) assert.match(o.name, /(Committee|Board) \([^()]+ Council\)$/, o.id);
  assert.equal(tenureTitle('Planning Committee (Derry City Council)', { role: 'chair' }), 'Chair, Planning Committee (Derry City Council)');
  assert.equal(tenureTitle('Mayor of Derry', {}), 'Mayor of Derry');
});

test('a vice-chairman is filed as one, not as a deputy mayor', () => {
  for (const [id, o] of offices) if (id.startsWith('vice-chair-') && !id.endsWith('-board-of-guardians')) assert.deepEqual([o.kind, /^Vice-Chairman of /.test(o.name)], ['council-vice-chair', true], id);
});

test('34 chief executives registered from 909001, name and post only; the doubtful ones are left out', () => {
  const block = persons.filter((/** @type {any} */ p) => +p.personId >= 909001 && +p.personId <= 909099);
  assert.deepEqual(block.map((/** @type {any} */ p) => p.personId), Array.from({ length: 34 }, (_, i) => String(909001 + i)));
  for (const p of block) {
    assert.deepEqual(Object.keys(p).sort(), ['aliases', 'basis', 'citations', 'displayName', 'key', 'officialPersonIds', 'personId'], p.displayName);
    assert.ok(p.basis.every((/** @type {string} */ id) => offices.get(id)?.kind === 'council-chief-executive'), p.displayName);
  }
  assert.ok(!block.some((/** @type {any} */ p) => /Connor|Burke|Fraz/.test(p.displayName)));
  assert.equal(of('chief-executive-council-fermanagh').length, 0);
});

test('a co-opted member\'s note is the wording set out for the owner', () => {
  for (const t of tenures.filter((x) => kindOf(x) === 'councillor')) {
    // As labels (owner, 24 Dec 2026, the structured-labels table, 62).
    const [area, election, seated] = (t.note || '').split(' · ');
    assert.match(area || '', new RegExp(`^${words.member_area.replace('{area}', '[^·]+')}$`), t.id);
    assert.match(election || '', new RegExp(`^${words.member_election.replace('{year}', '(2001|2005)')}$`), t.id);
    assert.equal(seated, words.member_seated, t.id);
    assert.equal(t.began, null, 'the book does not say how the seat was filled');
  }
});

test('the rule on roles, and the order of an office\'s holders when a source gives only a date in post by', () => {
  const model = loadFactsModel(process.cwd());
  assert.deepEqual(checkFactsModel({ ...model, tenures: model.tenures.filter((t) => t.id.startsWith('council-committee-derry-planning:')) }, {}).filter((e) => /role/.test(e)), []);
  const [one] = model.tenures.filter((t) => t.officeId === 'council-committee-derry-planning');
  assert.ok(checkFactsModel({ ...model, tenures: [{ ...one, role: undefined }] }, {}).some((e) => /has a role/.test(e)));
  const derry = /** @type {any[]} */ (indexFactsModel(model).tenuresByOffice.get('mayor-derry')).map((t) => t.start || t.startBy || t.end);
  assert.deepEqual(derry.map((d) => String(d).slice(0, 4)), derry.map((d) => String(d).slice(0, 4)).sort());
});
