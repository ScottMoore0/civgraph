/**
 * The search apps' shared module (packages/ui/src/search-app/): the machine tables, the markup and
 * the URL-state codec the Independent PRONI Search and the Independent QUB Library Search share.
 * The DOM wiring (controller.js) is driven in the browser by tests/browser/ui-state-machines.spec.cjs
 * (PRONI) and tests/browser/qub-app.spec.cjs (QUB).
 *
 *   node --test tests/unit/search-app.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defineMachine, defineToggle } from '../../site/assets/ui/state/machine.js';
import { COPY_FLASH_STATES, DISCLOSURE_STATES, MODAL_STATES, resultsSpec, viewSpec } from '../../site/pkg/ui/src/search-app/state-machines.js';
import { copyButton, exportBar, fieldTable, pager, resultCount } from '../../site/pkg/ui/src/search-app/templates.js';
import { defaultState, differsFromDefault, parseState, serializeState } from '../../site/pkg/ui/src/search-app/url-state.js';
import { pager as proniPager, refWidget } from '../../site/pkg/ui/src/templates/proni/record-view.js';

/** Every move of a machine: allowed ones pass, every forbidden one throws. @param {import('../../packages/core/src/state-machine.mjs').Machine<string>} m */
function walkAll(m) {
  for (const from of m.states) {
    for (const to of m.states) {
      if (m.can(from, to)) m.assertTransition(from, to);
      else assert.throws(() => m.assertTransition(from, to), /is not a transition/, `${m.name}: ${from} -> ${to}`);
    }
  }
}

test('state machines: the shared tables, every forbidden move throws', () => {
  const results = defineMachine(resultsSpec('test results'));
  const view = defineMachine(viewSpec('test view', ['search', 'record']));
  const modal = defineToggle('test dialog', MODAL_STATES);
  const flash = defineToggle('test copy', COPY_FLASH_STATES);
  const disclosure = defineToggle('test disclosure', DISCLOSURE_STATES);
  for (const m of [results, view, modal, flash, disclosure]) walkAll(m);
  assert.equal(results.name, 'test results');
  assert.deepEqual([...results.states], ['idle', 'loading', 'done', 'failed']);
  assert.equal(results.can('done', 'loading'), false, 'a finished query loads nothing more');
  assert.equal(results.can('failed', 'loading'), false, 'a failed query waits for a new one');
  assert.equal(results.can('idle', 'done'), true, 'nothing to search for ends at once');
  assert.equal(view.initial, 'search');
  assert.ok(view.can('record', 'record') && view.can('search', 'record') && view.can('record', 'search'));
  assert.deepEqual([...modal.states], ['closed', 'open']);
  assert.deepEqual([...flash.states], ['idle', 'copied']);
  assert.deepEqual([...disclosure.states], ['closed', 'open']);
  results.assertPath(['loading', 'idle', 'loading', 'done', 'idle', 'loading', 'failed', 'idle']);
});

test('pager: links and disabled ends, its count, an optional First and Last', () => {
  const nav = { first: 'a', prev: 'a', next: 'c', last: 'z', position: 2, total: 26 };
  const path = (/** @type {string} */ id) => `/x/${id}`;
  const html = pager(nav, { cls: 'qs-pager', path, label: 'Results' });
  assert.match(html, /^<div class="qs-pager" role="navigation" aria-label="Results">/);
  assert.match(html, /<a class="qs-pager__btn" href="\/x\/a" data-go="\/x\/a">« First<\/a>/);
  assert.match(html, /<span class="qs-pager__count">2 of 26<\/span>/);
  assert.match(html, /Last »/);
  const inner = pager({ next: 'b', position: 1, total: 3 }, { cls: 'qs-pager', path, label: 'Results', ends: false });
  assert.doesNotMatch(inner, /First|Last/);
  assert.match(inner, /<span class="qs-pager__btn is-disabled">‹ Previous<\/span>/);
  assert.match(inner, /href="\/x\/b"/);
  assert.match(pager({}, { cls: 'p', path, label: 'L', count: () => '<b>' }), /&lt;b&gt;/, 'the count is escaped');
});

