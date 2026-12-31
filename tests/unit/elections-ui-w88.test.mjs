/**
 * The Elections app's consolidated navigation, chamber colours and icons (w88-elections-ui,
 * owner-approved stages of 29 Dec 2026). Pure: the template and two small modules, no browser.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { icon } from '../../site/apps/elections/lib/icons.js';
import { chamberColour, chamberShelf } from '../../site/apps/elections/lib/chambers.js';
import { electionShelfColours, chamberBodyColours } from '@civgraph/registries/browser/colour-palettes.mjs';

const template = readFileSync(new URL('../../site/apps/elections/index.template.html', import.meta.url), 'utf8');

test('navigation: four top-level choices (home and three grouped menus), every old tab kept once', () => {
  const bar = template.match(/<nav class="cg-tabs__bar el-navbar" id="el-tools"[\s\S]*?<\/nav>/)?.[0] || '';
  assert.ok(bar, 'the app navigation is in the template');
  assert.equal((bar.match(/<details class="el-navgroup"/g) || []).length, 3, 'three grouped menus');
  assert.deepEqual([...bar.matchAll(/data-nav-group="([^"]+)"/g)].map((m) => m[1]), ['explore', 'analyse', 'data']);
  assert.match(bar, /href="\/elections\/" data-tab="home"/);
  const tabs = [...bar.matchAll(/data-tab="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...tabs].sort(), ['byelections', 'compare', 'control', 'data', 'home', 'lookup', 'map', 'methods', 'notional', 'pivot', 'records', 'swing', 'voters-religion'].sort());
  assert.equal(new Set(tabs).size, tabs.length, 'each tab once');
  for (const label of ['Explore', 'Analyse', 'Data &amp; methods']) assert.ok(bar.includes(`<span>${label}</span>`), label);
  // Only the home link sits outside a menu; the tool links live in the menus.
  const outside = bar.replace(/<details class="el-navgroup"[\s\S]*?<\/details>/g, '');
  assert.equal((outside.match(/data-tab=/g) || []).length, 1, 'one direct link (home) and the rest in menus');
});

test('icons: inline, decorative and safe; an unknown name draws nothing', () => {
  const svg = icon('ballot', { size: 18 });
  assert.match(svg, /^<svg /);
  assert.match(svg, /aria-hidden="true"/);
  assert.match(svg, /width="18"/);
  assert.match(svg, /<rect /);
  assert.equal((icon('no-such-icon') || '').includes('</svg>'), true);
  assert.equal((icon('no-such-icon').match(/<path|<rect|<circle/g) || []).length, 0);
  assert.equal(icon('"><script>alert(1)</script>').includes('<script'), false, 'a name never reaches output');
});

test('chambers: party-neutral chamber colours come from the election shelves palette', () => {
  assert.equal(electionShelfColours.dail, '#169b62');
  assert.equal(chamberBodyColours['Northern Ireland Assembly'], '#2563eb');
  assert.equal(chamberColour('dail-eireann'), electionShelfColours.dail);
  assert.equal(chamberColour('seanad-eireann'), electionShelfColours.seanad);
  assert.equal(chamberColour('house-of-commons-of-the-united-kingdom'), electionShelfColours.westminster);
  assert.equal(chamberColour('northern-ireland-assembly'), electionShelfColours['ni-devolved']);
  assert.equal(chamberColour('european-parliament'), electionShelfColours.european);
  assert.equal(chamberColour('ireland-referendum-2024-03-08-the-family'), electionShelfColours.referendum);
  assert.equal(chamberColour('ireland-president'), electionShelfColours.presidential);
  assert.equal(chamberShelf('northern-ireland-assembly'), 'ni-devolved');
  assert.equal(chamberShelf('some-unknown-body'), '');
  assert.equal(chamberColour('some-unknown-body'), 'var(--color-primary)', 'the brand navy token is the fallback');
});
