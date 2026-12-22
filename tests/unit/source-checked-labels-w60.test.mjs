// A source-checked party label reaches the contest's own rows (w60-land, 20 Dec 2026). The rows of an Irish
// contest with a count sidecar are made from the import before the fixes run, with the label as Party_Name; a fix
// that sets only the import's field (`party`) was lost on them, so Fred Leavy (Celbridge 1991, refiled Independent
// on 5 Dec 2026) still showed, and linked, as the National Party, which was founded in 2016.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';
import { enrichDailResultWithWikipediaCounts } from '../../scripts/build/election-manifest/dail.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));

/** The party of a candidate's count rows, as the build reads them. @param {string} date @param {string} area @param {string} name */
function labels(date, area, name) {
  const file = `data/elections-source/data/elections/ireland-local/${date}/${area}.json`;
  const full = path.join(ROOT, file);
  const entry = /** @type {any} */ ({ bodySlug: 'ireland-local', date });
  const result = /** @type {any} */ (applySourceCheckedFixes(full, enrichDailResultWithWikipediaCounts(entry, full, json(file), area)));
  const rows = result.Constituency.countGroup.filter((/** @type {any} */ r) => r.candidateName === name);
  assert.ok(rows.length, `${area}: ${name} has count rows`);
  return rows.map((/** @type {any} */ r) => [r.Party_Name, r.Party_Colour]);
}

test('Fred Leavy, Celbridge 1991, is an Independent on every count row, not the National Party', () => {
  const rows = labels('1991-06-27', 'celbridge', 'Fred Leavy');
  assert.equal(rows.length, 3);
  assert.deepEqual([...new Set(rows.map((/** @type {string[]} */ r) => r[0]))], ['Independent']);
  assert.notEqual(rows[0][1].toLowerCase(), '#264a3c');
});

test('every label fix that names only the import\'s field shows on its count rows, as the results book prints it', () => {
  const cases = json('data/elections/corrections/source-checked-fixes.json').records
    .filter((/** @type {any} */ r) => r.sourceFile.includes('/ireland-local/'))
    .flatMap((/** @type {any} */ r) => r.operations.filter((/** @type {any} */ op) => op.op === 'candidate' && op.set.party && !op.set.Party_Name)
      .map((/** @type {any} */ op) => ({ date: r.sourceFile.split('/').at(-2), area: path.basename(r.sourceFile, '.json'), name: op.name, party: op.set.party })))
    // The rounds before 1979 have no results book of counts and no count rows: corrections-w61-facts.test.mjs holds theirs.
    .filter((/** @type {{ date: string }} */ c) => c.date >= '1979');
  assert.ok(cases.length >= 8);
  for (const c of cases) {
    const sidecar = json(`data/elections/roi-local-counts/${c.date}/${c.area}.json`);
    assert.equal(sidecar.candidates.find((/** @type {any} */ x) => x.name === c.name)?.party, c.party, `${c.area}: the counts book agrees`);
    for (const [label] of labels(c.date, c.area, c.name)) assert.equal(label, c.party, `${c.area}: ${c.name}`);
  }
});

test('the National Party of 2016 takes its label only from its founding', () => {
  const party = json('data/elections/parties/party_registry.json').entities.find((/** @type {{ id: string }} */ e) => e.id === 'national-party');
  assert.deepEqual(party.aliases, [{ string: 'National Party', from: '2016-11-16' }]);
});
