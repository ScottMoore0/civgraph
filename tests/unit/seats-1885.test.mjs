// Religion in the Ulster constituencies of 1885 and the illiterate voters of 1885 (stream w72-papers; owner, 27 Dec 2026).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { contestFile, outputs, religionFaults } from '../../scripts/ingest/parliamentary-papers/build-seats-1885.mjs';

const at = (/** @type {string} */ file) => new URL(`../../${file}`, import.meta.url);

test('SEAT85-01 the files are those the two returns give', () => {
  for (const [file, body] of outputs()) assert.ok(existsSync(at(file)) && readFileSync(at(file), 'utf8') === body, file);
});

test('SEAT85-02 a misread religion is caught by its row and by its county', () => {
  const row = (/** @type {string} */ constituency, /** @type {number} */ catholic) => ({ constituency, page: '2', catholic: String(catholic), episcopalian: '1', presbyterian: '1', methodist: '1', other: '1', refused: '0', population: '14' });
  assert.deepEqual(religionFaults([row('Newry', 10), row('= Newry', 10)]), []);
  assert.equal(religionFaults([row('Newry', 11), row('= Newry', 10)]).length, 2);
});

test('SEAT85-03 every constituency has the contest of its name', () => {
  assert.deepEqual(['NORTH ANTRIM', 'South-East Cork', 'BELFAST WEST', 'North Dublin', 'St Patricks', 'Birr'].map(contestFile), ['antrim-n', 'cork-se', 'belfast-w', 'dublin-county-n', 'dublin-st-patrick-s', 'birr']);
});
