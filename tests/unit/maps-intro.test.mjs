/**
 * The Maps page's introduction: Phelim Birch's words, word for word, in the page; its close button
 * hides it for good (owner, 23 Dec 2026, item 1h).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAPS_INTRO_KEY, setupMapsIntro } from '../../packages/map/src/ui/maps-intro.js';

const PHELIM = 'This is our collection of maps organised by format and category. Use the search bar below to search the entire collection or browse/filter the categories below that. Each map has a description and details page to find more information, and series of chronological maps have a comparison tool to view changes made over time. The section on the right is for viewing maps, and you can view as many as you want simultaneously.';

test('the Maps page carries his introduction word for word, above the search row, in place of the old line', () => {
  for (const file of ['site/maps/index.template.html', 'site/maps/index.html']) {
    const html = readFileSync(file, 'utf8');
    const intro = /<div class="maps-intro" id="mapsIntro">\s*<p class="maps-intro__text">([^<]*)<\/p>/.exec(html);
    assert.equal(intro?.[1], PHELIM, file);
    assert.ok(html.indexOf('id="mapsIntro"') < html.indexOf('id="searchInput"'), `${file}: above the search bar`);
    assert.doesNotMatch(html, /Civgraph's collection of maps\./, `${file}: the old line is gone`);
    assert.match(html, /id="mapsIntroClose"[^>]*aria-label="Hide this introduction"/);
  }
});

/** A page of the three elements, and a storage. */
function page(/** @type {Record<string, string>} */ stored = {}) {
  const els = /** @type {Record<string, any>} */ ({});
  for (const id of ['mapsIntro', 'mapsIntroClose', 'searchInput']) {
    els[id] = { hidden: false, focused: false, listeners: /** @type {Function[]} */ ([]), addEventListener(/** @type {string} */ _type, /** @type {Function} */ fn) { this.listeners.push(fn); }, focus() { this.focused = true; } };
  }
  const storage = { data: { ...stored }, getItem(/** @type {string} */ k) { return this.data[k] ?? null; }, setItem(/** @type {string} */ k, /** @type {string} */ v) { this.data[k] = v; } };
  return { doc: { getElementById: (/** @type {string} */ id) => els[id] || null }, els, storage };
}

test('it shows until closed; closing hides it, moves to the search bar, and is remembered', () => {
  const { doc, els, storage } = page();
  assert.equal(setupMapsIntro(/** @type {any} */ (doc), storage), true);
  assert.equal(els['mapsIntro'].hidden, false);
  els['mapsIntroClose'].listeners[0]();
  assert.equal(els['mapsIntro'].hidden, true);
  assert.equal(els['searchInput'].focused, true);
  assert.equal(storage.data[MAPS_INTRO_KEY], '1');
  const again = page(storage.data);
  assert.equal(setupMapsIntro(/** @type {any} */ (again.doc), again.storage), false);
  assert.equal(again.els['mapsIntro'].hidden, true);
});

test('without storage it still closes, for this visit', () => {
  const { doc, els } = page();
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(setupMapsIntro(/** @type {any} */ (doc), broken), true);
  els['mapsIntroClose'].listeners[0]();
  assert.equal(els['mapsIntro'].hidden, true);
  assert.equal(setupMapsIntro(/** @type {any} */ ({ getElementById: () => null }), null), false);
});
