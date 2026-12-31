// The credits made names alone on 28 Dec 2026 (the owner's rule of 26 Dec: "names on the map, every
// source in one list on the details page; wording a licence requires is always kept"): nobody the long
// credits named may be lost. fixtures/map-credits-2026-12-28.json is those credits as they were, each
// with its maps.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { derivedFromLines, derivedFromSources, makersNamed, mapCredit } from '@civgraph/core/credits.mjs';
import { CREDIT_MAKERS } from '@civgraph/map/catalogue/util.js';
import { mapSourcesHtml } from '@civgraph/map/catalogue/view-maps.js';

/** @param {string} rel */
const read = (rel) => JSON.parse(readFileSync(rel, 'utf8'));
/** @type {Record<string, string[]>} */
const BEFORE = JSON.parse(readFileSync(new URL('fixtures/map-credits-2026-12-28.json', import.meta.url), 'utf8'));
const maps = new Map(read('data/database/maps.json').maps.map((/** @type {{ id: string }} */ m) => [m.id, m]));
const catalogue = read('data/catalogue/catalogue.json').maps;
const about = read('data/catalogue/map-about.json').maps;
/** Eurostat is no provider of ours: the lines alone name it. */
const MAKERS = [...CREDIT_MAKERS, { name: 'Eurostat', written: ['Eurostat'] }];

/** What the Details page shows of a map: its credit, and its list of sources as HTML and as text. @param {string} id */
function shown(id) {
  const m = maps.get(id);
  const rec = catalogue[id] || {};
  const derivedFrom = derivedFromLines(m.sourceCredits);
  const html = mapSourcesHtml(about[id], m.references || [], derivedFromSources(derivedFrom));
  const text = html.replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return { credit: mapCredit({ creator: rec.creator, provider: rec.provider || [m.provider].flat(), derivedFrom }, CREDIT_MAKERS), html, text };
}

test('every maker a long credit named is still in the credit or the sources, and its line is in the sources word for word', () => {
  assert.equal(Object.values(BEFORE).flat().length, 92);
  // The 16 Poor Law Union maps' credits were later updated in de8226395c (tested by poor-law-union-layers.test.mjs).
  for (const [before, ids] of Object.entries(BEFORE)) {
    const makers = makersNamed([before], MAKERS);
    assert.ok(makers.length, before);
    const lines = before.split(/; (?=(?:derived|assembled) from )/).slice(1);
    for (const id of ids) {
      if (id.startsWith('plu-')) continue;
      const { credit, text } = shown(id);
      const now = makersNamed([credit, text], MAKERS);
      for (const maker of makers) assert.ok(now.includes(maker), `${id}: ${maker} is in neither the credit "${credit}" nor the sources`);
      for (const line of lines) assert.ok(text.toLowerCase().includes(line.toLowerCase()), `${id}: "${line}" is in its sources`);
      assert.doesNotMatch(credit, /(?:derived|assembled) from/i, `${id}: names alone`);
    }
  }
});

test("a map drawn in part from XrysD's shows the name, the licence, linked, and what was changed", () => {
  const ids = Object.entries(BEFORE).filter(([credit]) => credit.includes('XrysD')).flatMap(([, list]) => list);
  assert.equal(ids.length, 55);
  for (const id of ids) {
    const { credit, html } = shown(id);
    assert.match(credit, /XrysD/, id);
    const entry = html.split('<div class="catalogue-detail__ref">').find((part) => part.includes('File:NorthernIreland1967AdminMap.png')) || '';
    assert.match(entry, />XrysD, Administrative map of Northern Ireland 1967 /, `${id}: the maker and the map`);
    assert.match(entry, /<a href="https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/"[^>]*>CC BY-SA 4\.0<\/a>/, `${id}: the licence, linked`);
    assert.match(entry, /Changed: only its Dungannon Rural District and Dungannon Urban District are used/, `${id}: what was changed`);
  }
});

test('a map that uses OSNI open data carries the Open Government Licence sentence', () => {
  const ids = Object.values(BEFORE).flat().filter((id) => shown(id).credit.includes('(OSNI)') || id === 'plu-1851');
  assert.equal(ids.length, 12);
  for (const id of ids) assert.match(maps.get(id).attribution || '', /Contains public sector information licensed under the Open Government Licence v3\.0\./, id);
});

test("a map that uses Tailte Éireann's open data carries its CC BY sentence", () => {
  const ids = Object.values(BEFORE).flat().filter((id) => shown(id).credit.includes('Tailte Éireann') || id === 'plu-1851');
  assert.equal(ids.length, 9);
  for (const id of ids) assert.match(maps.get(id).attribution || '', /Contains Irish Public Sector Data licensed under a Creative Commons Attribution 4\.0 International \(CC BY 4\.0\) licence\./, id);
});
