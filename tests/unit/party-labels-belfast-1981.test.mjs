/**
 * Three candidates at the Belfast council election of 20 May 1981 (w83-party-names, 29 Dec 2026).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { createPartyLabelInterpreter } from '../../scripts/lib/party-label-interpretations.mjs';

const registry = /** @type {any} */ (loadRegistry('parties'));
const resolver = createPartyResolver(registry);
const council = (/** @type {string} */ date) => ({ body: 'local-government', bodyGroup: null, date });

test('the three Belfast candidates of 20 May 1981 stand for the group their sheets print, not the party that replaced it in June', () => {
  const interpreter = createPartyLabelInterpreter(registry.labelInterpretations);
  for (const [area, name] of [['b', 'Louis Scott'], ['e', 'Samuel Doyle'], ['g', 'Samuel Millar']]) {
    const raw = JSON.parse(readFileSync(new URL(`../../data/elections-source/data/elections/local-government/1981-05-20/belfast-area-${area}.json`, import.meta.url), 'utf8'));
    interpreter.apply({ body: 'local-government', date: '1981-05-20' }, raw);
    const labels = new Set(raw.Constituency.countGroup.filter((/** @type {any} */ row) => row.candidateName === name).map((/** @type {any} */ row) => row.Party_Name));
    assert.deepEqual([...labels], ['New Ulster Political Research Group'], name);
  }
  assert.equal(resolver.resolve('New Ulster Political Research Group', council('1981-05-20')).id, 'new-ulster-political-research-group');
  assert.equal(resolver.resolve('Ulster Democratic Party', council('1981-08-27')).id, 'ulster-democratic-party');
});
