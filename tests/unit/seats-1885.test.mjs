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

test('SEAT85-04 the religion maps cover all 33 constituencies of Ulster, and the illiterate voters are a table only', () => {
  const files = outputs();
  const entries = JSON.parse(String(files.get('data/database/data-entries/seats-1885.json'))).dataEntries;
  assert.deepEqual(entries.map((/** @type {{ id: string }} */ e) => e.id), ['catholic', 'churchofireland', 'presbyterian', 'methodist'].map((f) => `ireland-1881-${f}-westminster`));
  assert.equal(String(files.get('data/census/derived/ireland-1881-westminster-constituency-ulster-religion-2026-12-27.csv')).trim().split('\n').length - 1, 33);
  const voters = String(files.get('data/census/derived/ireland-1885-illiterate-voters-westminster-constituency-2026-12-27.csv')).trim().split('\n').slice(1);
  assert.deepEqual([voters.length, voters.filter((l) => /,,,,/.test(l)).length], [100, 21]);
  assert.match(String(voters.find((l) => l.startsWith('Cork City,'))), /,1297,16117,,/);
});
