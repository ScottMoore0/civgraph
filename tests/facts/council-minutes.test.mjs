// The members, mayors, chairmen and secretaries or town clerks of county and town councils named in their own minute books, from 1841
// (scripts/ingest/facts/import_council_minutes.py; owner instruction of 26 Dec 2026, stream w68-minute-books).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
/** @type {Array<{ id: string, personId: string, officeId: string, start: string | null, end: string | null, began: string | null, ended: string | null, startBy?: string, stillInPostOn?: string, note?: string, matchedBy: string, citations: Array<{ title: string, url: string }> }>} */
const tenures = json('data/offices/tenures/council-minute-books.json').tenures;
const offices = json('data/offices/offices.json');
const persons = json('data/elections/persons/non-candidate-persons.json').persons.filter((/** @type {any} */ p) => +p.personId >= 940001 && +p.personId <= 944999);
const names = new Map(persons.map((/** @type {any} */ p) => [p.personId, p.displayName]));
/** The people of one office a date falls in. @param {string} officeId @param {string} date */
const sitting = (officeId, date) => tenures.filter((t) => t.officeId === officeId && (t.start || t.startBy || '9') <= date && (t.end || t.stillInPostOn || t.startBy || '') >= date);

test('a list of members gives no start; a co-option, a chairman and a resignation have the date of the meeting; Drogheda before 1899 and Limerick before 1913 report their polls, and Tuam and Ballinasloe No 1 those of the days named here', () => {
  // Limerick's wards voted on every empty seat up to August 1912; the council filled the next, in September 1915, itself (L/MIN/11, images 43L and 612L)
  const until = /** @type {Record<string, string>} */ ({ 'councillor-limerick-corporation': '1913', 'councillor-drogheda-corporation': '1899' });
  /** @type {Record<string, string[]>} */
  const polls = {
    'councillor-tuam-town-commissioners': [
      '1846-08-01', '1849-08-01', '1852-08-01', '1855-11-15', '1858-12-20', '1862-10-22', '1864-10-25', '1867-10-15',
      '1868-10-15', '1869-10-15', '1870-10-15', '1873-10-15', '1875-10-15', '1876-10-13', '1880-10-15', '1882-10-16',
      '1884-10-15', '1885-10-22', '1886-10-15', '1887-10-22', '1889-10-15', '1892-10-15', '1893-01-31', '1893-10-16',
      '1894-10-15', '1896-10-15', '1897-10-15', '1899-01-16', '1901-01-07', '1907-01-15', '1908-01-15', '1912-01-15',
      '1913-01-15', '1914-01-15', '1915-01-15', '1925-06-20', '2004-06-11', '2009-06-05',
    ],
    'councillor-ballinasloe-no-1-rural-district-council': ['1908-06-02', '1911-06-06'],
  };
  for (const t of tenures) {
    assert.ok(!t.start !== !t.startBy, t.id);
    assert.ok(!(t.end && t.stillInPostOn), t.id);
    assert.equal(t.start ? /^(co-opted|elected|appointed|acting)$/.test(t.began || '') : t.began !== 'co-opted', true, t.id);
    if (t.officeId.startsWith('councillor-') && t.start) assert.equal(t.began, t.start < (until[t.officeId] || '') || polls[t.officeId]?.includes(t.start) ? 'elected' : 'co-opted', t.id);
    for (const c of t.citations) {
      assert.match(c.title, /^Minutes of .+ (County Council|(Urban|Rural) District Council|Corporation|Town Commissioners), (the first meeting after the election of |notice of )?\d{1,2} ([A-Z][a-z]+ \d{4}|(January|February|March) 1[67]\d\d\/\d{1,2}) \(.+, .+, image \d+[LR]?\)$/, t.id);   // Old Style, to 1752: 16 January 1674/5
      assert.match(c.url, /^(https:\/\/|http:\/\/apps\.louthcoco\.ie\/DUDCMinuteBooks\/)/, t.id);   // the archive gives the Dundalk commissioners' books without https
    }
  }
});

test('one chairman or mayor at a time', () => {
  for (const office of new Set(tenures.map((t) => t.officeId).filter((o) => /^((vice-)?chair|mayor)-(?!.*-rural-district-council$)/.test(o)))) {
    const terms = tenures.filter((t) => t.officeId === office).sort((a, b) => ((a.start || a.startBy || '') < (b.start || b.startBy || '') ? -1 : 1));
    terms.slice(1).forEach((t, i) => assert.ok((terms[i].end || terms[i].stillInPostOn || terms[i].start || '') <= (t.start || t.startBy || ''), t.id));
  }
});

test('Limerick County Council as its first meeting of 22 April 1899 lists it', () => {
  const first = sitting('councillor-limerick-county', '1899-04-22');
  assert.equal(first.filter((t) => /^Elected for: /.test(t.note || '')).length, 18);
  assert.equal(first.filter((t) => t.note === 'Named by: grand jury').length, 3);
  assert.deepEqual(sitting('chair-limerick-county', '1899-04-22').map((t) => names.get(t.personId)), ['Thomas B. Mitchell']);
  const members = first.map((t) => names.get(t.personId));
  for (const name of ['Thomas Hurley', 'John Coleman', 'Daniel Moloney', 'Patrick Raleigh', "John O'Neill", 'Robert Pigott', 'William Nunan', 'David Ruddle']) assert.ok(members.includes(name), `${name}, chairman of a rural district council`);
});

test('Wicklow County Council: a full council in 1934; a member of Parliament is the person held', () => {
  assert.equal(sitting('councillor-wicklow', '1934-07-10').length, 28);
  assert.deepEqual(sitting('chair-wicklow', '1925-07-06').filter((t) => t.end !== '1925-07-06').map((t) => names.get(t.personId)), ['David Frame']);
  assert.ok(tenures.some((t) => t.personId === '100021' && t.officeId === 'vice-chair-wicklow'), 'James Everett, T.D.');
});

test('Donegal County Council: a vice-chairman who resigns his seat ends both; the members of Parliament are the persons held', () => {
  const magee = tenures.filter((t) => /-donegal$/.test(t.officeId) && names.get(t.personId) === 'Teague Magee');
  assert.deepEqual(magee.map((t) => [t.end, t.ended]), [['1904-08-24', 'resigned'], ['1904-08-24', 'resigned']]);
  assert.deepEqual(['123216', '113156'].map((id) => tenures.some((t) => t.personId === id && t.officeId === 'councillor-donegal')), [true, true]);
});

test('Drogheda Corporation: six aldermen and eighteen councillors in 1899, 1914 and 1925, but for the seats the books do not account for', () => {
  const both = [...tenures, ...json('data/offices/tenures/council-directories.json').tenures];
  const on = (/** @type {string} */ role, /** @type {string} */ date) => both.filter((t) => t.officeId === `${role}-drogheda-corporation` && (t.start || t.startBy || '9') <= date && (t.end || t.stillInPostOn || t.startBy || '') >= date && !(t.end === date && t.ended === 'term-ended')).length;
  // the old council's terms end on the day the new one first met
  assert.deepEqual(['1899-01-23', '1914-01-23', '1925-06-30'].map((d) => [on('alderman', d), on('councillor', d)]), [[6, 18], [6, 18], [6, 18]]);
  assert.deepEqual(both.filter((t) => t.officeId === 'mayor-drogheda-corporation' && t.start === '1915-01-23').map((t) => t.personId), ['918478'], 'Luke J. Elcock, once');
});

test('the rural councils of County Louth: twenty-five members in Ardee No. 1 by April 1919, and nine in Drogheda from 14 June 1920, three of them co-opted', () => {
  assert.equal(tenures.filter((t) => t.officeId === 'councillor-ardee-rural-district-council').length, 25);
  const nine = sitting('councillor-drogheda-rural-district-council', '1920-06-14');
  assert.deepEqual([nine.length, nine.filter((t) => t.note === 'Additional member').length], [9, 3]);
  assert.deepEqual(tenures.filter((t) => t.officeId === 'chair-drogheda-rural-district-council' && t.start).map((t) => [t.personId, t.start]), [['918555', '1920-06-14']], 'Andrew Collier, after Patrick Donegan');
  assert.deepEqual(tenures.filter((t) => t.officeId === 'chair-ardee-rural-district-council').map((t) => [t.personId, t.end || t.stillInPostOn]), [['918420', '1919-06-09'], ['918554', '1922-06-20']]);
});

/** The last day a term is shown: its end, the day his death or the empty seat was reported, or the last meeting that names him. @param {typeof tenures[number]} t */
const until = (t) => {
  const gone = /(?:Reported dead|Seat vacant): (\d+) (\w{3})\w* (\d{4})/.exec(t.note || '');
  return t.end || (gone ? `${gone[3]}-${String('JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(gone[2]) / 3 + 1).padStart(2, '0')}-${gone[1].padStart(2, '0')}` : t.stillInPostOn || t.startBy || t.start || '');
};

test('Dundalk: eighteen town commissioners in eight of the years 1886 to 1896, and the eighteen members of the first Urban District Council', () => {
  const both = [...tenures, ...json('data/offices/tenures/council-directories.json').tenures];
  const on = (/** @type {string} */ body, /** @type {string} */ date) => both.filter((t) => t.officeId === `councillor-dundalk-${body}` && t.citations.some((c) => /^Minutes/.test(c.title)) && (t.start || t.startBy || '9') <= date && until(t) >= date);
  for (const y of [1886, 1887, 1889, 1891, 1893, 1894, 1895, 1896]) assert.equal(new Set(on('town-commissioners', `${y}-03-01`).map((t) => t.personId)).size, 18, String(y));
  assert.equal(on('urban-district-council', '1899-01-23').length, 18);
  assert.deepEqual(both.filter((t) => t.officeId === 'chair-dundalk-town-commissioners' && t.start).map((t) => t.start).sort(), ['1887-06-15', '1889-06-19', '1891-06-17', '1892-10-28', '1895-06-19', '1897-06-16']);
});

