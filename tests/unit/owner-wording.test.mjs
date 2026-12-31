// The owner's sign-off of the site's wording (packages/core/src/owner-wording.mjs,
// data/owner-wording.json; w62-1901-cork, 22 Dec 2026): a draft, a changed text or a missing one
// stops the publish; an approved text as it stands does not.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { codeLabel, notePart, ordersText, pageText, shownNames, unregisteredNames, unregisteredWords, wordingList, wordingRefusals } from '@civgraph/core/owner-wording.mjs';

const texts = new Map([['i18n:a', 'One.'], ['i18n:b', 'Two.'], ['data-entry:x:legendNote', 'Two.'], ['data-entry:y:legendNote', 'Two, changed.']]);
const textAt = (/** @type {string} */ place) => texts.get(place) ?? null;

test('a draft, a changed text, places that differ and a missing place each refuse; an approved text does not', () => {
  const refusals = wordingRefusals({ schemaVersion: 1, items: [
    { id: 'draft', status: 'draft', at: ['i18n:a'] },
    { id: 'approved', status: 'approved', at: ['i18n:b', 'data-entry:x:legendNote'], approved: { on: '2026-12-23', text: 'Two.' } },
    { id: 'changed', status: 'approved', at: ['i18n:a'], approved: { on: '2026-12-23', text: 'One' } },
    { id: 'differ', status: 'approved', at: ['i18n:b', 'data-entry:y:legendNote'], approved: { on: '2026-12-23', text: 'Two.' } },
    { id: 'missing', status: 'draft', at: ['i18n:nowhere'] },
    { id: 'unused', status: 'draft', at: [] },
  ] }, textAt);
  assert.deepEqual(refusals, [
    'draft: a draft the owner has not approved: "One."',
    'changed: changed since the owner approved it',
    'differ: its places hold 2 different texts',
    'missing: no text at i18n:nowhere',
    'unused: used nowhere (at is empty)',
  ]);
  assert.deepEqual(wordingList({ schemaVersion: 1, items: [{ id: 'draft', status: 'draft', at: ['i18n:a'] }] }, textAt), [{ id: 'draft', status: 'draft', at: ['i18n:a'], text: 'One.' }]);
});

test('a part of a term\'s note is found by its first words, and a label only as a whole label of the page\'s code', () => {
  assert.equal(notePart('In place of: A B; Disqualified: reason not given', 'Disqualified'), 'Disqualified: reason not given');
  assert.deepEqual([notePart('In place of: A B', 'Disqualified'), notePart(undefined, 'Disqualified')], [null, null]);
  assert.equal(notePart('Mayor, elected 21 April 1658 · Put out of office: February 1659', 'Put out'), 'Put out of office: February 1659');
  assert.deepEqual([notePart('Sheriff, elected 1649 (refused)', '(refused'), notePart('Sheriff, elected 1649 (refused)', '(excused'), notePart('Sheriff, elected 1649', '(')], ['(refused)', null, null]);
  const code = "return x ? 'Commissioner, not named in the source' : html`<small>(abolished)</small>`;";
  assert.deepEqual([codeLabel(code, 'Commissioner, not named in the source'), codeLabel(code, '(abolished)')], ['Commissioner, not named in the source', '(abolished)']);
  assert.deepEqual([codeLabel(code, 'Commissioner'), codeLabel(code, 'Until')], [null, null]);
});

