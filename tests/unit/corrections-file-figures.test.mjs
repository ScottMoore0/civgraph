// A figure a source-checked fix sets on the contest file's own meta (electorate, quota, total poll,
// spoiled) reaches the page even where a count sidecar supplies the counts: the sidecar writes its
// countInfo from that meta, and the page reads countInfo first (w65-nealon, 24 Dec 2026: 471 such
// figures were lost, the electorate of European 2009 South among them).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { summarizeResult } from '../../packages/core/src/election-domain.mjs';
import { applySourceCheckedFixes, applyWalkerCorrections, fileFigures, fillReplacedImport } from '../../scripts/build/election-manifest/corrections.mjs';
import { enrichDailResultWithOfficialData, enrichDailResultWithWikipediaCounts } from '../../scripts/build/election-manifest/dail.mjs';

const SOURCE = 'data/elections-source/data/elections/';
/** The summary the build makes of a contest file, as buildElectionBundle does it. @param {string} file */
function built(file) {
  const resultPath = path.resolve(SOURCE + file);
  const [bodySlug, date, name] = file.split('/');
  const entry = { bodySlug, date, key: `${bodySlug}__${date}` };
  const constituency = path.basename(name, '.json');
  const raw = fillReplacedImport(resultPath, JSON.parse(readFileSync(resultPath, 'utf8')));
  const official = enrichDailResultWithOfficialData(entry, raw, constituency);
  const counted = enrichDailResultWithWikipediaCounts(entry, resultPath, official, constituency);
  return summarizeResult(applySourceCheckedFixes(resultPath, applyWalkerCorrections(resultPath, counted)), constituency);
}

test('the figures of a fix are those it sets on meta', () => {
  assert.equal(fileFigures([{ op: 'candidate', path: 'meta.quota', value: 1 }, { op: 'set', path: 'seats', value: 3 }]), null);
  assert.deepEqual(fileFigures([{ op: 'set', path: 'meta.electorate', value: 10 }, { op: 'set', path: 'Constituency.countInfo.Quota', value: 2 }, { op: 'set', path: 'meta.quota', value: 4 }]), { electorate: 10, quota: 4 });
});

test('European 2009 South shows the electorate its correction gives', () => {
  const south = built('ireland-european/2009-06-05/south.json');
  assert.deepEqual([south.electorate, south.validPoll, south.quota], [802696, 498127, 124532]);
});

test('every figure a source-checked fix sets on meta is the figure the page shows', () => {
  const shown = { electorate: 'electorate', total_poll: 'totalPoll', spoiled: 'spoiled', valid_poll: 'validPoll', quota: 'quota' };
  // Gallagher's 110,840 is the decision for Dublin County, September 1927 (gallagher-dail-electorates.json).
  const overlaid = new Set(['dail-eireann/1927-09-15/dublin-county.json electorate']);
  const lost = [];
  let checked = 0;
  for (const record of JSON.parse(readFileSync('data/elections/corrections/source-checked-fixes.json', 'utf8')).records) {
    const figures = fileFigures(record.operations || []);
    const fields = Object.keys(shown).filter((k) => figures?.[k] != null);
    if (!fields.length || !existsSync(record.sourceFile)) continue;
    const file = record.sourceFile.replace(SOURCE, '');
    const page = built(file);
    for (const k of fields) {
      checked += 1;
      if (Number(page[shown[k]]) !== Number(figures[k]) && !overlaid.has(`${file} ${k}`)) lost.push(`${file} ${k}: ${figures[k]}, shown ${page[shown[k]]}`);
    }
  }
  assert.ok(checked > 3000, String(checked));
  assert.deepEqual(lost, []);
});

test("Nealon's Guides supply the polls of 1997 and of the European elections of 1999 and 2009", () => {
  const { records } = JSON.parse(readFileSync('data/elections/corrections/nealon-polls.json', 'utf8'));
  assert.equal(records.length, 49);
  const ids = new Set(JSON.parse(readFileSync('data/elections/walker-volumes.json', 'utf8')).volumes.map((v) => v.id));
  for (const r of records) {
    const page = built(r.sourceFile.replace(SOURCE, ''));
    assert.deepEqual([page.totalPoll, page.spoiled, page.validPoll], [r.totalPoll, r.spoilt, r.validPoll], r.sourceFile);
    assert.ok(ids.has(r.volume), r.volume);
  }
  const of1997 = records.filter((r) => r.sourceFile.includes('/1997-06-06/'));
  assert.deepEqual([of1997.length, ...['totalPoll', 'spoilt', 'validPoll', 'electorate'].map((k) => of1997.reduce((sum, r) => sum + r[k], 0))], [41, 1806932, 17947, 1788985, 2741262]);
});
