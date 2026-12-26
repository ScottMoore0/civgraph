/**
 * Payers' and donors' postal addresses are taken out of register-of-interests entries (owner,
 * 29 Nov 2026), the rest of each entry kept: packages/core/src/register-addresses.mjs.
 *
 *   node --test register-addresses.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { interestHasContent, registerEntryWithoutAddresses, withoutPayerAddresses } from '@civgraph/core/register-addresses.mjs';

const EARNINGS = 'Employment and earnings - Ongoing paid employment';

test('a payer address field goes, label and value, and the fields after it stay', () => {
  const text = 'Farming and administrative duties Payer Name: A Farmer and B Farmer Payer Public Address: 5 Some Park, Clabby, BT75 0LT Published Date: 26 March 2023';
  assert.equal(withoutPayerAddresses(text, EARNINGS), 'Farming and administrative duties Payer Name: A Farmer and B Farmer Published Date: 26 March 2023');
});

test("a donor's address goes up to the next field, however that field's label runs on", () => {
  const gift = 'Name of donor: Motorsport UK Address of donor: Bicester Motion OX27 8FY Amount of donation or nature and value if donation in kind: Two tickets, total value £1,516.80 Date received: 18 July 2021';
  assert.equal(withoutPayerAddresses(gift, 'Gifts, benefits and hospitality from UK sources'),
    'Name of donor: Motorsport UK Amount of donation or nature and value if donation in kind: Two tickets, total value £1,516.80 Date received: 18 July 2021');
  const visit = 'Name of donor: Pan Africa Today Address of Donor: 87 De Korte Street, Braamfontein, Johannesburg, South Africa Estimate of the probable value (or amount of any donation): Flights (£1,104)';
  assert.equal(withoutPayerAddresses(visit, 'Visits outside the UK'), 'Name of donor: Pan Africa Today Estimate of the probable value (or amount of any donation): Flights (£1,104)');
  const end = 'Name of donor: A Society Address of donor: 2 St Patrick’s St, Draperstown, Co Londonderry, BT45 7AL.';
  assert.equal(withoutPayerAddresses(end, 'Sponsorships'), 'Name of donor: A Society');
});

test("every donor block's public address goes", () => {
  const text = 'Donors: Name: Friends of X Is Private Individual: False Public Address: 1212, Floor 5 Avenue of the Americas New York Payment Type: In kind Value: 370.86 Name: Y Is Private Individual: False Public Address: Pelican House, 144 Cambridge Heath Road, London E1 5QJ Payment Type: In kind';
  const out = withoutPayerAddresses(text, 'Visits outside the UK');
  assert.equal(out, 'Donors: Name: Friends of X Is Private Individual: False Payment Type: In kind Value: 370.86 Name: Y Is Private Individual: False Payment Type: In kind');
  assert.equal(withoutPayerAddresses('Donor Name: Z Ltd Donor Public Address: Unit 57, 2 Mallusk Drive, Newtownabbey BT36 4GN Donor Status: Company', 'Gifts'), 'Donor Name: Z Ltd Donor Status: Company');
});

test('a sentence that starts "Address:" goes', () => {
  assert.equal(withoutPayerAddresses('Adviser to EBI S.A., providing periodic advice. Address: EBI S.A., 76 route de la Demi-Lune, P.O. Box 92057, Paris, France.', 'Remunerated employment, office, profession etc'),
    'Adviser to EBI S.A., providing periodic advice.');
});

test("in running text a payer's street address goes: from the number to the postcode", () => {
  assert.equal(withoutPayerAddresses('Payments from YouGov, 50 Featherstone Street, London EC1Y 8RT, for surveys. All fees paid to a branch.', 'Employment and earnings'),
    'Payments from YouGov, for surveys. All fees paid to a branch.');
  assert.equal(withoutPayerAddresses('Name and address of payer: A Farmer and B Farmer, 5 Some Park, Clabby, BT75 0LT. Hours: 8 hrs a week.', 'Employment and earnings'),
    'Name and address of payer: A Farmer and B Farmer. Hours: 8 hrs a week.');
  assert.equal(withoutPayerAddresses('Universal Meat Company, 17A Derryloose Road, Portadown, Co Armagh, BT62 3NP. Meat importers/exporters.', 'Remunerated directorships'),
    'Universal Meat Company. Meat importers/exporters.');
  // no number: the postcode alone
  assert.equal(withoutPayerAddresses('Received £381.34 from Belfast City Council, City Hall, Belfast BT1 5GS, relating to duties.', 'Employment and earnings'),
    'Received £381.34 from Belfast City Council, City Hall, Belfast, relating to duties.');
  // an amount with a comma is not an address
  assert.equal(withoutPayerAddresses('28 June 2017, received final payment of £1,261.11 as a Member, Stormont, Belfast BT4 3XX. Hours: none.', 'Employment and earnings'),
    '28 June 2017, received final payment of £1,261.11 as a Member, Stormont, Belfast. Hours: none.');
});

test("a land, property or shareholding entry's address is the member's own interest and stays", () => {
  const land = 'Farmlands, 17 Derrycoose Road, Annaghmore, Portadown, BT62 1LY. Rental income received.';
  assert.equal(withoutPayerAddresses(land, 'Land and Property'), land);
  assert.equal(withoutPayerAddresses(land, 'Land and property: (i) value over £100,000'), land);
  assert.equal(withoutPayerAddresses('White Strand Investments Ltd, 64 Railway Street, Strabane BT82 8EH', 'Shareholdings'), 'White Strand Investments Ltd, 64 Railway Street, Strabane BT82 8EH');
  // a labelled payer address field goes whatever the category
  assert.equal(withoutPayerAddresses('Payer Name: X Payer Public Address: 1 Road, Town AB1 2CD Published Date: 1 May 2024', 'Land and property'), 'Payer Name: X Published Date: 1 May 2024');
});

test('a text with no address comes back as it is; non-strings are safe', () => {
  const text = 'None.';
  assert.equal(withoutPayerAddresses(text, EARNINGS), text);
  assert.equal(withoutPayerAddresses('', EARNINGS), '');
  assert.equal(withoutPayerAddresses(null), '');
  assert.equal(withoutPayerAddresses(undefined), '');
});

test('an entry: its description, summary and every interest are cleared, the input unchanged', () => {
  const entry = {
    title: 'A Member - House of Commons - 2026-06-15',
    description: 'Employment and earnings: Payer Name: X Payer Public Address: 5 Some Park, Clabby, BT75 0LT Published Date: 26 March 2023 / Land and property: Farmlands, 17 Some Road, Portadown, BT62 1LY',
    interestSummary: 'Employment and earnings: Payer Name: X Payer Public Address: 5 Some Park, Clabby, BT75 0LT',
    interests: [
      { category: EARNINGS, interestText: 'Payer Name: X Payer Public Address: 5 Some Park, Clabby, BT75 0LT Published Date: 26 March 2023', interestSummary: 'Payer Public Address: 5 Some Park' },
      { category: 'Land and property', interestText: 'Farmlands, 17 Some Road, Portadown, BT62 1LY' },
    ],
  };
  const copy = structuredClone(entry);
  const out = registerEntryWithoutAddresses(entry);
  assert.deepEqual(entry, copy, 'the input is not changed');
  assert.equal(out.title, entry.title);
  assert.equal(out.description, 'Employment and earnings: Payer Name: X Published Date: 26 March 2023 / Land and property: Farmlands, 17 Some Road, Portadown, BT62 1LY');
  assert.equal(out.interestSummary, 'Employment and earnings: Payer Name: X');
  assert.equal(out.interests[0].interestText, 'Payer Name: X Published Date: 26 March 2023');
  assert.equal(out.interests[0].interestSummary, '');
  assert.equal(out.interests[1].interestText, 'Farmlands, 17 Some Road, Portadown, BT62 1LY');
  assert.equal(registerEntryWithoutAddresses(/** @type {never} */ (null)), null);
});

test('an interest has something to show when text is left without the address, or when it is a nil return', () => {
  assert.equal(interestHasContent({ category: 'Sponsorships', interestText: "Address of donor: 2 Some Street, Draperstown, BT45 7AL." }), false);
  assert.equal(interestHasContent({ category: 'Sponsorships', interestText: '', interestSummary: '' }), false);
  assert.equal(interestHasContent({ category: 'Sponsorships', interestText: 'Name of donor: A Club Address of donor: 2 Some Street, BT45 7AL.' }), true);
  assert.equal(interestHasContent({ category: 'Gifts', interestText: '', isNone: true }), true);
});
