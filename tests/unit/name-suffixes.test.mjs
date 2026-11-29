// Generational suffixes on a person's name (packages/core/src/name-suffixes.mjs; owner decision of 29 Nov 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generationOf, printedGeneration, splitGenerationalSuffix, suffixesConflict } from '@civgraph/core/name-suffixes.mjs';
import { personNameParts } from '@civgraph/core/person-name-parts.mjs';

const split = (/** @type {string} */ n) => { const g = splitGenerationalSuffix(n); return [g.text, g.suffix]; };

test('comma forms, any case and spelling, read as Jnr or Snr', () => {
  assert.deepEqual(split("James M'Corry, jun."), ["James M'Corry", 'Jnr']);
  assert.deepEqual(split('Felix Fox, junr.'), ['Felix Fox', 'Jnr']);
  assert.deepEqual(split('George Elliott, Jun.'), ['George Elliott', 'Jnr']);
  assert.deepEqual(split('George Elliott, Junior'), ['George Elliott', 'Jnr']);
  assert.deepEqual(split('Patrick Murphy, Jnr.'), ['Patrick Murphy', 'Jnr']);
  assert.deepEqual(split('S. Moore, sen.'), ['S. Moore', 'Snr']);
  assert.deepEqual(split('John Blakney, Senr.'), ['John Blakney', 'Snr']);
  assert.deepEqual(split('Samuel Moore, Senr'), ['Samuel Moore', 'Snr']);
  assert.deepEqual(split("Stephen O'Mara, Snr"), ["Stephen O'Mara", 'Snr']);
  assert.deepEqual(split('George Elliott, senior'), ['George Elliott', 'Snr']);
  assert.deepEqual(split('Connolly, John, Junior'), ['Connolly, John', 'Jnr']);
  assert.deepEqual(split('John Smith, Sen'), ['John Smith', 'Snr'], 'a bare "Sen" after a comma');
});

test('bracketed and trailing forms', () => {
  assert.deepEqual(split('Thomas Montague (Junior)'), ['Thomas Montague', 'Jnr']);
  assert.deepEqual(split('James Murphy (jun.)'), ['James Murphy', 'Jnr']);
  assert.deepEqual(split('Mr. J. Jackson, (jun.)'), ['Mr. J. Jackson', 'Jnr']);
  assert.deepEqual(split('Gould, Charles H. (Jr.)'), ['Gould, Charles H.', 'Jnr']);
  assert.deepEqual(split('Patrick J. Duffy (Sr.)'), ['Patrick J. Duffy', 'Snr']);
  assert.deepEqual(split('Ian Paisley Jr'), ['Ian Paisley', 'Jnr']);
  assert.deepEqual(split('Hewitt Bridgeman Snr.'), ['Hewitt Bridgeman', 'Snr']);
  assert.deepEqual(split('William Forbes Sr.'), ['William Forbes', 'Snr']);
  assert.deepEqual(split('George Elliott senior'), ['George Elliott', 'Snr'], 'lower case: a suffix');
  assert.deepEqual(split('John Smith jnr'), ['John Smith', 'Jnr']);
});

test('the younger and the elder', () => {
  assert.deepEqual(split('John Smith, the younger'), ['John Smith', 'Jnr']);
  assert.deepEqual(split('John Smith the elder'), ['John Smith', 'Snr']);
  assert.deepEqual(split('Pitt the Younger'), ['Pitt the Younger', ''], 'one name before it is too little to tell');
});

test('roman numerals: kept as printed, only after a written-out word', () => {
  assert.deepEqual(split('John Smith III'), ['John Smith', 'III']);
  assert.deepEqual(split('John Smith, II'), ['John Smith', 'II']);
  assert.deepEqual(split('Henry Ford IV'), ['Henry Ford', 'IV']);
  assert.deepEqual(split('John Smith VI'), ['John Smith', 'VI']);
  assert.equal(generationOf('III'), 'III');
});

