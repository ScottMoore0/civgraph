// What a contest's sources give beside its figures, as a table (packages/core/src/also-given.mjs; owner, 28 Dec 2026).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { alsoGivenHtml, alsoGivenRows } from '@civgraph/core/also-given.mjs';
import { summarizeResult } from '@civgraph/core/election-domain.mjs';

const DIR = 'data/elections-source/data/elections/ireland-local-towns';
const formatNumber = (/** @type {number} */ n) => n.toLocaleString('en-GB');
/** @param {string} file */
const contestOf = (file) => JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8'));
/** @param {any} raw */
const tableOf = (raw) => {
  const r = summarizeResult(raw, raw.constituency);
  const candidates = r.candidates.map((c) => ({ name: String(c.name), party: String(c.party || ''), firstPrefs: c.firstPrefs ?? null, elected: Boolean(c.elected) }));
  return alsoGivenRows(raw.alsoGiven, candidates, { formatNumber, figures: { electorate: r.electorate ?? null, validPoll: r.validPoll ?? null, spoiled: r.spoiled ?? null } });
};
/** @param {string} file */
const rowsOf = (file) => tableOf(contestOf(file)).map((x) => [x.label, x.civgraph, x.value, x.source]);

test('each kind of row: Civgraph\'s own figure, the other one and who gives it; one without a source was calculated', () => {
  const book = 'Local Elections, 1967 (typescript tables A to C), Table B, p. 6';
  assert.deepEqual(rowsOf('1967-06-28/athy-urban-district-council.json'), [
    ['Members elected: Fianna Fáil', '0', '3', book], ['Members elected: Fine Gael', '0', '2', book], ['Members elected: Labour', '0', '1', book],
    ['Members elected: Others', '2', '3', book], ['Members elected: No party recorded', '6', 'Not listed', book]]);
  assert.deepEqual(rowsOf('1967-06-28/clonmel-corporation.json')[0], ['S. Treacy', 'Not listed', '722', 'Cork Examiner, 30 June 1967, p. 15']);
  assert.deepEqual(rowsOf('1967-06-28/ennis-urban-district-council.json')[0], ['Name', 'O. J. Linnane', 'O. G. Linnane', 'Evening Herald, 30 June 1967, p. 4']);
  assert.deepEqual(rowsOf('1994-06-09/dundalk-no-4-dundalk-urban-district-council.json'), [
    ['Tom Bellew’s party', 'Independent', 'Fine Gael', 'Local Elections, 1994, p. 41'],
    ['Spoiled ballots (whole council)', 'Not listed', '149', 'Local Elections, 1994, p. 110']]);
  assert.deepEqual(rowsOf('1999-06-11/kilrush-urban-district-council.json'), [['Count 14: Non-transferable, transfer', '-42', '42', 'Calculated by Civgraph']]);
  assert.deepEqual(rowsOf('1999-06-11/kilkenny-corporation.json'), [['Valid poll', '6,903', '6,906', 'Calculated by Civgraph']]);
  assert.deepEqual(rowsOf('2009-06-05/birr-town-council.json'), [['Count 12: Valid poll', '2,230', '2,229', 'Calculated by Civgraph']]);
});

test('every row of every town contest differs from what Civgraph shows, holds no sentence and is drawn', () => {
  for (const date of readdirSync(DIR)) for (const file of readdirSync(`${DIR}/${date}`)) {
    const raw = contestOf(`${date}/${file}`);
    assert.equal(raw.noteFields, undefined, file);
    if (!raw.alsoGiven) continue;
    const rows = tableOf(raw);
    for (const r of rows) {
      assert.ok([r.label, r.civgraph, r.value, r.source].every((v) => v && !/[{}]|undefined|[.!?] [A-Z][a-z]+ [a-z]/.test(v)), `${date}/${file}: ${JSON.stringify(r)}`);
      if (!r.label.startsWith('Members elected') && raw.constituency !== 'Carrickmacross Urban District Council') assert.notEqual(r.civgraph, r.value, `${date}/${file}: ${r.label}`);
    }
    assert.equal(alsoGivenHtml(rows, String).split('<tr>').length, rows.length + 2, file);
  }
});
