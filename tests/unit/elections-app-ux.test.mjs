/**
 * The Elections app's speed, load failures, counts on a phone and Dáil change figures
 * (w47-elections-ux, 6 Dec 2026). Pure parts only: no network, no records build. The page as a
 * reader meets it is elections-ux.spec.cjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { candidacyRows, partyTotals } from '../../site/apps/elections/lib/candidacies.js';
import { TOOLS } from '@civgraph/core/elections-app-routes.mjs';
import { keyOfSlug } from '../../site/apps/elections/lib/format.js';
import { FAILURE_TEXT, isNetworkError } from '../../site/apps/elections/lib/lifecycle.js';
import { countSheet } from '../../site/apps/elections/lib/count.js';
import { SEAT_CHANGE_TEXT, comparedByName, seatChanges, seatsByContest, wonRow } from '../../site/apps/elections/lib/seat-change.js';
import { seatsSentence } from '../../site/apps/elections/views/seat-change.js';
import { sameNameComparison } from '../../site/pkg/registries/src/browser/election-context-facts.mjs';
import { MODULES_BLOCK, preloadLists, viewModules } from '../../scripts/lib/elections-preload.mjs';
import { expectedImports, staticGraph } from '../../scripts/lib/import-map.mjs';
import { loadLanguageStrings } from '../../scripts/i18n/bundles.mjs';
import { SOURCES as ELECTIONS_STYLE_SOURCES } from '../../scripts/build/elections-app/styles.mjs';

const read = (/** @type {string} */ p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const en = new Set(Object.values(loadLanguageStrings('en').strings));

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
  assert.equal(keyOfSlug('strabane-urban-district-council-1899'), 'strabane-urban-district-council__1899', 'a council dated to its year only');
  assert.equal(keyOfSlug('ireland-referendum-1999-06-11-recognition-for-local-government'), 'ireland-referendum__1999-06-11-recognition-for-local-government');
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
  // Every tool of the address rules is a view with a list: one without is taken for an election's name and asked for.
  for (const tool of TOOLS) assert.ok(views[tool], tool);
  const shell = new Set((views['shell'] || []).map((i) => files[i]));
  for (const [view, file] of Object.entries(of)) {
    const got = new Set((views[view] || []).map((i) => files[i]));
    for (const f of [`/apps/elections/${file}`, ...staticGraph(`/apps/elections/${file}`)]) assert.ok(got.has(f) || shell.has(f), `${view}: ${f}`);
  }
  // Only the pivot table opens DuckDB; its code is a dynamic import, never in these lists' reach.
  for (const view of ['swing', 'notional', 'compare']) assert.doesNotMatch(read(`site/apps/elections/${of[view]}`), /queryBodies|openDuckDb/, `${view} reads no extract with DuckDB`);
});

