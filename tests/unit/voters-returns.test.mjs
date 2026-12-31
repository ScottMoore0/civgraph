// The number who voted at 98 Irish contests of 1831 to 1859 (stream w72-papers; owner, 27 Dec 2026).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { addedNote, withCorrections } from '../../scripts/lib/provenance-order.mjs';
import { BATCH, fault, fits, record, votersOf } from '../../scripts/ingest/parliamentary-papers/import-voters.mjs';

const read = (/** @type {string} */ file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const rows = votersOf(read('scripts/ingest/parliamentary-papers/voters-returns.csv'));
const fixes = /** @type {{ batch: string, sourceFile: string }[]} */ (JSON.parse(read('data/elections/corrections/source-checked-fixes.json')).records);

test('VOTE-01 the corrections file holds these 98 records and nothing else of the batch', () => {
  assert.equal(rows.length, 98);
  assert.deepEqual(fixes.filter((r) => r.batch === BATCH), rows.map(record));
});

test('VOTE-02 every figure fits the votes its contest holds, and no other batch corrects the contest', () => {
  const others = new Set(fixes.filter((r) => r.batch !== BATCH).map((r) => r.sourceFile));
  assert.deepEqual(rows.map((r) => fault(r, others)).filter(Boolean), []);
});

test('VOTE-03 a figure that cannot be right is refused', () => {
  assert.equal(fits(100, [60, 40], 1), true);
  assert.equal(fits(101, [60, 40], 1), false);
  assert.equal(fits(99, [100, 90, 10], 2), false);
  assert.equal(fits(100, [100, 90, 10], 2), true);
});

test('VOTE-04 the source line says the total poll was added: beside the electorate at 18 contests of 1832, alone at the other 80', () => {
  const cited = /** @type {{ file: string, url: string, title: string, check: string }[]} */ (JSON.parse(read('data/elections/web-checked-sources.json')).records);
  const lines = rows.map((row) => {
    const { source, category } = record(row);
    assert.equal(category, 'total-poll-added');
    const papers = cited.filter((c) => c.file === `house-of-commons-of-the-united-kingdom/${row.contest}.json` && c.url === source.url);
    for (const p of papers) assert.equal(p.title, source.title);
    const out = withCorrections(/** @type {import('../../scripts/lib/provenance-order.mjs').Cited[]} */ (papers), [{ ...source, check: addedNote('total poll'), added: 'total poll' }]);
    assert.equal(out.length, 1);
    return out[0]?.check ?? '';
  });
  assert.equal(lines.filter((l) => l === 'Total poll added from it.').length, 80);
  assert.equal(lines.filter((l) => /^All agree: electorate [\d,]+ \(electors registered at the general election of December 1832[^)]*\); total poll added from it\.$/.test(l)).length, 18);
});
