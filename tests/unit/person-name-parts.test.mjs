// A cleaned person name in its parts (packages/core/src/person-name-parts.mjs, owner decision O5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { nameWithoutTitles, personNameParts } from '@civgraph/core/person-name-parts.mjs';

test('titles and ranks are set apart from the name', () => {
  assert.deepEqual(personNameParts('Major James Myles'), { title: 'Major', first: 'James', last: 'Myles' });
  assert.deepEqual(personNameParts('Sir John Scott'), { title: 'Sir', first: 'John', last: 'Scott' });
  assert.deepEqual(personNameParts('Captain William Archer Redmond'), { title: 'Captain', first: 'William', middle: 'Archer', last: 'Redmond' });
  assert.deepEqual(personNameParts('Rt. Hon. Edward Carson'), { title: 'Rt. Hon.', first: 'Edward', last: 'Carson' });
  assert.deepEqual(personNameParts('Lt. Col. Sharman Crawford'), { title: 'Lt. Col.', first: 'Sharman', last: 'Crawford' });
});

test('first, middle and last; Irish and other surname prefixes stay with the surname', () => {
  assert.deepEqual(personNameParts('Mary Lou McDonald'), { first: 'Mary', middle: 'Lou', last: 'McDonald' });
  assert.deepEqual(personNameParts('Seán Ó Fearghaíl'), { first: 'Seán', last: 'Ó Fearghaíl' });
  assert.deepEqual(personNameParts('Máire Ní Bhriain'), { first: 'Máire', last: 'Ní Bhriain' });
  assert.deepEqual(personNameParts('Eamon de Valera'), { first: 'Eamon', last: 'de Valera' });
  assert.deepEqual(personNameParts('Brian Lenihan Jnr'), { first: 'Brian', last: 'Lenihan', suffix: 'Jnr' });
});

test('a list\'s "Surname, First" order is turned round; one word is a surname; nothing is guessed', () => {
  assert.deepEqual(personNameParts('Adams, Gerry'), { first: 'Gerry', last: 'Adams' });
  assert.deepEqual(personNameParts('Smyth'), { last: 'Smyth' });
  assert.deepEqual(personNameParts('  '), {});
  assert.deepEqual(personNameParts('Major'), { last: 'Major' }, 'a lone word is a surname, even one that can be a rank');
});

test('the shown name leaves honorifics and ranks to the name as printed (Elections plan 2.12)', () => {
  assert.equal(nameWithoutTitles('Major James Myles'), 'James Myles');
  assert.equal(nameWithoutTitles('Captain William Redmond'), 'William Redmond');
  assert.equal(nameWithoutTitles('Sir John Scott'), 'John Scott');
  assert.equal(nameWithoutTitles('Rev. J. B. Armour'), 'J. B. Armour');
  assert.equal(nameWithoutTitles('Dr James Ryan'), 'James Ryan');
  assert.equal(nameWithoutTitles('Lt Col Sir James Craig'), 'James Craig');
  assert.equal(nameWithoutTitles('Sir Henry Brooke Parnell, bt'), 'Henry Brooke Parnell, bt');
  // Kept: no forename after the title, a woman's title, a style that is the name.
  assert.equal(nameWithoutTitles('Dr Ryan'), 'Dr Ryan');
  assert.equal(nameWithoutTitles('Sir Smith, bt'), 'Sir Smith, bt');
  assert.equal(nameWithoutTitles('Mrs. J. Glasgow'), 'Mrs. J. Glasgow');
  assert.equal(nameWithoutTitles('Lord Castlereagh'), 'Lord Castlereagh');
  assert.equal(nameWithoutTitles('Count Plunkett'), 'Count Plunkett');
  assert.equal(nameWithoutTitles('James Myles'), 'James Myles');
});
