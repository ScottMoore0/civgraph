import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The Belfast Gazette's notices of appointment and election, 1922-2026 (w68-gazette, scripts/ingest/facts/import_books_offices.py
// --set belfast-gazette, from the committed rows data/facts/belfast-gazette-offices.json).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const TAG = '@w68-gazette';
const rows = readJson('data/facts/belfast-gazette-offices.json');
const { tenures } = readJson('data/offices/tenures/belfast-gazette.json');
const { offices } = readJson('data/offices/offices.json');
const { texts } = readJson('data/facts/belfast-gazette-wording.json');
const { persons: register } = readJson('data/facts/belfast-gazette-register.json');
const persons = readJson('data/elections/persons/non-candidate-persons.json').persons.filter((p) => +p.personId >= 950001 && +p.personId <= 951999);
const of = (officeId, personId) => tenures.filter((t) => t.officeId === officeId && (!personId || t.personId === personId));

test('every term has a notice with its issue, date and page, and the address names the same issue and page', () => {
  assert.equal(tenures.length, rows.tenures.length);
  for (const t of tenures) for (const c of t.citations) {
    const [, issue, page] = c.title.match(/^Belfast Gazette, (?:supplement to )?issue (\d+), \d{1,2} [A-Z][a-z]+ \d{4}, p\. (\d+)$/) || [];
    assert.ok(issue, `${t.id}: ${c.title}`);
    assert.equal(c.url, `https://www.thegazette.co.uk/Belfast/issue/${issue}/page/${page}`);
    assert.equal(c.fact, `bg-${issue}-p${page}${TAG}`);
    assert.equal(c.kind, 'official');
  }
  assert.equal(new Set(tenures.map((t) => t.id)).size, tenures.length);
});

test('a term starts on the day the notice prints, or is in post by the date of the notice, never both; no term starts after its notice\'s year', () => {
  for (const t of tenures) {
    assert.notEqual(!!t.start, !!t.startBy, t.id);
    if (t.end) assert.ok(t.end >= (t.start || t.startBy).slice(0, t.end.length), `${t.id}: ends before it starts`);
    const printed = Math.max(...t.citations.map((c) => +c.title.match(/ (\d{4}), p\./)[1]));
    assert.ok(+(t.start || t.startBy).slice(0, 4) <= printed + 1, t.id);
  }
});

test('a term another import wrote gets the day and the notice in its own file, and keeps its id and its older sources', () => {
  const files = new Map();
  assert.ok(rows.dated.length > 100);
  // a start outside the year the older book gives is a correction: the notice and a second source, not the Gazette, agree against it
  const corrected = rows.dated.filter((r) => r.corrects);
  const byId = (a, b) => (a[0] < b[0] ? -1 : 1);
  // Faulkner's term (54656) ends, and Bradford's begins, on the day CAIN gives for the resignation; Scott was sheriff of Tyrone in 1966, not 1965 (w81-disagreements)
  assert.deepEqual(corrected.map((r) => [r.id, r.start]).sort(byId), [
    ['ni-minister-of-labour:104189:1939', '1938-08-29'], ['ni-minister-of-education:104108:1933', '1937-12-01'],
    ['ni-minister-of-public-security:103966:1942', '1943-05-06'], ['ni-minister-of-education:103966:1952', '1950-01-12'],
    ['ni-minister-of-home-affairs:103986:1945', '1949-11-04'],
    ['ni-minister-of-development:104077:1967', '1966-10-07'], ['ni-minister-of-education:104077:1969-01', '1968-12-19'],
    ['ni-minister-of-commerce:56314:1969-05', '1969-01-24'], ['ni-minister-of-commerce:54656:to-1969-05', '1963-03-27'], ['ni-high-sheriff-county-tyrone:916302:1965', '1966-01-01']].sort(byId));
  for (const r of corrected) assert.ok(r.citations.some((c) => c.startsWith('bg-')) && r.citations.some((c) => /^(hansard|dib2009|cain|wikipedia)-/.test(c)) || r.personId === '916302', r.id);   // 916302: the notice of the year before names another man
  for (const r of rows.dated) {
    if (!files.has(r.file)) files.set(r.file, new Map(readJson(`data/offices/tenures/${r.file}`).tenures.map((t) => [t.id, t])));
    const t = files.get(r.file).get(r.id);
    assert.ok(t, r.id);
    assert.equal(t.start || undefined, r.start || r.was.start || undefined, r.id);
    if (r.start && r.was.start && !r.corrects) assert.ok(r.start.startsWith(r.was.start), `${r.id}: ${r.start} is not within ${r.was.start}`);
    assert.ok(!(t.start && t.startBy), r.id);
    if (r.end) assert.deepEqual([t.end, t.ended], [r.end, r.ended], r.id);
    if (r.note) assert.equal(t.note, r.note, r.id);
    assert.deepEqual(t.citations.filter((c) => c.fact?.endsWith(TAG)).map((c) => c.fact), r.citations.map((c) => c + TAG), r.id);
    assert.ok(t.citations.some((c) => !c.fact?.endsWith(TAG)), `${r.id}: the older source is gone`);
  }
});

test('Commerce in 1969: Faulkner to 24 January, Bradford from that day, and nobody between them', () => {
  const held = fs.readdirSync(path.join(ROOT, 'data/offices/tenures')).filter((f) => f.endsWith('.json')).flatMap((f) => readJson(`data/offices/tenures/${f}`).tenures)
    .filter((t) => t.officeId === 'ni-minister-of-commerce' && t.end >= '1969' && t.start < '1970');
  assert.deepEqual(held.map((t) => [t.personId, t.start, t.end, t.ended]), [['54656', '1963-03-27', '1969-01-24', 'resigned'], ['56314', '1969-01-24', '1971-03', null]]);
  assert.equal(rows.withdrawn.length, 1);
  for (const r of rows.withdrawn) assert.ok(!readJson(`data/offices/tenures/${r.file}`).tenures.some((t) => t.id === r.id), r.id);
});

