// Seventy council labels of 1977 to 1997 that the first import had cut to "Independent", put back on 22 Dec 2026
// (stream w62-labels): the official declaration sheet prints the fuller label and another source gives the same.
// And the two Cavan councillors held as one man, split on the owner's decision of 23 Dec 2026.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BATCH = 'w62-labels-2026-12-22';
/** What the sheet must print for each label. @type {Record<string, RegExp>} */
const WORDING = {
  'Independent Unionist': /^(?=.*\b(ind|indp|iu|independent)\b)(?=.*(\bun\b|unionist|\bu\b|\biu\b))/i,
  'Independent Nationalist': /^ind.*nat/i,
  'Independent Republican': /^independent republican$/i,
  'Independent Socialist': /^indp\. soc\.$/i,
  'Independent Conservative': /^independent conservative/i,
  'Independent Loyalist': /^independent loyalist$/i,
};
/** @typedef {{ batch: string, alsoBatches?: string[], sourceFile: string, source: { kind?: string }, additionalSources?: { kind?: string }[], operations: any[] }} Fix */
/** @type {Fix[]} */
const records = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/corrections/source-checked-fixes.json'), 'utf8')).records
  .filter((/** @type {Fix} */ r) => /local-government\/19(77|81|85|89|93|97)-/.test(r.sourceFile) && (r.batch === BATCH || r.alsoBatches?.includes(BATCH)));

test('each restored label is what the sheet prints, and the contest read by the build carries both', () => {
  /** @type {Record<string, number>} */
  const count = {};
  for (const r of records) {
    const full = path.join(ROOT, r.sourceFile);
    const raw = applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8')));
    const rows = raw.Constituency?.countGroup || raw.candidates || [];
    for (const { op, name, set } of r.operations) {
      const wording = WORDING[set?.Party_Name];
      if (op !== 'candidate' || !wording) continue;
      assert.match(set.Party_As_Printed, wording, `${r.sourceFile} ${name}`);
      const mine = rows.filter((/** @type {any} */ x) => String(x.candidateName || x.name || `${x.Firstname} ${x.Surname}`).trim() === name);
      assert.ok(mine.length, `${r.sourceFile} ${name}`);
      for (const x of mine) assert.deepEqual([x.Party_Name, x.Party_As_Printed], [set.Party_Name, set.Party_As_Printed], `${r.sourceFile} ${name}`);
      count[set.Party_Name] = (count[set.Party_Name] || 0) + 1;
    }
    assert.ok([r.source, ...(r.additionalSources || [])].some((s) => s.kind === 'official'), `${r.sourceFile}: the official sheet is cited`);
  }
  assert.equal(records.length, 65);
  assert.deepEqual(count, {
    'Independent Unionist': 56, 'Independent Nationalist': 10, 'Independent Republican': 1,
    'Independent Socialist': 1, 'Independent Conservative': 1, 'Independent Loyalist': 1,
  });
});

test('every source of a correction is of a kind the site knows', () => {
  const read = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
  const known = new Set(read('data/registries/source-kinds.json').kinds.map((/** @type {{ id: string }} */ k) => k.id));
  const unknown = read('data/elections/corrections/source-checked-fixes.json').records
    .flatMap((/** @type {Fix} */ r) => [r.source, ...(r.additionalSources || [])].filter((s) => s?.kind && !known.has(s.kind)).map((s) => `${r.sourceFile}: ${s.kind}`));
  assert.deepEqual(unknown, []);
});

test("Patrick Reilly of Kilnaleck has the Ballyjamesduff rows of 1955 to 1979 that are his, and Patrick O'Reilly, T.D., has the rest", () => {
  const key = 'Patrick Reilly||Ballyjamesduff 1955-1960';
  /** @type {Record<string, string[]>} */
  const want = {
    '1945-06-14': ["Patrick O'Reilly 721"], '1950-09-20': ["Patrick O'Reilly 521"],
    '1955-06-23': ["Patrick O'Reilly 827", 'Patrick Reilly 818'], '1960-06-29': ["Patrick O'Reilly 711", 'Patrick Reilly 755'],
    '1967-06-28': ["Patrick O'Reilly 923", 'P. Reilly 556'], '1974-06-18': ['Patrick Reilly 538'], '1979-06-07': ['Patrick Reilly 582'],
  };
  for (const [date, rows] of Object.entries(want)) {
    const full = path.join(ROOT, `data/elections-source/data/elections/ireland-local/${date}/ballyjamesduff.json`);
    const raw = applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8')));
    const held = (raw.candidates || []).filter((/** @type {any} */ c) => /^P(atrick|\.) (O')?Reilly$/.test(c.name) && c.first_pref !== 505);
    assert.deepEqual(held.map((/** @type {any} */ c) => `${c.name} ${c.first_pref}`).sort(), [...rows].sort(), date);
  }
  const sheet = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/roi-local-counts/1979-06-07/ballyjamesduff.json'), 'utf8'));
  assert.ok(sheet.candidates.some((/** @type {any} */ c) => c.name === 'Patrick Reilly' && c.printedName === 'REILLY, Patrick'), 'the count sheet of 1979 names him as it prints him');
  const lines = (/** @type {string} */ f) => readFileSync(path.join(ROOT, 'data/elections/persons', f), 'utf8').split(/\r?\n/);
  for (const d of ['1955-06-23', '1960-06-29', '1974-06-18', '1979-06-07']) assert.ok(lines('label-blanked-identity-keys.csv').some((l) => l.startsWith(`ireland-local__${d},Ballyjamesduff,Patrick Reilly,${key},`)), d);
  assert.ok(lines('person_id_kept_apart.csv').some((l) => l.startsWith(`ei:9046 ; ie:21341,${key},`)), 'the source id that holds both men');
  assert.ok(lines('person_id_kept_apart.csv').some((l) => l.startsWith(`ie:21822,${key},`)), 'the candidate of 1985 stays apart');
  assert.ok(lines('person_id_confirmed_merges.csv').some((l) => l.startsWith('156572,179980,')), 'one published id');
});
