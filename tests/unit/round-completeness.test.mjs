/** A council round's completeness line, written out or following the contest files it holds. */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { REPO_ROOT } from '@civgraph/config/node';
import { followedCompleteness, readRoundCompleteness } from '../../scripts/lib/round-completeness.mjs';

test('a line that follows its data counts the divisions filed, and goes when all are', () => {
  const entry = { expected: 20, unit: 'county electoral divisions', follow: true, rest: 'The others are not yet found.' };
  assert.equal(followedCompleteness(entry, 3)?.text, 'Results for 3 of 20 county electoral divisions. The others are not yet found.');
  assert.equal(followedCompleteness(entry, 19)?.present, 19);
  assert.equal(followedCompleteness(entry, 20), null);
  const written = { present: 2, expected: 22, text: 'Results for 2 of 22.' };
  assert.equal(followedCompleteness(written, 22), written, 'a written-out line stays as written');
});

test('Armagh County and Armagh Rural 1967 say how many divisions they hold', () => {
  const rounds = readRoundCompleteness(REPO_ROOT);
  for (const [body, expected] of /** @type {Array<[string, number]>} */ ([['armagh-county-council', 20], ['armagh-rural-district-council', 31]])) {
    const filed = readdirSync(path.join(REPO_ROOT, 'data/elections-source/data/elections', body, '1967-06-01')).filter((f) => !f.startsWith('_')).length;
    const line = rounds[`${body}__1967-06-01`];
    if (filed >= expected) assert.equal(line, undefined, `${body}: every division filed`);
    else assert.match(String(line?.text), new RegExp(`^Results for ${filed} of ${expected} `));
  }
});
