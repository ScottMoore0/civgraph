/**
 * On a phone a person's or a party's page gives the photo and the key dates, then the elections,
 * then the other facts (owner, 15 Dec 2026): ORDER_ON_PHONES
 * (packages/ui/src/templates/components/record.js), run here against a stand-in page. The browser
 * spec (browse-record-pages.spec.cjs) runs it in a real one.
 *
 *   node --test record-order.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOLD_WIDTH, ORDER_ON_PHONES } from '@civgraph/ui/templates/components/index.js';

/** An element of the stand-in page: its children move between parents as the DOM's do. */
class El {
  /** @param {string} id @param {El[]} [children] @param {{ key?: boolean, height?: number }} [options] */
  constructor(id, children = [], { key = false, height = 0 } = {}) {
    this.id = id;
    /** @type {El[]} */
    this.children = [];
    /** @type {El | null} */
    this.parent = null;
    this.key = key;
    this.hidden = false;
    this.offsetHeight = height;
    this.append(...children);
  }

  get firstChild() { return this.children[0] || null; }

  get nextSibling() { return this.parent?.children[this.parent.children.indexOf(this) + 1] || null; }

  hasAttribute(/** @type {string} */ name) { assert.equal(name, 'data-key'); return this.key; }

  insertBefore(/** @type {El} */ el, /** @type {El | null} */ before) {
    if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1);
    el.parent = this;
    this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, el);
  }

  append(/** @type {El[]} */ ...els) { for (const el of els) this.insertBefore(el, null); }

  prepend(/** @type {El} */ el) { if (el !== this.children[0]) this.insertBefore(el, this.children[0] || null); }
}

/**
 * The page ORDER_ON_PHONES finds: `rows` are the infobox's labels, `key` those that lead.
 * @param {{ rows: string[], key: string[], sections: string[], lead: string, photo?: boolean, leadHeight?: number, phone?: boolean }} page
 */
function run({ rows, key, sections, lead, photo = false, leadHeight = 2000, phone = true }) {
  const list = new El('dl', rows.map((r) => new El(r, [], { key: key.includes(r) })));
  const media = new El('media');
  const box = Object.assign(new El('box', [...(photo ? [media] : []), list]), {
    querySelector: (/** @type {string} */ q) => (q === 'dl' ? list : q === '.cg-infobox__media' && photo ? media : null),
  });
  const jump = new El('jump');
  const more = new El('more-facts', [new El('dl')]);
  const main = Object.assign(new El('main', [more, ...sections.map((id) => new El(id, [], { height: leadHeight }))]), { getAttribute: () => lead });
  jump.hidden = true;
  more.hidden = true;
  const grid = new El('grid', [box, jump, main]);
  const document = {
    activeElement: null,
    querySelector: (/** @type {string} */ q) => /** @type {Record<string, El>} */ ({ '.cg-record__main[data-phone-lead]': main, '.cg-record__grid>.cg-infobox': box, '.cg-record__more': jump })[q] || null,
    getElementById: (/** @type {string} */ id) => main.children.find((e) => e.id === id) || null,
  };
  /** @type {() => void} */
  let change = () => assert.fail('no listener');
  const screen = { matches: phone, addEventListener: (/** @type {string} */ type, /** @type {() => void} */ f) => { assert.equal(type, 'change'); change = f; } };
  const window = { innerHeight: 800, matchMedia: (/** @type {string} */ q) => { assert.equal(q, `(max-width: ${FOLD_WIDTH})`); return screen; } };
  new Function('window', 'document', ORDER_ON_PHONES.replace(/^<script>/, '').replace(/<\/script>$/, ''))(window, document);
  /** The page in order: each block that shows, with the facts in it. @returns {string[]} */
  const seen = () => grid.children.flatMap((b) => (b === main ? main.children : [b])).filter((b) => !b.hidden)
    .map((b) => (b === box ? `box: ${[...(photo ? ['photo'] : []), ...(list.hidden ? [] : list.children.map((r) => r.id))].join(', ')}` : b === more ? `facts: ${more.children[0]?.children.map((r) => r.id).join(', ')}` : b.id));
  return { seen, turn: (/** @type {boolean} */ toPhone) => { screen.matches = toPhone; change(); return seen(); } };
}

const PERSON = { rows: ['Born', 'Died', 'Gender', 'Contests'], key: ['Born', 'Died'], sections: ['career', 'offices'], lead: 'career', photo: true };
const PARTY = { rows: ['Short name', 'Founded', 'Status', 'Dissolved', 'Votes'], key: ['Founded', 'Dissolved'], sections: ['history', 'leaders', 'elections', 'labels'], lead: 'elections' };

test('a person: the photo and life dates, the elections, then the other facts', () => {
  assert.deepEqual(run(PERSON).seen(), ['box: photo, Born, Died', 'jump', 'career', 'facts: Gender, Contests', 'offices']);
});

test('a party: its dates, the elections ahead of the history, then the other facts', () => {
  assert.deepEqual(run(PARTY).seen(), ['box: Founded, Dissolved', 'jump', 'elections', 'facts: Short name, Status, Votes', 'history', 'leaders', 'labels']);
});

test('no dates: the photo alone, or no box at all; no link over elections that fit the screen', () => {
  assert.deepEqual(run({ ...PERSON, rows: ['Gender', 'Contests'] }).seen(), ['box: photo', 'jump', 'career', 'facts: Gender, Contests', 'offices']);
  assert.deepEqual(run({ ...PERSON, rows: ['Gender', 'Contests'], photo: false, leadHeight: 300 }).seen(), ['career', 'facts: Gender, Contests', 'offices']);
  assert.deepEqual(run({ ...PERSON, rows: ['Born'] }).seen(), ['box: photo, Born', 'career', 'offices']);
});

test('a wider screen keeps the page as the server wrote it, and gets it back when a phone is turned', () => {
  for (const page of [PERSON, PARTY, { ...PARTY, sections: ['history', 'elections'] }]) {
    const wide = run({ ...page, phone: false });
    const written = [`box: ${[...('photo' in page ? ['photo'] : []), ...page.rows].join(', ')}`, ...page.sections];
    assert.deepEqual(wide.seen(), written);
    const phone = wide.turn(true);
    assert.deepEqual(phone, run(page).seen());
    assert.deepEqual(wide.turn(false), written);
  }
});
