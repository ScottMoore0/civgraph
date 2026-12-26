// The words the public checks refuse, kept as hashes (scripts/lib/private-words.mjs), and the local
// places no public record may name (scripts/lib/local-places.mjs). The planted words here are made up.
import assert from 'node:assert/strict';
import test from 'node:test';
import { localPlacesIn, namesLocalPlace } from '../../scripts/lib/local-places.mjs';
import { PRIVATE_WORDS, privateWord, privateWordsIn } from '../../scripts/lib/private-words.mjs';
import { placeProblems } from '../../scripts/check/rules/public-record-places.mjs';

/** @param {string} text @param {...ReturnType<typeof privateWord>} entries */
const found = (text, ...entries) => privateWordsIn(text, entries).map((h) => h.found);

test('a whole word is found in any case and between any marks, never inside another word', () => {
  const zorblat = privateWord('Zorblat', { whole: true });
  for (const text of ['the ZORBLAT file', 'x-zorblat-y', '"zorblat"', 'a_zorblat.csv']) assert.deepEqual(found(text, zorblat), ['zorblat'], text);
  for (const text of ['zorblats', 'prezorblat', 'zor blat', '']) assert.deepEqual(found(text, zorblat), [], text);
});

test('an unmarked word is found inside a longer one', () => {
  assert.deepEqual(found('see zorblats.example', privateWord('zorblat')), ['zorblat']);
  assert.deepEqual(found('zorbla', privateWord('zorblat')), []);
});

test('a phrase is found whatever stands between its words, and only in a row', () => {
  const whole = privateWord('grey zorblat atlas', { whole: true });
  for (const text of ['Grey Zorblat Atlas', 'grey-zorblat-atlas-2', 'GREY_zorblat, atlas']) assert.deepEqual(found(text, whole), ['grey zorblat atlas'], text);
  for (const text of ['grey zorblat', 'grey old zorblat atlas', 'grey zorblat atlases']) assert.deepEqual(found(text, whole), [], text);
  assert.deepEqual(found('the grey zorblat atlases', privateWord('grey zorblat atlas')), ['grey zorblat atlas']);
});

test('the lists only grow', () => {
  const least = { ledgerIds: 45, ledgerText: 37, pluginText: 5, mapNotes: 3, neverCopied: 1 };
  for (const [name, count] of Object.entries(least)) {
    const list = PRIVATE_WORDS[/** @type {keyof typeof PRIVATE_WORDS} */ (name)];
    assert.ok(new Set(list.map((e) => e.sha256)).size >= count, `${name}: ${list.length} of ${count}`);
    for (const e of list) assert.match(e.sha256, /^[0-9a-f]{64}$/);
  }
});

test('a planted local place fails, in a record and in a data file', () => {
  const planted = [
    'Source record generated from Q: drive audit.', 'found in the Q drive', 'kept on an external drive', 'from the staging review',
    'local copy Q:/some-folder/a.pdf', 'Q:\\folder\\a.pdf', 'C:/Users/someone/a.pdf', '/c/Users/someone/a.pdf', 'in OneDrive', 'q-drive-list.csv',
  ];
  for (const text of planted) {
    assert.ok(localPlacesIn(text).length, text);
    assert.ok(namesLocalPlace({ note: text }), text);
    assert.match(placeProblems('data/x.json', JSON.stringify({ note: text }))[0] ?? '', /^data\/x\.json:1: names /, text);
    assert.ok(placeProblems('data/x.csv', `a,b\n1,${text}\n`)[0]?.startsWith('data/x.csv:2:'), text);
  }
});

test('ordinary words and addresses are not local places', () => {
  const fine = [
    'Basin LIDAR', 'Atlas: a map', 'https://example.org/a', 'see http://example.org', 'Class A: drives of cattle', 'cloud-drive links',
    'a keyboard-driven list', 'Area B:\nnext line', 'https://example.org/Users/guide', '%s:/%s',
  ];
  for (const text of fine) {
    assert.deepEqual(localPlacesIn(text), [], text);
    assert.deepEqual(placeProblems('data/x.json', JSON.stringify({ note: text })), [], text);
  }
});
