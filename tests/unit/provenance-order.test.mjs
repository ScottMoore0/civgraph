/**
 * How far a contest's sources check it, and which comes first (scripts/lib/provenance-order.mjs).
 * ID scheme: PORD-nn.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addedNote, best, onlyElectorate, onlyVoters, ordered, statusOf, withCorrections } from '../../scripts/lib/provenance-order.mjs';

const votes = { id: 'votes', origin: 'bibliography', scope: 'this contest', checked: true };
const cited = { id: 'cited', origin: 'bibliography', scope: 'this contest', checked: false };
const imported = { id: 'import', origin: 'import', scope: null, checked: false };
const article = { id: 'article', origin: 'wikipedia-citation', scope: 'article', checked: false };
const register = { id: 'register', origin: 'web-check', scope: 'this contest', checked: true, electorateOnly: /** @type {const} */ (true) };
const ids = (/** @type {{ id: string }[]} */ list) => list.map((s) => s.id);

test('PORD-01: a source compared for the electorate alone does not verify a contest', () => {
  assert.equal(statusOf([imported, register]), 'cited');
  assert.equal(statusOf([register]), 'cited');
  assert.equal(statusOf([imported, register, votes]), 'verified');
  assert.equal(statusOf([imported]), 'recorded');
  assert.equal(statusOf([cited]), 'cited');
  assert.equal(statusOf([]), 'unsourced');
});

test('PORD-02: the source of the votes stays first, checked or not, and nothing else moves', () => {
  assert.deepEqual(ids(ordered([imported, register, votes, article])), ['votes', 'register', 'import', 'article']);
  assert.deepEqual(ids(ordered([imported, register, article])), ['import', 'register', 'article']);
  assert.deepEqual(ids(ordered([imported, votes, register])), ['votes', 'register', 'import']);
  assert.deepEqual(ids(ordered([register])), ['register']);
  assert.deepEqual(ids(ordered([imported, cited, votes])), ['votes', 'import', 'cited']);
});

test('PORD-03: the source shown is the narrowest of the others, and the electorate\'s only where there is no other', () => {
  assert.equal(best([imported, register, article])?.id, 'article');
  assert.equal(best([register, votes])?.id, 'votes');
  assert.equal(best([register])?.id, 'register');
  assert.equal(best([]), undefined);
});

test('PORD-04: the electorate alone, not the electorate with something else, and not nothing', () => {
  assert.equal(onlyElectorate(['electorate']), true);
  assert.equal(onlyElectorate(['electorate', 'turnout']), false);
  assert.equal(onlyElectorate([]), false);
  assert.equal(onlyElectorate(undefined), false);
});

test('PORD-05: a figure that was added is said to be added, beside what the source is already cited for', () => {
  assert.equal(addedNote('total poll'), 'Total poll added from it.');
  assert.equal(addedNote('total poll', 'All agree: electorate 2,518.'), 'All agree: electorate 2,518; total poll added from it.');
  /** @typedef {import('../../scripts/lib/provenance-order.mjs').Cited} Cited */
  /** @type {Cited} */
  const paper = { url: 'https://archive.org/details/a', title: 'Return', check: 'All agree: electorate 2,518.' };
  /** @type {Cited} */
  const walker = { url: null, title: 'Walker', check: null };
  /** @type {Cited} */
  const poll = { url: paper.url, title: 'Return', check: 'Total poll added from it.', added: 'total poll' };
  assert.deepEqual(withCorrections([walker, paper], [poll]), [walker, { ...paper, check: 'All agree: electorate 2,518; total poll added from it.' }]);
  assert.equal(paper.check, 'All agree: electorate 2,518.');
  assert.deepEqual(withCorrections([walker], [poll]), [walker, poll]);
  assert.deepEqual(withCorrections([walker, paper], [{ ...poll, added: undefined }]), [walker, paper]);
});

test('PORD-06: the number who voted says nothing of the votes either', () => {
  assert.equal(onlyVoters(['total poll']), true);
  assert.equal(onlyVoters(['electorate', 'total poll']), true);
  assert.equal(onlyVoters(['total poll', 'votes']), false);
  assert.equal(onlyVoters([]), false);
});