test('Ardee: thirteen commissioners of 1843, nine in every third year from 1860 to 1920, and the town clerk of 1884 apart from the commissioner of his name', () => {
  const both = [...tenures, ...json('data/offices/tenures/council-directories.json').tenures].filter((t) => t.officeId.endsWith('-ardee-town-commissioners'));
  const on = (/** @type {string} */ date) => new Set(both.filter((t) => t.officeId.startsWith('councillor-') && (t.start || t.startBy || '9') <= date && until(t) >= date).map((t) => t.personId)).size;
  assert.equal(on('1845-02-01'), 13);
  for (const y of [1860, 1863, 1866, 1869, 1872, 1875, 1878, 1881, 1887, 1890, 1893, 1896, 1899, 1902, 1905, 1908, 1911, 1914, 1917, 1920]) assert.equal(on(`${y}-02-01`), 9, String(y));
  assert.deepEqual(both.filter((t) => t.officeId.startsWith('chair-') && (t.start || '') > '1858').map((t) => t.start).sort(), ['1858-07-21', '1877-10-04', '1887-10-17', '1889-05-13', '1899-01-23', '1919-08-04', '1920-01-30']);
  assert.deepEqual(both.filter((t) => t.personId === '924118' || t.personId === '926012').map((t) => [t.officeId.split('-ardee')[0], t.start]), [['councillor', '1871-03-13'], ['town-clerk', '1880-05-06']]);
});

test('Loughrea: twelve town commissioners in each of the years 1910 to 1934 that the books hold, and Michael Hagarty of Dundalk is the commissioner of 1884', () => {
  const ours = tenures.filter((t) => t.officeId.endsWith('-loughrea-town-commissioners'));
  const on = (/** @type {string} */ date) => new Set(ours.filter((t) => t.officeId.startsWith('councillor-') && (t.start || t.startBy || '9') <= date && until(t) >= date).map((t) => t.personId)).size;
  for (const d of ['1910-02-01', '1912-02-01', '1913-02-01', '1914-02-01', '1916-02-01', '1917-02-01', '1918-02-01', '1919-04-01', '1920-02-05', '1923-02-06', '1924-02-01', '1926-07-01', '1928-10-20', '1931-02-01', '1932-07-05', '1933-08-01', '1934-07-07']) assert.equal(on(d), 12, d);
  const early = ours.filter((t) => t.officeId.startsWith('chair-') && t.start && t.start < '1936');
  assert.deepEqual(early.map((t) => t.start).sort(), ['1919-01-23', '1920-01-30', '1923-02-05', '1923-04-16']);
  assert.equal(new Set(early.filter((t) => (t.start || '') > '1923').map((t) => t.personId)).size, 1, 'Patrick Cahill');
  const hagarty = [...tenures, ...json('data/offices/tenures/council-directories.json').tenures].filter((t) => t.personId === '925296');
  assert.deepEqual(hagarty.map((t) => t.officeId).sort(), ['chair-dundalk-town-commissioners', 'councillor-dundalk-town-commissioners']);
});

test('Tuam: fifteen town commissioners at the elections of 1859 and 1899 and in 1920, never more, and the thirteen men the directory of 1884 lists found in the minutes', () => {
  const both = [...tenures, ...json('data/offices/tenures/council-directories.json').tenures].filter((t) => t.officeId.endsWith('-tuam-town-commissioners'));
  const on = (/** @type {string} */ date) => new Set(both.filter((t) => t.officeId.startsWith('councillor-') && (t.start || t.startBy || '9') <= date && until(t) >= date).map((t) => t.personId)).size;
  assert.equal(on('1843-12-10'), 21);
  for (const d of ['1859-12-31', '1861-12-31', '1888-12-31', '1893-12-31', '1899-02-20', '1905-02-20', '1910-02-20', '1920-02-20', '1926-06-30', '1929-06-30']) assert.equal(on(d), 15, d);
  for (let y = 1856; y < 1934; y++) assert.ok(on(`${y}-08-31`) <= 15, String(y));
  assert.equal(both.filter((t) => /^9250(9[2-9]|10[0-5])$/.test(t.personId) || /^92510[0-5]$/.test(t.personId)).filter((t) => t.id.endsWith(':by-1884') && t.citations.some((c) => /^Minutes/.test(c.title))).length, 13);
  assert.deepEqual(both.filter((t) => t.personId === '159005').map((t) => [t.officeId.split('-tuam')[0], t.start || t.startBy]).sort(), [['chair', '1921-01-24'], ['councillor', '1920-01-23']], 'Eileen Costello, senator');
  assert.deepEqual(both.filter((t) => t.officeId.startsWith('vice-chair-') && (t.start || t.startBy || '') < '1935').map((t) => t.start).sort(), ['1928-07-07', '1929-06-29', '1930-06-27', '1931-06-27', '1932-08-30', '1933-11-21', '1934-07-06']);
});

test('Tuam, 1935 to 2014: nine members at most from 1945, one chairman and one vice-chairman at a time, each on the council, and the last mayor in office at the last meeting', () => {
  const all = tenures.filter((t) => t.officeId.endsWith('-tuam-town-commissioners'));
  const seat = all.filter((t) => t.officeId.startsWith('councillor-'));
  const on = (/** @type {any[]} */ list, /** @type {string} */ date) => new Set(list.filter((t) => (t.start || t.startBy || '9') <= date && until(t) >= date).map((t) => t.personId));
  for (let y = 1935; y < 1942; y++) assert.ok(on(seat, `${y}-12-31`).size <= 15, String(y));
  for (let y = 1945; y < 2014; y++) for (const d of ['02-01', '05-01', '08-31', '12-31']) assert.ok(on(seat, `${y}-${d}`).size <= 9, `${y}-${d}`);
  for (const office of ['chair-', 'vice-chair-']) {
    const terms = all.filter((t) => t.officeId.startsWith(office) && (t.start || t.startBy || '') >= '1935').sort((a, b) => ((a.start || a.startBy) < (b.start || b.startBy) ? -1 : 1));
    terms.forEach((t, i) => {
      const from = t.start || t.startBy || '';
      assert.ok(on(seat, from).has(t.personId), `${t.id}: on the council at the election`);
      if (i) assert.ok(until(terms[i - 1]) <= from, `${terms[i - 1].id} is over when ${t.id} begins`);
    });
    assert.equal(terms.length, office === 'chair-' ? 59 : 61, office);
  }
  // the whole nine, with the members entered on 28 December 2026
  for (const y of [1946, 1949, 1951, 1961, 1962, 1964, 1972, 1975, 1978, 1981, 1984, 1987, 1992, 1995, 1998, 2001, 2004, 2008, 2012, 2014]) assert.equal(on(seat, `${y}-02-01`).size, 9, String(y));
  assert.deepEqual([...on(all.filter((t) => t.officeId.startsWith('chair-')), '2014-05-12')], [...on(all.filter((t) => t.officeId.startsWith('chair-')), '2013-06-25')]);
});

test('Loughrea, 1935 to 2014: twelve members to 1942 and nine after, one chairman and one vice-chairman at a time, each on the council', () => {
  const all = tenures.filter((t) => t.officeId.endsWith('-loughrea-town-commissioners'));
  const seat = all.filter((t) => t.officeId.startsWith('councillor-'));
  // a former member's death, reported years after he left, does not lengthen his seat
  const last = (/** @type {typeof all[number]} */ t) => t.end || t.stillInPostOn || t.startBy || t.start || '';
  const on = (/** @type {string} */ date) => new Set(seat.filter((t) => (t.start || t.startBy || '9') <= date && last(t) >= date).map((t) => t.personId));
  for (let y = 1935; y < 2014; y++) for (const d of ['02-01', '08-04', '12-31']) assert.ok(on(`${y}-${d}`).size <= (`${y}-${d}` <= '1942-08-04' ? 12 : 9), `${y}-${d}`);
  for (const d of ['1943-02-01', '1949-02-01', '1953-02-01', '1957-02-01', '1965-02-01', '1970-02-01', '1976-02-01', '1981-02-01', '1986-02-01', '1990-02-01', '1996-02-01', '2000-02-01', '2005-02-01', '2010-02-01', '2014-02-01']) assert.equal(on(d).size, 9, d);
  for (const [office, n] of [['chair-', 47], ['vice-chair-', 52]]) {
    const terms = all.filter((t) => t.officeId.startsWith(String(office)) && (t.start || '') >= '1935').sort((x, y) => ((x.start || '') < (y.start || '') ? -1 : 1));
    terms.forEach((t, i) => {
      assert.ok(on(t.start || '').has(t.personId), `${t.id}: on the council at the election`);
      if (i) assert.ok(last(terms[i - 1]) <= (t.start || ''), `${terms[i - 1].id} is over when ${t.id} begins`);
    });
    assert.equal(terms.length, n, String(office));
  }
  assert.deepEqual(seat.filter((t) => /Disqualified: rates not paid by 31 March 1942$/.test(t.note || '')).map((t) => t.end), ['1942-06-01', '1942-06-01', '1942-06-01'], 'the three seats lost on 1 June 1942');
});

