// The council members, guardians and office-holders of the Louth, Sligo, Cork, Dublin, Newry and all-Ireland directories
// (scripts/ingest/facts/import_council_directories.py; owner instruction of 25 Dec 2026, stream w67-council-directories).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
/** @type {Array<{ id: string, personId: string, officeId: string, start: string | null, end: string | null, startBy?: string, stillInPostOn?: string, note?: string, matchedBy: string, citations: Array<{ title: string, page: string, url: string, fact?: string }> }>} */
const tenures = json('data/offices/tenures/council-directories.json').tenures;
const offices = json('data/offices/offices.json');
const persons = json('data/elections/persons/non-candidate-persons.json').persons.filter((/** @type {any} */ p) => (+p.personId >= 918001 && +p.personId <= 919999) || (+p.personId >= 923001 && +p.personId <= 926999));
const nameOf = new Map(persons.map((/** @type {any} */ p) => [p.personId, p.displayName]));
/** The numbers of this step whose man the person registry holds as a candidate of 1920, each with the number he has now: none until the persons step has run. @type {Record<string, string>} */
const candidates = json('data/offices/tenures/council-directories.json').candidates || {};
/** @type {Map<string, string>} */
const candidateNames = new Map(json('data/elections/persons/person_registry.json').entities.filter((/** @type {any} */ e) => Object.values(candidates).includes(String(e.personId))).map((/** @type {any} */ e) => [String(e.personId), e.displayName]));
const YEARS = ['1820', '1856', '1857', '1868', '1875', '1883', '1884', '1906', '1916', '1919', '1920', '1921', '1923', '1924', '1925'];
// a term the council's own minute books show as well has their dates and citations (scripts/ingest/facts/import_council_minutes.py)
const ofMinutes = (/** @type {{ fact?: string }} */ c) => /@w68-minute-books$/.test(c.fact || '');
const directoryOnly = tenures.filter((t) => !t.citations.some(ofMinutes));
/** Took a dead or resigned member's seat in the year itself. @param {{ start: string | null, note?: string }} t @param {string} year */
const coopted = (t, year) => Boolean(t.start?.startsWith(year) && /In place of: /.test(t.note || ''));
/** The names on one council's list in one directory. @param {string} officeId @param {string} year */
const listed = (officeId, year) => tenures.filter((t) => {
  const from = t.start || t.startBy || '9';
  return t.officeId === officeId && from.slice(0, 4) <= year && (t.end || t.stillInPostOn || from).slice(0, 4) >= year;
});

