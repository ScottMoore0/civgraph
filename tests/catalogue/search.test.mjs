// Unit tests for the rebuilt catalogue's search (src/catalogue/search.js), run against the built
// catalogue. node --test tests/catalogue/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CatalogueSearch, PeopleSearch, coveringPoint, knownYear, normalise, parseQuery, withinOneEdit, wordMatch } from '@civgraph/map/catalogue/search.js';
import { splitCataloguePane } from '@civgraph/core/catalogue-pane.mjs';

const catalogue = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
const places = JSON.parse(readFileSync('data/catalogue/places.json', 'utf8'));
const books = JSON.parse(readFileSync('data/database/books.json', 'utf8')).books || [];
const search = new CatalogueSearch(catalogue, { books });
search.setPlaces(places);
const seriesName = (id) => catalogue.series.find((s) => s.id === id)?.name;

test('normalise folds case, accents, apostrophes and ampersands', () => {
  assert.equal(normalise('Dáil Éireann'), 'dail eireann');
  assert.equal(normalise("O'Neill & Sons"), 'oneill and sons');
  assert.equal(normalise('  Wards—1993 '), 'wards 1993');
});

test('parseQuery takes years, decades and ranges out as a period', () => {
  assert.deepEqual(parseQuery('census 1911'), { words: ['census'], period: { from: 1911, to: 1911 } });
  assert.deepEqual(parseQuery('wards 1900s'), { words: ['wards'], period: { from: 1900, to: 1909 } });
  assert.deepEqual(parseQuery('1841-1851').period, { from: 1841, to: 1851 });
  assert.deepEqual(parseQuery('map of the wards').words, ['wards']);
  assert.deepEqual(parseQuery('the').words, ['the'], 'a query of stop words alone is still searched');
});

test('wordMatch: exact, prefix, one typo for longer words only', () => {
  assert.equal(wordMatch('wards', 'wards'), 1);
  assert.equal(wordMatch('town', 'townlands'), 0.8);
  assert.equal(wordMatch('townlnds', 'townlands'), 0.5);
  assert.equal(wordMatch('wrds', 'wards'), 0, 'four letters is too short for a typo');
  assert.ok(withinOneEdit('parish', 'parsh'));
  assert.ok(!withinOneEdit('parish', 'perch'));
});

test('a misspelt series name still finds it', () => {
  const r = search.query('townlnds');
  assert.ok(r.series.length, 'some result');
  assert.match(seriesName(r.series[0].id), /townland/i);
});

test('every word must match', () => {
  const r = search.query('wards zzzzqq');
  assert.equal(r.series.length, 0);
});

test('a year narrows a series to its editions of that year', () => {
  // (Was "census 1911", which found only the DED map now dated 1910, as Phelim Birch corrected; then
  // "wards 1993", whose map he dates 1 August 1992, when the Order took effect.)
  const r = search.query('wards 1992');
  assert.ok(r.series.length, 'wards 1992 finds a series');
  for (const hit of r.series) {
    for (const id of hit.members) {
      const year = Number(/(\d{4})/.exec(catalogue.maps[id].date || '')?.[1]);
      assert.equal(year, 1992, `${id} is a 1992 edition`);
    }
  }
});

test('one year also finds a map known by it: the wards dated 1992 are "Wards 1993" to many', () => {
  const wards = (q, filters) => search.query(q, filters).series.find((s) => s.id === 'electoral-divisions-wards')?.members || [];
  assert.deepEqual(wards('wards 1993').sort(), wards('wards 1992').sort());
  assert.ok(wards('wards 1993').includes('wards-1993'));
  assert.deepEqual(wards('wards 1994'), [], 'a year no ward map has finds none');
  assert.deepEqual(wards('wards 1993-1994'), [], 'a range stays on the dates');
  assert.deepEqual(wards('wards 1993', { from: 1993, to: 1994 }), [], 'so does the date filter');
  assert.deepEqual(knownYear({ name: 'Wards 1993' }, 1992), { known: 1993 });
  for (const [name, dated] of [['Wards 1993', 1993], ['Wards', 1992], ['NUTS 2 Regions 2003-2013', 2016], ['Wards 1993', null]]) assert.deepEqual(knownYear({ name }, dated), {}, name);
});

test('constituencies and places are found by name', () => {
  const r = search.query('dungannon');
  assert.ok(r.contests.some((c) => normalise(c.name) === 'dungannon'), 'Dungannon as a contest');
  assert.ok(r.places.some((p) => p.exact), 'Dungannon as a named place');
});

test('the first-load core (?view=pane-core) finds contests once the index (?view=contests) is set', () => {
  const { core, contests } = splitCataloguePane(readFileSync('data/catalogue/catalogue.json', 'utf8'));
  const lazy = new CatalogueSearch(JSON.parse(core), { books });
  assert.deepEqual(lazy.query('dungannon').contests, [], 'no index in the core');
  const whole = search.query('dungannon');
  assert.deepEqual(lazy.query('dungannon').series, whole.series, 'maps are found without the index');
  lazy.setContests(JSON.parse(contests).contestIndex);
  assert.deepEqual(lazy.query('dungannon').contests, whole.contests, 'the same contests as the whole document');
  assert.deepEqual(lazy.query('belfast west').contests, search.query('belfast west').contests);
  assert.ok(lazy.query('belfast west').contests.length > 0);
});

