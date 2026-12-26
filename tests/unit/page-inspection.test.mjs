/** What the page visitor calls a fault (scripts/check/pages/inspect.mjs, npm run check:pages), and what it leaves alone. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyHeadings, inspectPage } from '../../scripts/check/pages/inspect.mjs';

const page = (main, title = 'A page') => `<html><head><title>${title}</title></head><body><main><h1>Name</h1><p>Words.</p>${main}</main><script>undefined</script></body></html>`;
const rules = (main, title) => inspectPage(page(main, title)).faults.map((f) => f.rule);

test('a sound page has no faults, and its links are handed back', () => {
  const { faults, links } = inspectPage(page('<h2>Seats</h2><h3>By year</h3><table><thead><tr><th>Year</th></tr></thead><tbody><tr><td>1921</td></tr></tbody></table><a href="/browse/parties/x?a=1&amp;b=2">X</a><a href="#more">More</a><p id="more">.</p><pre>@misc{a, author = {{Civgraph}}}</pre>'));
  assert.deepEqual([faults, links], [[], ['/browse/parties/x?a=1&b=2']]);
});

test('each fault a reader would meet is named', () => {
  assert.deepEqual(rules('<p>Born undefined</p>'), ['code-words']);
  assert.deepEqual(rules('<p>Boundaries where the entity is undefined.</p>'), [], 'the word itself, in a sentence');
  assert.deepEqual(rules('<p>{count} seats</p>'), ['code-words']);
  assert.deepEqual(rules('<p>F\ufffdile</p>'), ['mojibake']);
  assert.deepEqual(rules('<p>x</p>', ''), ['title']);
  assert.deepEqual(rules('<h1>Second</h1><p>x</p>'), ['h1']);
  assert.deepEqual(rules('<table><thead><tr><th>Year</th></tr></thead><tbody></tbody></table>'), ['empty-table']);
  assert.deepEqual(rules('<img src="" alt="">'), ['image']);
  assert.deepEqual(rules('<p id="a">x</p><p id="a">y</p>'), ['duplicate-id']);
  assert.deepEqual(rules('<a href="#gone">x</a>'), ['link-in-page']);
  assert.deepEqual(rules('<a href="/browse/persons/undefined">x</a>'), ['link']);
  assert.deepEqual(rules('<a href="/browse/persons/x"></a>'), ['link-words']);
  assert.deepEqual(rules('<section></section><section hidden></section><aside hidden><dl></dl></aside>'), ['empty-element']);
});

test('a heading is empty only with nothing before the next of its level or higher', () => {
  assert.deepEqual(emptyHeadings('<h2>One</h2><h3>Part</h3><p>x</p><h2>Two</h2><h2>Three</h2><svg></svg><h2>Four</h2>'), ['Two', 'Four']);
});
