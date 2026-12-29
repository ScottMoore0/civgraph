/**
 * How the Assembly's registers of interests are divided into members
 * (scripts/ingest/ni-assembly-opendata/register-reader.mjs). A heading that was passed over filed one
 * member's interests under another's name, so each form the editions print is held here, and the
 * guard that stops the build at a heading it does not know.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { headingGuard, joinedHeading, memberHeadingParts, pageBlocks, resemblesHeading } from '../../scripts/ingest/ni-assembly-opendata/register-reader.mjs';

/** @param {string} text @param {{ inHeadingTag?: boolean }} [options] */
const read = (text, options) => {
  const p = memberHeadingParts(text, options);
  return p && [p.surname, p.given, p.constituency];
};

test('every form of heading is read', () => {
  // "land" in a surname is not a category.
  assert.deepEqual(read('McCAUSLAND, Nelson (North Belfast)'), ['McCAUSLAND', 'Nelson', 'North Belfast']);
  assert.deepEqual(read('COPELAND, Michael (East Belfast)'), ['COPELAND', 'Michael', 'East Belfast']);
  // Accents, double surnames, no comma, a curly apostrophe.
  assert.deepEqual(read('NÍ CHUILÍN, Carál (North Belfast)'), ['NÍ CHUILÍN', 'Carál', 'North Belfast']);
  assert.deepEqual(read('NÍ CHUILÍN Carál (North Belfast)'), ['NÍ CHUILÍN', 'Carál', 'North Belfast']);
  assert.deepEqual(read('Ó MUILLEOIR, Máirtín (South Belfast)'), ['Ó MUILLEOIR', 'Máirtín', 'South Belfast']);
  assert.deepEqual(read('O’DOWD, John (Upper Bann)'), ["O'DOWD", 'John', 'Upper Bann']);
  assert.deepEqual(read('McCREA Rev Dr William (South Antrim)'), ['McCREA', 'Rev Dr William', 'South Antrim']);
  // Titles, a name in brackets, a member's letters.
  assert.deepEqual(read('MORROW OF CLOGHER VALLEY, Lord (Fermanagh and South Tyrone)'), ['MORROW OF CLOGHER VALLEY', 'Lord', 'Fermanagh and South Tyrone']);
  assert.deepEqual(read('KANE, Andrew (Gardiner) (North Antrim)'), ['KANE', 'Gardiner', 'North Antrim']);
  assert.deepEqual(read('DODDS, Nigel MP MLA (North Belfast)'), ['DODDS', 'Nigel', 'North Belfast']);
  // A surname not in capitals only where the page marks a heading.
  assert.deepEqual(read('Robinson, Iris (Strangford)', { inHeadingTag: true }), ['Robinson', 'Iris', 'Strangford']);
  assert.equal(read('Robinson, Iris (Strangford)'), null);
});

test('an entry is not a heading', () => {
  for (const text of ['Office, North Belfast.', 'Councillor, Belfast City Council.', '8. Land and Property', 'Member, NILGA RPA subgroup.', 'Share in Olive Tree (sub category (a))']) {
    assert.equal(memberHeadingParts(text), null, text);
    assert.equal(resemblesHeading(text), false, text);
  }
});

test('a heading over two lines is one', () => {
  assert.equal(joinedHeading('MORROW OF CLOGHER VALLEY, Lord (Fermanagh and South', 'Tyrone)'), 'MORROW OF CLOGHER VALLEY, Lord (Fermanagh and South Tyrone)');
  assert.equal(joinedHeading('MORROW, The Lord Morrow of Clogher Valley', '(Fermanagh and South Tyrone)'), 'MORROW, The Lord Morrow of Clogher Valley (Fermanagh and South Tyrone)');
  assert.equal(joinedHeading('Residential property, Newry', '(South Down)'), null);
});

test('a heading that was not read is noted, never passed over', () => {
  /** @type {string[]} */
  const problems = [];
  const guard = headingGuard('edition', problems);
  guard.member('ADAMS, Gerry (West Belfast)');
  guard.category('Directorships');
  guard.text('Author.');
  assert.deepEqual(problems, []);
  guard.text('Agnew, Steven (North Down)');
  guard.text('9. Shareholdings');
  guard.category('Directorships');
  assert.equal(problems.length, 3);
});

test('a page is read block by block, a heading inside a quotation and text outside every block too', () => {
  const html = '<h4>ADAMS, Gerry (West Belfast)</h4><blockquote><h5>1. Directorships</h5><blockquote><p>None.</p></blockquote></blockquote><strong>FOSTER, Sam</strong> <i>(Fermanagh - South Tyrone)</i><p>Nil return.';
  const blocks = pageBlocks(html).map((b) => [b.tag, b.html.replace(/<[^>]+>/g, '').trim()]).filter((b) => b[1]);
  assert.deepEqual(blocks, [['h4', 'ADAMS, Gerry (West Belfast)'], ['h5', '1. Directorships'], ['p', 'None.'], ['', 'FOSTER, Sam (Fermanagh - South Tyrone)'], ['p', 'Nil return.']]);
});

test('no published entry holds another member\'s heading, or a category\'s', () => {
  const dir = 'data/database/ni-register-interests';
  const bad = [];
  for (const file of readdirSync(dir)) {
    for (const row of JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')).interests) {
      if (!String(row.sourceKind).startsWith('historical')) continue;
      if (/\p{Lu}{3,}, [^()]{2,40}\((?:North|South|East|West|Mid|Upper|Lagan|Foyle|Newry|Strangford|Fermanagh)\b/u.test(row.interestText)
        || /\b\d{1,2}\. ?(?:Family members who benefit|Unremunerated interests|Overseas benefits)/i.test(row.interestText)) bad.push(`${row.memberName}: ${row.interestText.slice(0, 90)}`);
    }
  }
  assert.deepEqual(bad, []);
});
