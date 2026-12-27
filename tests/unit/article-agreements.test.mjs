// The academic articles whose figures for a whole election agree with the sum of its contests
// (data/elections/article-agreements.json, w64-papers): the committed list, how an election's
// articles are made of it, and the folded list the pages show.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { AGREEING_ARTICLES_HEADING, articlesByElection } from '@civgraph/core/article-agreements.mjs';
import { LINKS_TEXT, agreeingArticlesHtml } from '../../site/apps/elections/lib/links-out.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const doc = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/article-agreements.json'), 'utf8'));
const FIGURES = new Set(['candidates', 'electorate', 'figures', 'seats', 'turnout', 'valid poll', 'vote shares', 'votes']);

test('the committed list: every article is a work with a DOI, once for each election, with what agrees', () => {
  assert.ok(Object.keys(doc.elections).length > 100);
  const used = new Set();
  for (const [key, list] of Object.entries(/** @type {Record<string, { doi: string, agrees: string[], pages?: string }[]>} */ (doc.elections))) {
    assert.match(key, /^[a-z0-9-]+__\d{4}-\d{2}-\d{2}/);
    assert.equal(new Set(list.map((a) => a.doi)).size, list.length, key);
    for (const a of list) {
      used.add(a.doi);
      assert.ok(doc.works[a.doi], a.doi);
      assert.ok(a.agrees.length && a.agrees.every((f) => FIGURES.has(f)), `${key} ${a.doi}`);
      if (a.pages) assert.match(a.pages, /^pp?\. [0-9ivxlc–, ]+$/);
    }
  }
  assert.deepEqual(Object.keys(doc.works).filter((d) => !used.has(d)), []);
  for (const title of Object.values(doc.works)) {
    assert.doesNotMatch(String(title), /\bNone\b|pp\. \?|^,/);
    assert.match(String(title), /\(\d{4}\)/);
  }
});

test('an election\'s articles: by title, linked by DOI, the pages before what agrees', () => {
  const byKey = articlesByElection({
    works: { '10.1/b': "Bee, B., 'Second', Journal (1990)", '10.1/a': "Ash, A., 'First', Journal (1980)" },
    elections: { 'dail-eireann__1987-02-17': [{ doi: '10.1/b', agrees: ['seats', 'votes'], pages: 'pp. 12, 14' }, { doi: '10.1/a', agrees: ['turnout'] }], empty__1987: [] },
  });
  assert.deepEqual([...byKey.keys()], ['dail-eireann__1987-02-17']);
  assert.deepEqual(byKey.get('dail-eireann__1987-02-17'), [
    { label: "Ash, A., 'First', Journal (1980)", url: 'https://doi.org/10.1/a', note: 'turnout' },
    { label: "Bee, B., 'Second', Journal (1990)", url: 'https://doi.org/10.1/b', note: 'pp. 12, 14: seats, votes' },
  ]);
});

test('the Elections app folds the list under its count, escapes it, and shows nothing without one', () => {
  assert.equal(agreeingArticlesHtml(undefined), '');
  assert.equal(agreeingArticlesHtml([{ label: 'x', url: 'javascript:alert(1)' }]), '');
  const html = agreeingArticlesHtml([{ label: 'A <b>', url: 'https://doi.org/10.1/a', note: 'p. 3: seats' }]);
  assert.match(html, /^<details class="cg-details el-articles"><summary>[^<]+ \(1\)<\/summary>/);
  assert.match(html, /A &lt;b&gt;<\/a> <span class="el-muted">p\. 3: seats<\/span>/);
  assert.equal(LINKS_TEXT.articlesHeading, AGREEING_ARTICLES_HEADING);
});