test('the page does not ask early for the summary of a staggered local year polling day (it may have none)', () => {
  const late = new RegExp(preloadLists().lateSummary);
  for (const slug of ['ireland-local-1934-11-08', 'ireland-local-1955-06-24', 'ireland-local-1960-06-23']) assert.match(slug, late);
  for (const slug of ['ireland-local-1942-08-19', 'ireland-local-1999-06-11', 'dail-eireann-1955-06-23']) assert.doesNotMatch(slug, late);
  assert.match(read('site/apps/elections/index.template.html'), /lists\.lateSummary && new RegExp\(lists\.lateSummary\)\.test\(p\[0\]\)/);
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

test('the Dáil across a boundary change: constituencies of the same name, with their seats; none invented for the rest', () => {
  const before = [{ constituency: 'Wexford', seatsByParty: { FG: 2, FF: 1 } }, { constituency: 'Laois Offaly', seatsByParty: { FF: 3 } }, { constituency: 'Dún Laoghaire', seatsByParty: { FG: 1 } }];
  const now = [{ constituency: 'Wexford', seatsByParty: { FG: 2, FF: 2 } }, { constituency: 'Laois', seatsByParty: { FF: 1 } }, { constituency: 'Dun Laoghaire', seatsByParty: { FG: 1 } }];
  const ch = seatChanges(now, seatsByContest(before), undefined, before.map((r) => r.constituency));
  assert.deepEqual(ch, { changes: [{ name: 'Wexford', seats: 4, seatsBefore: 3, gains: [['FF', 1]], losses: [] }], compared: 2, unmatched: ['Laois'], gone: ['Laois Offaly'] });
  assert.equal(seatsSentence({ constituency: 'Wexford', seatsByParty: { FG: 2, FF: 2 } }, { constituency: 'Wexford', seatsByParty: { FG: 2, FF: 1 } }), '4 seats, where there were 3. Seats won: FF +1.');
  assert.equal(seatsSentence(wonRow('W', [{ party: 'FG', elected: true }, { party: 'FF' }, { party: 'SF', elected: true }]), wonRow('W', [{ party: 'SF', elected: true }, { party: 'FG', elected: true }])), '2 seats at both elections. Each party won as many seats as before.');
  assert.equal(seatsSentence(wonRow('W', []), wonRow('W', [{ party: 'SF', elected: true }])), '', 'no winners recorded: no sentence');
});

test('only the bodies of the registry are compared by name, general elections only, and never as a notional result', () => {
  assert.deepEqual(sameNameComparison, ['dail-eireann']);
  const dail = { bodySlug: 'dail-eireann', kind: 'general' };
  assert.equal(comparedByName(dail, dail, sameNameComparison), true);
  assert.equal(comparedByName({ ...dail, kind: 'by-election' }, dail, sameNameComparison), false);
  assert.equal(comparedByName(dail, { ...dail, bodySlug: 'house-of-commons-of-the-united-kingdom' }, sameNameComparison), false);
  for (const key of /** @type {const} */ (['handsLeadSameName', 'handsCompared', 'handsSeats', 'handsSameSeats', 'handsNoneSameName', 'handsGone', 'contestSameName', 'contestSeatsSame', 'contestSeatsChanged', 'contestSeatsParties', 'contestSeatsNoChange'])) {
    assert.ok(en.has(SEAT_CHANGE_TEXT[key]), `not keyed: ${key}`);
    assert.doesNotMatch(SEAT_CHANGE_TEXT[key], /notional/i);
  }
});

test('elections stylesheet sources cover every cg-* component class used in site/apps/elections', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const collectFiles = (/** @type {string} */ dir, /** @type {string[]} */ out = []) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) collectFiles(full, out);
      else if (/\.(?:js|mjs|html|css)$/.test(entry.name) && entry.name !== 'index.html') out.push(full);
    }
    return out;
  };
  const used = new Set();
  for (const file of collectFiles(path.join(root, 'site', 'apps', 'elections'))) {
    for (const m of readFileSync(file, 'utf8').matchAll(/\bcg-[a-z0-9_-]+/g)) used.add(m[0]);
  }
  // Component classes defined by any stylesheet in packages/ui/assets/components/ must be covered
  // by ELECTIONS_STYLE_SOURCES (or base.css / site-chrome.css).
  const allComponentDefined = new Set();
  const compDir = path.join(root, 'packages', 'ui', 'assets', 'components');
  for (const name of readdirSync(compDir).filter((f) => f.endsWith('.css'))) {
    for (const m of readFileSync(path.join(compDir, name), 'utf8').matchAll(/\.(cg-[a-z0-9_-]+)/g)) {
      allComponentDefined.add(m[1]);
    }
  }
  const bundledCss = [...ELECTIONS_STYLE_SOURCES, 'packages/ui/assets/base.css', 'site/assets/site/site-chrome.css']
    .map((rel) => read(rel))
    .join('\n');
  const missing = [...used].filter((cls) => allComponentDefined.has(cls) && !bundledCss.includes(`.${cls}`));
  assert.deepEqual(missing, [], `Elections uses cg-* classes missing from build/elections.css: ${missing.join(', ')}`);
});
