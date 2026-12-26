// The House of Commons returns of electors in Ireland, 1830 to 1884 (stream w67-electors-1803-87; owner, 25 Dec 2026):
// what electors-returns.csv says is what the citations, the 47 filled electorates and the 2 corrected ones carry, and nothing else.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { agreement, fill, joined, rowsOf, withFills } from '../../scripts/ingest/parliamentary-papers/import-electors.mjs';

const read = (/** @type {string} */ file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const BATCH = 'parliamentary-returns-2026-12-25';
const FIXES = 'data/elections/corrections/source-checked-fixes.json';
const rows = rowsOf(read('scripts/ingest/parliamentary-papers/electors-returns.csv'));
const given = rows.filter((r) => r.use !== 'agrees');
const fileOf = (/** @type {{ contest: string }} */ r) => `data/elections-source/data/elections/house-of-commons-of-the-united-kingdom/${r.contest}.json`;
// A contest an earlier batch corrected has the figure put in that record.
const earlier = JSON.parse(read(FIXES)).records.filter((/** @type {{ alsoBatches?: string[] }} */ r) => r.alsoBatches?.includes(BATCH));
const own = given.filter((r) => !earlier.some((/** @type {{ sourceFile: string }} */ e) => e.sourceFile === fileOf(r)));
const inBatch = (/** @type {{ records: Array<{ batch: string }> }} */ doc) => doc.records.filter((r) => r.batch === BATCH);

test('PRET-01 400 electorates cite the return they agree with, in the form the site uses for a House of Commons paper', () => {
  const agrees = rows.filter((r) => r.use === 'agrees');
  assert.equal(agrees.length, 400);
  assert.deepEqual(inBatch(JSON.parse(read('data/elections/web-checked-sources.json'))), agrees.map(agreement));
  for (const r of agrees.map(agreement)) {
    assert.match(r.title, /\(H\.C\. 18\d\d(-\d)? \(\d+(-I)?\), [ivxl]+, \d+\), p\. \d+$/, r.file);
    assert.match(r.check, /^All agree: electorate [\d,]+ \(.+\)\.$/, r.file);
  }
});

test('PRET-02 47 contests that held no electorate have it: 14 from the register in force, 21 from the last count before, 12 boroughs of 1830', () => {
  const fills = rows.filter((r) => ['fills', 'last', 'entitled'].includes(r.use));
  assert.deepEqual(['fills', 'last', 'entitled'].map((u) => fills.filter((r) => r.use === u).length), [14, 21, 12]);
  assert.deepEqual(inBatch(JSON.parse(read(FIXES))), own.map(fill));
  for (const r of fills.map(fill)) {
    const contest = JSON.parse(read(r.sourceFile));
    const cleared = earlier.some((/** @type {{ sourceFile: string }} */ e) => e.sourceFile === r.sourceFile);
    if (!cleared) assert.equal(contest.Constituency.countInfo.Total_Electorate, '', `${r.sourceFile} holds an electorate of its own`);
    // The label must survive classify.mjs, which rewrites ", 1234" as " in 1234".
    assert.doesNotMatch(String(r.operations[1]?.value), /,\s*\d{4}/, r.sourceFile);
    assert.ok(!('reason' in r), 'a figure given where there was none is not shown as corrected');
    const votes = (contest.Constituency.countGroup || []).reduce((/** @type {number} */ a, /** @type {{ Total_Votes?: string }} */ c) => a + (Number(c.Total_Votes) || 0), 0);
    assert.ok(votes <= Number(r.operations[0]?.value), `${r.sourceFile}: more votes than electors`);
  }
});

test('PRET-03 every row names a contest file, once', () => {
  assert.equal(new Set(rows.map((r) => r.contest)).size, rows.length);
  for (const r of rows) assert.ok(existsSync(new URL(`../../data/elections-source/data/elections/house-of-commons-of-the-united-kingdom/${r.contest}.json`, import.meta.url)), r.contest);
});

test('PRET-04 putting the fills in again writes the same corrections file, and a later batch after them stays', () => {
  const text = read(FIXES);
  const fills = own.map(fill);
  if (inBatch(JSON.parse(text)).length && JSON.parse(text).records.at(-1).batch === BATCH) assert.equal(withFills(text, fills), text);
  const small = '{\n  "batches": {\n    "x": "one"\n  },\n  "records": [\n    {\n      "batch": "x"\n    }\n  ]\n}\n';
  const once = withFills(small, fills);
  assert.equal(withFills(once, fills), once);
  const later = once.replace(/\n {2}\]\n\}\n$/, ',\n    {\n      "batch": "y"\n    }\n  ]\n}\n');
  assert.deepEqual(JSON.parse(withFills(later, fills)).records.map((/** @type {{ batch: string }} */ r) => r.batch), ['x', 'y', ...fills.map(() => BATCH)]);
});

test('PRET-05 Belfast in 1841 and Cork City in 1847 show the return\'s figure, and say what was shown before', () => {
  const corrections = rows.filter((r) => r.use === 'corrects');
  assert.deepEqual(corrections.map((r) => [r.contest, r.figure]), [['1841-06-29/belfast', 4234], ['1847-07-29/cork-city', 4965]]);
  for (const r of corrections.map(fill)) {
    const before = Number(JSON.parse(read(r.sourceFile)).Constituency.countInfo.Total_Electorate).toLocaleString('en-GB');
    assert.ok(r.reason?.startsWith(`The electorate was shown as ${before} (`), r.sourceFile);
    assert.equal(r.additionalSources?.length, 1);
    // The return gives the electorate and nothing else: the votes keep their own source.
    assert.deepEqual(r.figureSources, { electorate: 1 });
  }
  const walker = JSON.parse(read('data/elections/corrections/walker-1832-1880-figure-corrections.json')).records;
  assert.deepEqual(walker.filter((/** @type {{ status: string }} */ r) => r.status === 'held'), []);
});

test('PRET-06 a count that is not of the contest\'s own register shows its date, and is before the election', () => {
  for (const r of rows.filter((row) => ['last', 'entitled'].includes(row.use))) {
    const label = String(fill(r).operations[1]?.value);
    const year = Number(/(1[78]\d\d)(?=[^\d(]*\()/.exec(label.replace(/;.*?\(/, ' ('))?.[1]);
    assert.ok(year && year <= Number(r.contest.slice(0, 4)), `${r.contest}: ${label}`);
  }
});

test('PRET-07 an electorate put into an earlier correction leaves what that one says, and twice is the same as once', () => {
  assert.deepEqual(earlier.map((/** @type {{ sourceFile: string }} */ r) => r.sourceFile.slice(-40, -5)).length, 5);
  for (const record of earlier) {
    const row = given.find((r) => fileOf(r) === record.sourceFile);
    assert.ok(row);
    assert.deepEqual(joined(record, row), record);
    const at = record.figureSources.electorate;
    assert.equal(record.additionalSources[at - 2].title, fill(row).source.title);
    assert.ok(!/number of electors is not known/.test(record.reason ?? ''));
  }
});
