// The local papers of 1964 (owner approval of 23 Dec 2026, stream w64-facts): Enniskillen Borough of 20 May, two votes,
// names and turnout; the Derrysteaton by-election of August. And the people split or joined on a second source.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const text = (/** @type {string} */ f) => readFileSync(path.join(ROOT, f), 'utf8');
const S = 'data/elections-source/data/elections/';

test('Enniskillen Borough 1964: the votes and turnout both local papers give, the names as the Telegraph printed them kept', () => {
  const fills = JSON.parse(text('data/elections/ni-local/forename-fills.json')).fills;
  /** @type {Record<string, [string, string, string, Record<string, string>]>} */
  const want = {
    'east-ward': ['1061', '859', '4', { 'F. W. Hart': 'Frederick', 'J. H. Kerr': 'James' }],
    'north-ward': ['1197', '659', '7', { 'J. Lunny': 'James' }],
    'south-ward': ['692', '567', '3', { 'C. Patterson': 'Charles', 'T. Irvine': 'Thompson' }],
  };
  for (const [ward, [electorate, poll, spoiled, names]] of Object.entries(want)) {
    const file = `${S}enniskillen-borough-council/1964-05-20/${ward}.json`;
    const raw = applySourceCheckedFixes(path.join(ROOT, file), JSON.parse(text(file)));
    const info = raw.Constituency.countInfo;
    assert.deepEqual([info.Total_Electorate, info.Total_Poll, info.Spoiled], [electorate, poll, spoiled], ward);
    for (const [name, first] of Object.entries(names)) assert.equal(fills[file][name].first, first, name);
    assert.equal(fills[file]['C. Patterson']?.initialIs, undefined, 'Charles Patterson, not Irvine Charles');
    if (ward !== 'east-ward') continue;
    const row = (/** @type {string} */ n) => raw.Constituency.countGroup.find((/** @type {any} */ r) => r.candidateName === n);
    assert.deepEqual([row('F. W. Hart').Candidate_First_Pref_Votes, row('F. W. Hart').Name_As_Printed], ['690.00', 'P. W. Hart (U.)']);
    assert.equal(row('George Crawford').Candidate_First_Pref_Votes, '685.00');
  }
});

test('the Derrysteaton by-election records what the notice prints: the member, no votes', () => {
  const j = JSON.parse(text(`${S}lisnaskea-rural-district-council/1964-08-04/derrysteaton.json`));
  const [row, ...others] = j.Constituency.countGroup;
  assert.deepEqual([others.length, row.candidateName, row.Status, row.Candidate_First_Pref_Votes, row.Party_Name, row.unopposed], [0, 'Thomas Edward McPhillips', 'Elected', '', '', undefined]);
});

test('every council election with a results file is in the elections index, so the site shows it', () => {
  // Derrysteaton's file was first added without its line in the index, and the build left it out without a word.
  /** @type {{ slug: string, dates: { date: string, constituencies: string[] }[] }[]} */
  const bodies = JSON.parse(text('data/elections-source/data/elections_index.json')).bodies;
  const indexed = new Set(bodies.flatMap((b) => b.dates.map((d) => `${b.slug}/${d.date}`)));
  const missing = readdirSync(path.join(ROOT, S)).filter((b) => /-(council|commissioners|aldermen)$/.test(b))
    .flatMap((b) => readdirSync(path.join(ROOT, S, b)).filter((d) => /^\d{4}/.test(d)).map((d) => `${b}/${d}`)).filter((k) => !indexed.has(k));
  assert.deepEqual(missing, []);
  assert.ok(indexed.has('lisnaskea-rural-district-council/1964-08-04'));
});

test('the people settled on a second source: one man split, four joined, and the unsettled pairs left alone', () => {
  const { entities } = JSON.parse(text('data/elections/persons/person_registry.json'));
  const by = new Map(entities.map((/** @type {any} */ e) => [e.personId, e]));
  for (const [keep, drop] of [[3349, 108150], [102948, 104757], [69729, 100371], [102555, 105187]]) {
    assert.ok(by.has(keep) && !by.has(drop), `${drop} answers with ${keep}`);
    assert.ok(by.get(keep).mergedFrom.includes(drop));
  }
  const hunters = entities.filter((/** @type {any} */ e) => e.displayName === 'Andrew Hunter');
  assert.deepEqual(hunters.map((/** @type {any} */ e) => e.firstYear).sort(), [2001, 2003]);
  for (const id of [102713, 103003]) assert.ok(by.has(id), `${id} waits for a source`);
  // James Brown of Kilroot: one man, joined on w63-combined on the owner's word (23 Dec 2026).
  assert.ok(by.has(10518) && !by.has(103859), '103859 answers with 10518');
});

/** The candidate as the build reads the contest. @param {string} file @param {string} name */
const candidate = (file, name) => {
  const raw = applySourceCheckedFixes(path.join(ROOT, S, file), JSON.parse(text(S + file)));
  const rows = raw.Constituency.countGroup.filter((/** @type {any} */ r) => r.candidateName === name);
  assert.ok(rows.length, `${file} ${name}`);
  return new Set(rows.map((/** @type {any} */ r) => `${r.Party_Name} | ${r.Party_As_Printed}`));
};

test('Elizabeth Seawright stood in 1993 as the sheet prints (owner approval of 23 Dec 2026)', () => {
  assert.deepEqual([...candidate('local-government/1993-05-19/court.json', 'Elizabeth Seawright')], ['Protestant Unionist | Protestant Unionist']);
});

test('William Bleakes stood in 1977 as an Official Unionist, John Curry for the UUUP (owner approval of 23 Dec 2026)', () => {
  assert.deepEqual([...candidate('local-government/1977-05-18/lisburn-area-b.json', 'William Bleakes')], ['UUP | O. Un.']);
  assert.equal([...candidate('local-government/1977-05-18/lisburn-area-b.json', 'John Curry')][0]?.split(' | ')[0], 'UUUP');
});
