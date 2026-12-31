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
    // a board's notice may be printed in December for an appointment from January
    assert.ok(+(t.start || t.startBy).slice(0, 4) <= Math.max(...years) + (/^(chair|member)-|-vice-chair$/.test(t.officeId) && /-0[1-7]-01$/.test(t.start) ? 1 : 0), t.id);
    if (t.stillInPostOn) {
      assert.ok(t.stillInPostOn > (t.start || t.startBy), t.id);
      assert.equal(+t.stillInPostOn.slice(0, 4), Math.max(...years), t.id);
    }
  }
});

test('nobody is joined on the name alone, and everybody registered holds an office here', () => {
  for (const t of tenures) assert.match(t.matchedBy, mine(t.personId) ? /^registered by this step: / : /^the person Civgraph holds: .{40}/, t.id);
  // an id given here to someone later joined to a person Civgraph holds stays in the register and is never used again
  const retired = rows.retiredIds;
  assert.deepEqual(persons.map((p) => p.personId), Object.values(register).map(String).filter((id) => !retired[id]).sort((a, b) => a - b));
  for (const [id, held] of Object.entries(retired)) {
    assert.ok(Object.values(register).map(String).includes(id), id);
    assert.ok(rows.joinedAs[held] || persons.some((p) => p.personId === held), `${id}: ${held}`);
  }
  const holders = new Set(tenures.map((t) => t.personId));
  for (const p of persons) assert.ok(holders.has(p.personId), p.displayName);
});

test('a person held already has the surname and a forename the notice prints', () => {
  const registry = Object.values(readJson('data/elections/persons/person_registry.json').entities);
  const held = new Map([...registry, ...readJson('data/elections/persons/non-candidate-persons.json').persons].map((p) => [String(p.personId), p]));
  const words = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z' -]/g, '').split(' ').filter(Boolean);
  const joined = new Set(rows.tenures.map((t) => t.person).filter((p) => !p.startsWith('+')));
  assert.deepEqual(Object.keys(rows.joinedAs).sort(), [...joined].sort());
  for (const [id, name] of Object.entries(rows.joinedAs)) {
    const p = held.get(id);
    assert.ok(p, `${id}: ${name}`);
    const known = [p.displayName, ...(p.aliases || [])].flatMap(words);
    const printed = words(name);
    const surname = printed.pop();
    assert.ok(known.includes(surname), `${id}: ${name} is not ${p.displayName}`);
    const forenames = printed.filter((w) => w.length > 1 && w !== 'lord');
    const nicknames = { eddie: ['edward'] };
    if (forenames.length) assert.ok(forenames.some((f) => known.some((k) => k === f || k === f[0] || (k.length > 2 && f.startsWith(k)) || (nicknames[k]?.includes(f)))), `${id}: ${name} is not ${p.displayName}`);
  }
});

// Decision rule M: a person who may be living is joined only when a source other than the Gazette names him in the post,
// the notice itself says who he is, or the owner explicitly approves the join (board-people-2026-12-29.html, 31 Dec 2026).
// The rest are known to have died, or would now be over 105 with no later sign of life (owner approval, 31 Dec 2026:
// born <= 1920, or of age 21 by <= 1941).
test('each person joined is known dead, over 105, named in the post by another source, or owner-approved', () => {
  assert.deepEqual(Object.keys(rows.joinedOn).sort(), Object.keys(rows.joinedAs).sort());
  for (const [id, j] of Object.entries(rows.joinedOn)) {
    assert.ok(j.source, id);
    if (j.rule === 'died') assert.match(j.died, /^(19|20)\d\d/, id);
    else if (j.rule === 'born') assert.ok(Number(j.born.slice(0, 4)) <= 1920, id);
    else if (j.rule === 'of-age-by') assert.ok(j.year <= 1941, id);
    else if (j.rule === 'owner') assert.match(j.approved, /^202\d-\d\d-\d\d$/, id);
    else {
      assert.ok(['M', 'notice'].includes(j.rule), id);
      if (j.rule === 'M') assert.doesNotMatch(j.source, /Gazette/, id);
    }
  }
  assert.deepEqual(Object.entries(rows.joinedOn).filter(([, j]) => ['M', 'notice'].includes(j.rule)).map(([id]) => id).sort(), ['100565', '134167', '139602', '142381', '48872', '60097', '905005', '910228', '950500']);
});

test('no address, honours letters or rank is taken with a name', () => {
  assert.doesNotMatch(JSON.stringify(rows).replaceAll('Road Transport Board', ''), /\b(Road|Street|Avenue|Terrace|Drive|Lane|BT\d{1,2})\b/);
  // "Mrs" stays only where the notice prints nothing but the husband's name
  assert.deepEqual(persons.filter((p) => /\bMrs\b/.test(p.displayName)).map((p) => p.displayName).sort(), ['Mrs James A. Mackie', 'Mrs Martin Wallace', 'Mrs W. S. Kingan']);
  for (const p of persons) assert.doesNotMatch(p.displayName, /\b(Esq|D\.L|J\.P|O\.B\.E|M\.B\.E|Colonel|Major|Captain|Dr|Mr|Miss|Ms)\b/, p.displayName);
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

test('the public boards, 1931 to 2001', () => {
  const boards = tenures.filter((t) => /^(chair|member)-|-vice-chair$|^police-authority-ni-chair$/.test(t.officeId));
  assert.equal(boards.length, 541);
  assert.equal(new Set(boards.map((t) => t.officeId)).size, 34);
  assert.equal(boards.filter((t) => !mine(t.personId)).length, 129);
  // a term runs on while each appointment follows the last: the Housing Trust's first chair, appointed in 1945, 1950 and 1955
  const [obrien] = of('chair-ni-housing-trust').filter((t) => t.start === '1945-02-14');
  assert.deepEqual([obrien.stillInPostOn, obrien.citations.length], ['1955-02-25', 3]);
  // Archibald Shiells, "a member of the Board since 1948" (issue 2352): one term, chair from 1966
  const [shiells] = of('chair-ni-electricity-board').filter((t) => t.startBy === '1966-03-25');
  assert.deepEqual(of('member-ni-electricity-board', shiells.personId).map((t) => t.start), ['1948-11-10']);
  // Frank Aubrey Pope gave up the chair of the Ulster Transport Authority and stayed on it as a member (issue 1557)
  const [pope] = tenures.filter((t) => t.officeId === 'chair-ni-ulster-transport-authority' && t.end);
  assert.deepEqual([pope.startBy, pope.end, pope.ended], ['1951-04-27', '1951-04-30', 'resigned']);
  assert.deepEqual(of('member-ni-ulster-transport-authority', pope.personId).map((t) => t.start), ['1951-05-01']);
  // the day an appointment was to run out is never an end: only a resignation or a death that a later notice gives
  assert.deepEqual(boards.filter((t) => t.end && t.officeId.endsWith('national-assistance-board')).map((t) => [t.start, t.end, t.ended]).sort(), [
    ['1948-05-29', '1956-03-31', 'resigned'], // John Fawcett Gordon, chair (issue 1816)
    ['1951-09-01', '1963-02-04', 'died'], // Henry Burdge (issue 2177)
    ['1956-04-16', '1962-10-04', 'died'], // Sir Percival Brown, chair (issue 2159)
    ['1961-04-01', '1964-11-30', 'died'], // Robert Getgood (issue 2282)
    ['1963-03-01', '1963-10-02', 'died'], // James Dixon (issue 2215)
  ]);
  assert.equal(boards.filter((t) => t.end).length, 6);
});
