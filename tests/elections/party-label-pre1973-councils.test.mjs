// The printed party labels of pre-1973 Northern Ireland council rounds that had no reading
// (w40-ni-councils, owner-approved 4 Dec 2026): 102 candidacies carried a printed label and a blank
// party. The rules in data/elections/party-label-interpretations.json now read 77 of them as
// existing party labels, each scoped as narrowly as its evidence (a bare "U." or "N." only in the
// rounds whose own lists print the other members' labels the same way). The printed label is never
// changed. Four more are held blank (HELD below): their reading would join a published person id to
// another by the same-seat rule, which waits for the owner. Of the 21 left blank, 20 read the labels
// w41-party-labels added for them (owner approval, 5 Dec 2026); V.S., an occupation, stays blank.
//
//   node --test tests/elections/party-label-pre1973-councils.test.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPartyLabelInterpreter } from '../../scripts/lib/party-label-interpretations.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const config = JSON.parse(readFileSync(path.join(root, 'data/elections/party-label-interpretations.json'), 'utf8'));
const interpreter = createPartyLabelInterpreter(config);
const ELECTIONS = path.join(root, 'data/elections-source/data/elections');

/**
 * Every candidate of one round's source files with the given printed label, after the rules.
 * @param {string} body
 * @param {string} date
 * @param {string} printed
 * @returns {{ name: string, printed: string, reading: string }[]}
 */
function readRound(body, date, printed) {
  const dir = path.join(ELECTIONS, body, date);
  const out = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.json') || file.startsWith('_')) continue;
    const raw = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
    interpreter.apply({ body, date }, raw);
    for (const row of raw?.Constituency?.countGroup || []) {
      if (String(row.Party_As_Printed || '').trim() !== printed) continue;
      out.push({ name: String(row.candidateName || ''), printed: row.Party_As_Printed, reading: String(row.Party_Name || '') });
    }
  }
  return out;
}

/** [body, date, printed label, reading, candidacies printed so in the round]: the rounds of the 77 new readings and the 4 held (the count includes members the source files already read the same way). */
const MAPPED = [
  ['cookstown-rural-district-council', '1927-06-01', 'U.', 'UUP', 9],
  ['cookstown-rural-district-council', '1927-06-01', 'N.', 'Nationalist Party', 8],
  ['omagh-rural-district-council', '1927-06-01', 'N.', 'Nationalist Party', 13],
  ['omagh-rural-district-council', '1930-06-04', 'U.', 'UUP', 20],
  ['omagh-rural-district-council', '1930-06-04', 'Official Nat.', 'Nationalist Party', 3],
  ['omagh-rural-district-council', '1936-06-03', 'U.', 'UUP', 3],
  ['omagh-rural-district-council', '1936-06-03', 'N.', 'Nationalist Party', 2],
  ['magherafelt-rural-district-council', '1933-06-02', 'U.', 'UUP', 14],
  ['newry-urban-district-council', '1967-05-17', 'N. Lab.', 'Newry Labour', 17],
  ['newry-urban-district-council', '1967-05-17', 'Newry Lab.', 'Newry Labour', 1],
  ['down-county-council', '1967-06-01', 'Newry Lab.', 'Newry Labour', 1],
  ['newry-urban-district-council', '1967-05-17', 'I. Lab.', 'Irish Labour', 15],
  ['newry-urban-district-council', '1967-05-17', 'I Lab.', 'Irish Labour', 2],
  ['newry-urban-district-council', '1936-05-15', 'Trades Union Labour representative', 'Trade Unionist Labour', 1],
  ['downpatrick-urban-district-council', '1961-05-17', 'Nat. Labour', 'Nationalist Labour', 3],
  ['south-down-rural-district-council', '1930-05-30', 'National League', 'Nationalist Party', 2],
  ['tyrone-county-council', '1952-06-05', 'NT.', 'Nationalist Party', 1],
  ['tyrone-county-council', '1930-06-04', 'Indpt. U.', 'Independent Unionist', 1],
  ['newtownabbey-urban-district-council', '1958-05-21', 'Unofficial U.', 'Independent Unionist', 1],
  ['newtownabbey-urban-district-council', '1961-05-17', 'Unofficial U.', 'Independent Unionist', 1],
  ['newcastle-urban-district-council', '1949-05-18', 'Ind N.', 'Independent Nationalist', 1],
  ['newcastle-urban-district-council', '1949-05-18', 'Ind. N', 'Independent Nationalist', 1],
  ['clogher-rural-district-council', '1927-06-01', 'Ind.', 'Independent', 1],
  ['antrim-county-council', '1967-06-01', "Erinvale Ratepayers' Association", "Ratepayers' Association", 1],
  ['antrim-county-council', '1967-06-01', "Finaghy Ratepayers' Association", "Ratepayers' Association", 1]
];

