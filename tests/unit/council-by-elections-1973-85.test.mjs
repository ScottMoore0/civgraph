// The council by-elections of 1973 to 1985 filed from newspapers (scripts/ingest/ni-local/
// import_council_by_elections_1973_85.py): every one has its file, map entry and date, the files are
// what the importer writes, and what the papers do not give is blank.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolveElectionGeography, resolveLocalGovernmentCouncilGeography } from '../../scripts/build/election-manifest/geography.mjs';

const FACTS = 'data/elections/ni-local/council-by-elections-1973-85.json';
const ROOT = 'data/elections-source/data/elections/local-government';
const read = (/** @type {string} */ file) => JSON.parse(readFileSync(file, 'utf8'));
const facts = read(FACTS).byElections;
const decisions = read('scripts/ingest/ni-local/council-by-elections-1973-85-decisions.json');
const importer = 'scripts/ingest/ni-local/import_council_by_elections_1973_85.py';
const cited = readdirSync(ROOT).filter((day) => day >= '1973-06' && day < '1985-12')
  .flatMap((day) => readdirSync(`${ROOT}/${day}`).filter((f) => !f.startsWith('_')).map((f) => ({ day, slug: f.slice(0, -5), file: read(`${ROOT}/${day}/${f}`) })));

test('the files are what the importer writes', () => {
  assert.match(execFileSync('python', [importer, '--check'], { encoding: 'utf8' }), /\b0 files would change/);
});

test('every by-election has a decision, and every file of its day a council', () => {
  const contests = Object.entries(decisions.contests);
  assert.equal(facts.length, contests.length);
  for (const day of new Set(contests.map(([key, c]) => c.date || key.split('|')[0]))) {
    const map = read(`${ROOT}/${day}/_council_map.json`);
    for (const { slug } of cited.filter((c) => c.day === day)) assert.ok(JSON.stringify(map).includes(slug), `${day} ${slug} has no council`);
  }
});

test('no working notes, and no 0 for a vote the papers do not give', () => {
  assert.doesNotMatch(readFileSync(FACTS, 'utf8'), /coordinator|note_for_owner|civgraph-intake|[A-Z]:[\\/]/i);
  const rows = (/** @type {string} */ day, /** @type {string} */ slug) => cited.find((c) => c.day === day && c.slug === slug)?.file.Constituency.countGroup
    .filter((/** @type {{ Count_Number: string, Candidate_Id: string }} */ r) => r.Count_Number === '1' && !/nontransferable/i.test(r.Candidate_Id));
  assert.deepEqual(rows('1973-12-05', 'north-down-area-d').map((/** @type {{ Total_Votes: string }} */ r) => r.Total_Votes).sort(), ['', '', '1689.00']);
  assert.deepEqual(rows('1973-12-05', 'north-down-area-c').map((/** @type {{ Total_Votes: string }} */ r) => r.Total_Votes).filter(Boolean), []);
});

test('a by-election before 15 May 1985 is drawn on the areas of 1973', () => {
  const maps = (/** @type {string} */ date) => [resolveElectionGeography({ body: 'Belfast', bodySlug: 'local-government', bodyGroup: 'local-government', date }).sourceMapId, resolveLocalGovernmentCouncilGeography({ bodyGroup: 'local-government', date })?.sourceMapId];
  assert.deepEqual(maps('1984-03-22'), ['deas-1972', 'lgd-1972']);
  assert.deepEqual(maps('1985-05-15'), ['deas-1984', 'lgd-1984']);
  assert.deepEqual(maps('1985-08-28'), ['deas-1984', 'lgd-1984']);
});

// A label is the paper's own: UUUC is the coalition, not one of its parties. John McCrory's "Nationalist" goes with his
// "Nat." of 1977 and "Nationalist" of 1981 in the same area, not with the Nationalist Party.
test('UUUC, East Antrim Loyalist Front and Nationalist are each filed under a party of the register, with the label as printed', () => {
  const party = (/** @type {string} */ day, /** @type {string} */ slug, /** @type {string} */ name) => {
    const row = cited.find((c) => c.day === day && c.slug === slug)?.file.Constituency.countGroup.find((/** @type {{ candidateName: string }} */ r) => r.candidateName === name);
    return [row?.Party_Name, row?.Party_As_Printed];
  };
  assert.deepEqual(party('1975-09-11', 'ards-area-a', 'James Caughey'), ['United Ulster Unionist Council', 'UUUC']);
  assert.deepEqual(party('1975-09-11', 'newtownabbey-area-a', 'Jim Wilson'), ['United Ulster Unionist Council', 'UUUC']);
  assert.deepEqual(party('1973-11-28', 'carrickfergus-area-b', 'Thomas Armstrong')[0], 'East Antrim Loyalist Front');
  assert.deepEqual(party('1980-02-28', 'strabane-area-c', 'John McCrory'), ['Independent Nationalist', 'Nationalist']);
});
