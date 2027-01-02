// R10 for the two search apps, /proni and /qub (28 Nov 2026): their interface text is keyed in
// data/i18n/strings/search.txt (en.json, with Irish drafts flagged for a fluent speaker's review
// in data/i18n/review/strings-ga.tsv), every other string the scan finds in their files is triaged
// (data, prose, part or code), and PRONI's counts go through the shared formatter.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { SURFACES, TRIAGE_FILE, collect, parseTriage, unkeyed } from '../../scripts/i18n/extract-ui-strings.mjs';
import { loadLanguageStrings } from '../../scripts/i18n/bundles.mjs';

const read = (/** @type {string} */ rel) => readFileSync(rel, 'utf8');

test('the search surface lists the apps\' files, and each exists', () => {
  const files = SURFACES.search || [];
  for (const f of ['packages/ui/search-app/controller.js', 'packages/ui/search-app/templates.js', 'site/apps/proni-search/app.js', 'site/apps/proni-search/index.html', 'site/apps/qub-catalogue/views.js', 'site/apps/qub-catalogue/index.html', 'packages/api/src/handlers/proni/shell.js', 'packages/api/src/handlers/qub/page.js']) {
    assert.ok(files.includes(f), f);
  }
  for (const f of files) assert.ok(existsSync(f), f);
});

test('every string of the search apps is keyed or triaged', () => {
  const en = loadLanguageStrings('en').strings;
  const { classes } = parseTriage(read(TRIAGE_FILE));
  const ours = collect().filter((c) => c.surfaces.includes('search'));
  assert.ok(ours.length > 100, `${ours.length} candidates`);
  const left = unkeyed(ours, Object.values(en), new Set()).filter((c) => !classes.has(c.text)).map((c) => c.text);
  assert.deepEqual(left, [], 'key these in data/i18n/strings/search.txt or triage them');
});

test('the search strings are built, with Irish drafts flagged for review', () => {
  const en = loadLanguageStrings('en');
  const ga = loadLanguageStrings('ga');
  const keys = Object.keys(en.strings).filter((k) => k.startsWith('search.'));
  assert.ok(keys.length >= 120, `${keys.length} search keys`);
  assert.equal(en.strings['search.advanced_search'], 'Advanced search ▾');
  assert.equal(ga._status, 'draft');
  const drafted = keys.filter((k) => ga.strings[k]);
  assert.ok(drafted.length >= 120, `${drafted.length} Irish drafts`);
  const review = read('data/i18n/review/strings-ga.tsv').split('\n').filter((l) => l.startsWith('search.'));
  assert.equal(review.length, keys.length, 'every search string is on the Irish review list');
  // the /libraries strings (28 Nov 2026) have no Irish draft yet: the list says UNTRANSLATED, English shown
  assert.ok(review.every((l) => /\tdraft - needs review$|\tmissing|\tUNTRANSLATED - English shown$/.test(l)), 'each is a draft or missing');
});

test('PRONI\'s counts use the shared number formatter, not a bare toLocaleString', () => {
  const app = read('site/apps/proni-search/app.js');
  assert.doesNotMatch(app, /toLocaleString\(/);
  assert.match(app, /import \{ siteNumber \} from '\.\.\/\.\.\/pkg\/core\/src\/format\.js'/);
});