test('Ballinasloe: two members for each of nineteen divisions in 1908 and 1911, and three added; the town commissioners from 1841', () => {
  const both = [...tenures, ...json('data/offices/tenures/council-directories.json').tenures];
  const on = (/** @type {string} */ office, /** @type {string} */ date) => both.filter((t) => t.officeId === office && (t.start || t.startBy || '9') <= date && (t.end || t.stillInPostOn || t.startBy || t.start || '') >= date);
  const no1 = on('councillor-ballinasloe-no-1-rural-district-council', '1908-06-09');
  assert.deepEqual([no1.filter((t) => t.began === 'elected').length, no1.filter((t) => /^Additional member/.test(t.note || '')).length], [36, 3], 'Patrick Larkin was elected for two divisions, and Michael Hogan was co-opted before he was elected');
  assert.equal(on('councillor-ballinasloe-no-1-rural-district-council', '1911-06-12').filter((t) => t.end !== '1911-06-12').length, 41, 'without those who lost their seats on 6 June 1911');
  // the council before it, by the last meetings read: 24 sat on 2 May 1908, all on it that day
  assert.equal(on('councillor-ballinasloe-no-1-rural-district-council', '1908-05-02').filter((t) => (t.startBy || t.start) < '1908-06-01').length, 36);
  const ended = (/** @type {RegExp} */ note) => both.filter((t) => t.officeId === 'councillor-ballinasloe-no-1-rural-district-council' && note.test(t.note || '')).map((t) => (t.note || '').split('; ').at(-1));
  assert.deepEqual(ended(/Reported dead/).sort(), ['Reported dead: 18 December 1909', 'Reported dead: 22 February 1913', 'Reported dead: 24 February 1917', 'Reported dead: 7 March 1908', 'Reported dead: 9 November 1907']);
  assert.deepEqual(ended(/Seat vacant/).sort(), ['Seat vacant: 14 June 1915', 'Seat vacant: 25 January 1913', 'Seat vacant: 26 February 1916', 'Seat vacant: 8 June 1917']);
  assert.equal(on('councillor-ballinasloe-town-commissioners', '1841-02-22').length, 21);
  assert.deepEqual(on('chair-ballinasloe-town-commissioners', '1882-10-23').map((t) => t.personId), ['124952'], 'the 4th Earl of Clancarty is the person held');
  assert.deepEqual(both.filter((t) => t.personId === '924199').map((t) => [t.officeId, t.start, t.stillInPostOn]), [['town-clerk-ballinasloe-town-commissioners', '1865-08-11', '1886-10-18']], 'Edward Steacie, one term');
  // the first meeting after the election of 4 June 1914 has no date in the book: its facts are "by" the next dated meeting, and the citation says so
  const undated = both.filter((t) => t.citations.some((c) => /the first meeting after the election of 4 June 1914/.test(c.title)));
  assert.ok(undated.length > 8 && undated.every((t) => t.start !== '1914-07-04'));
});

test('people: joined on two facts besides the name; the rest registered, none by a title alone or with a place in the name', () => {
  const holders = new Set(tenures.map((t) => t.personId));
  for (const p of persons) {
    assert.ok(holders.has(p.personId), p.displayName);
    for (const n of [p.displayName, ...p.aliases]) assert.ok(!/^(Lord|Earl|The Earl)\b|[()]/.test(n), n);
  }
  for (const t of tenures) assert.match(t.matchedBy, names.has(t.personId) ? /^registered by this step/ : /^the person Civgraph holds: \S/, t.id);
});

test('notes are of the fixed forms: no cause, no private matter, no address', () => {
  const form = /^(Elected for: (?:No\. |[^.])+|Additional member|Incomplete|In place of: .+|Named by: grand jury|Representative of .+ Rural District Council|(Reported dead|Seat vacant|Became chairman|Made alderman): \d+ \w+ \d{4}|Disqualified(: | under ).+)$/;
  for (const t of tenures) for (const n of (t.note || '').split('; ').filter(Boolean)) assert.match(n, form, t.id);
});

test('every office has its council', () => {
  for (const id of new Set(tenures.map((t) => t.officeId))) {
    const o = offices.offices.find((/** @type {any} */ x) => x.id === id);
    assert.ok(o && offices.institutions.some((/** @type {any} */ i) => i.id === o.institution), id);
  }
});

test('no term is held by a number an accepted join retired', () => {
  const [head, ...rows] = readFileSync('data/elections/persons/person_id_confirmed_merges.csv', 'utf8').split(/\r?\n/);
  assert.match(head, /^keep,drop,/);
  const retired = new Set(rows.map((r) => r.split(',')[1]));
  assert.ok(retired.has('122928') && retired.has('122840'), 'Denis Cogan, Hugh Law');
  for (const file of ['council-minute-books', 'council-directories']) {
    assert.deepEqual(json(`data/offices/tenures/${file}.json`).tenures.filter((/** @type {any} */ t) => retired.has(t.personId)), [], file);
  }
});

test('Limerick Corporation: the forty members of 1899, 1920 and 1925, eight of 1899 aldermen, and one John Cronin in each of two wards', () => {
  // the old council's terms end on the day the new one first met
  const council = (/** @type {string} */ date) => [...sitting('alderman-limerick-corporation', date), ...sitting('councillor-limerick-corporation', date)].filter((t) => t.end !== date || t.ended !== 'term-ended');
  for (const date of ['1899-01-23', '1920-01-30', '1925-06-30']) assert.equal(new Set(council(date).map((t) => t.personId)).size, 40, date);
  assert.equal(council('1899-01-23').filter((t) => t.officeId.startsWith('alderman-')).length, 8);
  assert.equal(council('1925-06-30').filter((t) => names.get(t.personId) === 'John Cronin').length, 2);
});

test('Limerick Corporation, 1901 to 1956: every day the minutes name the whole council, the seats they name are filled', () => {
  /** @param {string} date */
  const seats = (date) => ['alderman-limerick-corporation', 'councillor-limerick-corporation'].map((office) => sitting(office, date).filter((t) => t.end !== date).length);
  // [aldermen, councillors]; 1922: Gough's and three more absent, two seats empty (L/MIN/12, image 448L); 1928: less one the books name by surname alone; 1931: Rooney, Ferguson and Quilligan have no first name in them
  for (const [date, a, c] of /** @type {[string, number, number][]} */ ([['1901-01-23', 8, 32], ['1904-01-23', 8, 32], ['1907-01-23', 8, 32], ['1910-01-24', 8, 32], ['1913-01-23', 8, 32], ['1916-01-24', 8, 32],
    ['1919-01-23', 8, 32], ['1922-01-30', 8, 30], ['1928-07-07', 8, 31], ['1931-07-04', 8, 32], ['1932-08-27', 8, 32], ['1934-11-22', 4, 11], ['1942-08-29', 4, 11], ['1945-06-25', 4, 11], ['1950-09-30', 4, 13],
    ['1952-06-28', 3, 14], ['1955-07-04', 4, 13], ['1956-06-30', 4, 13]])) assert.deepEqual(seats(date), [a, c], date);
});

test('Limerick Corporation: a member is there until the last roll that names him, also a roll part-way down a page', () => {
  const still = (/** @type {string} */ id) => tenures.find((t) => t.id === id)?.stillInPostOn;
  assert.equal(still('councillor-limerick-corporation:944302:by-1911-01-23'), '1913-11-06');   // Michael Gough: L/MIN/11, image 285R
  assert.equal(still('councillor-limerick-corporation:944321:by-1920-01-30'), '1920-03-09');   // Patrick E. Bourke: L/MIN/12, image 319L
  assert.equal(still('alderman-limerick-corporation:915050:by-1920-01-30'), '1924-03-13');     // Stephen Mary O'Mara: L/MIN/12, image 754L
  assert.equal(still('councillor-limerick-corporation:944323:by-1934-11-22'), '1941-10-14');   // Patrick F. Shanny: L/MIN/19, image 301
});

test('Limerick: a mayor and the member the directories print are one number, and every join states its two facts', () => {
  const rows = readFileSync('data/elections/persons/person_id_confirmed_merges.csv', 'utf8').split(/\r?\n/).filter((r) => /w68-minute-books, 26 Dec 2026.*Limerick Corporation/.test(r));
  const byRule2 = rows.filter((r) => r.includes('; standing rule 2 of 26 Dec 2026)'));   // the three members of the Dail of the councils of 1955 and 1960
  assert.deepEqual(byRule2.map((r) => r.split(',').slice(0, 2).join(',')), ['101106,179714', '101929,155755', '100140,179625']);
  for (const r of byRule2) assert.match(r, /the full name, the council and the service on it.+L\/MIN\/\d+, p+\. \d+/, r.slice(0, 60));
  const byTwoFacts = rows.filter((r) => !byRule2.includes(r));
  assert.equal(byTwoFacts.length, 29);
  for (const r of byTwoFacts) assert.match(r, /two facts besides the name\): Limerick Corporation(, and the | in his year as mayor, and the ward\. | in 1857, and the office of mayor ).+L\/MIN\/\d, p\. \d+/, r.slice(0, 60));
  const directories = json('data/offices/tenures/council-directories.json').tenures;
  const mayors = new Set(json('data/offices/tenures/books-limerick-mayors.json').tenures.map((/** @type {any} */ t) => t.personId));
  for (const r of byTwoFacts) {
    const [keep, drop] = r.split(',');
    assert.ok(mayors.has(keep) && !names.has(drop), r.slice(0, 60));
    assert.ok(directories.some((/** @type {any} */ t) => t.personId === keep && t.officeId.endsWith('-limerick-corporation')), keep);
  }
});

test('Limerick Corporation, 1854 to 1898: eight aldermen and thirty-two councillors every December, but for seats empty that day', () => {
  const both = [...tenures, ...json('data/offices/tenures/council-directories.json').tenures];
  const months = 'JanFebMarAprMayJunJulAugSepOctNovDec';
  /** The day he left, or the day the council heard he was dead. @param {typeof tenures[number]} t */
  const until = (t) => {
    const dead = /Reported dead: (\d+) (\w{3})\w* (\d{4})/.exec(t.note || '');
    return t.end || (dead ? `${dead[3]}-${String(months.indexOf(dead[2]) / 3 + 1).padStart(2, '0')}-${dead[1].padStart(2, '0')}` : t.stillInPostOn || t.startBy || t.start || '');
  };
  const on = (/** @type {string} */ role, /** @type {string} */ date) => both.filter((t) => t.officeId === `${role}-limerick-corporation` && (t.start || t.startBy || '9') <= date && until(t) > date).length;
  const empty = /** @type {Record<number, number>} */ ({ 1869: 31, 1877: 30, 1889: 30 });
  for (let year = 1854; year < 1899; year += 1) assert.deepEqual([on('alderman', `${year}-12-02`), on('councillor', `${year}-12-02`)], [8, empty[year] || 32], String(year));
});

