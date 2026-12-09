// R10 for the word counts in Lawmakers, /lawmakers/words (the Words in Parliament app at /apps/words/
// from 28 Nov to 9 Dec 2026): their interface text is keyed in
// data/i18n/strings/words.txt (en.json, with Irish drafts flagged for a fluent speaker's review in
// data/i18n/review/strings-ga.tsv), every other string the scan finds in its files is triaged
// (data, prose or code), and its numbers go through the shared formatter.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { SURFACES, TRIAGE_FILE, collect, parseTriage, unkeyed } from '../../scripts/i18n/extract-ui-strings.mjs';

const read = (/** @type {string} */ rel) => readFileSync(rel, 'utf8');
const APP = 'site/apps/lawmakers/words.js';

test('the words surface lists the app\'s files, and each exists', () => {
  assert.deepEqual(SURFACES.words, ['site/apps/lawmakers/words-view.js', APP]);
  for (const f of SURFACES.words) assert.ok(existsSync(f), f);
});

test('every string of the Words app is keyed or triaged', () => {
  const en = JSON.parse(read('site/assets/i18n/en.json')).strings || {};
  const { classes } = parseTriage(read(TRIAGE_FILE));
  const ours = collect().filter((c) => c.surfaces.includes('words'));
  // 143 on 9 Dec 2026, when the page's head (its title and share text) went with the move into Lawmakers.
  assert.ok(ours.length > 130, `${ours.length} candidates`);
  const left = unkeyed(ours, Object.values(en), new Set()).filter((c) => !classes.has(c.text)).map((c) => c.text);
  assert.deepEqual(left, [], 'key these in data/i18n/strings/words.txt or triage them');
});

test('the words strings are built, with Irish drafts flagged for review', () => {
  const en = JSON.parse(read('site/assets/i18n/en.json'));
  const ga = JSON.parse(read('site/assets/i18n/ga.json'));
  const keys = Object.keys(en.strings).filter((k) => k.startsWith('words.'));
  assert.ok(keys.length >= 110, `${keys.length} words keys`);
  // The page, a control, a chart pattern, a speakers-table pattern and a notice.
  for (const text of ['Words in parliament', 'Smoothing', '{n} uses in {size} words', 'Top speakers for {term}', 'Not in the counts:']) {
    assert.ok(keys.some((k) => en.strings[k] === text), `${text} is keyed`);
  }
  assert.equal(ga._status, 'draft');
  const undrafted = keys.filter((k) => !ga.strings[k]);
  assert.deepEqual(undrafted, [], 'every words string has an Irish draft');
  const review = read('data/i18n/review/strings-ga.tsv').split('\n').filter((l) => l.startsWith('words.'));
  assert.equal(review.length, keys.length, 'every words string is on the Irish review list');
  assert.ok(review.every((l) => /\tdraft - needs review$/.test(l)), 'each is a draft that needs review');
  // No Ulster-Scots is drafted for the app: those lines stay English.
  const sco = JSON.parse(read('site/assets/i18n/sco.json'));
  assert.deepEqual(keys.filter((k) => sco.strings[k]), []);
});

test('the app\'s numbers use the shared formatter; only the CSV and the drawing keep toFixed', () => {
  const app = read(APP);
  assert.match(app, /import \{ siteNumber, yearSpan \} from '\.\.\/\.\.\/pkg\/core\/src\/format\.js'/);
  assert.doesNotMatch(app, /toLocaleString\(|toPrecision\(/);
  // toFixed is left for machine text: the CSV's figures (4 places), SVG path coordinates (1) and
  // a bar's CSS width (0). A figure on the page goes through siteNumber.
  const fixedDigits = [...app.matchAll(/\.toFixed\((\d)\)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(fixedDigits)].sort(), ['0', '1', '4']);
});

test('the chart, which the language runtime does not walk (SVG), is put through civgraphI18n itself', () => {
  const app = read(APP);
  assert.match(app, /civgraphI18n/);
  assert.match(app, /i18n\.translate\(english\)/);
  assert.match(app, /'aria-label': summary \+/);
  assert.match(app, /addEventListener\('civgraph:langchange'/);
  // Data stays as it is: the terms, people and parties are marked for the runtime to leave alone.
  assert.match(app, /translate: 'no'/);
});
