// @ts-check
/**
 * The council stage totals of 1973 to 2011 put right from the Electoral Office's count sheets on
 * 29 December 2026: after every correction the count follows from stage to stage, the stage of
 * election is the first at or over the quota, and the arithmetic check finds nothing that the
 * exceptions list does not explain.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addCandidateStages, applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const BATCH = /^council-(?:stage-totals|later-stages)-/;
/** @type {{ records: any[] }} */
const fixes = JSON.parse(readFileSync('data/elections/corrections/source-checked-fixes.json', 'utf8'));
const records = fixes.records.filter((r) => [r.batch, ...(r.alsoBatches || [])].some((b) => BATCH.test(b)));
const PREFIX = 'data/elections-source/data/elections/local-government/';
/** @param {string} file @returns {any} */
const fixed = (file) => applySourceCheckedFixes(file, JSON.parse(readFileSync(file, 'utf8')));
/** @param {any[]} rows @returns {Map<string, any[]>} */
const byName = (rows) => Map.groupBy([...rows].sort((a, b) => a.Count_Number - b.Count_Number), (r) => r.candidateName ?? `${r.Firstname} ${r.Surname}`);

test('each corrected count follows from stage to stage, and names the sheet', () => {
  assert.equal(records.length, 138);
  for (const r of records) {
    assert.ok([r.source, ...(r.additionalSources || [])].some((s) => /^Local (?:Government|Council) Election.*\(PDF pp?\. /.test(s?.title)), r.sourceFile);
    for (const [name, rows] of byName(fixed(r.sourceFile).Constituency.countGroup)) rows.slice(1).forEach((row, i) => {
      assert.equal(Number(row.Count_Number), Number(rows[i].Count_Number) + 1, `${r.sourceFile} ${name}`);
      assert.ok(Math.abs(Number(rows[i].Total_Votes) + Number(row.Transfers) - Number(row.Total_Votes)) < 0.006, `${r.sourceFile} ${name}, stage ${row.Count_Number}`);
    });
  }
});

test('a candidate who reached the quota is elected at the first stage that did', () => {
  for (const r of records) {
    const { countInfo, countGroup } = fixed(r.sourceFile).Constituency;
    for (const [name, rows] of byName(countGroup)) {
      const first = rows.find((row) => Number(row.Total_Votes) >= Number(countInfo.Quota));
      if (/^Elected/.test(rows[0].Status) && first) assert.equal(Number(rows[0].Occurred_On_Count), Number(first.Count_Number), `${r.sourceFile} ${name}`);
    }
  }
});

test('figures as the sheets print them', () => {
  for (const [file, name, stage, transfer, total] of /** @type {[string, string, number, string, string][]} */ ([
    ['1973-05-30/belfast-area-d', "Desmond O'Donnell", 19, '52.42', '2168.32'], ['1977-05-18/coleraine-area-c', 'John Millar', 15, '66.53', '388.68'],
    ['1977-05-18/belfast-area-a-corrected', 'Raymond McCrea', 7, '113.00', '2076.81'], ['1985-05-15/pottinger', "Joseph O'Donnell", 8, '78.12', '713.42'],
    ['2001-06-07/castlereagh-south', 'Margaret Marshall', 3, '5.69', '399.80'], ['2011-05-05/balmoral', 'Bernie Kelly', 9, '94.00', '1099.65'],
  ])) {
    const row = byName(fixed(`${PREFIX}${file}.json`).Constituency.countGroup).get(name)?.find((x) => Number(x.Count_Number) === stage);
    assert.deepEqual([row?.Transfers, row?.Total_Votes], [transfer, total], `${file} ${name}`);
  }
});

test('stages the import had left out are there, and the stage of election with them', () => {
  for (const [file, name, stages, electedAt, total] of /** @type {[string, string, number, string, string][]} */ ([
    ['1973-05-30/derry-area-e', 'Albert McCartney', 15, '15', '1715.78'], ['1973-05-30/lg73-nod-area-d', 'Ian Kerr', 10, '10', '894.54'],
    ['1981-05-20/derry-area-c', 'John McChrystal', 10, '10', '897.15'], ['1985-05-15/newcastle', 'Hugh McDowell', 4, '4', '897.00'],
    ['2005-05-05/bannside', 'Tommy Nicholl', 5, '5', '1772.11'],
  ])) {
    const rows = byName(fixed(`${PREFIX}${file}.json`).Constituency.countGroup).get(name) ?? [];
    assert.deepEqual([rows.length, rows.at(-1)?.Occurred_On_Count, rows.at(-1)?.Total_Votes], [stages, electedAt, total], `${file} ${name}`);
  }
});

test('later stages follow the candidate\'s last row, one by one, and must add up', () => {
  const rows = () => /** @type {any[]} */ ([{ candidateName: 'A', Count_Number: '1', Transfers: '0.00', Total_Votes: '10.00', id: 4 }, { candidateName: 'B', Count_Number: '1', Total_Votes: '9.00', id: 7 }]);
  const list = rows();
  addCandidateStages('f', list, 'A', [{ count: '2', transfer: '2.50', total: '12.50' }, { count: '3', transfer: '-12.50', total: '0.00' }]);
  assert.deepEqual(list.map((r) => [r.candidateName, r.Count_Number, r.Total_Votes, r.id]), [['A', '1', '10.00', 4], ['A', '2', '12.50', 8], ['A', '3', '0.00', 9], ['B', '1', '9.00', 7]]);
  assert.throws(() => addCandidateStages('f', rows(), 'A', [{ count: '3', transfer: '1', total: '11' }]), /does not follow/);
  assert.throws(() => addCandidateStages('f', rows(), 'A', [{ count: '2', transfer: '1', total: '12' }]), /does not add up/);
  assert.throws(() => addCandidateStages('f', rows(), 'C', [{ count: '2', transfer: '1', total: '11' }]), /no count rows/);
  assert.throws(() => addCandidateStages('f', rows(), 'A', []), /no stages/);
});
