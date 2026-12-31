import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The mayors, sovereigns, bailiffs and sheriffs of Dublin, Cork, Youghal and Belfast before 1842 (w68-old-mayors; owner, 26 Dec 2026):
// scripts/ingest/facts/import_books_offices.py --set old-mayors.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const { tenures } = readJson('data/offices/tenures/books-old-mayors.json');
const { offices } = readJson('data/offices/offices.json');
const { texts } = readJson('data/facts/books-offices-wording.json');
const persons = readJson('data/elections/persons/non-candidate-persons.json').persons.filter((p) => +p.personId >= 930001 && +p.personId <= 933999);
const mine = new Set(persons.map((p) => p.personId));
// office -> first and last year, terms, and the words its notes begin with
const SPAN = {
  'mayor-dublin-corporation': ['1447', '1831', 304, /^(Lord )?Mayor (for|in) /],
  'bailiff-dublin-city': ['1447', '1547', 128, /^Bailiff (for|in) /],
  'sheriff-dublin-city': ['1548', '1822', 461, /^Sheriff for /],
  'high-sheriff-dublin-city': ['1823', '1831', 18, /^High Sheriff for /],
  'mayor-cork-corporation': ['1252', '1801', 500, /^Mayor for /],
  'bailiff-cork-city': ['1293', '1609', 585, /^Bailiff for /],
  'sheriff-cork-city': ['1609', '1801', 379, /^Sheriff for /],
  'sovereign-youghal-corporation': ['1393', '1436', 3, /^Sovereign for /],
  'mayor-youghal-corporation': ['1475', '1800', 268, /^Mayor for /],
  'bailiff-youghal-corporation': ['1406', '1800', 401, /^Bailiff for /],
  'sovereign-belfast': ['1613', '1842', 231, /^Sovereign for /],
};

test('each office covers the years its book prints, with a year of office and no made-up day', () => {
  assert.deepEqual([...new Set(tenures.map((t) => t.officeId))].sort(), Object.keys(SPAN).sort());
  for (const [id, [from, to, count, words]] of Object.entries(SPAN)) {
    const list = tenures.filter((t) => t.officeId === id);
    const years = list.map((t) => t.startBy).sort();
    assert.deepEqual([years[0], years.at(-1), list.length], [from, to, count], id);
    for (const t of list) assert.ok(t.start === null && t.end === null && words.test(t.note), `${t.id}: ${t.note}`);
    assert.ok(offices.some((o) => o.id === id), id);
  }
});

test('every term is cited to a page; Cork and Youghal say which manuscript the list is', () => {
  for (const t of tenures) {
    // three sheriffs the Calendar names only once they had left office: the published list, which has them for the year, is cited too
    const late = /named as late High Sheriff/.test(t.note);
    // the Commissioners' report of 1835 says the sheriff the editor's list gives for 1814 did not serve; the term keeps both sources
    const doubted = t.id === 'sheriff-dublin-city:932983:by-1814';
    // twenty sovereigns of Belfast the same Commissioners' Appendix names with a date in the term (its own test counts them)
    const again = t.officeId === 'sovereign-belfast' && t.citations.length === 2 && t.citations[1].fact.endsWith('@w69-municipal-1835');
    assert.equal(t.citations.length, late || doubted || again ? 2 : 1, t.id);
    if (doubted) assert.deepEqual([t.citations[1].page, t.citations[1].readerNote], ['24', texts['source_mc1835-not-sheriff']]);
    if (late) assert.equal(t.citations[1].url, 'https://en.wikipedia.org/wiki/Sheriff_of_Dublin_City', t.id);
    const [c] = t.citations;
    assert.match(c.page, /^[\dxlvi]+(–[\dxlvi]+)?$/, t.id);
    const expected = /cork/.test(t.officeId) ? texts.source_pembrock : /youghal/.test(t.officeId) ? texts['source_cooke-hayman'] : undefined;
    assert.equal(c.readerNote, expected, t.id);
  }
});

test('the sheriffs named as late High Sheriffs are the three the published list has too', () => {
  const late = tenures.filter((t) => /named as late High Sheriff/.test(t.note)).map((t) => `${t.startBy} ${persons.find((p) => p.personId === t.personId).displayName}`);
  assert.deepEqual(late.sort(), ['1805 James Blacker', '1805 John Tudor', '1821 Sir William Smith']);
});

test('a year with two holders keeps both, and a year the books lack stays blank', () => {
  const of = (id, year) => tenures.filter((t) => t.officeId === id && t.startBy === year).length;
  assert.equal(of('mayor-cork-corporation', '1611'), 2);   // Dominick Tyrry, then Dominick Gallwey
  assert.equal(of('mayor-youghal-corporation', '1543'), 2); // three months, and the rest of the year
  assert.equal(of('sovereign-belfast', '1666'), 2);
  assert.equal(of('sheriff-dublin-city', '1606'), 4); // John Dowd, and two who took over in the spring
  for (const year of ['1680', '1713', '1795', '1818']) assert.equal(of('mayor-dublin-corporation', year), 0, year);
  assert.equal(of('mayor-cork-corporation', '1650'), 0);
  assert.equal(of('mayor-youghal-corporation', '1540'), 0);
  assert.equal(of('bailiff-youghal-corporation', '1590'), 0);
  assert.equal(of('sovereign-belfast', '1722'), 0);
});

test('nobody is joined on the name alone', () => {
  // A term joins an earlier one of the same person only by the next year of the same list or by a second fact the book prints.
  const FACT = /burgess table|the list says this is his|the Calendar, vol\. |the same father’s name/;
  const JOINED = /^the person Civgraph holds: \d+ is joined to \d+ in person_id_confirmed_merges\.csv, which gives the proof$/;
  // Seven sheriffs and a sovereign are men held by another number (person_id_confirmed_merges.csv).
  const proved = tenures.filter((t) => JOINED.test(t.matchedBy));
  assert.deepEqual(proved.map((t) => t.id), ['sheriff-dublin-city:931845:by-1785', 'sheriff-dublin-city:931856:by-1806', 'sheriff-dublin-city:931857:by-1807',
    'sheriff-dublin-city:919649:by-1811', 'sheriff-dublin-city:931858:by-1813', 'sheriff-dublin-city:931852:by-1814', 'sheriff-dublin-city:932983:by-1814', 'sovereign-belfast:124364:by-1802']);
  const people = new Map();
  for (const t of tenures) {
    if (proved.includes(t)) continue;
    if (!mine.has(t.personId)) { assert.match(t.matchedBy, /^the (member|alderman of Dublin in 1820 .*the same rank in the same corporation$)/, t.id); continue; }
    if (JOINED.test(t.matchedBy)) continue; // the merge file gives the proof
    assert.match(t.matchedBy, /^registered by this step: /, t.id);
    people.set(t.personId, [...(people.get(t.personId) || []), t]);
  }
  for (const [id, list] of people) {
    if (list.some((t) => FACT.test(t.matchedBy))) continue;
    list.sort((a, b) => a.startBy - b.startBy);
    assert.equal(new Set(list.map((t) => t.officeId)).size, 1, id);
    for (let i = 1; i < list.length; i++) assert.ok(list[i].startBy - list[i - 1].startBy <= 1, `${id}: ${list[i].startBy}`);
  }
  assert.equal(persons.length, 2916); // of 2,924 registered: the eight proved above have another number
  assert.deepEqual([...new Set(tenures.filter((t) => !mine.has(t.personId)).map((t) => t.personId))].sort(),
    ['124364', '125480', '125486', '125885', '126055', '900252', '900400', '900911', '901197', '907017', '908025', '908038', '919647', '919649']);
});
