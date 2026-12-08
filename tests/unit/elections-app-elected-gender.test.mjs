// Gender of those elected, on a general election's page (owner's approval, 7 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { electedGender, GENDER_SOURCES, statuteCovers } from '@civgraph/core/elected-gender.mjs';
import genderStatutes from '@civgraph/registries/browser/gender-statutes.mjs';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';
import { GENDER_SOURCE, GENDER_TEXT, genderWords } from '../../site/apps/elections/lib/elected-gender.js';
import { democracyClubGender, niAssemblyGender, officialResultsGender, printedTitleGender, statuteGender, ukParliamentGender, wikidataGender } from '../../scripts/lib/person-gender.mjs';

const won = (personId, gender, contest = 0, source = 'Wikidata, Q1 (sex or gender, P21)') => ({ personId, gender, contest, source });

test('given only where every person elected has a sourced gender', () => {
  const seats = [{ seq: 0, seats: 2 }, { seq: 1, seats: 1 }];
  const all = [won('1', 'F'), won('2', 'M', 0, 'Democracy Club candidates, person 2'), won('3', 'non-binary', 1)];
  assert.deepEqual(electedGender({ seats, elected: all, barred: false }), {
    members: 3, counts: [{ gender: 'F', members: 1 }, { gender: 'M', members: 1 }, { gender: 'non-binary', members: 1 }], sources: ['democracyclub', 'wikidata'],
  });
  assert.equal(electedGender({ seats, elected: all, barred: true }), null);
  assert.equal(electedGender({ seats, elected: [won('1', 'F'), won('2', null), won('3', 'M', 1)], barred: false }), null, 'one without a gender');
  assert.equal(electedGender({ seats, elected: [won('1', 'F'), won(null, 'M'), won('3', 'M', 1)], barred: false }), null, 'one not linked to a person');
  assert.equal(electedGender({ seats, elected: all.slice(1), barred: false }), null, 'a seat whose member is not on file');
  assert.equal(electedGender({ seats: [{ seq: 0, seats: 1 }], elected: [won('1', 'F')], barred: false }), null, 'one person');
  assert.equal(electedGender({ seats, elected: [won('1', 'M'), won('2', 'M'), won('1', 'M', 1)], barred: false })?.members, 2, 'one person, two seats');
});

test('the elections women were barred from', () => {
  const barred = (key, title) => genderStatutes.some((r) => statuteCovers(r, { key, title, date: key.split('__')[1] }));
  assert.equal(barred('house-of-commons-of-the-united-kingdom__1910-12-03'), true);
  assert.equal(barred('house-of-commons-of-the-united-kingdom__1918-12-14'), false);
  assert.equal(barred('armagh-county-council__1908-05-27', '1908 Armagh County Council election'), true);
  assert.equal(barred('x__1908-05-27', '1908 Lurgan Urban District Council election'), false);
});

test('every kind of citation is recognised and has its words; every word is keyed', () => {
  const rules = JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/facts/gender-rules.json'), 'utf8'));
  const commons = { key: 'house-of-commons-of-the-united-kingdom__1910-12-03', date: '1910-12-03', title: 'T', name: 'Mrs. A B' };
  const evidence = [
    ...ukParliamentGender(['1'], { ukparliament: { 1: { gender: 'F' } } }), ...niAssemblyGender(['1'], { niassembly: { 1: { prefix: 'Mrs' } } }, rules),
    ...officialResultsGender([{ ...commons, gender: 'F' }]), ...democracyClubGender(['1'], { democracyclub: { 1: { gender: 'female' } } }),
    ...wikidataGender('Q1', { items: { Q1: { gender: [{ value: 'Q6581072' }] } } }), ...printedTitleGender([commons], rules).evidence, ...statuteGender([commons], rules),
  ];
  assert.deepEqual(evidence.map((e) => GENDER_SOURCES.filter(([, starts]) => e.citation.includes(starts)).map(([id]) => id)), GENDER_SOURCES.map(([id]) => [id]));
  assert.deepEqual(Object.keys(GENDER_SOURCE).sort(), GENDER_SOURCES.map(([id]) => id).sort());
  assert.equal(genderWords('non-binary'), 'Non-binary');
  const en = new Set(readFileSync(path.join(REPO_ROOT, 'data/i18n/strings/elections.txt'), 'utf8').split(/\r?\n/).filter((l) => l.startsWith('@')).map((l) => l.replace(/^@\S+ /, '').split(' ¦')[0]));
  for (const [k, v] of Object.entries(GENDER_TEXT)) assert.ok(en.has(v), `GENDER_TEXT.${k}: ${v}`);
});
