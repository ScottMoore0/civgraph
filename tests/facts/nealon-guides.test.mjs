// Nealon's Guides 1997, 2002 and 2011 (scripts/ingest/facts/import_nealon_guides.py; the owner's words of
// 23 Dec 2026, w65-nealon): front benches, council service, occupations and elected relatives, each cited to
// book and page. Birth dates, birth places and education wait for the owner and are not here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { referenceOffices, referenceRelatives } from '../../scripts/lib/reference-person-facts.mjs';

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const PERSONS = 'data/elections/persons/';
const ours = (row) => /@w65-nealon$/.test(row.source?.fact || '');
const { tenures } = json('data/offices/tenures/nealon-guides.json');
const offices = new Map(json('data/offices/offices.json').offices.map((o) => [o.id, o]));
const rows = (file) => Object.entries(json(PERSONS + file).people).flatMap(([pid, list]) => list.filter(ours).map((r) => ({ pid, ...r })));

test('every term and fact names one of the three books and a page', () => {
  assert.equal(tenures.length, 231);
  for (const t of tenures) {
    assert.match(t.citations[0].title, /Nealon's Guide to the (28th|29th|31st) Dáil/, t.id);
    for (const c of t.citations) assert.match(c.page, /^\d+$/, t.id);
  }
  // Four terms another book has too, less exactly or the same: one term each, both books cited, and gone from the other file.
  const shared = tenures.filter((t) => t.citations.some((c) => !/@w65-nealon$/.test(c.fact || '')));
  assert.deepEqual(shared.map((t) => t.id), ['chair-kilkenny:101267:1980', 'chair-kilkenny:102076:1998', 'chair-waterford-county:108711:1980', 'mayor-galway-city:101074:1968']);
  for (const file of ['books-office-holders.json', 'directory-1981-whos-who-1973.json']) {
    const others = json(`data/offices/tenures/${file}`).tenures.map((t) => `${t.officeId}:${t.personId}`);
    for (const t of shared) assert.ok(!others.includes(`${t.officeId}:${t.personId}`), t.id);
  }
  const all = ['reference-offices.json', 'reference-occupations.json', 'reference-relations.json'].flatMap(rows);
  assert.equal(all.length, 168 + 123 + 216);
  for (const r of all) {
    assert.match(r.source.title, /Nealon's Guide to the (28th|29th|31st) Dáil/, r.pid);
    assert.match(r.source.page, /^\d+$/, r.pid);
  }
});

test('the front benches of 1997 and 2002: the day or month the book gives, a junior post an office of its own', () => {
  const bench = tenures.filter((t) => offices.get(t.officeId).kind === 'opposition-spokesperson');
  assert.deepEqual([...new Set(bench.map((t) => t.start))].sort(), ['1997-07', '1997-09', '2002-06', '2002-06-20']);
  const finance2002 = bench.filter((t) => t.officeId === 'fine-gael-spokesperson-finance' && t.start === '2002-06');
  assert.deepEqual(finance2002.map((t) => t.personId), ['100772']);
  assert.ok(bench.some((t) => t.officeId === 'fine-gael-junior-spokesperson-finance'));
  // The Fine Gael front bench of September 1997 was held from a yearbook: the book is cited there, no term is written twice.
  const cited = json('data/offices/tenures/journal-articles.json').tenures.filter((t) => t.citations.some((c) => /@w65-nealon$/.test(c.fact || '')));
  assert.equal(cited.length, 12);
  assert.ok(cited.every((t) => t.startBy === '1997-12-31'));
});

test('a yearly office has one holder a year', () => {
  const holders = new Map();
  for (const file of ['nealon-guides.json', 'councils.json']) for (const t of json(`data/offices/tenures/${file}`).tenures) {
    const kind = offices.get(t.officeId).kind;
    if (offices.get(t.officeId).jurisdiction !== 'ireland' || !['mayor', 'council-chair'].includes(kind) || !t.start) continue;
    const key = `${t.officeId} ${t.start.slice(0, 4)}`;
    assert.ok(!holders.has(key), `${key}: ${holders.get(key)}, ${t.personId}`);
    holders.set(key, t.personId);
  }
  assert.ok(holders.size > 90);
});

test('council seats: none in a council before it began, and an open one reads "from"', () => {
  const seats = rows('reference-offices.json').filter((r) => r.value.startsWith('Member of '));
  assert.ok(seats.length > 100);
  for (const r of seats) if (/South Dublin|Fingal|Rathdown/.test(r.value)) assert.ok(r.start >= '1994', r.pid);
  const doc = json(PERSONS + 'reference-offices.json');
  assert.equal(referenceOffices(doc, '109878').find((o) => o.office === 'Member of Cork City Council')?.held, 'from 1967');
  assert.equal(referenceOffices(doc, '101924').find((o) => o.office.startsWith('Member of Skibbereen'))?.held, undefined);
});

test('relatives are filed under both; the one marriage is of two people who both held office', () => {
  const doc = json(PERSONS + 'reference-relations.json');
  const mine = rows('reference-relations.json');
  for (const r of mine) {
    assert.ok(doc.people[r.person].some((o) => String(o.person) === r.pid), `${r.pid} and ${r.person}`);
  }
  // Joe Costello TD and Emer Costello, councillor, Lord Mayor of Dublin and MEP (2011 guide, p. 62).
  assert.deepEqual(mine.filter((r) => /wife|husband|spouse/.test(r.value)).map((r) => [r.pid, r.value, r.person, r.source.year, r.source.page]).sort(), [['100707', 'wife', '109191', 2011, '62'], ['109191', 'husband', '100707', 2011, '62']]);
  const names = referenceRelatives(doc, '101977', (id) => ({ title: id, slug: id }));
  assert.deepEqual(names.map((r) => [r.relation, r.personId]), [['father', '103118']]);
});

test('no birth date, birth place or education was taken from the books', () => {
  const dates = json(PERSONS + 'reference-dates.json');
  // The 2011 guide gives five officials' births in another step (officials-dates; owner, 26 Dec 2026: Show dates of birth),
  // and w82-one-source-dates (owner, 31 Dec 2026) fixes four living politicians' Wikidata birth dates from Nealon's Guides.
  const born = Object.entries(dates.people).filter(([, p]) => /nealon/i.test(p.source)).map(([pid]) => pid);
  assert.deepEqual(born, ['100430', '101205', '103078', '110175', '900122', '900123', '900124', '900125', '900126']);
  for (const file of ['reference-offices.json', 'reference-occupations.json', 'reference-relations.json']) {
    for (const r of rows(file)) assert.ok(!('born' in r || 'birthPlace' in r || 'education' in r), r.pid);
  }
});
