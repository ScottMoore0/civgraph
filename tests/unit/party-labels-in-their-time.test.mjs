/**
 * A label is counted under a party that existed when it was printed (w82-missing-elections, 29 Dec 2026).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyColours, createPartyResolver } from '@civgraph/registries/party-resolver.mjs';

const registry = /** @type {any} */ (loadRegistry('parties'));
const resolver = createPartyResolver(registry);
const colourOf = createPartyColours(registry);
const council = (/** @type {string} */ date) => ({ body: 'local-government', bodyGroup: null, date });

test('United Unionist at the council elections of 1973 is a label of its own, not the coalition of 1998', () => {
  const then = resolver.resolve('United Unionist', council('1973-05-30'));
  assert.deepEqual([then.id, then.name], ['united-unionist-1973', 'United Unionist']);
  for (const date of ['2001-06-07', '2005-05-05']) assert.equal(resolver.resolve('United Unionist', council(date)).id, 'united-unionist-coalition', date);
  assert.equal(resolver.nameOf('united-unionist-coalition'), 'United Unionist Coalition');
  // The colour the owner chose for the ticket of 1973 goes with it.
  assert.equal(colourOf('united-unionist-1973', council('1973-05-30')), '#7078ec');
  assert.equal(colourOf('united-unionist-coalition', council('2001-06-07')), '#888888');
});

test('the nine candidates of 1973 are still printed United Un.', () => {
  const sheets = JSON.parse(readFileSync(new URL('../../data/elections/ni-local/declaration-sheet-wording.json', import.meta.url), 'utf8')).contests;
  const nine = Object.entries(sheets).filter(([file]) => file.includes('/1973-05-30/')).flatMap(([, contest]) => Object.values(/** @type {any} */ (contest).candidates)).filter((text) => text === 'United Un.');
  assert.equal(nine.length, 9);
});