test('a senator the honours list has is not a second time here: the entry keeps its id and year and gets the notice', () => {
  const byId = new Map(readJson('data/elections/persons/honours.json').honours.map((h) => [h.id, h]));
  assert.equal(rows.honours.length, 7);
  for (const r of rows.honours) {
    const h = byId.get(r.id);
    assert.deepEqual(h.citations.filter((c) => c.fact?.endsWith(TAG)).map((c) => [c.fact, c.readerNote]), r.citations.map((c) => [c.notice + TAG, c.readerNote]), r.id);
    for (const c of r.citations) if (c.readerNote) assert.match(c.readerNote, new RegExp(`^${texts.source_senate_election.replace('{date}', '\\d{1,2} [A-Z][a-z]+ \\d{4}')}$`));
    assert.ok(h.citations.some((c) => !c.fact?.endsWith(TAG)), `${r.id}: the older source is gone`);
    assert.deepEqual(of('ni-senator', r.personId), [], r.id);
  }
  const senators = new Set([...byId.values()].filter((h) => h.body === 'Senate of Northern Ireland').map((h) => h.personId));
  assert.deepEqual(of('ni-senator').filter((t) => senators.has(t.personId)), []);
});

test('the commissioners who replaced councils, 1921 to 1946: the day of the Order and the day the council came back', () => {
  const all = tenures.filter((t) => t.officeId.startsWith('commissioner-'));
  assert.equal(all.length, 20);
  for (const t of all) {
    assert.ok(t.start && t.startPrecision === 'day', t.id);
    if (t.end) assert.equal(t.ended, 'term-ended');
  }
  assert.deepEqual(all.filter((t) => !t.end).map((t) => t.id), ['commissioner-armagh-urban-district-council:950629:1934-03-06'], 'Adrian Robinson at Armagh: no notice prints his last day');
  assert.deepEqual(of('commissioner-fermanagh-county-council').map((t) => [t.personId, t.start, t.end]), [['103902', '1921-12-21', '1924-05-29']]);
  assert.deepEqual(of('commissioner-lisnaskea-rural-district-council').map((t) => [t.personId, t.start, t.end]), [['918581', '1922-03-14', '1924-05-29']]);
});

test('no term here is held by a number an accepted join retired', () => {
  const retired = new Set(fs.readFileSync(path.join(ROOT, 'data/elections/persons/person_id_confirmed_merges.csv'), 'utf8').split(/\r?\n/).slice(1).map((r) => r.split(',')[1]));
  assert.ok(retired.has('916217') && retired.has('105308'), 'Curran, Mulholland');
  assert.deepEqual(tenures.filter((t) => retired.has(t.personId)), []);
});

test('nobody is joined on the name alone, and everybody registered holds an office here', () => {
  for (const t of tenures) assert.match(t.matchedBy, +t.personId >= 950001 && +t.personId <= 951999 ? /^registered by this step: / : /^the person Civgraph holds: .{15}/, t.id);
  assert.deepEqual(persons.map((p) => p.personId), Object.values(register).map(String).sort((a, b) => a - b));
  const holders = new Set(tenures.map((t) => t.personId));
  for (const p of persons) assert.ok(holders.has(p.personId), p.displayName);
});

test('no address, honours letters or rank is taken with a name', () => {
  assert.doesNotMatch(JSON.stringify(rows), /\b(Road|Street|Avenue|Terrace|Drive|BT\d{1,2})\b/);
  for (const p of persons) assert.doesNotMatch(p.displayName, /\b(Esq|D\.L|J\.P|O\.B\.E|M\.B\.E|Colonel|Major|Captain|Dr|Mrs|Miss)\b/, p.displayName);
});

test('the notes and the names of the new offices are the registered texts, which wait for the owner', () => {
  const forms = Object.entries(texts).filter(([k]) => k.startsWith('note_')).map(([, v]) => new RegExp(`^${v.replace(/\{\w+\}/g, '\\d{4}')}$`));
  for (const t of tenures) if (t.note) assert.ok(forms.some((f) => f.test(t.note)), `${t.id}: ${t.note}`);
  const nameOf = new Map(offices.map((o) => [o.id, o.name]));
  for (const o of rows.offices) assert.equal(texts[`office_${o.id}`], nameOf.get(o.id));
  const at = new Set(readJson('data/owner-wording.json').items.flatMap((i) => i.at));
  for (const k of Object.keys(texts)) assert.ok(at.has(`facts-text:belfast-gazette-wording:${k}`), k);
});

test('notices read on the page', () => {
  assert.equal(of('ni-high-sheriff-county-armagh').length, 82);   // 78, and four councillors joined on two facts (w68-gazette-2)
  assert.ok(of('ni-minister-of-labour', '103907').some((t) => t.startBy === '1945-06-01'), 'William Grant, issue 1249');
  // the post as the Gazette styles it, not the name another book gives it
  assert.ok(of('ni-minister-in-the-senate', '103965').some((t) => t.start === '1961-03-16'), 'Lord Glentoran, issue 2073');
  // a peer named only by his title is not registered (the owner, 4 Dec 2026)
  assert.ok(!persons.some((p) => /^(Earl|Viscount|Baron|Marquess|Duke) /.test(p.displayName)));
});