test('Drogheda Corporation, 1842 to 1898: two aldermen and six councillors for each ward, but for the seats the books leave open', () => {
  const both = [...tenures, ...json('data/offices/tenures/council-directories.json').tenures];
  const on = (/** @type {string} */ role, /** @type {string} */ date) => both.filter((t) => t.officeId === `${role}-drogheda-corporation` && (t.start || t.startBy || '9') <= date
    && (t.end ? t.end > date : (t.stillInPostOn || t.startBy || t.start || '') >= date || /Reported dead|Seat vacant/.test(t.note || '') && date < gone(t))).length;
  /** The day the council heard of the death or filled the seat. @param {typeof tenures[number]} t */
  const gone = (t) => { const d = /(?:Reported dead|Seat vacant): (\d+ \w+ \d{4})/.exec(t.note || ''); return d ? new Date(`${d[1]} UTC`).toISOString().slice(0, 10) : ''; };
  // the return of November 1842 fills all twenty-four; no year has more
  for (let year = 1842; year < 1899; year += 1) {
    const [a, c] = [on('alderman', `${year}-12-01`), on('councillor', `${year}-12-01`)];
    assert.ok(a === 6 || (a === 5 && [1853, 1892, 1893].includes(year)), `${year} ${a}`);
    assert.ok(c <= 18 && c >= (year === 1887 ? 16 : 17), `${year} ${c}`);
  }
  assert.deepEqual(both.filter((t) => t.personId === '935325' && t.officeId === 'alderman-drogheda-corporation').map((t) => t.start), ['1842-10-25'], 'Thomas Carty, mayor of 1842, thirty years an alderman');
});

// The numbers of the candidates are given by the persons step, so both hold from the first landing on: until then neither man is a candidate.
test('a member who is a candidate of the same election is one person: Dundalk 1920, Galway 1934', () => {
  const directories = json('data/offices/tenures/council-directories.json');
  const registered = new Set(json('data/elections/persons/non-candidate-persons.json').persons.map((/** @type {any} */ p) => p.personId));
  for (const [number, person] of Object.entries(directories.candidates || {})) {
    for (const t of [...tenures, ...directories.tenures]) assert.notEqual(t.personId, number, t.id);
    assert.ok(!registered.has(number) && directories.tenures.some((/** @type {any} */ t) => t.personId === person), number);
  }
  const elected = json('data/elections/persons/person_registry.json').entities.filter((/** @type {any} */ e) => e.sourceIds.some((/** @type {string} */ k) => k.endsWith('||Galway County Council 1934')));
  assert.ok(elected.length === 0 || elected.length === 8, String(elected.length));
  for (const e of elected) assert.ok(tenures.some((t) => t.personId === String(e.personId) && t.officeId === 'councillor-galway-county'), e.displayName);
});

test('three men with two entries each are one person: Ternan of Drogheda, and Collins and Jones of Limerick County', () => {
  for (const [keep, drop, body] of [['918675', '923160', 'drogheda-corporation'], ['100457', '156638', 'limerick-county'], ['101105', '155757', 'limerick-county']]) {
    const all = [...tenures, ...json('data/offices/tenures/council-directories.json').tenures];
    assert.ok(all.some((/** @type {any} */ t) => t.personId === keep && t.officeId.endsWith(body)), keep);
    assert.ok(!all.some((/** @type {any} */ t) => t.personId === drop), drop);
  }
});

test('Limerick County, read whole to 1973: the 27 members and the secretary when the books end are marked Incomplete, and no one else', () => {
  const later = tenures.filter((/** @type {any} */ t) => /-limerick-county$/.test(t.officeId) && /Incomplete/.test(t.note || ''));
  assert.equal(later.filter((t) => t.officeId.startsWith('councillor-') && (t.stillInPostOn || '') >= '1972-07-10').length, 27);
  assert.deepEqual(later.filter((t) => t.officeId.startsWith('secretary-')).map((t) => [names.get(t.personId), t.stillInPostOn]), [['M. C. Dillon', '1973-02-13']]);
  assert.equal(later.length, 28);
  for (const t of later) assert.ok(!t.end, t.id);
});

test('Limerick County: a seat falls vacant on the day the council was told, not on the day it was filled', () => {
  const at = (/** @type {string} */ name, /** @type {string} */ note) => assert.ok(tenures.some((t) => t.officeId === 'councillor-limerick-county' && names.get(t.personId) === name && (t.note || '').includes(note)), `${name}: ${note}`);
  for (const [name, day] of [['Michael Clancy', '15 March 1919'], ['Thomas Lynch', '8 November 1919'], ['John Wall', '25 May 1921'], ['John Dunne', '31 December 1921'], ['John Blackwell', '15 May 1937'], ['Thomas Hennessy', '29 August 1954']]) at(name, `Reported dead: ${day}`);
  for (const [name, end] of [['Michael de Lacy', '1921-12-31'], ['John McDonough', '1922-04-22'], ['Sean Clifford', '1924-07-12']]) assert.equal(tenures.find((t) => t.officeId === 'councillor-limerick-county' && names.get(t.personId) === name)?.end, end, name);
  for (const [id, day] of [['100457', '8 September 1967'], ['156639', '26 January 1968']]) assert.ok(tenures.some((t) => t.officeId === 'councillor-limerick-county' && t.personId === id && (t.note || '').includes(`Reported dead: ${day}`)), id);
});

test('Louth County Council: a member whose death the minutes report in 1923 is not in post after it, though the directory of 1925 still prints him', () => {
  const murphy = json('data/offices/tenures/council-directories.json').tenures.find((/** @type {any} */ t) => t.id.startsWith('councillor-louth:918418:'));
  assert.deepEqual([murphy.start, murphy.began, murphy.stillInPostOn], ['1913-07-24', 'co-opted', '1923']);
  assert.match(murphy.note, /Reported dead: 3 December 1923$/);
});

test('Inishowen Rural District Council: the 45 of the printed list, four co-opted, a chairman and a vice-chairman at a time', () => {
  const c = 'inishowen-rural-district-council';
  const members = tenures.filter((t) => t.officeId === `councillor-${c}`);
  assert.equal(members.filter((t) => t.startBy === '1915-03-08').length, 45);
  assert.deepEqual(members.filter((t) => t.start).map((t) => t.note), ['In place of: William Quigley', 'In place of: Patrick McConalogue', "In place of: Patrick O'Doherty", 'In place of: Daniel McCarron']);
  assert.deepEqual(sitting(`chair-${c}`, '1917-06-01').map((t) => names.get(t.personId)), ["William Joseph O'Donnell"]);
});

test('Ardee Corporation, 1661 to 1841: two portreeves at a time until Michaelmas 1713, then one; the terms of two names shared by several burgesses are left out', () => {
  const terms = tenures.filter((t) => t.officeId === 'portreeve-ardee-corporation').sort((a, b) => ((a.start || a.startBy || '') < (b.start || b.startBy || '') ? -1 : 1));
  const sole = terms.filter((t) => (t.start || t.startBy || '') >= '1713-09-29');
  sole.slice(1).forEach((t, i) => assert.ok((sole[i].end || '') <= (t.start || ''), t.id));
  assert.deepEqual([terms.length - sole.length, sole.length], [74, 64]);
  for (let year = 1662; year < 1713; year += 1) assert.ok(sitting('portreeve-ardee-corporation', `${year}-05-01`).length <= 2, String(year));
  assert.deepEqual(['1778-10-01', '1784-10-01'].flatMap((d) => sitting('portreeve-ardee-corporation', d)), []);
  assert.deepEqual(sitting('portreeve-ardee-corporation', '1694-05-01').map((t) => names.get(t.personId)).sort(), ['Alexander Robinson', 'Henry Allin']);
});

test('Ardee Corporation: the men who followed a portreeve dead or resigned, and four John Ruxtons kept apart', () => {
  const at = (/** @type {string} */ start) => tenures.filter((t) => t.officeId === 'portreeve-ardee-corporation' && t.start === start).map((t) => [names.get(t.personId), t.note]);
  assert.deepEqual(['1675-01-16', '1724-01-06', '1727-07-19', '1751-02-20', '1757-11-02', '1767-01-19'].flatMap(at), [['Timothy Armitage', 'In place of: William Armitage'], ['William Aston', 'In place of: Robert Parkinson'],
    ['William Ruxton', 'In place of: Henry, Lord Ferrard'], ['John Banks', 'In place of: William Ruxton'], ['John Banks', 'In place of: John Shirley'], ['John Ruxton', 'In place of: John Banks']]);
  const ruxtons = new Set(tenures.filter((t) => t.officeId === 'portreeve-ardee-corporation' && names.get(t.personId) === 'John Ruxton').map((t) => t.personId));
  assert.equal(ruxtons.size, 4);   // the portreeve of 1758 and of 1767 is one man, by the owner's answer of 29 December 2026
  assert.ok(persons.filter((p) => +p.personId >= 942901 && +p.personId <= 942999).every((p) => p.basis.every((/** @type {string} */ o) => o.endsWith('-ardee-corporation'))));
});

/** The terms of the directory of 1981 and the Who's Who of 1973 that the minutes also show. @type {typeof tenures} */
const shared = json('data/offices/tenures/directory-1981-whos-who-1973.json').tenures.filter((/** @type {any} */ t) => t.citations.some((/** @type {any} */ c) => c.fact.endsWith('@w68-minute-books')));
/** Who holds an office, in order, from a day on. @param {string} office @param {string} from */
const chairs = (office, from) => [...tenures, ...shared].filter((t) => t.officeId === office && (t.start || t.startBy || '') >= from).sort((a, b) => ((a.start || a.startBy || '') < (b.start || b.startBy || '') ? -1 : 1));

test('Galway from 1934 to 2014 and Wicklow from 1940 to 1980: no two chairs at once, and no end before a beginning', () => {
  for (const [office, from, least] of /** @type {[string, string, number]} */ ([['chair-galway-county', '1934-07-01', 41], ['chair-wicklow', '1940-06-01', 18]])) {
    const list = chairs(office, from);
    assert.ok(list.length >= least, `${office}: ${list.length}`);
    list.forEach((t, i) => { const next = list[i + 1]; assert.ok(!t.end || !next || t.end <= (next.start || next.startBy || '9'), `${t.id} runs into ${next?.id}`); });
  }
  const read = tenures.filter((t) => /-(galway-county|wicklow)$/.test(t.officeId));
  for (const t of read) assert.ok(!t.end || t.end >= (t.start || t.startBy || ''), t.id);
});