test('filters by jurisdiction and kind apply to series', () => {
  const ni = search.query('wards', { scope: 'Northern Ireland' });
  assert.ok(ni.series.length);
  for (const h of ni.series) assert.equal(catalogue.series.find((s) => s.id === h.id).scope, 'Northern Ireland');
});

test('maps still to be added are left out unless asked for', () => {
  const todo = catalogue.series.find((s) => s.status && !s.status.ready && !s.status.incomplete);
  if (!todo) return;
  const q = todo.name;
  assert.ok(!search.query(q).series.some((h) => h.id === todo.id));
  assert.ok(search.query(q, { includeToAdd: true }).series.some((h) => h.id === todo.id));
});

test('coveringPoint finds series by extent, and the places at a point', () => {
  const belfast = coveringPoint(catalogue, search.places, -5.93, 54.597);
  assert.ok(belfast.series.length > 20, 'many maps cover Belfast');
  assert.ok(belfast.named.length > 0, 'named places at Belfast');
  const sea = coveringPoint(catalogue, search.places, -20, 40);
  assert.equal(sea.series.length, 0);
});

test('the built catalogue is internally consistent', () => {
  const ids = new Set(catalogue.series.map((s) => s.id));
  assert.equal(ids.size, catalogue.series.length, 'series ids are unique');
  for (const sub of catalogue.subjects) for (const id of sub.series) assert.ok(ids.has(id), `${sub.id} names ${id}`);
  for (const s of catalogue.series) {
    for (const m of s.members) assert.ok(catalogue.maps[m.id], `${s.id} member ${m.id} has a record`);
    for (const m of s.members.filter((x) => x.of)) assert.ok(s.members.some((x) => x.id === m.of && !x.of), `${m.id} hangs under an edition`);
  }
  for (const target of Object.values(catalogue.redirects)) assert.ok(ids.has(target), `redirect to ${target}`);
});

const peopleDoc = JSON.parse(readFileSync('data/catalogue/people.json', 'utf8'));
const people = new PeopleSearch(peopleDoc);

test('people are found by name, despite a typo, best known first', () => {
  assert.equal(people.query('paisley')[0].row[1], 'Ian Paisley');
  assert.equal(people.query('paisly')[0].row[1], 'Ian Paisley');
  assert.equal(people.query('sammy wilson')[0].row[1], 'Sammy Wilson');
  assert.deepEqual(people.query('zzzzqqq'), []);
});

test('a year keeps the people active then', () => {
  const r = people.query('robinson 1998');
  assert.ok(r.length);
  for (const { row } of r) assert.ok(row[4] <= 1998 && row[5] >= 1998, `${row[1]} ${row[4]}-${row[5]}`);
});

test('every person links to a Browse page, and every contest to a catalogue election', () => {
  assert.equal(PeopleSearch.url(people.query('sammy wilson')[0].row), '/browse/persons/sammy-wilson-96356');
  for (const row of peopleDoc.people) for (const c of row[8]) assert.ok(catalogue.elections[c[0]], `${row[1]}: contest ${c[0]}`);
});

// UX review 2026-10-30 (#14): the names people use for a body found no election, though the
// Westminster shelf said 59; and a year in the query must keep the election of that year.
test('elections are found by the names people use for their body, and by year', () => {
  const found = (q) => search.query(q).elections.map((h) => catalogue.elections.find((e) => e.key === h.id));
  const titles = (q) => found(q).map((e) => e.title);
  assert.ok(found('Westminster').filter((e) => e.kind !== 'by-election').length >= 50, 'Westminster lists its general elections');
  assert.deepEqual(titles('Westminster 2019'), ['2019 UK general election in Northern Ireland']);
  assert.deepEqual(titles('House of Commons 2017'), ['2017 UK general election in Northern Ireland']);
  assert.deepEqual(titles('NI local 2023'), ['2023 Northern Ireland local elections']);
  assert.deepEqual(titles('Belfast City Council 2023'), ['2023 Northern Ireland local elections']);
  assert.deepEqual(titles('Dáil 2020'), ['2020 Irish general election']);
  assert.deepEqual(titles('Dail 2020'), ['2020 Irish general election']);
  assert.deepEqual(titles('Stormont 1969'), ['1969 Parliament of Northern Ireland election']);
  assert.deepEqual(titles('NI Assembly 2022'), ['2022 Northern Ireland Assembly election']);
  // The Republic's and Northern Ireland's elections of a year are one entry (groupedElections, 19 Nov 2026),
  // found by either's words.
  assert.deepEqual(titles('European 2019'), ['2019 European Parliament election']);
  assert.deepEqual(titles('European Northern Ireland 2014'), ['2014 European Parliament election']);
  assert.deepEqual(titles('MEP 2024'), ['2024 European election in the Republic of Ireland']);
  assert.deepEqual(titles('mayoral plebiscite 2019'), ['2019 mayoral plebiscites']);
  assert.ok(titles('Cork City plebiscite').includes('2019 mayoral plebiscites'));
  assert.ok(titles('presidential').length && titles('presidential').every((t) => /presidential/i.test(t)));
  assert.ok(titles('referendum 2018').length && titles('referendum 2018').every((t) => /referendum/i.test(t) && /2018/.test(t)));
  // Councils are only those the election chose: Dungannon had a council in 1985, not in 2023.
  assert.ok(titles('Dungannon council 1985').includes('1985 Northern Ireland local elections'));
  assert.deepEqual(titles('Dungannon council 2023'), []);
});

