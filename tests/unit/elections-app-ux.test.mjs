/**
 * The Elections app's speed, load failures, counts on a phone and Dáil change figures
 * (w47-elections-ux, 6 Dec 2026). Pure parts only: no network, no records build. The page as a
 * reader meets it is tests/browser/elections-ux.spec.cjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { candidacyRows, partyTotals } from '../../site/apps/elections/lib/candidacies.js';
import { keyOfSlug } from '../../site/apps/elections/lib/format.js';
import { FAILURE_TEXT, isNetworkError } from '../../site/apps/elections/lib/lifecycle.js';
import { countSheet } from '../../site/apps/elections/lib/count.js';
import { MODULES_BLOCK, preloadLists, viewModules } from '../../scripts/lib/elections-preload.mjs';
import { expectedImports, staticGraph } from '../../scripts/lib/import-map.mjs';

const read = (/** @type {string} */ p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const en = new Set(Object.values(JSON.parse(read('site/assets/i18n/en.json')).strings));

test('candidacies: a row each, with the merged party, first preferences and seat', () => {
  const rows = candidacyRows({ bodySlug: 'dail-eireann', results: [{ constituency: 'Cork East', candidates: [
    { name: 'A', party: 'Labour', partyId: 'labour', partyName: 'Labour Party', firstPrefs: 100, elected: true },
    { name: 'B', party: 'Lab', partyId: 'labour', partyName: 'Labour Party', firstPrefs: 50, elected: false },
    { name: 'C', party: '', firstPrefs: null },
  ] }] });
  assert.deepEqual(rows.map((r) => [r.area, r.party, r.votes, r.seats]), [['Cork East', 'Labour Party', 100, 1], ['Cork East', 'Labour Party', 50, 0], ['Cork East', rows[2]?.party, 0, 0]]);
  assert.equal(rows[2]?.party_id, null);
  assert.deepEqual(partyTotals(rows)[0], { party: 'Labour Party', partyId: 'labour', seats: 1, votes: 150, share: 100, stood: 2 });
  assert.deepEqual(candidacyRows({}), []);
});

test('candidacies: the Seanad\'s vocational panels are left out, as in the extracts', () => {
  const rows = candidacyRows({ bodySlug: 'seanad-eireann', results: [{ constituency: 'Labour Panel', candidates: [{ name: 'A' }] }, { constituency: 'University of Dublin', candidates: [{ name: 'B' }] }] });
  assert.deepEqual(rows.map((r) => r.candidate), ['B']);
});

test('an election address gives its record key', () => {
  assert.equal(keyOfSlug('dail-eireann-2024-11-29'), 'dail-eireann__2024-11-29');
  assert.equal(keyOfSlug('no-date'), 'no-date');
});

test('a connection failure has its own words', () => {
  assert.equal(isNetworkError(new TypeError('Failed to fetch')), true);
  assert.equal(isNetworkError(new Error('HTTP 500')), false);
  assert.ok(en.has(FAILURE_TEXT.network));
});

test('the page asks for each view\'s modules together: every view, every module it imports, all in the import map', () => {
  const { views } = preloadLists();
  const files = Object.keys(expectedImports('/apps/elections/app.js'));
  const of = viewModules(read('site/apps/elections/app.js'));
  assert.ok(Object.keys(of).length >= 17, 'the VIEWS table of app.js is read');
  const shell = new Set((views['shell'] || []).map((i) => files[i]));
  for (const [view, file] of Object.entries(of)) {
    const got = new Set((views[view] || []).map((i) => files[i]));
    for (const f of [`/apps/elections/${file}`, ...staticGraph(`/apps/elections/${file}`)]) assert.ok(got.has(f) || shell.has(f), `${view}: ${f}`);
  }
  // Only the pivot table opens DuckDB; its code is a dynamic import, never in these lists' reach.
  for (const view of ['swing', 'notional', 'compare']) assert.doesNotMatch(read(`site/apps/elections/${of[view]}`), /queryBodies|openDuckDb/, `${view} reads no extract with DuckDB`);
});

test('the shell: the boot script comes first, one stylesheet, and its messages are keyed for translation', () => {
  const html = read('site/apps/elections/index.template.html');
  assert.match(html, MODULES_BLOCK);
  const boot = html.indexOf('civgraph.electionsReload');
  assert.ok(boot > 0 && boot < html.indexOf('<!-- site:head -->'), 'before any stylesheet, so it hears their failures');
  assert.doesNotMatch(html, /components\.css"|elections\/elections\.css/);
  for (const id of ['el-load-failed', 'el-load-part', 'el-load-slow']) {
    const t = new RegExp(`<template id="${id}">(.*?)</template>`).exec(html)?.[1] || '';
    assert.match(t, /data-reload/);
    for (const text of t.split(/<[^>]+>/).map((s) => s.trim()).filter(Boolean)) assert.ok(en.has(text), `not keyed: ${text}`);
  }
});

test('the printed count sheet: every count once, in parts of five, the party on the first and the outcome on the last', async () => {
  const { printedSheetHtml, stageTableHtml } = await import('../../site/apps/elections/views/contest.js');
  const totals = (/** @type {number} */ n) => Array.from({ length: 7 }, (_, i) => ({ count: i + 1, total: n + i, transfers: null }));
  const sheet = countSheet([
    { id: 'A', name: 'A', party: 'Red', firstPrefs: 100, elected: true, electedAt: 7, counts: totals(100) },
    { id: 'B', name: 'B', party: 'Blue', firstPrefs: 50, elected: false, counts: totals(50) },
  ], { quota: 107, validPoll: 150, seatsTotal: 1 });
  const heads = (/** @type {string} */ html) => (html.match(/el-stage-head/g) || []).length;
  const html = printedSheetHtml(sheet, true);
  assert.equal((html.match(/<table /g) || []).length, 2);
  assert.equal(heads(html), 7);
  assert.equal((html.match(/>Party</g) || []).length, 1);
  assert.equal((html.match(/>Outcome</g) || []).length, 1);
  assert.equal(heads(stageTableHtml(sheet, true)), 7, 'the screen has one table');
});
