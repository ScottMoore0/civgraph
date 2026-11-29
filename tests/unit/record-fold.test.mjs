/**
 * On a phone a record page's long sections start folded, the key section open (owner, 29 Nov
 * 2026): FOLD_ON_PHONES (packages/ui/src/templates/components/record.js), run here against a
 * stand-in page. The browser spec (tests/browser/browse-record-pages.spec.cjs) runs it in a real one.
 *
 *   node --test tests/unit/record-fold.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOLD_ON_PHONES, FOLD_WIDTH, recordSection } from '@civgraph/ui/templates/components/index.js';

/**
 * A stand-in page: sections (id, height, open, key, main), a screen width match and a height.
 * @param {{ id: string, height: number, open?: boolean, key?: boolean, main?: boolean, holds?: string }[]} sections
 * @param {{ phone?: boolean, innerHeight?: number, hash?: string }} [screen]
 */
function run(sections, { phone = true, innerHeight = 800, hash = '' } = {}) {
  const els = sections.map((s) => ({
    id: s.id, offsetHeight: s.height, open: s.open !== false, key: !!s.key, main: s.main !== false,
    contains: (/** @type {unknown} */ t) => t === s.id || t === s.holds,
  }));
  /** @type {string[]} */
  const queries = [];
  const record = {
    querySelector(/** @type {string} */ q) {
      queries.push(q);
      if (q === 'details.cg-record-section[data-key]') return els.find((e) => e.key) || null;
      if (q === '.cg-record__main details.cg-record-section') return els.find((e) => e.main) || null;
      return null;
    },
    querySelectorAll(/** @type {string} */ q) {
      assert.equal(q, 'details.cg-record-section[open]');
      return els.filter((e) => e.open);
    },
  };
  const document = {
    querySelector: (/** @type {string} */ q) => (q === '.cg-record' ? record : null),
    getElementById: (/** @type {string} */ id) => (els.some((e) => e.id === id) || sections.some((s) => s.holds === id) ? id : null),
  };
  const window = {
    innerHeight,
    location: { hash },
    matchMedia: (/** @type {string} */ q) => ({ matches: phone && q === `(max-width: ${FOLD_WIDTH})` }),
  };
  const code = FOLD_ON_PHONES.replace(/^<script>/, '').replace(/<\/script>$/, '');
  new Function('window', 'document', code)(window, document);
  return Object.fromEntries(els.map((e) => [e.id, e.open]));
}

test('on a phone each long section folds; the first of the main column stays open', () => {
  assert.deepEqual(run([
    { id: 'career', height: 2000 },
    { id: 'offices', height: 300 },
    { id: 'votes', height: 5000 },
    { id: 'statements', height: 900, main: false },
  ]), { career: true, offices: true, votes: false, statements: false });
});

test('a section marked as the key stays open instead of the first', () => {
  assert.deepEqual(run([
    { id: 'description', height: 900 },
    { id: 'result', height: 3000, key: true },
    { id: 'sources', height: 1200 },
  ]), { description: false, result: true, sources: false });
});

test('the section the address points into stays open; a folded section stays folded', () => {
  assert.deepEqual(run([
    { id: 'career', height: 2000 },
    { id: 'register', height: 3000, holds: 'interest-2' },
    { id: 'counts', height: 3000, open: false },
  ], { hash: '#interest-2' }), { career: true, register: true, counts: false });
});

test('on a wider screen nothing changes', () => {
  assert.deepEqual(run([{ id: 'career', height: 2000 }, { id: 'votes', height: 5000 }], { phone: false }), { career: true, votes: true });
});

test('the script is a classic inline script with no listener; sections carry the key mark', () => {
  assert.match(FOLD_ON_PHONES, /^<script>\(function\(\)\{.*\}\)\(\);<\/script>$/s);
  assert.doesNotMatch(FOLD_ON_PHONES, /addEventListener|setTimeout|setInterval/);
  assert.match(String(recordSection({ id: 'result', title: 'Result', key: true, body: 'x' })), /<details class="cg-record-section" id="result" open data-key>/);
  assert.doesNotMatch(String(recordSection({ id: 'other', title: 'Other', body: 'x' })), /data-key/);
});
