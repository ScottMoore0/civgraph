/** Which registry entry a Browse party page takes its dates and status from (registryEntryOfPage). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { registryEntryOfPage } from '../../scripts/lib/facts-model.mjs';

test('a party page takes its dates from its own entry, or from the one party it holds', () => {
  const byId = new Map([['niup', 'party'], ['dup', 'party'], ['vanguard', 'party'], ['vanguard-1982', 'party'], ['ind-labour', 'independent-label']]
    .map(([id, type]) => [String(id), { id: String(id), type }]));
  const idOf = (/** @type {string} */ slug, /** @type {string[]} */ ids) => registryEntryOfPage(slug, ids, byId)?.id;
  assert.equal(idOf('dup', ['dup']), 'dup');
  assert.equal(idOf('dup', ['dup', 'vanguard']), 'dup');
  assert.equal(idOf('ni-unionist-party', ['niup']), 'niup');
  assert.equal(idOf('vanguard-unionist-progressive-party', ['vanguard', 'vanguard-1982']), undefined, 'two parties: neither');
  assert.equal(idOf('independent-labour', ['ind-labour']), undefined, 'a label is no party');
  assert.equal(idOf('nowhere', []), undefined);
});