test('seats lost by disqualification: the 23 of Galway and Wicklow between 1938 and 1946 have the notes the owner approved, three of Loughrea and the others named here the same words, and no other term says so', () => {
  // the owner approved the wording on 28 December 2026 for the 23 of Galway and Wicklow, and on 28 and 29 December by name for the others (data/owner-wording.json)
  /** @type {Record<string, string[]>} */
  const approved = {
    'Disqualified: rates not paid by 31 March 1942': [
      'councillor-loughrea-town-commissioners:942422:1937-02-01',
      'councillor-loughrea-town-commissioners:942439:by-1934-07-06',
      'councillor-loughrea-town-commissioners:942440:by-1934-07-06',
      'councillor-galway-county:155751:by-1920-06-18',
      'councillor-galway-county:157174:by-1934-07-10',
      'councillor-galway-county:179857:1933-11-25',
      'councillor-galway-county:179863:by-1934-07-10',
      'councillor-galway-county:180679:by-1934-07-10',
      'councillor-wicklow:109447:by-1925-07-06',
      'councillor-wicklow:109491:by-1928-07-11',
      'councillor-wicklow:940515:by-1925-07-06',
      'councillor-wicklow:940529:by-1925-07-06',
      'councillor-wicklow:940543:by-1928-07-11',
      'councillor-wicklow:940547:1940-10-21',
      'councillor-wicklow:940556:1931-11-16',
      'councillor-wicklow:940567:by-1934-07-10',
      'councillor-wicklow:940576:by-1934-07-10',
      'councillor-wicklow:940583:by-1934-07-10',
      'councillor-wicklow:940589:1937-05-10',
      'councillor-wicklow:940591:by-1921-06-18',
      'councillor-wicklow:940618:by-1934-07-10',
      'councillor-wicklow:940600:by-1928-07-11',
    ],
    'Disqualified: reason not given': [
      'councillor-galway-county:942012:by-1934-07-10',
    ],
    'Disqualified under section 57, Local Government Act 1941': [
      'councillor-galway-county:942217:1936-06-27',
    ],
    'Disqualified: non-attendance at meetings': [
      'councillor-wicklow:940511:by-1934-07-10',
    ],
    'Disqualified: rates not paid by 31 March 1946': [
      'councillor-wicklow:940655:by-1945-06-28',
    ],
  };
  /** @type {Record<string, string[]>} */
  const sameWords = {
    // same words: begin
    'Disqualified under section 57, Local Government Act 1941': [
      'councillor-limerick-corporation:944323:by-1934-11-22',   // four of the corporation by name, the page of 29 December 2026
      'councillor-limerick-county:100664:by-1925-07-06',
      'councillor-limerick-county:179254:by-1960-07-12',
      'councillor-limerick-county:940133:by-1934-07-10',
      'councillor-limerick-county:940137:1939-10-28',
      'councillor-limerick-county:940146:1941-06-21',
      'councillor-limerick-county:940147:1941-06-21',
      'councillor-limerick-county:940157:by-1942-09-02',
      'councillor-limerick-county:940063:by-1934-07-10',
      'councillor-limerick-county:940180:by-1934-07-10',
    ],
    'Disqualified: non-attendance at meetings': [
      'councillor-ardee-town-commissioners:943840:by-1863-10-15',
      'councillor-ballinasloe-no-1-rural-district-council:944762:by-1907-11-09',
      'councillor-inishowen-rural-district-council:943943:by-1915-03-08',
      'councillor-limerick-corporation:915047:by-1914-01-23',
      'councillor-limerick-corporation:944266:by-1920-01-30',
      'councillor-limerick-county:940017:by-1925-07-06',   // these two by name, 29 December 2026
      'councillor-limerick-county:940219:by-1926-08-28',
      'councillor-loughrea-town-commissioners:942413:by-1910-01-24',
      'councillor-loughrea-town-commissioners:942426:1923-01-18',
      'councillor-loughrea-town-commissioners:942428:by-1922-10-02',
      'councillor-loughrea-town-commissioners:942429:by-1922-11-20',
      'councillor-tuam-town-commissioners:925103:1880-12-06',
      'councillor-tuam-town-commissioners:942513:1858-12-20',
      'councillor-tuam-town-commissioners:942522:1870-10-15',
      'councillor-tuam-town-commissioners:942527:1885-05-04',
      'councillor-tuam-town-commissioners:942549:1853-11-22',
      'councillor-tuam-town-commissioners:942563:1863-12-07',
      'councillor-tuam-town-commissioners:942565:1857-01-30',
      'councillor-tuam-town-commissioners:942572:1865-12-08',
      'councillor-tuam-town-commissioners:942579:1884-10-15',
      'councillor-tuam-town-commissioners:942589:1887-04-04',
      'councillor-tuam-town-commissioners:942589:1891-06-15',
      'councillor-tuam-town-commissioners:942609:1902-09-08',
      'councillor-tuam-town-commissioners:942610:1902-10-06',
      'councillor-tuam-town-commissioners:942617:1912-05-07',
      'councillor-tuam-town-commissioners:942627:by-1920-01-23',
      'councillor-tuam-town-commissioners:942628:by-1920-01-23',
      'councillor-tuam-town-commissioners:942629:by-1920-01-23',
      'councillor-tuam-town-commissioners:942630:by-1920-01-23',
      'councillor-tuam-town-commissioners:942632:by-1920-01-23',
      'councillor-tuam-town-commissioners:942633:by-1920-01-23',
      'councillor-tuam-town-commissioners:942634:1920-02-02',
      'councillor-tuam-town-commissioners:942643:1925-07-15',
    ],
    'Disqualified: reason not given': [
      'councillor-limerick-corporation:944321:by-1920-01-30',
      'councillor-limerick-corporation:944535:1895-11-25',
      'councillor-limerick-corporation:944541:1897-08-18',
      'councillor-tuam-town-commissioners:942521:1869-10-15',
      'councillor-tuam-town-commissioners:942532:1843-12-29',
      'councillor-wicklow:940504:1906-02-26',
    ],
    // same words: end
  };
  const parts = (/** @type {any} */ t) => (t.note || '').split('; ').filter((/** @type {string} */ n) => /disqualif/i.test(n));
  const said = tenures.filter((t) => parts(t).length || t.ended === 'disqualified');
  // each one stands in the register of approved wording by its own term: the owner approves these notes by name
  const registered = new Set(json('data/owner-wording.json').items.flatMap((/** @type {any} */ i) => i.status === 'approved' ? i.at : []));
  assert.deepEqual(said.map((t) => t.id).filter((id) => !registered.has(`tenure-note:${id}:Disqualified`)), []);
  assert.equal(Object.values(approved).flat().length, 26);
  assert.equal(said.length, 26 + Object.values(sameWords).flat().length);
  for (const [note, ids] of Object.entries(approved)) {
    assert.deepEqual(said.filter((t) => parts(t).length === 1 && parts(t)[0] === note).map((t) => t.id).sort(), [...ids, ...(sameWords[note] || [])].sort(), note);
  }
  const ended = (/** @type {string} */ office, /** @type {string[]} */ days) => said.filter((t) => t.officeId === office && days.includes(t.end || '')).length;
  assert.deepEqual([ended('councillor-galway-county', ['1938-04-16', '1942-05-09', '1942-05-30']), ended('councillor-wicklow', ['1942-05-18', '1946-04-08'])], [7, 16]);
});

test('two George Russells of Limerick No 1 stay two: the T.D. and mayor on the council until 1979, and the member elected that June', () => {
  const people = json('data/elections/persons/person_registry.json').entities;
  const holding = (/** @type {string} */ id) => people.filter((/** @type {any} */ p) => p.sourcePersonIds?.includes(id)).map((/** @type {any} */ p) => p.personId);
  assert.deepEqual(['ei:2309', 'ie:3645', 'ei:3054', 'ie:11638', 'ie:22404'].map(holding), [[100686], [100686], [100686], [100686], [132444]]);
});

test('councillors joined by name on 28 December 2026 have their terms, and the three left out have none', () => {
  const of = (/** @type {string} */ id) => tenures.filter((/** @type {any} */ t) => t.personId === id);
  const joined = ['131292', '131302', '120884', '118788', '120841', '118791', '119471', '119249', '132176', '132181', '132168', '173761', '103123',
    '179233', '110118', '118827', '157005', '155756', '158781', '155173', '131537', '121358', '156631', '118009', '102051', '130637'];
  assert.deepEqual(joined.filter((id) => !of(id).length), []);
  assert.deepEqual(['138373', '180508', '71618'].filter((id) => of(id).length), []);
  // the Patrick Kennedy of 1908 is another man than the alderman of 1967
  assert.deepEqual([of('102051').length, of('944330').length > 0], [1, true]);
});

test('Bray Urban District Council, 1965 to 1967: twelve members, one resigned on 9 May 1967; the chairmen and the vice-chairman; none joined to a person held elsewhere', () => {
  const bray = tenures.filter((t) => t.officeId.endsWith('-bray-udc') && !t.officeId.startsWith('town-clerk-'));
  const members = sitting('councillor-bray-udc', '1965-11-09').map((t) => t.personId);
  assert.equal(new Set(members).size, 12);
  assert.deepEqual([sitting('councillor-bray-udc', '1967-05-09').length, sitting('councillor-bray-udc', '1967-06-13').length], [12, 11]);
  assert.deepEqual(bray.filter((t) => t.end).map((t) => [names.get(t.personId), t.end, t.ended]), [['G. H. G. Stuart', '1967-05-09', 'resigned']]);
  assert.deepEqual(bray.filter((t) => !t.officeId.startsWith('councillor-')).map((t) => [t.officeId, names.get(t.personId), t.start || t.startBy, members.includes(t.personId)]), [
    ['chair-bray-udc', 'David Sayers', '1965-04-13', true], ['chair-bray-udc', 'David Sayers', '1967-02-14', true], ['chair-bray-udc', 'Edward Byrne', '1967-07-11', false], ['vice-chair-bray-udc', 'H. L. McAuliffe', '1965-06-29', true]]);
  assert.ok(bray.every((t) => +t.personId >= 944660 && +t.personId <= 944672));
});

