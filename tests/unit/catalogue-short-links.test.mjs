// The IDs of Phelim Birch's document as short addresses and file names (owner, 26 Dec 2026):
// /maps/provinces-current opens that map, and its file downloads as provinces-current.fgb.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { matchRedirect, parseRedirects } from '../../scripts/lib/pages-redirects.mjs';
import { shortLinks, withShortLinks } from '../../scripts/build/catalogue/short-links.mjs';
import { shortIds } from '../../scripts/build/catalogue/map-details.mjs';
import { CDN_BASE, namedDownload } from '@civgraph/map/cdn-url.js';

const catalogue = JSON.parse(readFileSync('data/catalogue/catalogue.json', 'utf8'));
const redirects = readFileSync('site/_redirects', 'utf8');

test('every ID opens its row or map, with and without a final slash', () => {
  const rules = parseRedirects(redirects);
  const links = shortLinks(catalogue.series, catalogue.maps);
  assert.ok(links.length > 80, `${links.length} short addresses`);
  assert.equal(new Set(links.map(([id]) => id)).size, links.length, 'no ID is used twice');
  for (const [id, to] of links) {
    for (const from of [`/maps/${id}`, `/maps/${id}/`]) {
      const hit = matchRedirect(rules, from);
      assert.equal(hit?.location, to, from);
      assert.equal(hit?.status, 302, from);
    }
    assert.ok(!existsSync(`site/maps/${id}`), `${id} is no page of the site`);
  }
  assert.equal(matchRedirect(rules, '/maps/provinces-current')?.location, '/maps/#layers=provinces-1955&cat=series/counties-provinces/provinces-1955');
  // As built: the block is what the catalogue makes it.
  assert.equal(withShortLinks(redirects, links), redirects);
});

test('the block stays above every splat rule and never takes an address in use', () => {
  const file = '/a /b 301\n# <short-links>\n# </short-links>\n/maps/places /maps/#cat=places 302\n/x/* /y 301\n';
  assert.match(withShortLinks(file, [['counties', '/maps/#cat=series/c']]), /^\/maps\/counties\/\s+\/maps\/#cat=series\/c {2}302$/m);
  assert.throws(() => withShortLinks(file, [['places', '/maps/#cat=series/p']]), /already a rule/);
  assert.throws(() => withShortLinks(`/x/* /y 301\n${file}`, []), /above every splat/);
  assert.throws(() => withShortLinks('/a /b 301\n', []), /no # <short-links> block/);
});

test('a list\'s ID goes to the row, its map or the version it is for', () => {
  const list = (/** @type {string} */ id, more = {}) => ({ fields: { id, ...more } });
  const out = shortIds({
    row: { details: [list('counties', { dates: '1915-present' }), { ...list('counties-20m'), map: 'b' }] },
    members: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    headings: { a: { details: [list('counties-current')] }, c: { details: [list('?')] } },
  });
  assert.equal(out.row, 'counties');
  assert.deepEqual([...out.maps], [['b', 'counties-20m'], ['a', 'counties-current']]);
});

test('a file is downloaded under its map\'s ID from the site\'s own route; any other keeps its address', () => {
  const url = `${CDN_BASE}/data/maps/baronies-parishes/Provinces_1955.fgb`;
  assert.deepEqual(namedDownload(url, 'provinces-current'), { url: '/data/maps/baronies-parishes/Provinces_1955.fgb?name=provinces-current', filename: 'provinces-current.fgb' });
  assert.deepEqual(namedDownload(url, undefined), { url, filename: 'Provinces_1955.fgb' });
  const elsewhere = 'https://example.org/data/x.geojson';
  assert.deepEqual(namedDownload(elsewhere, 'provinces-current'), { url: elsewhere, filename: 'x.geojson' });
});
