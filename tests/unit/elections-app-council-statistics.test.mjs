// The council table on a Republic local election's page (site/apps/elections/lib/council-statistics.js;
// stream w52-local-stat-rounds, owner's "1. B" of 10 Dec 2026).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { COUNCIL_STATS_TEXT, councilStatisticsHtml, turnoutSentence } from '../../site/apps/elections/lib/council-statistics.js';
import { councilStatisticsByElection } from '../../packages/core/src/council-statistics.mjs';

const doc = JSON.parse(readFileSync(new URL('../../data/elections/roi-local-department-statistics.json', import.meta.url), 'utf8'));
const byKey = councilStatisticsByElection(doc);
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = { esc, fmtInt: (/** @type {unknown} */ v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('en-IE')), fmtPct: (/** @type {unknown} */ v) => (v === null || v === undefined ? '—' : `${Number(v).toFixed(1)}%`) };
const table = (/** @type {string} */ key) => /** @type {NonNullable<ReturnType<typeof byKey.get>>} */ (byKey.get(key));

test('no statistics, no section', () => {
  assert.equal(councilStatisticsHtml(null, f), '');
  assert.equal(councilStatisticsHtml(undefined, f), '');
});

test('1942: every council a row, the two with no election say so, the misprints are noted, the source is cited', () => {
  const html = councilStatisticsHtml(table('ireland-local__1942-08-19'), f);
  assert.equal((html.match(/data-council-row/g) || []).length, 31);
  assert.equal((html.match(/data-no-election/g) || []).length, 2);
  assert.match(html, /Clare<\/th><td class="num"><\/td><td colspan="2" class="el-muted">No election this year/);
  assert.equal((html.match(/data-misprint/g) || []).length, 2);
  assert.match(html, /Turnout printed as 63\.4%, which the two figures do not give: a misprint\./);
  assert.match(html, /Poll \(as given\)/);
  assert.match(html, /Total as printed: county councils/);
  assert.match(html, /Department of Housing, Local Government and Heritage, <a href="https:\/\/opendata\.housing\.gov\.ie\/dataset\/3b27958a-5ffd-47a6-90ca-bb2cf735025e" rel="noopener">1942 Local Elections: Election Statistics \(spreadsheet\)<\/a>, sheet County Councils and Boroughs\./);
  assert.match(html, /Licence: <a href="https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/" rel="noopener license">CC BY-SA 4\.0<\/a>/);
  assert.match(html, new RegExp(COUNCIL_STATS_TEXT.turnoutAsGiven.replace(/[.()]/g, '\\$&')));
});

test('1967: votes cast column, three kinds of council, row notes kept', () => {
  const t = table('ireland-local__1967-06-28');
  const html = councilStatisticsHtml(t, f);
  assert.equal((html.match(/data-council-row/g) || []).length, 33);
  assert.match(html, /<th scope="col" class="num">Votes cast<\/th><th scope="col" class="num">Valid poll<\/th>/);
  assert.match(html, /Borough and urban district councils/);
  assert.match(html, /The council name is cut off in the scan/);
  assert.equal(turnoutSentence(t), COUNCIL_STATS_TEXT.turnoutVotesCast);
  assert.doesNotMatch(html, /data-misprint/);
});

test('every fixed word is in the translation sources', () => {
  const strings = readFileSync(new URL('../../data/i18n/strings/elections.txt', import.meta.url), 'utf8');
  for (const value of Object.values(COUNCIL_STATS_TEXT)) assert.ok(strings.includes(` ${value} ¦`), value);
});
