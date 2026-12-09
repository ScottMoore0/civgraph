// Words in parliament's old addresses (owner, 9 Dec 2026): the app is Lawmakers' word counts now,
// and every /apps/words/ link, with any query, opens the same chart at /lawmakers/words. site/_redirects
// answers 301 there and Cloudflare Pages keeps the query; the query reads the same at the new address
// (site/apps/lawmakers/words-url-state.js). This test applies site/_redirects as Pages does (the first
// rule that matches: an exact path, or a prefix ending in /*), so a rule added above ours that caught
// these addresses, or a change of destination, fails here.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { IMPORT_MAP_PAGES } from '../../scripts/lib/import-map.mjs';
import { TEMPLATE_PAGES } from '../../scripts/lib/page-templates.mjs';
import { parseRoute } from '../../site/apps/lawmakers/route.js';
import { readWordsState, wordsQuery } from '../../site/apps/lawmakers/words-url-state.js';

const RULES = readFileSync('site/_redirects', 'utf8').split('\n')
  .map((line) => line.split('#', 1)[0].trim().split(/\s+/))
  .filter((parts) => parts.length === 3 && parts[0].startsWith('/'));

/**
 * Where Pages sends a request: the first rule that matches its path, with the request's query kept
 * when the destination has none.
 * @param {string} url a path and query
 */
function follow(url) {
  const u = new URL(url, 'https://civgraph.net');
  for (const [from, to, status] of RULES) {
    const hit = from.endsWith('/*') ? u.pathname.startsWith(from.slice(0, -1)) : u.pathname === from;
    if (!hit) continue;
    return { status: Number(status), to: to.includes('?') ? to : to + u.search };
  }
  return { status: 200, to: u.pathname + u.search };
}

// Links of the kinds people shared: a search, chambers, lines by party, Irish counts, the old
// ?lang=ga form, smoothing and years, a speakers' table, the bare page.
const OLD_LINKS = [
  '/apps/words/',
  '/apps/words',
  '/apps/words/index.html',
  '/apps/words/?q=partition',
  '/apps/words/?b=dail&q=partition',
  '/apps/words/?q=housing,partition&split=party&pb=nia',
  '/apps/words/?q=border,brexit&b=dail,seanad,nia&split=body&sm=2&from=1990&to=2020',
  '/apps/words/?q=gaeilge&speech=ga',
  '/apps/words/?q=gaeilge&lang=ga',
  '/apps/words/?q=housing&t=1&sort=rate&sb=dail&cb=seanad',
];

test('every old address answers 301 to /lawmakers/words with its query', () => {
  for (const link of OLD_LINKS) {
    const { status, to } = follow(link);
    const search = new URL(link, 'https://civgraph.net').search;
    assert.equal(status, 301, link);
    assert.equal(to, `/lawmakers/words${search}`, link);
    // The new address answers with the Lawmakers app (its /lawmakers/* rewrite), which routes it to the word counts.
    const shell = follow(to);
    assert.deepEqual([shell.status, shell.to.split('?')[0]], [200, '/apps/lawmakers/'], `${to} is served by the Lawmakers app`);
    assert.deepEqual(parseRoute('/lawmakers/words', search), { view: 'words', chamber: null }, link);
  }
});

test('the chart an old link asked for is the chart the new address draws', () => {
  for (const link of OLD_LINKS) {
    const { to } = follow(link);
    const before = new URL(link, 'https://civgraph.net').search;
    const after = new URL(to, 'https://civgraph.net').search;
    // The view at /lawmakers/words reads every chamber by default, as /apps/words/ did.
    for (const runtime of [false, true]) {
      const state = readWordsState(after, null, runtime);
      assert.deepEqual(state, readWordsState(before, null, runtime), `${link} (interface runtime ${runtime})`);
      // What it then writes in the address reads back as the same chart.
      assert.deepEqual(readWordsState(wordsQuery(state, null, after, runtime), null, runtime), state, link);
    }
  }
  const s = readWordsState(new URL(follow('/apps/words/?b=dail&q=partition').to, 'https://civgraph.net').search, null, false);
  assert.deepEqual([s.q, s.b], [['partition'], ['dail']]);
});

test('nothing is built or published at /apps/words/ to answer before the redirect', () => {
  // dist/ is the tracked files and the generated pages (scripts/build/site.mjs): neither has one.
  assert.ok(!TEMPLATE_PAGES.some((p) => p.startsWith('apps/words/')));
  assert.ok(!IMPORT_MAP_PAGES.some((p) => p.startsWith('apps/words/')));
  for (const f of ['index.template.html', 'words.js', 'url-state.js', 'state-machines.js', 'parties.json']) {
    assert.equal(existsSync(`site/apps/words/${f}`), false, f);
  }
});
