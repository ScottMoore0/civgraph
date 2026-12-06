// The Irish European elections' count sidecars (data/elections/europe-counts/): every contest has
// one, and the 22 read from the Department's results volumes add up at every count under the names,
// first preferences and electorates on record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const at = (file) => new URL(`../../${file}`, import.meta.url);
const readJson = (file) => JSON.parse(readFileSync(at(file), 'utf8'));
const SOURCE = 'data/elections-source/data/elections/ireland-european';
const COUNTS = 'data/elections/europe-counts';
const contests = readdirSync(at(SOURCE), { withFileTypes: true }).filter((d) => d.isDirectory())
  .flatMap((d) => readdirSync(at(`${SOURCE}/${d.name}`)).filter((f) => !f.startsWith('_')).map((f) => `${d.name}/${f}`));
const sidecars = readdirSync(at(COUNTS)).flatMap((date) => readdirSync(at(`${COUNTS}/${date}`)).map((f) => `${date}/${f}`));
const official = sidecars.map((file) => ({ file, data: readJson(`${COUNTS}/${file}`) })).filter(({ data }) => data.nonTransferable && data.countDescriptions && /^Every count from the Department/.test(data.note));
const fixes = readJson('data/elections/corrections/source-checked-fixes.json').records.filter((r) => r.sourceFile.startsWith(SOURCE));

test('ECS-01 every Irish European contest has its counts', () => {
  assert.equal(contests.length, 37);
  assert.deepEqual(contests.filter((file) => !sidecars.includes(file)), []);
  assert.ok(official.length >= 22);
});

test('ECS-02 the official sheets add up at every count', () => {
  for (const { file, data } of official) {
    const { valid_poll: valid, total_poll: total, spoiled, quota, seats } = data.meta;
    assert.equal(total, valid + spoiled, `${file}: total poll`);
    assert.equal(quota, Math.floor(valid / (seats + 1)) + 1, `${file}: quota`);
    assert.equal(data.countDescriptions.length, data.numCounts - 1, `${file}: transfers`);
    assert.equal(data.candidates.filter((c) => c.electedAt).length, seats, `${file}: members`);
    for (let k = 0; k < data.numCounts; k += 1) {
      const sum = data.candidates.reduce((n, c) => n + (c.counts[k] ?? 0), data.nonTransferable[k]);
      assert.equal(sum, valid, `${file}: count ${k + 1}`);
    }
  }
});

test('ECS-03 the official sheets agree with the contests on record, corrections applied', () => {
  for (const { file, data } of official) {
    const held = readJson(`${SOURCE}/${file}`);
    for (const op of fixes.filter((r) => r.sourceFile === `${SOURCE}/${file}`).flatMap((r) => r.operations)) {
      if (op.op === 'set') held.meta[op.path.replace('meta.', '')] = op.value;
      if (op.op === 'candidate') Object.assign(held.candidates.find((c) => c.name === op.name), op.set);
    }
    assert.ok(data.candidates.every((c) => c.party.replace(/\s*Lozenge\s*$/, '').trim()), `${file}: a candidate without a party label`);
    assert.equal(held.meta.quota, data.meta.quota, `${file}: quota`);
    assert.equal(held.meta.electorate, data.meta.electorate, `${file}: electorate`);
    const votes = (rows) => Object.fromEntries(rows.map((c) => [c.name, c.counts[0]]).sort());
    assert.deepEqual(votes(data.candidates), votes(held.candidates), file);
  }
});
