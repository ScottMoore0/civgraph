// A person's gender from sources only (scripts/lib/person-gender.mjs, owner 28 Nov 2026): each
// source's rule, the conflict rule, the hold-back for printed titles, and the DIB links.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  democracyClubGender, dibProfiles, genderFields, niAssemblyGender, officialResultsGender, printedStyle,
  printedTitleGender, resolveGender, resolveQid, statuteGender, styleGender, ukParliamentGender, usableQid, wikidataGender,
} from '../../scripts/lib/person-gender.mjs';
import { genderLabel } from '../../packages/core/src/format.js';

const rules = JSON.parse(readFileSync(new URL('../../data/facts/gender-rules.json', import.meta.url), 'utf8'));
const facts = {
  labels: { Q6581072: 'female', Q6581097: 'male', Q48270: 'non-binary' },
  redirects: { Q100: { to: 'Q200' } },
  missing: { Q300: {} },
  notHuman: { Q400: {} },
  items: {
    Q200: { gender: [{ value: 'Q6581072', statement: 'Q200$a', rank: 'normal' }], dib: ['002493', 'bad'] },
    Q500: { gender: [{ value: 'Q6581097', statement: 'Q500$a', rank: 'normal' }, { value: 'Q48270', statement: 'Q500$b', rank: 'preferred' }] },
    Q400: { gender: [{ value: 'Q6581097', statement: 'Q400$a', rank: 'normal' }], dib: ['000001'] },
  },
};

test('a redirected Wikidata item is read as its target; a deleted or not-human item gives nothing', () => {
  assert.equal(resolveQid('Q100', facts), 'Q200');
  assert.equal(resolveQid('Q500', facts), 'Q500');
  assert.equal(resolveQid('not-an-id', facts), null);
  assert.equal(usableQid('Q100', facts), 'Q200');
  assert.equal(usableQid('Q300', facts), null);
  assert.equal(usableQid('Q400', facts), null);
  assert.deepEqual(wikidataGender(usableQid('Q400', facts), facts), []);
  assert.deepEqual(dibProfiles(usableQid('Q400', facts), facts), []);
});

test('Wikidata P21: the preferred statement wins over normal ones, values are kept as Wikidata gives them, cited to the item', () => {
  const [female] = wikidataGender('Q200', facts);
  assert.equal(female?.value, 'female');
  assert.equal(female?.kind, 'wikidata');
  assert.match(String(female?.citation), /Wikidata, Q200 \(sex or gender, P21\)/);
  assert.equal(female?.url, 'https://www.wikidata.org/wiki/Q200#P21');
  assert.deepEqual(wikidataGender('Q500', facts).map((e) => e.value), ['non-binary']);
});

test('UK Parliament Members API: M and F only, cited to the member page', () => {
  const official = { ukparliament: { 1: { gender: 'F' }, 2: { gender: 'M' }, 3: { gender: null } } };
  const out = ukParliamentGender(['1', '2', '3', '1'], official);
  assert.deepEqual(out.map((e) => e.value), ['female', 'male']);
  assert.equal(out[0]?.url, 'https://members.parliament.uk/member/1/career');
  assert.equal(out[0]?.licence, 'Open Parliament Licence v3.0');
});

