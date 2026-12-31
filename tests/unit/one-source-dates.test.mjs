// Dates of birth and death that one source gives against Wikidata's (w82-one-source-dates): held back from
// w81-disagreements, which keeps to two independent sources, until the owner's yes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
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
      assert.match(d.source, /Dictionary of Irish Biography \(9 volumes, 2009\), vol\. \d, pp?\. \d+|^Wikipedia \(English\), .+, https:\/\/en\.wikipedia\.org\/wiki\//, `${id} ${field}`);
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
