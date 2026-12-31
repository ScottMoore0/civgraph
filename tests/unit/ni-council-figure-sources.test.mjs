// @ts-check
/**
 * The council contests of 1973 to 2019 that cite Wikipedia beside ARK's spreadsheet or the Electoral
 * Office's result sheet: the record names the sheet that prints the result, so the contest is in the
 * CC BY files. Stage totals put right on 29 December 2026 are the ones the sheets print.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const BATCH = 'ni-council-figure-sources-2026-12-29';
const PREFIX = 'data/elections-source/data/elections/local-government/';
/** @type {{ records: any[] }} */
const fixes = JSON.parse(readFileSync('data/elections/corrections/source-checked-fixes.json', 'utf8'));
const records = fixes.records.filter((r) => r.alsoBatches?.includes(BATCH));

test('each of the 33 contests names a sheet, never Wikipedia, for its candidates, votes, counts and winners', () => {
  assert.equal(records.length, 33);
  for (const r of records) {
    const cited = [r.source, ...(r.additionalSources || [])];
    for (const figure of ['candidates', 'votes', 'counts', 'elected']) assert.ok(r.figureSources[figure], `${r.sourceFile} ${figure}`);
    for (const [figure, n] of Object.entries(r.figureSources)) assert.match(cited[Number(n) - 1].publisher, /^(?:ARK|Electoral Office|The Electoral Office)/, `${r.sourceFile} ${figure}`);
  }
});

test('the stage totals put right are those of the Electoral Office\'s sheets', () => {
  const total = (/** @type {string} */ file, /** @type {string} */ name, /** @type {number} */ stage) => {
    const doc = /** @type {any} */ (applySourceCheckedFixes(`${PREFIX}${file}.json`, JSON.parse(readFileSync(`${PREFIX}${file}.json`, 'utf8'))));
    return doc.Constituency.countGroup.find((/** @type {any} */ r) => r.candidateName === name && Number(r.Count_Number) === stage)?.Total_Votes;
  };
  for (const [file, name, stage, want] of /** @type {[string, string, number, string][]} */ ([
    ['1973-05-30/craigavon-area-b', 'James Forsythe', 4, '553.22'], ['1973-05-30/craigavon-area-b', 'C. Atkinson', 9, '1008.22'],
    ['1973-05-30/lg73-nod-area-c', 'David Belshaw', 2, '853.77'], ['1973-05-30/lg73-nod-area-c', 'Henry Garner', 7, '524.55'],
    ['1973-05-30/lg73-nod-area-c', 'James Stark', 8, '755.76'], ['1973-05-30/lg73-nod-area-c', "Mary O'Fee", 8, '1071.46'],
    ['1973-05-30/lg73-nod-area-c', 'Christopher Miller', 4, '296.14'], ['1993-05-19/moyola', 'Patrick Scullion', 2, '164.62'],
    ['2014-05-22/ballymena', 'Matthew Armstrong', 2, '388.88'],
  ])) assert.equal(total(file, name, stage), want, `${file} ${name}, stage ${stage}`);
});

test('no citation is titled after a missing area name', () => {
  assert.ok(!/result sheet: None"/.test(readFileSync('data/elections/corrections/source-checked-fixes.json', 'utf8')));
});
