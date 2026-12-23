// The owner's sign-off of the site's wording (packages/core/src/owner-wording.mjs,
// data/owner-wording.json; w62-1901-cork, 22 Dec 2026): a draft, a changed text or a missing one
// stops the publish; an approved text as it stands does not.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { wordingList, wordingRefusals } from '@civgraph/core/owner-wording.mjs';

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

test('the register finds every place it names, and refuses the publish while the w62 drafts wait', () => {
  const register = JSON.parse(readFileSync(new URL('../../data/owner-wording.json', import.meta.url), 'utf8'));
  assert.ok(register.items.length >= 11);
  let out = '';
  try {
    execFileSync(process.execPath, ['scripts/check/rules/owner-wording.mjs'], { cwd: new URL('../../', import.meta.url), encoding: 'utf8', stdio: 'pipe' });
  } catch (error) { out = String(/** @type {{ stderr?: string }} */ (error).stderr || ''); }
  assert.doesNotMatch(out, /no text at|different texts|used nowhere/);
  // While an item is a draft the check refuses: this test changes when the owner approves them all.
  if (register.items.some((/** @type {{ status: string }} */ i) => i.status !== 'approved')) assert.match(out, /stop the publish/);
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