test('data under a pattern: every line must fit an approved pattern, no blank may hold a sentence, and a listed blank takes only its words', () => {
  const lines = new Map([['p:ok', 'Labour Party spokesperson on Marine\nA & B junior spokesperson on Co. Mayo, islands'], ['p:other', 'Labour Party speaker on Marine'], ['p:sentence', 'X spokesperson on Marine. He was good'], ['p:quote', 'Killeter | He said so. Then he left.']]);
  const at = (/** @type {string} */ place) => lines.get(place) ?? null;
  const words = '{party} {post} on {subject}';
  /** @param {string} status @param {string} place @param {string[]} [fits] */
  const run = (status, place, fits = ['s']) => wordingRefusals({ schemaVersion: 1, patterns: [
    /** @type {any} */ ({ id: 's', status, words, blanks: { post: ['spokesperson', 'junior spokesperson'] }, ...(status === 'approved' ? { approved: { on: '2026-12-28', text: words } } : {}) }),
    { id: 'q', status: 'approved', words: '{area} | {passage}', approved: { on: '2026-12-28', text: '{area} | {passage}' } },
  ], items: [{ id: 'x', status: 'fitted', at: [place], fits }] }, at);
  assert.deepEqual(run('approved', 'p:ok'), []);
  assert.deepEqual(run('draft', 'p:ok'), [`pattern s: a draft the owner has not approved: "${words}"`, 'x: waits for pattern s']);
  assert.deepEqual(run('approved', 'p:other'), ['x: fits no approved pattern: "Labour Party speaker on Marine"']);
  assert.equal(run('approved', 'p:sentence').length, 1);
  assert.deepEqual(run('approved', 'p:quote', ['q']), []);
  assert.deepEqual(run('approved', 'p:none'), ['x: no text at p:none']);
  assert.deepEqual(run('approved', 'p:ok', []), ['x: names no pattern']);
});

test('a label in use already passes only while it is the label it says, and no draft holds that one', () => {
  /** @param {string} from @param {any} [other] */
  const run = (from, other = { id: 'two', status: 'approved', at: ['i18n:b'], approved: { on: '2026-12-23', text: 'Two.' } }) => wordingRefusals({ schemaVersion: 1, items: [other, { id: 'x', status: 'reused', at: ['data-entry:x:legendNote'], from }] }, textAt);
  assert.deepEqual(run('item:two'), []);
  assert.deepEqual(run('i18n:b'), []);
  assert.deepEqual(run('i18n:a'), ['x: "Two." is not the label at i18n:a']);
  assert.deepEqual(run('item:none'), ['x: item:none is not approved']);
  assert.equal(run('i18n:b', { id: 'two', status: 'draft', at: ['i18n:b'] }).length, 2);
});

test('the register finds every place it names, and refuses the publish while any of them is a draft', () => {
  const register = JSON.parse(readFileSync(new URL('../../data/owner-wording.json', import.meta.url), 'utf8'));
  assert.ok(register.items.length >= 11);
  let out = '';
  try {
    execFileSync(process.execPath, ['scripts/check/rules/owner-wording.mjs'], { cwd: new URL('../../', import.meta.url), encoding: 'utf8', stdio: 'pipe' });
  } catch (error) { out = String(/** @type {{ stderr?: string }} */ (error).stderr || ''); }
  assert.doesNotMatch(out, /no text at|different texts|used nowhere/);
  // A draft is refused; an approved text, or a note made from approved patterns ("generated"), is not.
  if (register.items.some((/** @type {{ status: string }} */ i) => i.status === 'draft')) assert.match(out, /stop the publish/);
  else assert.equal(out, '');
});

test("a map's name that is new, or not the one it had, is refused until it is on the register", () => {
  const baseline = { statistics: { old: 'Old', renamed: 'Before' }, maps: { county: 'Counties' } };
  const names = shownNames(
    [{ id: 'old', name: 'Old' }, { id: 'renamed', name: 'After' }, { id: 'new', name: 'New' }, { id: 'draft', name: 'Draft' }, { id: 'unseen', name: 'Unseen', hidden: true }, { id: 'constructor', name: 'Odd' }],
    [{ id: 'county', name: 'Counties' }, { id: 'old', name: 'Old' }, { id: 'ward', name: 'Wards' }],
  );
  const register = { schemaVersion: 1, items: [{ id: 'd', status: /** @type {const} */ ('draft'), at: ['data-entry:draft:name', 'map-name:ward'] }] };
  assert.deepEqual(unregisteredNames(register, names, baseline), [
    'data-entry:renamed:name: a name not on the register: "After"',
    'data-entry:new:name: a name not on the register: "New"',
    'data-entry:constructor:name: a name not on the register: "Odd"',
    'map-name:old: a name not on the register: "Old"',
  ]);
});

