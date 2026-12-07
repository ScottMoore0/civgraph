/**
 * The four 1991 local electoral areas imported with no candidates (Athlone in Westmeath, Drogheda
 * Urban, Kilmacthomas, Manorhamilton), filled from the county papers read in the Irish Newspaper
 * Archives (source-checked-fixes.json, batch ina-locals-1991-2026-12-04), add up: the seats are
 * filled, the poll identity holds, the quota is the Droop quota of the valid poll, and the first
 * preferences add up to the valid poll. Athlone's valid poll is the one in the Department's results
 * book (8,791); the papers print 8,790, with a total poll and spoilt votes to match.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** @param {string} rel */
const read = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));
const BATCH = 'ina-locals-1991-2026-12-04';
const DIR = 'data/elections-source/data/elections/ireland-local/1991-06-27/';
/** @type {Array<{ batch: string, sourceFile: string, operations: Array<{ op: string, path?: string, value?: unknown, candidates?: Array<Record<string, any>> }> }>} */
const RECORDS = read('data/elections/corrections/source-checked-fixes.json').records.filter((/** @type {{ batch: string }} */ r) => r.batch === BATCH);
const ALLOW = read('data/elections/corrections/contest-arithmetic-allowlist.json').entries;

/** file -> [seats, valid poll, sum of first preferences, candidates] */
const EXPECTED = {
  'athlone-westmeath.json': [7, 8791, 8791, 21],
  'drogheda-urban.json': [4, 5578, 5578, 15],
  'kilmacthomas.json': [5, 5092, 5092, 10],
  'manorhamilton.json': [5, 3499, 3499, 9],
};

/** @param {(typeof RECORDS)[number]} record @param {string} key */
const setValue = (record, key) => record.operations.find((op) => op.op === 'set' && op.path === key)?.value;

test('the four 1991 contests are in the election index, 177 areas in all', () => {
  /** @type {{ bodies: Array<{ slug: string, dates: Array<{ date: string, constituencies: string[], totalAreas?: number }> }> }} */
  const index = read('data/elections-source/data/elections_index.json');
  const entry = index.bodies.find((b) => b.slug === 'ireland-local')?.dates.find((d) => d.date === '1991-06-27');
  assert.ok(entry);
  for (const name of ['Athlone (Westmeath)', 'Drogheda Urban', 'Kilmacthomas', 'Manorhamilton']) assert.ok(entry.constituencies.includes(name), name);
  assert.equal(entry.constituencies.length, entry.totalAreas);
});

test('one record for each of the four empty 1991 contests, 21 seats in all', () => {
  assert.deepEqual(RECORDS.map((r) => r.sourceFile).sort(), Object.keys(EXPECTED).map((f) => DIR + f).sort());
  assert.equal(RECORDS.reduce((n, r) => n + Number(setValue(r, 'seats')), 0), 21);
});

for (const [file, [seats, valid, sum, count]] of Object.entries(EXPECTED)) {
  test(`${file}: seats, poll, quota and first preferences add up`, () => {
    const record = RECORDS.find((r) => r.sourceFile === DIR + file);
    assert.ok(record);
    assert.deepEqual(read(DIR + file).candidates, [], 'the imported file is still empty; the fill lives in the fix');
    const candidates = record.operations.find((op) => op.op === 'replaceCandidates')?.candidates || [];
    assert.equal(candidates.length, count);
    assert.equal(setValue(record, 'seats'), seats);
    assert.equal(candidates.filter((c) => c.status).length, seats, 'as many elected as seats');
    assert.equal(setValue(record, 'meta.valid_poll'), valid);
    // Athlone has the valid poll of the Department's book, which prints no total poll or spoilt votes.
    if (file === 'athlone-westmeath.json') assert.equal(setValue(record, 'meta.total_poll') ?? setValue(record, 'meta.spoiled'), undefined);
    else assert.equal(Number(setValue(record, 'meta.total_poll')), valid + Number(setValue(record, 'meta.spoiled')));
    assert.equal(setValue(record, 'meta.quota'), Math.floor(valid / (seats + 1)) + 1);
    assert.equal(candidates.reduce((n, c) => n + c.first_pref, 0), sum);
    for (const c of candidates) assert.match(String(c.sourcePersonId), /^ie:\d+$/, `${c.name} carries an IrelandElection.com person id`);
    const allowed = ALLOW.some((/** @type {{ sourceFile: string, rule: string }} */ e) => e.sourceFile === DIR + file && e.rule === 'stv-first-sum');
    assert.equal(allowed, sum !== valid, 'only a contest whose printed figures do not add up is allowlisted');
  });
}
