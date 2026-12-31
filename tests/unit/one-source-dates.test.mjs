// Dates of birth and death that one source gives against Wikidata's (w82-one-source-dates): held back from
// w81-disagreements, which keeps to two independent sources, until the owner's yes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseCsv } from '@civgraph/loader/ingest-registries.mjs';
import { referenceDate } from '../../scripts/lib/reference-person-facts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dates = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/persons/reference-dates.json'), 'utf8'));
const TAGS = ['dib-dates@w82-one-source-dates', 'wikipedia-dates@w82-one-source-dates'];
/** @type {[string, any][]} */
const people = Object.entries(dates.people);
/** The fields this work put before Wikidata's, by person. */
const mine = people.filter(([, e]) => [e, ...Object.values(e.also || {})].some((a) => a.facts?.some((/** @type {string} */ f) => TAGS.includes(f))));

test('each date is shown before Wikidata\'s, differs from it, and is cited to one work', () => {
  assert.equal(mine.length, 115);
  let shown = 0;
  for (const [id, e] of mine) {
    for (const [field, was] of Object.entries(e.preferOver)) {
      if (e.facts?.includes('two-sources@w81-disagreements') && field === 'died') continue;   // Micky Doherty's death: two sources
      const d = referenceDate(dates, id, field);
      assert.ok(d?.preferred, `${id} ${field}`);
      assert.match(d.source, /Dictionary of Irish Biography \(9 volumes, 2009\), vol\. \d, pp?\. \d+|^Wikipedia \(English\), .+/, `${id} ${field}`);
      if (d.source.startsWith('Wikipedia (English), ')) assert.match(String(d.sourceLink?.url), /^https:\/\/en\.wikipedia\.org\/wiki\//, `${id} ${field}`);
      assert.match(String(was), /^Wikidata gives \d{4}/, `${id} ${field}`);
      assert.ok(!`${was};`.startsWith(`Wikidata gives ${d.value};`), `${id} ${field}`);
      shown += 1;
    }
  }
  assert.equal(shown, 121);
});

test('nobody dies before birth or past a hundred and ten; the three dates the Oireachtas bears out stay as they were', () => {
  for (const [id, e] of mine) if (e.born && e.died) assert.ok(Number(e.died.slice(0, 4)) - Number(e.born.slice(0, 4)) > 20 && Number(e.died.slice(0, 4)) - Number(e.born.slice(0, 4)) < 110, id);
  for (const id of ['159006', '112780', '900098']) assert.equal(dates.people[id]?.preferOver?.died, undefined, id);
});

test('dates of death where the site had none, from one source: each cited to it, pre-1990 month/year only, unverified post-1996 excluded', () => {
  const DEATHS = 'deaths-one-source@w82-one-source-dates';
  const one = people.filter(([, e]) => [e, ...Object.values(e.also || {})].some((a) => a.facts?.includes(DEATHS)));
  assert.equal(one.length, 232);   // owner 31 Dec 2026: Table 4 left at two-source month/year, 15 unverified post-1996 excluded
  for (const [id, e] of one) {
    const d = referenceDate(dates, id, 'died');
    assert.match(String(d?.source), /^Wikipedia \(English\), .+|Dictionary of Irish Biography \(9 volumes, 2009\), vol\. 2, p\. 763|^The Irish Times, Death of former Donegal senator/, id);
    if (String(d?.source).startsWith('Wikipedia (English), ')) assert.match(String(d?.sourceLink?.url), /^https:\/\/en\.wikipedia\.org\/wiki\//, id);
    const first = e.also?.died?.first;
    if (first) assert.ok(e.died.startsWith(first.died) && first.checkedAgainst.length, id);
    const diedVal = String(d?.value || '');
    if (id !== '103317' && Number(diedVal.slice(0, 4)) < 1990) {
      assert.doesNotMatch(diedVal, /^\d{4}-\d{2}-\d{2}$/, `pre-1990 one-source death should be month/year only: ${id} ${diedVal}`);
    }
    if (e.born) assert.ok(Number(diedVal.slice(0, 4)) - Number(e.born.slice(0, 4)) > 20 && Number(diedVal.slice(0, 4)) - Number(e.born.slice(0, 4)) < 110, id);
  }
  assert.equal(dates.people['138433'].died, '1998-09-28', 'James Larkin: the paper of 29 September 1998 says he died the day before; Wikipedia has October');
  assert.equal(dates.people['138552'].died, '2016-10', 'Pat McNamara: 19 October in the article, 20 October in the notice it cites');
  assert.equal(dates.people['122886'].died, '1914-11', 'Arthur O\'Neill: 6 November, or 4 November in the list of members');
  assert.equal(dates.people['8169'].died, '2026', 'Anne Dickson: Wikipedia gives the day of her funeral');
  // no date for those whose article does not show that he is the man, nor where two sources give two years
  for (const id of ['123128', '124359', '124439', '123187', '124657', '124659', '110061', '110983', '127170', '127179', '123781', '102771', '6116', '901245']) assert.equal(dates.people[id]?.died, undefined, id);
  assert.deepEqual([dates.people['103317'].born, dates.people['103317'].died], ['1862', '1941-10-29'], 'Hugh Doherty: Wikidata gives 1903 and 1972, without a reference');
});

test('living people: 5 printed-guide fixes, 26 shared year/month, and 14 completely contradictory dates withheld (owner 31 Dec 2026)', () => {
  const fixed = people.filter(([, e]) => e.facts?.includes('living-fixed-dates@w82-one-source-dates'));
  const shared = people.filter(([, e]) => e.facts?.includes('living-shared-dates@w82-one-source-dates'));
  const withheld = people.filter(([, e]) => e.facts?.includes('living-withheld-dates@w82-one-source-dates'));
  assert.equal(fixed.length, 5);
  assert.equal(shared.length, 26);
  assert.equal(withheld.length, 14);
  for (const [id] of [...fixed, ...shared]) {
    const d = referenceDate(dates, id, 'born');
    assert.ok(d?.preferred && d?.value && !d?.withheld, id);
  }
  for (const [id] of withheld) {
    const d = referenceDate(dates, id, 'born');
    assert.ok(d?.withheld && d?.value === null, id);
  }
});

test('three dead men filed under two or three numbers are one each: Poots, Ó Brádaigh, Kelly', () => {
  const rows = parseCsv(readFileSync(path.join(ROOT, 'data/elections/persons/person_id_confirmed_merges.csv'), 'utf8'));
  for (const [keep, drop] of [['69340', '101399'], ['69340', '104328'], ['134557', '104296'], ['158811', '180109']]) {
    const mine = rows.filter((/** @type {any} */ r) => r.drop === drop);
    assert.deepEqual(mine.map((/** @type {any} */ r) => r.keep), [keep], drop);
    assert.match(mine[0].article, /^Same man \(w82-joins, /);
    assert.equal(dates.people[drop], undefined, drop);
  }
  assert.ok(!rows.some((/** @type {any} */ r) => [r.keep, r.drop].includes('102771')), 'the councillor for Larne Town is another Liam Kelly');
});