test('a directory shows who was in post, never when he took the office or left it', () => {
  assert.equal(tenures.length, 5531);
  assert.equal(tenures.length - directoryOnly.length, 280);
  // the Belfast Gazette gives the days of the four commissioners' terms (belfast-gazette.test.mjs), and the minutes of Drogheda
  // Corporation the day its High Sheriff of 1883 had the chain (drogheda-minutes.test.mjs)
  const dated = directoryOnly.filter((t) => t.citations.some((/** @type {any} */ c) => /@(w68-gazette|w75-drogheda)$/.test(c.fact || '')));
  assert.deepEqual(dated.map((t) => t.id), ['commissioner-newry-board-of-guardians:918585:by-1924', 'commissioner-newry-no-1-rural-district-council:918585:by-1924',
    'commissioner-newry-no-2-rural-district-council:918585:by-1924', 'commissioner-warrenpoint-urban-district-council:918581:by-1923', 'high-sheriff-drogheda-town:918671:by-1883']);
  // the Commissioners' report of 1835 prints the years of three terms (municipal-1835-offices.test.mjs)
  const byReport = directoryOnly.filter((t) => t.citations.some((/** @type {any} */ c) => (c.fact || '').endsWith('@w69-municipal-1835')));
  assert.deepEqual(byReport.map((t) => t.id).sort(), ['alderman-dublin-corporation:919649:by-1820', 'alderman-dublin-corporation:931847:by-1820', 'sovereign-athlone:919654:by-1820']);
  for (const t of directoryOnly) {
    if (dated.includes(t) || byReport.includes(t)) continue;
    assert.ok(t.start === null && t.end === null && t.startBy, t.id);
    assert.ok(YEARS.includes(t.startBy), t.id);
    if (t.stillInPostOn) assert.ok(YEARS.includes(t.stillInPostOn) && t.stillInPostOn > t.startBy, t.id);
    for (const c of t.citations) {
      assert.match(c.title, /, p\. [\dA-Za-z]+$/, t.id);
      assert.match(c.url, /^https:\/\/(apps\.louthcoco\.ie|archive\.org)\//, t.id);
    }
  }
});

test('the lists are whole: Louth County Council, Dundalk Urban District Council and the corporations of 1884', () => {
  // Dundalk's council as Tempest's Annual of 1920 prints it: three members for each ward but Seatown, which has more
  assert.equal(listed('councillor-dundalk-urban-district-council', '1920').filter((t) => !coopted(t, '1920')).length, 18);
  // from 1921 the county council is five areas of 28 seats
  assert.equal(listed('councillor-louth', '1923').filter((t) => !/^(Representative|Co-opted(;|$))/.test(t.note || '')).length, 28);
  // Cork in 1884: 14 aldermen and, for 42 seats in seven wards, the 41 councillors Thom prints (Centre Ward has five)
  assert.equal(listed('alderman-cork-corporation', '1884').length, 14);
  assert.equal(listed('councillor-cork-corporation', '1884').length, 41);
});

test('an alderman and a councillor of one list are two people, however alike their names', () => {
  for (const [a, c] of [['alderman-cork-corporation', 'councillor-cork-corporation'], ['alderman-clonmel-corporation', 'councillor-clonmel-corporation'], ['alderman-dublin-corporation', 'councillor-dublin-corporation']]) {
    const aldermen = new Set(listed(a, '1884').map((t) => t.personId));
    assert.ok(aldermen.size, a);
    for (const t of listed(c, '1884')) assert.ok(!aldermen.has(t.personId), t.id);
  }
});

test('people: joined on two facts besides the name, with the evidence; the rest registered from 918001', () => {
  assert.equal(persons.length + Object.keys(candidates).length, 4974);
  assert.ok([0, 17].includes(Object.keys(candidates).length));
  const holders = new Set(tenures.map((t) => t.personId));
  for (const p of persons) assert.ok(holders.has(p.personId), p.displayName);
  const joined = new Set();
  for (const t of tenures) {
    // Patrick Ternan of Drogheda and John Campbell of Dublin: the man of 1857 joined to the alderman of 1884, both registered here
    if (['918675', '918595'].includes(t.personId)) assert.match(t.matchedBy, /^(registered by this step|the person Civgraph holds): \S/, t.id);
    else if (nameOf.has(t.personId)) assert.match(t.matchedBy, /^registered by this step/, t.id);
    else { joined.add(t.personId); assert.match(t.matchedBy, /^the person Civgraph holds: \S/, t.id); }
  }
  assert.equal(joined.size - new Set(Object.values(candidates)).size, 179);
  // the letters T.D. beside the name: Peter Hughes, chairman of Dundalk Urban District Council and Teachta Dála
  assert.ok(tenures.some((t) => t.personId === '100501' && t.officeId === 'chair-dundalk-urban-district-council'));
});

// Lodge and Place are the surnames of two men.
test('no address, no occupation and no title of courtesy reaches the site', () => {
  for (const p of persons) for (const n of [p.displayName, ...p.aliases]) assert.ok(['Richard F. Lodge', 'George G. Place'].includes(n) || !/\b(street|road|house|esq|lodge|terrace|place)\b|\(/i.test(n), n);
  for (const t of tenures) assert.ok(!/\b(street|road|terrace|lodge|house)\b/i.test((t.note || '').replace(/[\w' .-]+ Ward/g, '')), `${t.id}: ${t.note}`);
});

test('every office is Irish and in an institution the site has', () => {
  const ids = new Set(tenures.map((t) => t.officeId));
  const mine = offices.offices.filter((/** @type {any} */ o) => ids.has(o.id));
  assert.equal(mine.length, 1156);
  for (const o of mine) {
    assert.ok(offices.institutions.some((/** @type {any} */ i) => i.id === o.institution), o.id);
    if (/^(town-)?clerk-|^secretary-/.test(o.id)) assert.equal(o.kind, 'official', o.id);
  }
});

test('a board of guardians is a body of its own kind, its members guardians and not councillors', () => {
  const boards = offices.institutions.filter((/** @type {any} */ i) => i.id.endsWith('-board-of-guardians'));
  assert.ok(boards.length >= 8);
  for (const b of boards) {
    assert.equal(b.kind, 'board-of-guardians', b.id);
    for (const o of offices.offices.filter((/** @type {any} */ x) => x.institution === b.id)) assert.ok(['chair', 'member', 'official', 'commissioner'].includes(o.kind), o.id);
  }
  // the Newry guardians of 1868: 25 magistrates who sat ex officio (two peers named only by title are left out) and 31 elected
  const newry = listed('guardian-newry-board-of-guardians', '1868');
  assert.deepEqual([newry.filter((t) => t.note === 'Ex officio').length, newry.filter((t) => t.note === 'Elected').length], [25, 31]);
  // the Kinsale guardians of 1875 as Guy prints them: 19 ex officio and 23 elected, besides the three chairmen
  const kinsale = listed('guardian-kinsale-board-of-guardians', '1875');
  assert.deepEqual([kinsale.filter((t) => t.note === 'Ex officio').length, kinsale.filter((t) => t.note === 'Elected').length], [19, 23]);
});

test('a peer of one title in two directories nine years apart may be two men: the Earls of Bandon', () => {
  const chair = (/** @type {string} */ year) => listed('chair-bandon-board-of-guardians', year).map((t) => t.personId);
  assert.deepEqual([chair('1875'), chair('1884')], [['123832'], ['900233']]);
});

test('the two rural districts of Castleblayney union changed their names; each is one body with one id', () => {
  const office = (/** @type {string} */ id) => offices.offices.find((/** @type {any} */ o) => o.id === id);
  const one = office('chair-castleblayney-no-1-rural-district-council');
  assert.deepEqual([one.name, one.end], ['Chairman of Castleblayney Rural District Council', null]);
  const two = office('chair-castleblayney-no-2-rural-district-council');
  assert.deepEqual([two.name, two.end, two.nameHistory[0].until], ['Chairman of Crossmaglen Rural District Council', '1921-04-01', '1899-06']);
  assert.ok(!offices.institutions.some((/** @type {any} */ i) => ['castleblayney-rural-district-council', 'crossmaglen-rural-district-council'].includes(i.id)));
  // its chairman of 1900 is the member for Crossmaglen elected in 1899, who was still chairman in 1921
  const ulster = json('data/offices/tenures/ulster-directories.json').tenures;
  assert.equal(ulster.find((/** @type {any} */ t) => t.officeId === two.id).personId, '135348');
  assert.equal(tenures.find((t) => t.officeId === two.id)?.personId, '135348');
});

test('the town commissioners of Bagnalstown and Maryborough took the towns\' new names by 1936; each is one body with one id', () => {
  const chairs = json('data/offices/tenures/directory-1981-whos-who-1973.json').tenures;
  for (const [id, name, former, in1980] of [
    ['bagnalstown-town-commissioners', 'Muine Bheag Town Commissioners', 'Chairman of Bagnalstown Town Commissioners', '131092'],
    ['maryborough-town-commissioners', 'Portlaoise Town Commissioners', 'Chairman of Maryborough Town Commissioners', '916018']]) {
    const of = offices.offices.filter((/** @type {any} */ o) => o.institution === id);
    assert.deepEqual(of.map((/** @type {any} */ o) => o.id).sort(), [`chair-${id}`, `councillor-${id}`, `town-clerk-${id}`]);
    for (const o of of) assert.ok(o.name.endsWith(name) && o.nameHistory[0].until === '1936' && o.citations.length === 3, o.id);
    assert.equal(of.find((/** @type {any} */ o) => o.id === `chair-${id}`).nameHistory[0].name, former);
    assert.equal(offices.institutions.find((/** @type {any} */ i) => i.id === id).name, name);
    assert.equal(chairs.find((/** @type {any} */ t) => t.officeId === `chair-${id}`).personId, in1980);
    assert.ok(tenures.some((t) => t.officeId === `chair-${id}` && t.startBy === '1884'), id);
  }
  assert.ok(!offices.institutions.some((/** @type {any} */ i) => /muine-bheag-town|portlaoise-town/.test(i.id)));
});

test("Dundalk's election of 15 January 1920: the return's candidates and members, which are the members Tempest's Annual prints", () => {
  const dir = 'data/elections-source/data/elections/ireland-local/1920-01-15/';
  const wards = json(`${dir}_index.json`);
  const contests = wards.map((/** @type {any} */ w) => json(dir + w.file));
  assert.deepEqual(wards.map((/** @type {any} */ w) => [w.name, w.seats, w.candidates]), [['Dundalk Middle Ward', 3, 8], ['Dundalk North Ward', 3, 6], ['Dundalk South Ward', 5, 11], ['Dundalk Seatown Ward', 7, 13]]);
  const members = listed('councillor-dundalk-urban-district-council', '1920').filter((t) => !coopted(t, '1920'));
  for (const [i, c] of contests.entries()) {
    const elected = c.candidates.filter((/** @type {any} */ x) => x.status === 'Elected');
    assert.equal(elected.length, wards[i].seats, c.constituency);
    assert.equal(c.candidates.length, wards[i].candidates, c.constituency);
    for (const x of c.candidates) assert.ok(x.party === '' && !('first_pref' in x), x.name);
    // fields, not sentences (owner, 26 Dec 2026)
    assert.equal(c.note, `Order of election: ${elected.map((/** @type {any} */ x) => x.name).join(', ')}`);
    assert.equal(c.source.check, 'Members elected: All match · Votes: not given · Party: not given');
    const surnames = (/** @type {string[]} */ names) => names.map((n) => (n.split(' ').at(-1) || '').toLowerCase().replace(/^m[ac']*/, 'm')).sort();
    const printed = members.filter((t) => (t.note || '').includes(c.constituency.replace('Dundalk ', '')));
    assert.deepEqual(surnames(printed.map((t) => String(nameOf.get(t.personId) || candidateNames.get(t.personId) || (t.personId === '100501' ? 'Peter Hughes' : '')))), surnames(elected.map((/** @type {any} */ x) => x.name)), c.constituency);
  }
});

test('the corporations of 1857 and Waterford in 1820, whole as printed', () => {
  // Dublin: 15 wards of an alderman and three councillors; Cork: 14 aldermen
  assert.deepEqual(['alderman', 'councillor'].map((r) => listed(`${r}-dublin-corporation`, '1857').length), [15, 45]);
  assert.equal(listed('alderman-cork-corporation', '1857').length, 14);
  // the old corporation of Waterford: 18 aldermen and 19 common councilmen
  assert.deepEqual(['alderman', 'councillor'].map((r) => listed(`${r}-waterford-corporation`, '1820').length), [18, 19]);
  // the heads of the old towns by the names they had
  for (const id of ['sovereign-armagh', 'sovereign-athlone', 'sovereign-kinsale', 'provost-bandon', 'provost-sligo']) assert.equal(listed(id, '1820').length, 1, id);
});

test('nothing is said of the years between two lists more than fifteen years apart', () => {
  for (const t of tenures) if (t.stillInPostOn) {
    const years = [...new Set(t.citations.filter((c) => !ofMinutes(c)).map((c) => /, (\d{4})(-\d\d)?[ (]/.exec(c.title)?.[1]))].map(Number).sort();
    for (let i = 1; i < years.length; i++) assert.ok(years[i] - years[i - 1] <= 16, t.id);
  }
});