test('a query that names a body says so, so the election is listed first', () => {
  for (const q of ['Westminster', 'Westminster 2019', 'Dáil 2020', 'NI local 2023', 'Belfast City Council 2023']) {
    assert.ok(search.query(q).namesBody, q);
  }
  for (const q of ['general election 2020', 'wards', 'census 1911']) assert.ok(!search.query(q).namesBody, q);
});

test('search finds a row by its Irish name and by a name it had before, not by keywords (Phelim Birch\'s notes, 19 Nov 2026)', () => {
  const counties = catalogue.series.find((s) => s.id === 'counties-counties');
  assert.ok(counties.alt?.includes('Contaetha'), 'the row carries its Irish name');
  assert.ok(search.query('contaetha').series.some((h) => h.id === 'counties-counties'), 'the Irish name finds the row');
  // A row merged into another is found under its old name.
  const merged = catalogue.series.find((s) => (s.alt || []).includes('defence heritage sites'));
  assert.ok(merged, 'a merged row keeps its old name as another name');
  assert.ok(search.query('defence heritage').series.some((h) => h.id === merged.id));
  // A word only a map's keywords hold no longer finds anything by itself.
  const names = (s) => normalise([s.name, ...(s.aliases || []), ...(s.alt || []), s.provider?.join(' '), ...s.members.map((m) => `${m.label} ${catalogue.maps[m.id]?.name || ''}`)].join(' '));
  const keywordOnly = catalogue.series.flatMap((s) => s.members.flatMap((m) => (catalogue.maps[m.id]?.keywords || []).map((k) => ({ k: normalise(k), s }))))
    .find(({ k, s }) => /^[a-z]{6,}$/.test(k) && !catalogue.series.some((x) => names(x).includes(k.slice(0, 5))) && !names(s).includes(k));
  if (keywordOnly) assert.ok(!search.query(keywordOnly.k).series.some((h) => h.id === keywordOnly.s.id), `"${keywordOnly.k}" is only a keyword`);
});

test('a series of statistics is one hit, found by any of its topics, their measures and the names they had', () => {
  const find = (words, options) => search.query(words, options).series;
  const best = (words) => { const [hit] = find(words).filter((h) => h.topics); return [hit?.id, hit?.topics?.[0]]; };
  // A topic's name, a series' name, everyday words, and names of rows since joined into a topic.
  assert.deepEqual(best('unpaid care'), ['statistics-census-health', 'census-statistics-provides-unpaid-care']);
  assert.deepEqual(best('marriage'), ['statistics-census-population', 'census-statistics-marriage-civil-partnership']);
  assert.deepEqual(best('presbyterian'), ['statistics-census-birthplace-identity', 'census-statistics-religion']);
  assert.deepEqual(best('median age'), ['statistics-census-population', 'census-statistics-median-age']);
  assert.deepEqual(best('no car or van'), ['statistics-census-housing', 'census-statistics-households-with-no-car-or-van']);
  assert.deepEqual(best('personal independence payment'), ['statistics-other-benefits', 'census-statistics-benefits']);
  // A name with a year in it is a name, not a date to search within.
  assert.deepEqual(best('homes built before 1919'), ['statistics-census-housing', 'census-statistics-roi-built-before-1919']);
  assert.equal(find('population')[0].id, 'statistics-census-population');
  // One hit a row, and only the statistics of the topics found.
  for (const words of ['age', 'housing', 'religion', 'work']) { const ids = find(words).map((h) => h.id); assert.equal(new Set(ids).size, ids.length, words); }
  const hit = find('presbyterian').find((h) => h.topics);
  assert.deepEqual(hit.topics, ['census-statistics-religion']);
  assert.ok(hit.members.length && hit.members.every((id) => /presbyterian/.test(id)));
  // A year narrows it to the statistics of that year.
  const old = find('catholic 1911').find((h) => h.id === 'statistics-census-birthplace-identity');
  assert.ok(old.members.length && old.members.every((id) => /1911/.test(catalogue.maps[id].date || catalogue.maps[id].years?.join() || '')));
});