test('NI Assembly prefixes: Mrs, Ms, Miss female; Mr, Sir, Lord male; Dr, Rev, Professor and Rt Hon say nothing', () => {
  const official = { niassembly: { 1: { prefix: 'Mrs' }, 2: { prefix: 'Ms' }, 3: { prefix: 'Miss' }, 4: { prefix: 'Mr' }, 5: { prefix: 'Dr' }, 6: { prefix: 'Rev Dr' }, 7: { prefix: 'Rt Hon' }, 8: { prefix: 'Lord' }, 9: { prefix: 'Professor' } } };
  const byId = Object.fromEntries(['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((id) => [id, niAssemblyGender([id], official, rules)[0]?.value || null]));
  assert.deepEqual(byId, { 1: 'female', 2: 'female', 3: 'female', 4: 'male', 5: null, 6: null, 7: null, 8: 'male', 9: null });
  assert.match(String(niAssemblyGender(['1'], official, rules)[0]?.citation), /listed as "Mrs"/);
});

test('Democracy Club: only stored values, in any letter case; a value naming neither is kept as given; two values are both kept', () => {
  const official = { democracyclub: { 1: { gender: 'Female' }, 2: { gender: 'man' }, 3: { gender: 'Non-Binary' }, 4: { gender: 'male|female' }, 5: { gender: '' } } };
  assert.deepEqual(democracyClubGender(['1'], official).map((e) => e.value), ['female']);
  assert.deepEqual(democracyClubGender(['2'], official).map((e) => e.value), ['male']);
  assert.deepEqual(democracyClubGender(['3'], official).map((e) => e.value), ['non-binary']);
  assert.deepEqual(democracyClubGender(['4'], official).map((e) => e.value), ['male', 'female']);
  assert.deepEqual(democracyClubGender(['5', '6'], official), []);
  assert.match(String(democracyClubGender(['1'], official)[0]?.licence), /CC BY 4\.0/);
});

test('official results: the candidacies\' own M/F, one citation per value naming the elections', () => {
  const out = officialResultsGender([{ key: 'a', title: '2020 Dáil election', gender: 'F' }, { key: 'b', title: '2024 Dáil election', gender: 'F' }, { key: 'c', title: 'x' }]);
  assert.equal(out.length, 1);
  assert.equal(out[0]?.value, 'female');
  assert.match(String(out[0]?.citation), /2020 Dáil election; 2024 Dáil election/);
});

test('printed titles: the style before the name, from the candidacy that printed it', () => {
  assert.equal(printedStyle('Mrs. J. Glasgow'), 'Mrs');
  assert.equal(printedStyle('The Hon. Mrs Smith'), 'Mrs');
  assert.equal(printedStyle('Lord Arthur Hill'), 'Lord');
  assert.equal(styleGender('Miss', rules), 'female');
  assert.equal(styleGender('Sir', rules), 'male');
  assert.equal(styleGender('Dr', rules), null);
  assert.equal(styleGender('John', rules), null);
  const { evidence, heldBack } = printedTitleGender([
    { key: 'e1', title: '1930 Limavady Rural District Council election', constituency: 'Dungiven', name: 'Miss Dorothy Robertson' },
    { key: 'e2', title: '1933 Limavady Rural District Council election', constituency: 'Dungiven', name: 'Dorothy Robertson' },
  ], rules);
  assert.deepEqual(heldBack, []);
  assert.equal(evidence[0]?.value, 'female');
  assert.match(String(evidence[0]?.citation), /Printed as "Miss Dorothy Robertson" \(1930 Limavady Rural District Council election, Dungiven\)/);
});

test('a printed title is held back, not used, where the record also stood under a given name of the other gender', () => {
  const { evidence, heldBack } = printedTitleGender([
    { key: 'e1', title: '1952 Tyrone County Council election', name: 'John Glasgow' },
    { key: 'e2', title: '1955 Tyrone County Council election', name: 'Mrs. J. Glasgow' },
  ], rules);
  assert.deepEqual(evidence, []);
  assert.equal(heldBack.length, 1);
  assert.match(String(heldBack[0]), /also stood as "John Glasgow"/);
  // An initial says nothing, so it holds nothing back.
  assert.equal(printedTitleGender([{ key: 'e', name: 'J. Glasgow' }, { key: 'f', name: 'Mrs. J. Glasgow' }], rules).evidence[0]?.value, 'female');
});

test('statute: Commons candidacies before 21 Nov 1918 are male, cited to the 1918 Act; none from the 1918 general election on', () => {
  const before = statuteGender([{ key: 'house-of-commons-of-the-united-kingdom__1910-12-03', date: '1910-12-03', title: 'December 1910 UK general election in Ireland' }], rules);
  assert.equal(before.length, 1);
  assert.equal(before[0]?.value, 'male');
  assert.match(String(before[0]?.citation), /Parliament \(Qualification of Women\) Act 1918 \(8 & 9 Geo\. 5 c\. 47\)/);
  assert.equal(before[0]?.url, 'https://www.legislation.gov.uk/ukpga/Geo5/8-9/47');
  assert.deepEqual(statuteGender([{ key: 'house-of-commons-of-the-united-kingdom__1918-12-14', date: '1918-12-14', title: '1918 UK general election in Ireland' }], rules), []);
  // The Dáil and the Parliament of Northern Ireland are no Commons.
  assert.deepEqual(statuteGender([{ key: 'dail-eireann__1918-12-14', date: '1918-12-14', title: '1918 Dáil' }], rules), []);
});

test('statute: Irish county and borough councils before 16 Dec 1911 are male; district councils and later councils are not', () => {
  const cc = statuteGender([{ key: 'armagh-county-council__1908-05-27', date: '1908-05-27', title: '1908 Armagh County Council election' }], rules);
  assert.equal(cc[0]?.value, 'male');
  assert.match(String(cc[0]?.citation), /Local Authorities \(Ireland\) \(Qualification of Women\) Act 1911/);
  // Lurgan was an urban district then, whatever its later body is called.
  assert.deepEqual(statuteGender([{ key: 'lurgan-borough-council__1905-01-16', date: '1905-01-16', title: '1905 Lurgan Urban District Council election' }], rules), []);
  assert.deepEqual(statuteGender([{ key: 'armagh-rural-district-council__1905-05-25', date: '1905-05-25', title: '1905 Armagh Rural District Council election' }], rules), []);
  assert.deepEqual(statuteGender([{ key: 'armagh-county-council__1914-06-01', date: '1914-06-01', title: '1914 Armagh County Council election' }], rules), []);
});

test('sources that agree give the value with every citation; sources that disagree give none and are flagged', () => {
  const agree = resolveGender([
    { value: 'female', kind: 'wikidata', citation: 'Wikidata, Q1 (sex or gender, P21)', url: 'https://www.wikidata.org/wiki/Q1#P21', licence: 'CC0 1.0' },
    { value: 'female', kind: 'ukparliament', citation: 'UK Parliament Members API, member 9' },
  ]);
  assert.equal(agree.value, 'female');
  assert.equal(agree.conflict, null);
  const fields = genderFields(agree);
  assert.equal(fields.gender, 'F');
  assert.equal(fields.genderSource, 'UK Parliament Members API, member 9; Wikidata, Q1 (sex or gender, P21)');
  assert.equal(fields.genderCitations?.[1]?.url, 'https://www.wikidata.org/wiki/Q1#P21');
  const disagree = resolveGender([{ value: 'female', kind: 'printed-title', citation: 'a' }, { value: 'male', kind: 'statute', citation: 'b' }]);
  assert.equal(disagree.value, null);
  assert.deepEqual(disagree.conflict, ['female', 'male']);
  assert.deepEqual(genderFields(disagree), {});
  assert.deepEqual(genderFields(resolveGender([])), {});
  assert.equal(genderFields(resolveGender([{ value: 'non-binary', kind: 'democracyclub', citation: 'c' }])).gender, 'non-binary');
});

test('gender labels as the pages show them', () => {
  assert.equal(genderLabel('F'), 'Female');
  assert.equal(genderLabel('M'), 'Male');
  assert.equal(genderLabel('non-binary'), 'Non-binary');
  assert.equal(genderLabel(null), '');
});

test('DIB: the entry DOI from P6829, a well-formed id only, linked as a CC BY 4.0 reference', () => {
  const [entry, ...rest] = dibProfiles('Q200', facts);
  assert.equal(rest.length, 0);
  assert.equal(entry?.url, 'https://doi.org/10.3318/dib.002493.v1');
  assert.equal(entry?.licence, 'CC BY 4.0');
  assert.equal(entry?.label, 'Dictionary of Irish Biography');
  assert.equal(dibProfiles(null, facts).length, 0);
});

test('the rules file: every statute is dated, cited and says male; the review names are never values', () => {
  for (const rule of rules.statutes) {
    assert.match(rule.before, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(rule.value, 'male');
    assert.ok(rule.citations.length && rule.citations.every((/** @type {{ url: string }} */ c) => /^https:\/\//.test(c.url)));
  }
  assert.deepEqual(Object.keys(rules.titles).sort(), ['female', 'male']);
});
