/**
 * The Seanad counts filed from the returning officers' certificates and the official result volumes (1973-1997,
 * scripts/ingest/seanad/certificates.py): the rows in source-checked-fixes.json add up at every
 * count, seat the members held, and say which unit they are in.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (rel) => JSON.parse(readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8'));
const { contests } = read('data/elections/seanad-certificates.json');
const records = new Map(read('data/elections/corrections/source-checked-fixes.json').records
  .filter((r) => r.batch === 'seanad-certificates-2026-12-07').map((r) => [r.sourceFile, r]));

test('SC-01 every transcribed certificate is filed, once', () => {
  assert.equal(records.size, 26);
  assert.deepEqual([...records.keys()].sort(), Object.keys(contests).sort());
});

test('SC-02 every count adds up to the valid poll, and the members held are the elected', () => {
  for (const [file, record] of records) {
    const sheet = contests[file];
    const set = Object.fromEntries(record.operations.filter((o) => o.op === 'set').map((o) => [o.path.split('.').at(-1), o.value]));
    const rows = record.operations.find((o) => o.op === 'replaceCountRows').rows;
    assert.equal(set.Candidates_Recorded, '', file);
    assert.equal(Number(set.Quota), Math.floor(Number(set.Valid_Poll) / (sheet.seats + 1)) + 1, `${file}: quota`);
    sheet.nonTransferable.forEach((_, n) => {
      const sum = rows.filter((r) => Number(r.Count_Number) === n + 1).reduce((a, r) => a + Number(r.Total_Votes), 0);
      assert.equal(sum + (sheet.fractionsLost?.[n] ?? 0), Number(set.Valid_Poll), `${file}: count ${n + 1}`);
    });
    const held = read(file).Constituency.countGroup.map((r) => r.candidateName).sort();
    assert.deepEqual(rows.filter((r) => r.Status === 'Elected').map((r) => r.candidateName).sort(), held, file);
  }
});

test('SC-03 a panel is in values of 1,000 a paper and says so; a university is in papers', () => {
  for (const [file, record] of records) {
    const panel = /-panel\.json$/.test(file);
    const note = record.operations.find((o) => o.path === 'countSourceNote');
    const firsts = record.operations.find((o) => o.op === 'replaceCountRows').rows.filter((r) => r.Count_Number === '1');
    assert.equal(Boolean(note), panel, file);
    assert.equal(contests[file].unit === 'papers', !panel, file);
    if (panel) assert.ok(firsts.every((r) => Number(r.Total_Votes) % 1000 === 0), file);
  }
});
