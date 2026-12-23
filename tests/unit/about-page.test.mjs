import assert from 'node:assert/strict';
import test from 'node:test';
import { citationDay } from '../../site/assets/pages/js/about.js';

test('the About page\'s citation gives the day it is read, in words', () => {
  assert.deepEqual(citationDay(new Date(2026, 11, 3, 23, 59)), { year: '2026', date: '3 December 2026' });
  assert.deepEqual(citationDay(new Date(2027, 0, 31)), { year: '2027', date: '31 January 2027' });
});