test('every name the site shows is on the register or was published before 28 December 2026, and that list only shrinks', () => {
  const read = (/** @type {string} */ file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
  const baseline = read('config/live-wording-baseline.json');
  const names = shownNames(read('data/database/data-entries.json').dataEntries, read('data/database/maps.json').maps);
  assert.ok(names.length > 3000);
  assert.deepEqual(unregisteredNames(read('data/owner-wording.json'), names, baseline), []);
  assert.ok(Object.keys(baseline.statistics).length <= 2707 && Object.keys(baseline.maps).length <= 984);
  // The check itself asks: a register with nothing on it leaves the new names of the census maps refused.
  assert.match(readFileSync(new URL('../../scripts/check/rules/owner-wording.mjs', import.meta.url), 'utf8'), /unregisteredNames\(register, shownNames\(entries\.values\(\), maps\.values\(\)\), baseline\)/);
});

test('a topic, legend note or value label in new words is refused until it is on the register', () => {
  const baseline = { words: { topicLabel: ['Religion'], legendNote: ['Some towns grew.'], valueLabel: ['Catholic (%)'] } };
  const statistics = [
    // Words the site had already may go on another map; words it had only as another field may not.
    { id: 'same', topicLabel: 'Religion', legendNote: 'Some towns grew.', valueLabel: 'Catholic (%)' },
    { id: 'new', topicLabel: 'Religion (early)', legendNote: 'Some towns shrank.', valueLabel: 'Religion' },
    { id: 'listed', topicLabel: 'Rooms', valueLabel: 'Rooms' },
    { id: 'unseen', topicLabel: 'Unseen', hidden: true },
    { id: 'none', legendNote: '' },
  ];
  const register = { schemaVersion: 1, items: [{ id: 'd', status: /** @type {const} */ ('draft'), at: ['data-entry:listed:topicLabel'] }] };
  assert.deepEqual(unregisteredWords(register, statistics, baseline), [
    'data-entry:new:topicLabel: words not on the register: "Religion (early)"',
    'data-entry:new:legendNote: words not on the register: "Some towns shrank."',
    'data-entry:new:valueLabel: words not on the register: "Religion"',
    'data-entry:listed:valueLabel: words not on the register: "Rooms"',
  ]);
});

test('every topic, legend note and value label shown is on the register or was on the site on 28 December 2026, and that list only shrinks', () => {
  const read = (/** @type {string} */ file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
  const baseline = read('config/live-wording-baseline.json');
  assert.deepEqual(unregisteredWords(read('data/owner-wording.json'), read('data/database/data-entries.json').dataEntries, baseline), []);
  for (const [field, most] of Object.entries({ topicLabel: 304, legendNote: 371, valueLabel: 142 })) assert.ok(baseline.words[field].length <= most, field);
  assert.match(readFileSync(new URL('../../scripts/check/rules/owner-wording.mjs', import.meta.url), 'utf8'), /unregisteredWords\(register, entries\.values\(\), baseline\)/);
});

test('the publish runs the check before it builds, loads or pushes anything', () => {
  const sh = readFileSync(new URL('../../scripts/publish/publish.sh', import.meta.url), 'utf8');
  const check = sh.indexOf('node scripts/check/rules/owner-wording.mjs');
  assert.ok(check > 0);
  assert.ok(check < sh.indexOf('node scripts/publish/publish-path.mjs ${REBUILD'));
  assert.match(sh.slice(check, check + 600), /aborted refused; exit 1/);
});

test('the w63-figures sentences are approved as the owner approved them (23 Dec 2026, item 1b)', () => {
  const register = JSON.parse(readFileSync(new URL('../../data/owner-wording.json', import.meta.url), 'utf8'));
  const ids = ['w63-ballot-papers-separate', 'w63-ballot-papers-issued-note', 'w63-ballot-papers-counted-as-one', 'w63-ballot-papers-search-extract'];
  for (const id of ids) {
    const item = register.items.find((/** @type {{ id: string }} */ i) => i.id === id);
    assert.equal(item?.status, 'approved', id);
    assert.equal(item.approved.on, '2026-12-23');
    assert.match(item.approved.words, /item 1b/);
  }
});

// Notes from the owner's patterns (24 Dec 2026): only exactly an approved pattern, filled from the recorded facts, passes.
const patternRegister = (/** @type {Record<string, unknown>} */ more = {}) => ({
  schemaVersion: 1,
  patterns: [
    { id: 'A', status: 'approved', approved: { on: '2026-12-24', text: 'Both figures are from the {year} census.', words: 'I approve the patterns and tables.' } },
    { id: 'C', status: 'approved', approved: { on: '2026-12-24', text: 'Some towns grew.', words: 'I approve the patterns and tables.' } },
  ],
  items: [{ id: 'note', status: 'generated', at: ['data-entry:x:legendNote'], parts: [{ pattern: 'A', facts: { year: 1936 } }, { pattern: 'C' }] }],
  ...more,
});
const keyedWords = new Map([['A', 'Both figures are from the {year} census.'], ['C', 'Some towns grew.']]);
const noteAt = (/** @type {string} */ text) => (/** @type {string} */ place) => (place === 'data-entry:x:legendNote' ? text : null);
const GOOD = 'Both figures are from the 1936 census. Some towns grew.';

test('a note from approved patterns and its facts passes', () => {
  assert.deepEqual(wordingRefusals(patternRegister(), noteAt(GOOD), { patternWords: (id) => keyedWords.get(id) ?? null }), []);
});

test('a changed pattern is refused, and the notes it writes with it', () => {
  const changed = new Map([...keyedWords, ['C', 'Some towns had grown.']]);
  assert.deepEqual(wordingRefusals(patternRegister(), noteAt('Both figures are from the 1936 census. Some towns had grown.'), { patternWords: (id) => changed.get(id) ?? null }), [
    'pattern C: changed since the owner approved it',
    'note: pattern C is not an approved pattern',
  ]);
});

test('an unknown pattern, and a pattern that is only a draft, are refused', () => {
  const register = patternRegister({ items: [{ id: 'note', status: 'generated', at: ['data-entry:x:legendNote'], parts: [{ pattern: 'Z' }] }] });
  assert.deepEqual(wordingRefusals(register, noteAt('Anything.'), { patternWords: (id) => keyedWords.get(id) ?? null }), ['note: pattern Z is not an approved pattern']);
  const drafted = patternRegister();
  drafted.patterns[1] = { id: 'C', status: 'draft' };
  assert.deepEqual(wordingRefusals(drafted, noteAt(GOOD), { patternWords: (id) => keyedWords.get(id) ?? null }), [
    'pattern C: a draft the owner has not approved: "Some towns grew."',
    'note: pattern C is not an approved pattern',
  ]);
});

test('a hand-edited note, or one filled with other facts, is refused', () => {
  const sources = { patternWords: (/** @type {string} */ id) => keyedWords.get(id) ?? null };
  assert.deepEqual(wordingRefusals(patternRegister(), noteAt('Both figures are from the 1936 census. Some towns grew a lot.'), sources),
    ['note: the note at data-entry:x:legendNote is not its approved patterns filled from its facts']);
  assert.deepEqual(wordingRefusals(patternRegister(), noteAt('Both figures are from the 1946 census. Some towns grew.'), sources),
    ['note: the note at data-entry:x:legendNote is not its approved patterns filled from its facts']);
  assert.deepEqual(wordingRefusals(patternRegister(), () => null, sources), ['note: no text at data-entry:x:legendNote']);
});

test('a page\'s paragraph is read by its id, without its tags; a missing or repeated id reads as nothing', () => {
  assert.equal(pageText('<p id="a">One <code>file</code>\n holds it.</p><p id="b">Two</p>', 'a'), 'One file holds it.');
  assert.equal(pageText('<p id="a">One</p>', 'c'), null);
  assert.equal(pageText('<p id="a">One</p><p id="a">Two</p>', 'a'), null);
});

test("a map's orders are read as a line each and their source, and as nothing where it has none", () => {
  assert.equal(ordersText({ boundaryOrders: [{ divisions: 'County Dublin', made: '1901-10-30', purposes: [['County council elections', 'from 1902'], ['Other', 'later']] }], boundaryOrdersSource: 'Report, p. 42' }),
    'County Dublin, made 1901-10-30: County council elections from 1902; Other later\nReport, p. 42');
  assert.equal(ordersText({}), null);
  assert.equal(ordersText(undefined), null);
});
