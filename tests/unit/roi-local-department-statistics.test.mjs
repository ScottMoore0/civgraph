// The Department of Housing's statistics of the Republic's local elections, 1934-1967
// (data/elections/roi-local-department-statistics.json, scripts/ingest/dhlgh-local/local_statistics.py),
// the citations they give the 1942, 1950 and 1967 contests, and the Mayor of Limerick 2024 contest read
// against the Department's results volume (stream w52-housing-elections, owner approval of 10 Dec 2026).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const at = (/** @type {string} */ file) => new URL(`../../${file}`, import.meta.url);
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(at(file), 'utf8'));
const stats = json('data/elections/roi-local-department-statistics.json');
const web = json('data/elections/web-checked-sources.json');
const fixes = json('data/elections/corrections/source-checked-fixes.json');
const FIELDS = ['seats', 'electorate', 'poll', 'votesCast', 'invalid', 'validPoll'];
// Printed total less the sum of the Department's own rows (the script's KNOWN).
const KNOWN = {
  '1934 county boroughs electorate': -269646,
  '1934 county boroughs poll': -138942,
  '1942 county councils electorate': 30000,
  '1960 county councils electorate': -1,
};

test('every transcribed column sums to its printed total, but for the four known differences', () => {
  const seen = [];
  for (const round of stats.rounds) {
    for (const t of round.printedTotals.filter((/** @type {any} */ x) => x.sumOf)) {
      const rows = round.rows.filter((/** @type {any} */ r) => t.sumOf.includes(r.kind));
      for (const field of FIELDS.filter((f) => f in t)) {
        const key = `${round.year} ${t.what} ${field}`;
        const sum = rows.reduce((/** @type {number} */ s, /** @type {any} */ r) => s + (r[field] || 0), 0);
        assert.equal(t[field] - sum, KNOWN[key] ?? 0, key);
        seen.push(key);
      }
    }
    for (const r of round.rows.filter((/** @type {any} */ x) => 'votesCast' in x)) assert.equal(r.votesCast, r.invalid + r.validPoll, `${round.year} ${r.name}`);
  }
  for (const key of Object.keys(KNOWN)) assert.ok(seen.includes(key), key);
  assert.deepEqual(stats.rounds.map((/** @type {any} */ r) => r.year), [1934, 1942, 1950, 1955, 1960, 1967]);
  for (const round of stats.rounds) {
    assert.equal(round.rows.filter((/** @type {any} */ r) => r.kind === 'county').length, 27, `${round.year} county councils`);
    assert.equal(round.rows.filter((/** @type {any} */ r) => r.kind === 'county-borough').length, 4, `${round.year} county boroughs`);
    assert.equal(round.source.licence, 'CC BY-SA 4.0');
    assert.match(round.source.portalPage, /^https:\/\/opendata\.housing\.gov\.ie\/dataset\/[0-9a-f-]{36}$/);
  }
});

test('each contest of 1934 to 1967 cites the statistics for its council, never as checked', () => {
  const mine = web.records.filter((/** @type {any} */ r) => r.batch === 'w52-housing-local-stats-2026-12-10');
  const want = ['1934-06-26', '1942-08-19', '1950-09-20', '1955-06-23', '1955-06-24', '1955-06-30', '1960-06-23', '1960-06-28', '1960-06-29', '1967-06-28'].flatMap((date) => readdirSync(at(`data/elections-source/data/elections/ireland-local/${date}`))
    .filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => `ireland-local/${date}/${f}`));
  assert.deepEqual(mine.map((/** @type {any} */ r) => r.file).sort(), want.sort());
  for (const r of mine) {
    assert.equal(r.checked, false, r.file);
    assert.equal(r.scope, 'same section', r.file);
    // the portal's host, so the downloads give these contests' citations the portal's share-alike terms
    assert.equal(new URL(r.url).host, 'opendata.housing.gov.ie', r.file);
    assert.match(r.check, /^(Partly checked|Not checked): The (Department gives only|figures compared are) the totals of /, r.file);
  }
  // In 1967 the Department's typescript also gives each area's votes: no contest compared with them says it does not.
  const byArea = web.records.filter((/** @type {any} */ r) => r.batch === 'w68-results-books-2026-12-26' && r.title.startsWith('Local Elections, 1967 (typescript'));
  assert.ok(byArea.length > 90);
  for (const own of byArea) {
    const page = /page (\d+) of the file/.exec(own.title)?.[1];
    assert.match(mine.find((/** @type {any} */ r) => r.file === own.file).check, new RegExp(`each area's valid poll and votes by party are on page ${page} of the file`), own.file);
  }
  assert.ok(web.batches.some((/** @type {any} */ b) => b.id === 'w52-housing-local-stats-2026-12-10'));
});

test('Mayor of Limerick 2024: checked against the Department, electorate taken from its Table A', () => {
  const file = 'limerick-mayor/2024-06-07/limerick-city-and-county.json';
  const check = web.records.filter((/** @type {any} */ r) => r.file === file && r.batch === 'w52-housing-limerick-2026-12-10');
  assert.equal(check.length, 1);
  assert.equal(check[0].checked, true);
  assert.deepEqual(check[0].disagreements, []);
  const fix = fixes.records.filter((/** @type {any} */ r) => r.sourceFile === `data/elections-source/data/elections/${file}`);
  assert.equal(fix.length, 1);
  assert.equal(fix[0].category, 'electorate');
  assert.deepEqual(fix[0].operations, [{ op: 'set', path: 'Constituency.countInfo.Total_Electorate', value: '157672' }]);
  assert.ok(fixes.batches['w52-housing-limerick-2026-12-10']);
  // The figures on file that the Department's Table A gives too.
  const info = json(`data/elections-source/data/elections/${file}`).Constituency.countInfo;
  assert.deepEqual([info.Total_Poll, info.Spoiled, info.Valid_Poll, info.Quota], ['81668', '1923', '79745', '39873']);
});
