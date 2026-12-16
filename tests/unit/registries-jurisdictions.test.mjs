/**
 * The jurisdictions registry (data/registries/jurisdictions.json) against the literals it replaced
 * (w56-refactor T8, 16 Dec 2026), and against the other data that names a jurisdiction: the statistics'
 * entries, the election-bodies registry and the catalogue's small maps.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRegistry, REPO_ROOT, registryErrors } from '@civgraph/registries/index.mjs';
import { readParts, partFiles } from '@civgraph/registries/data-entries.mjs';
import { JURISDICTION_LABELS } from '@civgraph/registries/election-bodies.mjs';
import { ESCOPE_SHORT, SCOPE_SHORT, whereChips } from '@civgraph/map/catalogue/util.js';
import { scopeIcon } from '@civgraph/map/catalogue/scope-icons.js';
import { PLACES } from '@civgraph/map/views/statistic-choices.mjs';
import { SCOPES } from '../../site/browse/list-render.js';

const { jurisdictions } = loadRegistry('jurisdictions');

test('jurisdictions: every reader shows the words and the order it had', () => {
  assert.deepEqual(jurisdictions.map((j) => [j.id, j.name, j.short]), [['ni', 'Northern Ireland', 'NI'], ['roi', 'Republic of Ireland', 'ROI'], ['ireland', 'Ireland', 'Ireland']]);
  assert.deepEqual(SCOPE_SHORT, { 'Northern Ireland': 'NI', 'Republic of Ireland': 'ROI', Ireland: 'All-island' });
  assert.deepEqual(ESCOPE_SHORT, { 'Northern Ireland': 'NI', 'Republic of Ireland': 'ROI', Ireland: 'Pre-partition' });
  assert.deepEqual([...PLACES], ['Northern Ireland', 'Republic of Ireland', 'All Ireland']);
  assert.deepEqual(Object.entries(SCOPES).map(([name, s]) => [name, s.short, s.electionShort]), [['Northern Ireland', 'NI', 'NI'], ['Republic of Ireland', 'ROI', 'ROI'], ['Ireland', 'All-island', 'Pre-partition']]);
  assert.equal(whereChips('escope', 'electionFilter', (group, name, label, icon) => `[${group}|${name}|${label}|${icon}]`), '[escope|Northern Ireland|NI|ni][escope|Republic of Ireland|ROI|roi][escope|Ireland|Pre-partition|island]');
});

test('jurisdictions: every statistic, every election body and every small map agrees', () => {
  const ids = new Set(jurisdictions.map((j) => j.id));
  const used = new Set(readParts(REPO_ROOT).flatMap((part) => part.dataEntries.map((entry) => String(entry['jurisdiction']))));
  assert.deepEqual([...used].filter((id) => !ids.has(id)), [], 'a statistic names a jurisdiction the registry lacks');
  assert.deepEqual(Object.fromEntries(jurisdictions.map((j) => [j.body, j.name])), { ...JURISDICTION_LABELS });
  for (const { icon } of jurisdictions) assert.match(scopeIcon(icon), /^<svg /, icon);
});

test('jurisdictions: the statistics are joined in the order they were', () => {
  const names = partFiles(REPO_ROOT).map((file) => file.slice(file.lastIndexOf('/') + 1, -5));
  assert.deepEqual(names.slice(0, 4), ['existing', 'ni', 'roi', 'beyond']);
  assert.deepEqual(names.slice(4), [...names.slice(4)].sort());
});

test('jurisdictions: a repeated id or name is refused', () => {
  const twice = { ...loadRegistry('jurisdictions'), jurisdictions: [...jurisdictions, jurisdictions[0]] };
  assert.ok(registryErrors('jurisdictions', twice).some((e) => /id ni is given twice/.test(e)));
});
