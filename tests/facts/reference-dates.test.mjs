// Dates of birth and death from printed reference works (scripts/ingest/facts/import_reference_dates.py) and whose date of birth is shown
// in full (scripts/ingest/facts/birth_date_rule.py; owner, 26 Dec 2026: "Show dates of birth"; w68-offices).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { referenceDate } from '../../scripts/lib/reference-person-facts.mjs';

const json = (/** @type {string} */ f) => JSON.parse(readFileSync(f, 'utf8'));
const doc = json('data/elections/persons/reference-dates.json');
/** @type {[string, any][]} */
const people = Object.entries(doc.people);
const of = (/** @type {string} */ tag) => people.filter(([, e]) => e.facts?.includes(tag));
const DIB = 'dib-dates@w68-offices';
const BIRTHS = 'whos-who-births@w68-offices';
const OFFICIALS = 'officials-dates@w68-birth-dates';
const holders = new Set(readdirSync('data/offices/tenures').filter((f) => f.endsWith('.json')).flatMap((f) => json(`data/offices/tenures/${f}`).tenures.map((/** @type {any} */ t) => t.personId)));
const skip = spawnSync('python', ['--version']).status !== 0 && 'python is not installed';

test('the rule: an office-holder or elected member, living or not; anyone else only once dead', { skip }, () => {
  const r = spawnSync('python', ['-c', `import json, runpy
allowed = runpy.run_path('scripts/ingest/facts/birth_date_rule.py')['birth_date_allowed']
print(json.dumps([allowed(None, True, None), allowed(None, False, '1979 election'), allowed('1984', False, None), allowed(None, False, None)]))`], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [true, true, true, false]);
});

test('the dates of birth from the 1973 Who\'s Who follow the rule, to the day where the book prints it', () => {
  const mine = of(BIRTHS);
  assert.equal(mine.length, 118);   // 119 read; William van Straubenzee's day is in Hansard
  for (const [id, e] of mine) assert.ok(holders.has(id) || e.elected, `${id} ${e.entry}`);
  assert.ok(mine.filter(([, e]) => /^\d{4}-\d{2}-\d{2}$/.test(e.born)).length > 100);
  assert.equal(doc.people['916250'].born, '1917-10-01', 'Cahal Brendan Daly');
  // candidates never elected, with no office, who may be living
  for (const id of ['173464', '108730', '134707', '131422', '105756', '2124']) assert.equal(doc.people[id], undefined, id);
});

test('the Dictionary of Irish Biography: each date cited to its volume and page', () => {
  const mine = of(DIB);
  assert.equal(mine.filter(([, e]) => !e.preferOver).length, 379);
  assert.equal(mine.length, 453);   // 381 loaded first; Sir William Ryves left out (another year elsewhere), Thomas Sheridan added
  for (const [id, e] of mine) assert.ok(e.source === 'dib-2009' && e.volume && e.page && (e.born || e.died), id);
  assert.equal(referenceDate(doc, '900294', 'born')?.source, 'James McGuire and James Quinn (eds), Dictionary of Irish Biography (9 volumes, 2009), vol. 1, p. 2');
  // "1756/7": a span of years
  assert.deepEqual([referenceDate(doc, '125807', 'born')?.value, referenceDate(doc, '125807', 'born')?.approxTo], ['1756', '1757']);
  // the seven people whose record on Civgraph has a statement outside the life, and those an article only names, wait
  for (const id of ['103186', '900556', '908030', '159266', '901245', '901030', '124020', '124910', '123820']) assert.equal(doc.people[id], undefined, id);
});

test('a date another work adds to an entry is cited to that work, and the first work keeps its own', () => {
  const also = people.filter(([, e]) => Object.values(e.also || {}).some((a) => a.facts.includes(DIB) && !a.first));
  assert.equal(also.length, 15);
  const clark = referenceDate(doc, '103868', 'died');
  assert.equal(clark?.value, '2002-05-17');
  assert.match(clark?.source || '', /Dictionary of Irish Biography \(9 volumes, 2009\), vol\. 2, p\. 542$/);
  for (const [id, e] of also) for (const f of ['born', 'died'].filter((x) => e[x] && !e.also[x])) assert.doesNotMatch(referenceDate(doc, id, f)?.source || '', /2009\), vol\./, `${id} ${f}`);
});

test('the officials: every date with its address and the evidence for the person; those only Wikipedia or Wikidata gives are marked', () => {
  const mine = of(OFFICIALS);
  assert.equal(mine.length, 392); // 393 until w80-gaps (29 Dec 2026) joined the two records of the 7th Earl of Mayo: the Dictionary has his dates
  assert.equal(people.filter(([, e]) => Object.values(e.also || {}).some((a) => a.facts.includes(OFFICIALS))).length, 4);
  for (const [id, e] of mine) {
    assert.ok(doc.sources[e.source] && (e.url || e.page) && e.matchedBy && (e.born || e.died), id);
    assert.ok(holders.has(id), `${id} holds no office`);
  }
  // owner, 26 Dec 2026: "Include them, don't leave them out": 24 who may be living, each on one source, with the article's revision
  const one = mine.filter(([, e]) => e.oneSource);
  assert.equal(one.length, 24);
  for (const [id, e] of one) assert.ok(!e.checkedAgainst && (e.source === 'wikipedia-en' ? e.revision : e.source === 'wikidata' && e.url), id);
  assert.deepEqual([doc.people['158781'].born, referenceDate(doc, '158781', 'born')?.preferred], ['1932-11-15', true], 'Tony Bromell: the day in Potter, for the year in Wikidata');
  assert.equal(referenceDate(doc, '905049', 'born')?.source, 'Wikipedia (English), Mike Penning');
  assert.equal(referenceDate(doc, '905068', 'born')?.value, '1949-02-04', 'Thomas Frawley');
});