/**
 * Held blank until the owner approves the join each reading causes: [body, date, candidate].
 * H. Golding 143306 -> 140959, Joseph Annett 146402 -> 144203, D. M'Clure 150756 -> 147733
 * (SAME-SEAT-SEQUENCE, scripts/ingest/persons/merge_person_ids.py): research found no
 * independent confirming fact (w41-ni-merges, 5 Dec 2026). Daniel M'Crea's join (144904 -> 139779)
 * was confirmed (owner's rule of 5 Dec 2026) and his reading is no longer held.
 */
const HELD = [
  ['newry-urban-district-council', '1967-05-17', 'H. Golding'],
  ['south-down-rural-district-council', '1930-05-30', 'Joseph Annett'],
  ['magherafelt-rural-district-council', '1933-06-02', "D. M'Clure"]
];
const isHeld = (body, date, name) => HELD.some(([b, d, n]) => b === body && d === date && n === name);

test('the pre-1973 council labels read as existing parties, the printed label kept', () => {
  let held = 0;
  for (const [body, date, printed, reading, count] of MAPPED) {
    const rows = readRound(/** @type {string} */ (body), /** @type {string} */ (date), /** @type {string} */ (printed));
    assert.equal(rows.length, count, `${body} ${date}: ${count} candidacies printed '${printed}'`);
    for (const row of rows) {
      if (isHeld(body, date, row.name)) {
        held += 1;
        assert.equal(row.reading, '', `${body} ${date} ${row.name} is held blank`);
        continue;
      }
      assert.equal(row.reading, reading, `${body} ${date} ${row.name} ('${printed}') reads ${reading}`);
      assert.equal(row.printed, printed, 'the printed label is unchanged');
    }
  }
  assert.equal(held, HELD.length, 'each held candidacy is found once');
});

/** The reading one candidate with a blank party gets in a body on a date. */
function readAs(body, date, printed) {
  const raw = { Constituency: { countGroup: [{ Candidate_Id: '', candidateName: 'A. Test', Firstname: 'A.', Surname: 'Test', Party_Name: '', Party_As_Printed: printed, Status: 'Elected' }] } };
  interpreter.apply({ body, date }, raw);
  return raw.Constituency.countGroup[0].Party_Name;
}

test('the bare abbreviations are read only in the rounds whose sources settle them', () => {
  assert.equal(readAs('cookstown-rural-district-council', '1927-06-01', 'U.'), 'UUP');
  assert.equal(readAs('cookstown-rural-district-council', '1939-06-01', 'U.'), '', 'outside the window');
  assert.equal(readAs('dungannon-rural-district-council', '1927-06-01', 'N.'), '', 'outside the named councils');
  assert.equal(readAs('newry-urban-district-council', '1967-05-17', 'I. Lab.'), 'Irish Labour');
  assert.equal(readAs('belfast-county-borough-council', '1967-05-17', 'I. Lab.'), '', 'I. Lab. is not read outside Newry');
  assert.equal(readAs('newry-urban-district-council', '1958-05-21', 'N. Lab.'), '', 'N. Lab. is read only in 1967');
  assert.equal(readAs('tyrone-county-council', '1955-06-02', 'NT.'), '');
  assert.equal(readAs('newry-no-2-rural-district-council', '1933-05-30', 'National League'), '', 'National League is read only in South Down 1930');
});