test('Wicklow Urban District Council, 1967 to 1974: nine members in July 1967, T. Byrne co-opted in place of James Everett; the members of 1974 are apart where only initials are printed', () => {
  const town = tenures.filter((t) => t.officeId.endsWith('-wicklow-udc') && !t.officeId.startsWith('town-clerk-'));
  const on = (/** @type {string} */ day) => sitting('councillor-wicklow-udc', day).map((t) => names.get(t.personId) || t.personId).sort();
  assert.deepEqual(on('1967-07-08'), ['100021', 'E. Kavanagh', 'F. Conway', 'J. Kane', 'Liam Turner', 'M. McEnroy', 'P. Doyle', 'P. McNamara', 'T. A. Delahunt']);
  assert.deepEqual(on('1968-04-23'), ['E. Kavanagh', 'F. Conway', 'J. Kane', 'Liam Turner', 'M. McEnroy', 'P. Doyle', 'P. McNamara', 'T. A. Delahunt', 'T. Byrne']);
  assert.equal(on('1974-07-30').length, 9);
  assert.deepEqual(town.filter((t) => t.personId === '100021').map((t) => [t.stillInPostOn, t.note]), [['1967-11-07', 'Reported dead: 19 December 1967; Seat vacant: 6 February 1968']]);
  assert.deepEqual(town.filter((t) => t.began === 'co-opted').map((t) => [names.get(t.personId), t.start, t.note]), [['T. Byrne', '1968-03-05', 'In place of: James Everett']]);
  assert.deepEqual(town.filter((t) => !t.officeId.startsWith('councillor-')).map((t) => [t.officeId, names.get(t.personId)]), [['chair-wicklow-udc', 'T. A. Delahunt'], ['vice-chair-wicklow-udc', 'M. McEnroy']]);
  assert.deepEqual(town.filter((t) => !names.has(t.personId)).map((t) => t.personId).sort(), ['100021', '103451']);
});

test('Wicklow County Council 1925 to 1934: P. J. Cullen co-opted for John Lawlor, and the last day each member of the two councils was present', () => {
  const last = (/** @type {string} */ from, /** @type {string} */ to) => tenures.filter((t) => t.officeId === 'councillor-wicklow' && (t.stillInPostOn || '') >= from && (t.stillInPostOn || '') <= to).map((t) => `${names.get(t.personId)} ${t.stillInPostOn}`).sort();
  assert.deepEqual(tenures.filter((t) => names.get(t.personId) === 'P. J. Cullen' && t.officeId === 'councillor-wicklow').map((t) => [t.start, t.stillInPostOn, t.note]), [['1926-03-01', '1928-05-21', 'In place of: John Lawlor']]);
  assert.deepEqual(last('1925-07-07', '1928-07-11'), ["Felix O'Rafferty 1928-05-21", 'George Fisher 1928-05-21', 'John J. Kennedy 1928-05-21', 'John J. Metcalfe 1928-05-21', 'John J. Redmond 1928-01-31', 'Joseph Burke 1928-03-19', 'P. J. Cullen 1928-05-21', 'Patrick J. Carey 1928-05-21', 'Samuel E. Pim 1927-11-29', 'William Doyle 1928-05-21']);
  assert.deepEqual(last('1928-07-12', '1934-06-20'), ['Christopher C. Mitchell 1934-06-20', 'David Frame 1933-08-28', 'George Kearon 1934-03-19', 'James Kavanagh 1934-05-14', 'John J. Metcalfe 1934-06-20', 'John J. Redmond 1934-05-14', 'John Joseph Barry 1934-01-16', 'Joseph Byrne 1934-06-20', 'Joseph Metcalfe 1930-05-26', 'Laurence Moore 1933-08-28', 'Michael Fleming 1932-11-14', 'Thomas Weadick 1934-06-20', 'Timothy Mulcahy 1934-05-14', 'William Byrne 1931-03-30', 'William J. Henry 1934-06-20']);
});

test('Galway County Council 1899 to 1916: the deaths and the resignation are dated by the page that reports them, and Andrew Kenny has two terms', () => {
  const terms = (/** @type {string} */ id, /** @type {string} */ office) => tenures.filter((/** @type {any} */ t) => t.personId === id && t.officeId === `${office}-galway-county`)
    .map((/** @type {any} */ t) => [t.start || t.startBy, t.end || t.stillInPostOn, t.ended || t.note || '', t.citations.at(-1).page]);
  assert.deepEqual(terms('942175', 'chair'), [['1912-02-14', '1914-02-04', 'Reported dead: 6 May 1914', '515']]);
  assert.deepEqual(terms('942175', 'councillor'), [['1902-06-16', '1914-02-04', 'Reported dead: 6 May 1914', '515']]);
  assert.deepEqual(terms('942085', 'councillor'), [['1899-04-22', '1913-08-20', 'resigned', '463']]);
  assert.deepEqual(terms('942164', 'councillor'), [['1899-04-22', '1900-08-31', 'Reported dead: 12 October 1900', '212']]);
  assert.deepEqual([names.get('942124'), terms('942124', 'councillor')], ['Patrick Nevin', [['1899-04-22', '1900-02-06', '', '138']]]);
  // Owen Egan had the Mountbellew seat from June 1910 to May 1911
  assert.deepEqual(terms('942003', 'councillor'), [['1899-04-22', '1910-04-27', '', '195'], ['1911-06-19', '1916-08-01', 'Reported dead: 1 November 1916', '765']]);
});

test('Galway County Council 1899 to 1925, read twice: additional members are chosen again at each yearly meeting after an election, and the chairman and vice-chairman end by the page', () => {
  const terms = (/** @type {string} */ id, /** @type {string} */ office) => tenures.filter((/** @type {any} */ t) => t.personId === id && t.officeId === `${office}-galway-county`)
    .map((/** @type {any} */ t) => [t.start || t.startBy, t.end || t.stillInPostOn, t.ended || t.note || '', t.citations.at(-1).page]);
  const by = (/** @type {string} */ name) => [...names].filter(([id, n]) => n === name && +id >= 942001 && +id < 942401).map(([id]) => id);
  const [mcdonagh] = by('S. J. McDonagh');
  assert.deepEqual(terms(mcdonagh, 'councillor').map((t) => t[0]), ['1899-04-22', '1902-06-16', '1905-06-19', '1908-06-15', '1911-06-19']);
  // George Nicolls resigned the chair and his seat at the last meeting of the old council
  assert.deepEqual([terms('101885', 'chair'), terms('101885', 'councillor')], [[['1920-06-18', '1925-06-20', 'resigned', '749']], [['1920-06-18', '1925-06-20', 'resigned', '749']]]);
  assert.deepEqual(terms('942083', 'councillor'), [['1920-06-18', '1921-11-19', 'resigned', '324']]);
  assert.deepEqual(terms('942065', 'councillor'), [['1920-06-18', '1921-02-16', 'Reported dead: 28 January 1922', '331']]);
  // one Thomas Collins and one Michael Connolly, who sat through the elections of 1908 and 1911
  assert.deepEqual([terms('942185', 'councillor').map((t) => t.slice(0, 2)), terms('942115', 'councillor').map((t) => t.slice(0, 2))], [[['1905-06-19', '1920-02-18']], [['1899-04-22', '1920-02-18']]]);
  assert.deepEqual([names.has('942216'), names.has('942116')], [false, false]);
});

test('Wicklow County Council 1899 to 1925, read twice: seats, ends and last meetings by the page, and additional members chosen again after each election', () => {
  const terms = (/** @type {string} */ id, /** @type {string} */ office) => tenures.filter((/** @type {any} */ t) => t.personId === id && t.officeId === `${office}-wicklow`)
    .map((/** @type {any} */ t) => [t.start || t.startBy, t.end || t.stillInPostOn, t.ended || t.note || '', t.citations.at(-1).page]);
  const by = (/** @type {string} */ name) => [...names].filter(([id, n]) => n === name && +id >= 940501 && +id < 941001).map(([id]) => id);
  const only = (/** @type {string} */ name) => { const ids = by(name); assert.equal(ids.length, 1, name); return ids[0]; };
  // the council asked Troy to think again; Short's letter was only read, and he sat again on 18 May 1914
  assert.deepEqual(terms(only('Thomas J. Troy'), 'councillor'), [['1899-04-22', '1900-10-06', '', '327']]);
  assert.deepEqual(terms(only('Patrick Short'), 'councillor').map((t) => t.slice(0, 3)), [['1907-02-25', '1908-02-24', 'In place of: R. R. Drought'], ['1908-06-15', '1911-05-15', 'Additional member'], ['1911-06-12', '1914-05-18', 'Additional member']]);
  assert.deepEqual(terms(only('Richard Drought'), 'councillor').map((t) => t.slice(0, 2)), [['1899-04-22', '1902-05-26'], ['1902-06-14', '1905-04-25'], ['1905-06-14', '1906-06-14']]);
  assert.deepEqual(terms(only('James Turner'), 'councillor'), [['1920-06-18', '1924-03-31', 'resigned', '114']]);
  assert.deepEqual(terms(only('E. N. Wynne'), 'secretary'), [['1899-05-18', '1913-11-17', 'resigned', '68']]);
  // members the first reading missed
  for (const [n, from] of [["Pierce O'Mahony", '1902-01-13'], ['Myles Healy', '1909-08-23'], ['William Halligan', '1917-06-08'], ['Andrew Kinsella', '1920-08-16'], ["Felix O'Rafferty", '1920-08-16']]) assert.equal(terms(only(n), 'councillor')[0][0], from, n);
  // one entry each: these sat through the elections without a break
  for (const n of ['Edmond C. Walsh', 'Joseph Dunne', 'Michael Kelly', 'John J. Reilly']) only(n);
});