test('where another source contradicts the Dictionary, only what both give is shown; three doubts settled from the sources', () => {
  assert.equal(doc.people['901240'].died, '1699-04', 'Nagle: 4 April and 6 April');
  assert.equal(doc.people['900159'].born, '1895', 'Casey: 2 January and 21 September');
  assert.equal(doc.people['902052'].born, undefined, 'Coningsby: 1657 and 1656');
  // the Dictionary's Sir Henry Piers is Chichester's secretary, and it names the other (d. 1623); its Sheridan of 1646-1712 is Tyrconnell's
  assert.deepEqual([doc.people['901189'].died, doc.people['901365'].born, doc.people['901365'].died], ['1638-11-06', '1646', '1712-03-17']);
  const seats = json('data/offices/tenures/irish-parliament.json').tenures;
  for (const [id, pid] of [['irish-commons-lisburn:901316:1715', '901316'], ['irish-commons-clogher:901387:1727', '901387']]) assert.equal(seats.find((/** @type {any} */ t) => t.id === id).end, doc.people[pid].died, id);
});

test('the office-holders joined to people already held: gone from the registered list, their terms on the person kept', () => {
  const merged = readFileSync('data/elections/persons/person_id_confirmed_merges.csv', 'utf8').split(/\r?\n/).filter((l) => l.includes('w68-offices')).map((l) => l.split(',').slice(0, 2));
  assert.equal(merged.length, 15);   // 13, and Viscount Morpeth and Walter Carey (w68-offices-2)
  const registered = new Set(json('data/elections/persons/non-candidate-persons.json').persons.map((/** @type {any} */ p) => p.personId));
  for (const [keep, drop] of merged) assert.ok(!registered.has(drop) && !holders.has(drop) && holders.has(keep), `${drop} into ${keep}`);
});

test('a more exact date of the Dictionary extends the date shown, keeps what the first work gave, and is not used where another source contradicts it', () => {
  const exact = people.filter(([, e]) => e.source === 'dib-2009' ? e.preferOver && e.facts.includes(DIB) : Object.values(e.also || {}).some((a) => a.first && a.facts.includes(DIB)));
  assert.equal(exact.length, 113);
  for (const [id, e] of exact) for (const [f, a] of Object.entries(e.also || {})) if (a.first?.[f]) assert.ok(e[f].startsWith(`${a.first[f]}-`), `${id} ${f}`);
  assert.deepEqual([referenceDate(doc, '104163', 'died')?.value, doc.people['104163'].also.died.first.checkedAgainst.length], ['1997-04-07', 3], 'Robert Simpson');
  assert.match(referenceDate(doc, '104163', 'died')?.source || '', /vol\. 8, p\. 957$/);
  assert.match(referenceDate(doc, '125633', 'died')?.source || '', /\(History of Parliament gives 27 Mar 1849\)$/);
  // History of Parliament gives another day: the month stays, and Bagwell (28 September, 21 December) the year
  assert.deepEqual(['900533', '900570'].map((id) => doc.people[id].died), ['1808-02', '1781-04']);
  assert.equal(doc.people['901140'].born, '1689-07');
  assert.equal(doc.people['125582'], undefined);
});

test('an online work opens from its own title: the address is the link, not text, and only where a title names the page', () => {
  let opened = 0;
  for (const [id, e] of people) {
    for (const f of ['born', 'died']) {
      const d = referenceDate(doc, id, f);
      if (!d) continue;
      assert.doesNotMatch(d.source, /https?:/, `${id} ${f}`);
      if (!d.sourceLink) continue;
      opened += 1;
      assert.ok(d.source.includes(d.sourceLink.text) && /^https:\/\//.test(d.sourceLink.url), `${id} ${f}`);
    }
    // an entry with an address and no page is one a reader can open
    const own = ['born', 'died'].filter((f) => e[f] && !e.also?.[f] && !(e.pages?.[f] || e.page));
    for (const f of own) if (e.url) assert.equal(referenceDate(doc, id, f)?.sourceLink?.url, e.url, `${id} ${f}`);
  }
  assert.ok(opened >= 512, String(opened));
  assert.deepEqual(referenceDate(doc, '99076', 'died'), {
    value: '2023-03-12', preferred: false, overHop: false, approx: false, approxTo: undefined,
    source: "Wikipedia (English), Tom French (Northern Ireland politician); Workers' Party, statement, 20 March 2023",
    sourceLink: { text: 'Wikipedia (English), Tom French (Northern Ireland politician)', url: 'https://en.wikipedia.org/wiki/Tom_French_(Northern_Ireland_politician)' },
  });
  // a source with no title for the page keeps its address as text
  const bare = { sources: { x: { title: 'A site' } }, people: { 1: { source: 'x', url: 'https://example.org/a', born: '1900' } } };
  assert.deepEqual([referenceDate(bare, '1', 'born')?.source, referenceDate(bare, '1', 'born')?.sourceLink], ['A site, https://example.org/a', undefined]);
});
