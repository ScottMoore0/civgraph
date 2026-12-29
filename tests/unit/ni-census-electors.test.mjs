// Electors at uncontested elections in Northern Ireland, from the censuses of 1937 and 1951 (28 Dec 2026).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (/** @type {string} */ file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const BATCH = 'ni-census-electors-2026-12-28';
const records = read('data/elections/corrections/source-checked-fixes.json').records.filter((/** @type {{ batch: string, alsoBatches?: string[] }} */ r) => r.batch === BATCH || r.alsoBatches?.includes(BATCH));
/** @param {{ operations: Array<{ path?: string, value?: string }> }} r @param {string} path */
const set = (r, path) => r.operations.find((o) => o.path === path)?.value ?? '';

test('NICE-01 eleven elections without a poll or an electorate are given the register then in force', () => {
  assert.equal(records.length, 11);
  for (const r of records) {
    const date = /\/(\d{4}-\d\d-\d\d)\//.exec(r.sourceFile)?.[1] ?? '';
    const info = read(r.sourceFile).Constituency.countInfo;
    assert.equal(info.Total_Electorate, '', r.sourceFile);
    assert.equal(info.Total_Poll, '', r.sourceFile);
    assert.match(set(r, 'Constituency.countInfo.Total_Electorate'), /^\d{5}$/);
    const label = set(r, 'electorateSource');
    // The register of December 1936 ran to December 1937; Stormont's of April 1949 to April 1952; Westminster's of April 1951 to April 1952.
    const [from, to] = label.includes('December 1936') ? ['1936-12', '1937-12'] : label.includes('1 April 1949') ? ['1949-04', '1952-04'] : ['1951-04', '1952-04'];
    assert.ok(date > from && date < to, `${r.sourceFile}: ${label}`);
    assert.equal(label.includes('1 April 1951'), r.sourceFile.includes('united-kingdom'), label);
  }
});

test('NICE-02 a correction that was there keeps what it said and its own source first', () => {
  const [kept] = records.filter((/** @type {{ batch: string }} */ r) => r.batch !== BATCH);
  assert.match(kept.sourceFile, /1937-04-02\/belfast-ballynafeigh/);
  assert.equal(kept.operations[0].set.candidateName, 'Frederick Thompson');
  assert.equal(kept.additionalSources[kept.figureSources.electorate - 2].title.includes('Census of Population'), true);
});