test('one man in two or three services, by the owner\'s answer of 28 December 2026: O\'Malley and Cusack of Limerick, Fleming, Travers, O\'Neill and Metcalfe of Wicklow', () => {
  const service = (/** @type {string} */ id, /** @type {string} */ office) => tenures.filter((t) => t.personId === id && t.officeId === office).map((t) => `${t.start || t.startBy} ${t.end || t.stillInPostOn || ''}`).sort();
  assert.deepEqual(service('944205', 'councillor-limerick-corporation'), ['1928-10-11 1934-07-09', '1941-11-11 1945-05-08']);
  assert.deepEqual(service('944328', 'councillor-limerick-corporation'), ['1925-06-30 1934-10-31', '1942-08-29 1950-08-14']);
  assert.deepEqual(service('940581', 'councillor-wicklow'), ['1902-06-14 1908-05-25', '1913-05-19 1914-05-18', '1920-06-18 1932-11-14']);
  assert.deepEqual(service('940586', 'councillor-wicklow'), ['1908-02-24 1914-02-23', '1914-06-08 1920-05-17', '1922-06-28 1925-02-28']);
  assert.deepEqual(service('940523', 'councillor-wicklow'), ['1920-06-18 1921-06-18', '1922-06-28 1925-06-08']);
  assert.deepEqual(service('940546', 'councillor-wicklow'), ['1920-02-16 1925-06-08', '1925-07-06 1928-05-21']);
  assert.equal(service('940547', 'councillor-wicklow').length, 3);   // John J. Metcalfe of the later service stays apart
  const merges = readFileSync('data/elections/persons/person_id_confirmed_merges.csv', 'utf8').split(/\r?\n/);
  for (const pair of ['944328,944317', '940581,940637', '940586,940639', '940523,940518', '940546,940553']) {
    assert.ok(merges.some((l) => l.startsWith(`${pair},`)), pair);
    assert.equal(names.has(pair.split(',')[1]), false, pair);
  }
});

test('one man each, by the owner\'s answers of 29 December 2026: O\'Reilly of Wicklow, six of Limerick County Council, McDonough of Drogheda and John Ruxton of Ardee; and Mannion, O\'Connor and Walsh', () => {
  const all = [...tenures, ...json('data/offices/tenures/drogheda-corporation-1649-1842.json').tenures];
  const service = (/** @type {string} */ id, /** @type {string} */ office) => all.filter((t) => t.personId === id && t.officeId === office).map((t) => `${t.start || t.startBy} ${t.end || t.stillInPostOn || ''}`).sort();
  const county = 'councillor-limerick-county';
  assert.deepEqual(service('940600', 'councillor-wicklow'), ['1920-06-18 1925-06-08', '1928-07-11 1942-05-18', '1942-06-23 1953-07-13']);
  assert.deepEqual(service('940063', county), ['1920-06-25 1928-05-26', '1934-07-10 1942-05-02', '1942-05-16 1950-04-15']);
  assert.deepEqual(service('940021', county), ['1899-04-22 1902-05-31', '1902-06-16 1908-05-09', '1908-06-15 1911-06-19', '1911-06-19 1920-04-24']);
  assert.deepEqual(service('123502', county), ['1908-06-15 1920-04-24']);
  assert.deepEqual([service('940119', 'chair-glin-rural-district-council'), service('940119', county)], [['1922-06-26 1925-06-13'], ['1928-07-10 1934-06-09']]);
  assert.deepEqual([service('940042', county), service('940042', 'chair-limerick-county')], [['1902-06-16 1920-04-24', '1925-07-06 1928-05-26'], ['1925-07-06 1928-07-10']]);
  assert.deepEqual(service('940073', county), ['1909-06-15 1920-04-24', '1925-07-06 1934-06-09']);
  assert.deepEqual([service('944166', 'councillor-drogheda-corporation'), service('944166', 'high-sheriff-drogheda-town')], [['1866-07-25 1874-11-25'], ['1879-01-01 ']]);
  assert.deepEqual(service('943971', 'portreeve-ardee-corporation'), ['1758-09-29 1759-09-29', '1767-01-19 1767-09-29', '1769-09-29 1770-09-29']);
  const merges = readFileSync('data/elections/persons/person_id_confirmed_merges.csv', 'utf8').split(/\r?\n/);
  for (const pair of ['940600,940640', '944166,945082', '940063,940177', '940021,940024', '123502,940111', '940042,940043', '940073,940074', '916165,944289', '916051,944545']) {
    assert.ok(merges.some((l) => l.startsWith(`${pair},`)), pair);
    assert.equal(names.has(pair.split(',')[1]), false, pair);
  }
  // rows 24 to 26 of the joins table, by his answer to the page of 29 December 2026
  assert.deepEqual(['942720', '942723', '940213', '940234', '942251'].map((id) => names.get(id)), ['W. B. Mannion', undefined, "Patrick M. O'Connor", undefined, undefined]);
  assert.deepEqual(service('942720', 'town-clerk-tuam-town-commissioners'), ['1969-09-02 1970-01-27', '1979-04-03 1984-03-31']);
  assert.deepEqual([service('117998', 'chair-galway-county'), service('117998', 'vice-chair-galway-county')], [['1991-07-11 1992-06-29'], ['2007-03-26 2007-06-08']]);
});

test('Tuam and Loughrea: four members are persons held, and ten of names the records also have elsewhere are persons of their own (Scott, 28 December 2026)', () => {
  const at = (/** @type {string} */ council, /** @type {string} */ name) => [...new Set(tenures.filter((t) => t.officeId.endsWith(`-${council}-town-commissioners`) && names.get(t.personId) === name && (t.startBy || t.start || '') >= '1945').map((t) => +t.personId))];
  const terms = (/** @type {string} */ id, /** @type {string} */ council) => tenures.filter((t) => t.personId === id && t.officeId.endsWith(council)).map((t) => t.officeId.split('-')[0]).sort().join(' ');
  assert.deepEqual(['127602', '112301', '118136', '109525'].map((id) => terms(id, '-town-commissioners')), ['chair councillor vice', 'chair councillor vice', 'councillor', 'chair chair chair councillor vice vice vice']);
  const own = ["Jarlath O'Connell", "Luke O'Brien", 'Stephen McDonagh', 'Harold Campbell', "James O'Mara", 'Jarlath Keane', 'Martin Ward', 'Eamonn Kitt', 'Larry Bane'].map((n) => at('tuam', n));
  assert.deepEqual(own, [[942708], [942709], [942710], [942711], [942712], [942713], [942714], [942715], [942716]]);
  assert.deepEqual(at('loughrea', 'Gabriel Burke'), [942492]);
  // Owen Ward stood down after the meeting of 7 January 2013, and Martin Ward took the seat again on 4 February
  assert.deepEqual(tenures.filter((t) => t.officeId === 'councillor-tuam-town-commissioners' && ['942702', '942714'].includes(t.personId)).map((t) => [t.personId, t.startBy || t.start, t.end || t.stillInPostOn]), [['942714', '1999-06-12', '2010-04-12'], ['942702', '2010-05-10', '2013-01-07'], ['942714', '2013-02-04', '2014-05-12']]);
});

test('Anthony Dervan of 1934 and 1942 is apart from the candidate of 1960 and 1967, and the two pages of Vincent Shields are one', () => {
  const lines = (/** @type {string} */ f) => readFileSync(`data/elections/persons/${f}`, 'utf8').split(/\r?\n/);
  const key = 'Anthony Dervan||Loughrea 1934-1942';
  const stood = (/** @type {string} */ day) => json(`data/elections-source/data/elections/ireland-local/${day}/loughrea.json`).candidates.filter((/** @type {any} */ c) => c.sourcePersonId === 'ie:9694').map((/** @type {any} */ c) => c.party);
  assert.deepEqual(['1934-06-26', '1942-08-19', '1960-06-29', '1967-06-28'].map(stood), [['Independent'], ['Clann na Talmhan'], ['Fine Gael'], ['Fine Gael']]);
  assert.deepEqual(lines('label-blanked-identity-keys.csv').filter((l) => l.includes('Anthony Dervan')).map((l) => l.split(',').slice(0, 4)), ['1934-06-26', '1942-08-19'].map((d) => [`ireland-local__${d}`, 'Loughrea', 'Anthony Dervan', key]));
  assert.ok(lines('person_id_kept_apart.csv').some((l) => l.startsWith(`${key},ie:9694,`)));
  assert.ok(lines('person_id_confirmed_merges.csv').some((l) => l.startsWith('102149,157039,')));
});

test('the Finance Committee of Galway County Council: one chairman at a time from 1899 to 1929, each a member of the council', () => {
  const terms = tenures.filter((t) => t.officeId === 'finance-committee-chair-galway-county').sort((a, b) => ((a.startBy || a.start || '') < (b.startBy || b.start || '') ? -1 : 1));
  const last = (/** @type {typeof terms[number]} */ t) => t.end || t.stillInPostOn || '';
  assert.deepEqual(terms.map((t) => names.get(t.personId)), ['John C. MacDonnell', 'Joseph A. Glynn', 'Michael McNeill', 'P. S. McDonnell', 'T. C. McDonagh', 'T. Walsh', 'Michael McNeill', 'Gilbert Lynch']);
  terms.forEach((t, i) => {
    const from = t.startBy || t.start || '';
    if (i) assert.ok(last(/** @type {typeof t} */ (terms[i - 1])) <= from, t.id);
    assert.ok(tenures.some((x) => x.personId === t.personId && x.officeId === 'councillor-galway-county' && (x.startBy || x.start || '') <= last(t) && last(x) >= from), t.id);
  });
});

test('Wicklow and Limerick County Councils: their secretaries, their county managers from 1942 and the chairmen of their Finance Committees, one at a time', () => {
  const all = json('data/elections/persons/non-candidate-persons.json').persons;
  const nameOf = new Map(all.map((/** @type {any} */ p) => [p.personId, p.displayName]));
  const day = (/** @type {string | null | undefined} */ d) => (d || '').padEnd(10, '-01');
  /** @param {string} office @param {string[]} want */
  const run = (office, want) => {
    const terms = chairs(office, '1');
    assert.deepEqual(terms.map((t) => `${nameOf.get(t.personId) ?? t.personId}${t.began === 'acting' ? ' (acting)' : ''}`), want);
    terms.forEach((t, i) => { if (i) { const p = /** @type {typeof t} */ (terms[i - 1]); assert.ok(day(p.end || p.stillInPostOn) <= day(t.start || t.startBy), t.id); } });
  };
  run('secretary-wicklow', ['E. N. Wynne', 'S. J. Doyle', 'P. T. Healy', 'Kevin J. Brangan', 'P. Hand (acting)', 'John J. Higgins', 'B. A. Fidgeon (acting)', 'John J. Higgins', 'B. A. Fidgeon (acting)', 'Brian Johnston']);
  run('chief-executive-council-wicklow', ['P. T. Healy', 'John Garvin', 'M. Flannery', "F. J. O'Brien", 'John J. Higgins (acting)', 'S. Hayes']);
  run('finance-committee-chair-wicklow', ['109025', '100021', 'David H. Haskins']);   // Denis J. Cogan and James Everett, the members
  run('secretary-limerick-county', ['Robert Roche', 'John J. Quaid', "Laurence O'Donnell", 'J. J. King (acting)', 'T. F. Broe', 'A. McMahon (acting)', 'Denis F. Donovan', 'J. Ryan (acting)', 'Denis F. Donovan', 'G. Ward (acting)', 'R. B. Haslam', 'G. Ward (acting)', 'D. Q. Dudley', 'M. C. Dillon (acting)', 'M. C. Dillon']);
  run('chief-executive-council-limerick-county', ['Patrick J. Meghen', 'Denis F. Donovan (acting)', "Thomas M. O'Connor", 'D. Q. Dudley (acting)', 'R. B. Haslam']);
  run('finance-committee-chair-limerick-county', ['Earl of Dunraven and Mount-Earl', 'John H. Ryan', 'John B. Barrington', 'John Bourke', 'Michael de Lacy', 'Peter J. Clery', 'Edmond L. Lloyd', 'Sean Hartney', "Patrick M. O'Connor"]);
});