test('false positives: surnames and initials stay names', () => {
  assert.deepEqual(split('James Senior'), ['James Senior', ''], 'Senior is a surname');
  assert.deepEqual(split('Thomas Junior'), ['Thomas Junior', ''], 'Junior is a surname');
  assert.deepEqual(split('Amartya Sen'), ['Amartya Sen', ''], 'Sen is a surname');
  assert.deepEqual(split('Jones, V'), ['Jones, V', ''], 'an initial after a comma');
  assert.deepEqual(split('V. Jones'), ['V. Jones', '']);
  assert.deepEqual(split('J. V'), ['J. V', ''], 'a numeral after an initial is an initial');
  assert.deepEqual(split('John V'), ['John V', '']);
  assert.deepEqual(split('Mary Lou McDonald'), ['Mary Lou McDonald', '']);
  assert.deepEqual(split('Sr. Mary Smith'), ['Sr. Mary Smith', ''], 'only at the end');
  assert.equal(generationOf('V.'), '');
  assert.equal(generationOf('Senior'), '', 'a capitalised word alone is a name');
  assert.equal(generationOf('Senior', { setApart: true }), 'Snr');
});

test('the generation a print carries past brackets and post-nominals', () => {
  assert.equal(printedGeneration('George Wright, jun. (U.)'), 'Jnr');
  assert.equal(printedGeneration("C. M'Elwee, sen. (U.)"), 'Snr');
  assert.equal(printedGeneration('S. Moore (sen.)'), 'Snr');
  assert.equal(printedGeneration('George Elliott, Junior (Unionist)'), 'Jnr');
  assert.equal(printedGeneration('John Blakney, Senr., J.P.'), 'Snr');
  assert.equal(printedGeneration('A. Dunlop, Jun. (Lab.)'), 'Jnr');
  assert.equal(printedGeneration('John Smith (U.)'), '');
  assert.equal(printedGeneration('James Senior (Lab.)'), '');
});

test('two suffixes conflict when both are given and differ', () => {
  assert.ok(suffixesConflict('Jnr', 'Snr'));
  assert.ok(suffixesConflict('II', 'III'));
  assert.ok(!suffixesConflict('Jnr', 'Jnr'));
  assert.ok(!suffixesConflict('Jnr', ''));
});

test('the general name parts carry the generation as its own part, honours apart', () => {
  assert.deepEqual(personNameParts('Ian Paisley Jr'), { first: 'Ian', last: 'Paisley', suffix: 'Jnr' });
  assert.deepEqual(personNameParts('Connolly, John, Junior'), { first: 'John', last: 'Connolly', suffix: 'Jnr' });
  assert.deepEqual(personNameParts('Gould, Charles H. (Jr.)'), { first: 'Charles', middle: 'H.', last: 'Gould', suffix: 'Jnr' });
  assert.deepEqual(personNameParts('John Smith III'), { first: 'John', last: 'Smith', suffix: 'III' });
  assert.deepEqual(personNameParts('John Smith KC'), { first: 'John', last: 'Smith', honours: 'KC' });
  assert.deepEqual(personNameParts('James Senior'), { first: 'James', last: 'Senior' });
});

test('a person record mixing two generations is found; one generation alone, or in another seat, is not', async () => {
  const { generationMixes } = await import('@civgraph/core/name-suffixes.mjs');
  const row = (/** @type {number} */ personId, /** @type {string} */ suffix, /** @type {string} */ place, /** @type {number} */ year) => ({ personId, suffix, place, year, name: 'x' });
  const mixes = generationMixes([
    row(1, 'Jnr', 'keady', 1936), row(1, '', 'keady', 1929),        // jun. and plain in one seat
    row(2, 'Jnr', 'a', 1908), row(2, 'Snr', 'a', 1930),             // two generations
    row(3, 'Jnr', 'a', 1908), row(3, '', 'b', 1920),                // plain in another seat: not a mix
    row(4, '', 'a', 1908), row(4, '', 'a', 1912),
  ]);
  assert.deepEqual(mixes.map((m) => [m.personId, m.generations]), [[1, ['Jnr']], [2, ['Jnr', 'Snr']]]);
  assert.match(mixes[0]?.why || '', /same seat/);
});

test('a print in list order, or with a count after it, still gives its generation', () => {
  assert.equal(printedGeneration('Montague, jun., Thomas'), 'Jnr');
  assert.equal(printedGeneration('Connolly (Junior), John'), 'Jnr');
  assert.equal(printedGeneration('Michael Bradley Jr. 116'), 'Jnr');
  assert.equal(printedGeneration('Montague, Thomas'), '');
  assert.equal(printedGeneration('Wright, George'), '');
});