/**
 * The 21 left blank on 4 Dec 2026, read by w41-party-labels (owner approval, 5 Dec 2026): each now
 * reads a label the party registry gained for it, or the existing label of its kind.
 * [body, date, printed label, reading]
 */
const READ_W41 = [
  ['ballycastle-rural-district-council', '1924-06-05', "Farmers' Union", "Farmers' Union"],
  ['fermanagh-county-council', '1927-05-25', "Farmers' Union", "Farmers' Union"],
  ['tyrone-county-council', '1927-06-01', "Farmers' Union", "Farmers' Union"],
  ['clogher-rural-district-council', '1927-06-01', "Farmers' nominee", "Farmers' Union"],
  ['enniskillen-rural-district-council', '1927-05-25', "Nat. Farmers' U.", "Farmers' Union"],
  ['dungannon-rural-district-council', '1967-06-01', 'Dem. Nat.', 'Democratic Nationalist'],
  ['dromore-urban-district-council', '1955-05-18', 'Ulster Loyalist', 'Ulster Loyalist'],
  ['enniskillen-borough-council', '1926-01-15', 'Business', 'Business'],
  ['fermanagh-county-council', '1967-06-01', 'Catholic Representative', 'Catholic Representative'],
  ['coleraine-rural-district-council', '1946-10-31', "Coast Road Ratepayers' Association and ex-Servicemen", "Ratepayers' Association"],
  ['lisburn-rural-district-council', '1967-06-01', "Housing Trusts Tenants' Association", "Tenants' Association"],
  ['castlereagh-rural-district-council', '1961-06-01', 'Tenants Association', "Tenants' Association"],
  ['south-down-rural-district-council', '1952-06-05', "Tenants' Association", "Tenants' Association"],
  ['dungannon-urban-district-council', '1961-05-17', 'Independent and ex-Service', 'Ex-servicemen'],
  ['belfast-county-borough-council-aldermen', '1946-09-18', 'Workers', "Workers' candidate"],
  ['belfast-county-borough-council-aldermen', '1946-09-18', "Workers' candidate", "Workers' candidate"]
];

test('the labels left blank on 4 Dec read the labels added for them (w41-party-labels)', () => {
  for (const [body, date, printed, reading] of READ_W41) {
    const rows = readRound(body, date, printed);
    assert.ok(rows.length > 0, `${body} ${date} prints '${printed}'`);
    for (const row of rows) {
      assert.equal(row.reading, reading, `${body} ${date} ${row.name} ('${printed}') reads ${reading}`);
      assert.equal(row.printed, printed, 'the printed label is unchanged');
    }
  }
  // Each rule is confined to its round: the same printed label elsewhere stays blank.
  assert.equal(readAs('fermanagh-county-council', '1930-05-28', "Farmers' Union"), '');
  assert.equal(readAs('belfast-county-borough-council', '1946-09-18', 'Workers'), '');
  assert.equal(readAs('dromore-urban-district-council', '1958-05-21', 'Ulster Loyalist'), '');
});

/**
 * Still blank: an occupation, not a label.
 * [body, date, printed label]
 */
const LEFT_BLANK = [
  ['downpatrick-urban-district-council', '1923-01-15', 'V.S.'] // an occupation (noLabel)
];

test('the labels no source settles stay blank', () => {
  for (const [body, date, printed] of LEFT_BLANK) {
    const rows = readRound(body, date, printed);
    assert.ok(rows.length > 0, `${body} ${date} prints '${printed}'`);
    for (const row of rows) assert.equal(row.reading, '', `${body} ${date} ${row.name} ('${printed}') stays blank`);
  }
});