test('Wicklow and Bray Urban District Councils: their town clerks, one at a time, and a page of the county council names the county council', () => {
  const nameOf = new Map(json('data/elections/persons/non-candidate-persons.json').persons.map((/** @type {any} */ p) => [p.personId, p.displayName]));
  for (const [office, want] of Object.entries({
    'town-clerk-bray-udc': ['Sean Mac Cathmhaoil', 'E. J. Fennell', 'D. F. McCarthy'],
    'town-clerk-wicklow-udc': ['John McGrath', 'S. Desmond', 'T. Broderick', 'U. McCabe', 'P. Hughes'],
  })) {
    const terms = chairs(office, '1');
    assert.deepEqual(terms.map((t) => nameOf.get(t.personId)), want);
    terms.slice(1).forEach((t, i) => { const p = /** @type {typeof t} */ (terms[i]); assert.ok((p.end || p.stillInPostOn || p.startBy) <= (t.start || t.startBy), t.id); });
    for (const c of terms.flatMap((/** @type {any} */ t) => t.citations)) assert.equal(c.title.includes('Minutes of Wicklow County Council'), c.title.includes('WCCA/WCC/'), c.title);
  }
});

test('Limerick and Galway: the managers of the minutes are the men of the directories (the owner, 29 December 2026), and the minutes give the day where a directory prints the year', () => {
  const all = [...tenures, ...json('data/offices/tenures/directory-1981-whos-who-1973.json').tenures];
  const at = (/** @type {string} */ office) => all.filter((/** @type {any} */ t) => t.officeId === office && (t.start || t.startBy) > '1932').sort((/** @type {any} */ a, /** @type {any} */ b) => ((a.start || a.startBy) < (b.start || b.startBy) ? -1 : 1));
  const of = (/** @type {string} */ office, /** @type {string} */ id) => at(office).filter((/** @type {any} */ t) => t.personId === id).map((/** @type {any} */ t) => [t.start, t.end || t.stillInPostOn, t.ended]);
  for (const office of ['town-clerk-limerick-corporation', 'chief-executive-council-limerick-city']) {
    const held = at(office);
    assert.ok(held.length >= 8, office);
    held.slice(1).forEach((/** @type {any} */ t, /** @type {number} */ i) => assert.ok((held[i].end || held[i].stillInPostOn) <= (t.start || t.startBy), t.id));
    assert.deepEqual(of(office, '916165'), [['1946-05-07', '1959-02-17', 'resigned']]);
  }
  assert.deepEqual([of('town-clerk-limerick-corporation', '916051'), of('chief-executive-council-limerick-city', '916051')], [[['1959-10-05', '1972-12-11', null]], [['1959-10-05', '1980-11', null]]]);
  assert.deepEqual([of('chief-executive-council-galway-county', '916192'), of('chief-executive-council-galway-county', '916044')], [[['1966-04-01', '1972-12-31', 'resigned']], [['1973-08-27', '1993-01-25', null]]]);
  assert.deepEqual(at('secretary-galway-county').filter((/** @type {any} */ t) => t.personId === '916165').map((/** @type {any} */ t) => t.stillInPostOn), ['1946-03-23']);
});

test('Tuam: the town clerks of 1950 to 2012 follow one another, and the acting clerks of 1969 and 1979 are one man', () => {
  const nameOf = new Map(json('data/elections/persons/non-candidate-persons.json').persons.map((/** @type {any} */ p) => [p.personId, p.displayName]));
  const terms = chairs('town-clerk-tuam-town-commissioners', '1950');
  assert.deepEqual(terms.map((t) => `${nameOf.get(t.personId)}${t.began === 'acting' ? ' (acting)' : ''}`), ["Gerard H. O'Connor", 'W. B. Mannion (acting)', 'Padraic King', 'Frank Dawson (acting)', 'Gerry Glennon', 'Tom Gilmore', 'W. B. Mannion (acting)', 'G. Heneghan (acting)', 'Angela Holian']);
  terms.slice(1).forEach((t, i) => { const p = /** @type {typeof t} */ (terms[i]); assert.ok((p.end || p.stillInPostOn || p.startBy) <= (t.start || t.startBy), t.id); });
  assert.equal(new Set(terms.map((t) => t.personId)).size, terms.length - 1);   // W. B. Mannion twice
});

test('Galway County Council: the vice-chairmen of 1942 to 1960 and 2004 to 2008 follow one another, and a death is dated by the meeting that first reports it', () => {
  const nameOf = new Map(json('data/elections/persons/non-candidate-persons.json').persons.map((/** @type {any} */ p) => [p.personId, p.displayName]));
  const terms = chairs('vice-chair-galway-county', '1942');
  const at = (/** @type {string} */ from, /** @type {string} */ to) => terms.filter((t) => (t.start || t.startBy) >= from && (t.start || t.startBy) < to);
  for (const run of [at('1942-09-02', '1950'), at('2004-06-25', '2009')]) run.slice(1).forEach((t, i) => { const p = /** @type {typeof t} */ (run[i]); assert.ok((p.end || p.stillInPostOn || p.startBy) <= (t.start || t.startBy), t.id); });
  const keane = terms.find((t) => t.start === '1945-06-28');
  assert.equal(keane?.stillInPostOn, '1948-01-17');
  const walsh = terms.find((t) => t.startBy === '2007-03-26');
  assert.equal(walsh?.end, '2007-06-08');
  assert.equal(walsh?.personId, '117998');   // Tiernan Walsh, elected in 2004
});

test('Wicklow County Council: the vice-chairmen of 1899 to 1928 follow one another, and William Byrne was elected on 22 February 1915', () => {
  const terms = chairs('vice-chair-wicklow', '1899').filter((t) => (t.start || t.startBy) < '1929');
  assert.equal(terms.length, 8);
  terms.slice(1).forEach((t, i) => { const p = /** @type {typeof t} */ (terms[i]); assert.ok((p.end || p.stillInPostOn || p.startBy) <= (t.start || t.startBy), t.id); });
  assert.deepEqual([terms[1]?.end, terms[2]?.start], ['1914-11-16', '1915-02-22']);
});

test('Limerick, 1853 to 1932: members who died in office are not in post after the last list that names them, and a death is dated by the first meeting that reports it', () => {
  const all = [...tenures, ...json('data/offices/tenures/council-directories.json').tenures];
  const at = (/** @type {string} */ id) => { const t = all.find((/** @type {any} */ x) => x.id === id); return [t?.stillInPostOn ?? t?.end, (t?.note || '').match(/(?:Reported dead|Seat vacant): (.+)$/)?.[1]]; };
  assert.deepEqual(['councillor-limerick-corporation:915013:by-1857', 'alderman-limerick-corporation:944452:1876-04-13', 'councillor-limerick-corporation:944383:1872-06-05'].map(at), [['1865-02-09', '2 March 1865'], ['1882-12-07', '1 March 1883'], ['1873-06-30', undefined]]);
  assert.deepEqual(['940069', '940007', '940017'].map((id) => at(`councillor-limerick-county:${id}:by-1925-07-06`)), [['1929-09-14', '5 October 1929'], ['1931-01-24', '4 July 1931'], ['1931-08-29', '8 October 1932']]);
  assert.deepEqual([at('councillor-limerick-county:940216:by-1928-07-10'), at('councillor-limerick-county:940219:by-1926-08-28')], [['1929-11-30', '26 April 1930'], ['1932-11-05', '19 November 1932']]);
});

test('Limerick Corporation, 1844 to 1926: eleven men who died in office are last in post at the last meeting that names them', () => {
  const dead = tenures.filter((/** @type {any} */ t) => /-limerick-corporation:/.test(t.id) && /Reported dead: /.test(t.note || '') && t.stillInPostOn);
  const at = (/** @type {string} */ reported) => dead.filter((/** @type {any} */ t) => t.note.endsWith(`Reported dead: ${reported}`)).map((/** @type {any} */ t) => t.stillInPostOn);
  assert.deepEqual(['10 June 1844', '24 June 1845', '8 April 1847', '22 April 1847', '27 September 1849', '10 December 1849', '4 February 1850', '12 May 1852', '7 October 1926'].map(at),
    [['1844-06-03'], ['1845-03-11'], ['1847-01-05'], ['1847-03-25'], ['1849-06-21'], ['1849-11-01'], ['1849-12-01'], ['1852-04-06'], ['1926-07-01']]);
  assert.deepEqual(at('23 March 1848'), ['1848-02-24', '1848-02-24']); // Richard Kane and Martin Honan, one resolution
  assert.deepEqual(at('20 April 1848'), []);
});

test('Limerick County Council, 1926: John McCormack is one member from 1926, and Patrick O\'Connor is the Patrick M. O\'Connor of 1928', () => {
  const of = (/** @type {string} */ id) => tenures.filter((/** @type {any} */ t) => t.personId === id && t.id.startsWith('councillor-limerick-county:')).map((/** @type {any} */ t) => [t.startBy, t.stillInPostOn]);
  assert.deepEqual(of('940058'), [['1926-03-27', '1945-05-26']]);
  assert.deepEqual(of('940213'), [['1926-02-27', '1926-08-28'], ['1928-07-10', '1934-06-09']]);
});