test("PRONI's markup is the shared markup with PRONI's classes", () => {
  const nav = { first: 'D1/1', prev: 'D1/1', next: 'D1/3', last: 'D1/4', position: 2, total: 4 };
  // The pager PRONI drew before the extraction, byte for byte.
  const before = `<div class="ps-pager" role="navigation" aria-label="Sibling records">
    <a class="ps-pager__btn" href="/proni/D1/1" data-go="/proni/D1/1">« First</a>
    <a class="ps-pager__btn" href="/proni/D1/1" data-go="/proni/D1/1">‹ Previous</a>
    <span class="ps-pager__count">[2 – 4]</span>
    <a class="ps-pager__btn" href="/proni/D1/3" data-go="/proni/D1/3">Next ›</a>
    <a class="ps-pager__btn" href="/proni/D1/4" data-go="/proni/D1/4">Last »</a>
  </div>`;
  assert.equal(proniPager(nav), before);
  assert.match(refWidget('A/1', true), /<button type="button" class="ps-copy" data-copy="A\/1" title="Copy reference to clipboard" aria-label="Copy PRONI reference to clipboard">⧉ Copy<\/button>/);
});

test('fieldTable: rows as row headers; empty rows kept or dropped', () => {
  const rows = /** @type {Array<[string, string]>} */ ([['Title', 'A &amp; B'], ['Notes', '']]);
  assert.equal(fieldTable(rows, { cls: 't' }), '<table class="t"><tbody><tr><th scope="row">Title</th><td>A &amp; B</td></tr><tr><th scope="row">Notes</th><td></td></tr></tbody></table>');
  assert.equal(fieldTable(rows, { cls: 't', keepEmpty: false, id: 'sec' }), '<table class="t" id="sec"><tbody><tr><th scope="row">Title</th><td>A &amp; B</td></tr></tbody></table>');
  assert.equal(fieldTable([['Notes', '']], { cls: 't', keepEmpty: false }), '', 'a table with no field is not drawn');
});

test('copyButton, exportBar and resultCount', () => {
  assert.equal(copyButton({ cls: 'c', value: 'a"b', label: 'Copy', title: 'T', aria: 'A' }),
    '<button type="button" class="c" data-copy="a&quot;b" title="T" aria-label="A">Copy</button>');
  const bar = exportBar({ cls: 'qs-export', buttonCls: 'qs-btn', resultsId: 'exportResults', resultsLabel: 'Export results', allId: 'exportAll', allLabel: 'Export all', allHref: 'https://archive.org/x', note: 'Note & more' });
  assert.match(bar, /<button type="button" id="exportResults" class="qs-btn" disabled>Export results<\/button>/);
  assert.match(bar, /<a id="exportAll" class="qs-btn" href="https:\/\/archive.org\/x" target="_blank" rel="noopener">Export all<\/a>/);
  assert.match(bar, /Note &amp; more/);
  const fmt = (/** @type {number} */ n) => n.toLocaleString('en-GB');
  assert.equal(resultCount(0, { fmt }), 'No matching records.');
  assert.equal(resultCount(1, { fmt }), '1 result');
  assert.equal(resultCount(12345, { fmt }), '12,345 results');
  assert.equal(resultCount(10000, { fmt, capped: true }), 'More than 10,000 results');
  assert.equal(resultCount(2, { fmt, noun: ['record', 'records'] }), '2 records');
});

test('URL state: parse clamps, serialise leaves defaults out, the round trip holds', () => {
  const fields = /** @type {import('../../packages/ui/src/search-app/url-state.js').UrlFields} */ ({
    q: { kind: 'text', param: 'q', max: 10 },
    tags: { kind: 'list', param: 'tag', values: ['A', 'B', 'C'], upper: true },
    from: { kind: 'year', param: 'from' },
    sort: { kind: 'enum', param: 'sort', values: ['relevance', 'year'], default: 'relevance' },
  });
  assert.deepEqual(defaultState(fields), { q: '', tags: [], from: '', sort: 'relevance' });
  const s = parseState(fields, '?q=%20belfast%20maps%20and%20more&tag=c,a,x,a&from=19x&sort=nope');
  assert.deepEqual(s, { q: 'belfast ma', tags: ['A', 'C'], from: '', sort: 'relevance' });
  assert.equal(serializeState(fields, s), '?q=belfast+ma&tag=A%2CC');
  assert.equal(serializeState(fields, defaultState(fields)), '');
  const full = { q: 'x', tags: ['B'], from: '1900', sort: 'year' };
  assert.deepEqual(parseState(fields, serializeState(fields, full)), full);
  assert.equal(serializeState(fields, full, ['q', 'sort']), '?q=x&sort=year');
  assert.equal(differsFromDefault(fields, full, ['tags']), true);
  assert.equal(differsFromDefault(fields, { ...full, tags: [] }, ['tags']), false);
});
