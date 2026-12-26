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
  assert.equal(mine.length, 119);
  for (const [id, e] of mine) assert.ok(holders.has(id) || e.elected, `${id} ${e.entry}`);
  assert.ok(mine.filter(([, e]) => /^\d{4}-\d{2}-\d{2}$/.test(e.born)).length > 100);
  assert.equal(doc.people['916250'].born, '1917-10-01', 'Cahal Brendan Daly');
  // candidates never elected, with no office, who may be living
  for (const id of ['173464', '108730', '134707', '131422', '105756', '2124']) assert.equal(doc.people[id], undefined, id);
});

test('the Dictionary of Irish Biography: each date cited to its volume and page', () => {
  const mine = of(DIB);
  assert.equal(mine.length, 381);
  for (const [id, e] of mine) assert.ok(e.source === 'dib-2009' && e.volume && e.page && (e.born || e.died), id);
  assert.equal(referenceDate(doc, '900294', 'born')?.source, 'James McGuire and James Quinn (eds), Dictionary of Irish Biography (9 volumes, 2009), vol. 1, p. 2');
  // "1756/7": a span of years
  assert.deepEqual([referenceDate(doc, '125807', 'born')?.value, referenceDate(doc, '125807', 'born')?.approxTo], ['1756', '1757']);
  // the seven people whose record on Civgraph has a statement outside the life, and those an article only names, wait
  for (const id of ['103186', '900556', '908030', '159266', '901245', '901030', '901365', '124020', '124910', '123820']) assert.equal(doc.people[id], undefined, id);
});

test('a date another work adds to an entry is cited to that work, and the first work keeps its own', () => {
  const also = people.filter(([, e]) => e.also);
  assert.equal(also.length, 15);
  const clark = referenceDate(doc, '103868', 'died');
  assert.equal(clark?.value, '2002-05-17');
  assert.match(clark?.source || '', /Dictionary of Irish Biography \(9 volumes, 2009\), vol\. 2, p\. 542$/);
  for (const [id, e] of also) for (const f of ['born', 'died'].filter((x) => e[x] && !e.also[x])) assert.doesNotMatch(referenceDate(doc, id, f)?.source || '', /2009\), vol\./, `${id} ${f}`);
});
