// A council's offices in Browse on its control page (packages/registries/src/council-offices.mjs, its browser slice,
// site/apps/elections/lib/council-offices.js and views/council-offices.js; w64-yearbooks, owner 23 Dec 2026).
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { browserCouncilOffices } from '@civgraph/registries/council-offices.mjs';
import { councilOffices } from '../../site/pkg/registries/src/browser/council-offices-facts.mjs';
import { OFFICES_TEXT, councilOfficeRows } from '../../site/apps/elections/lib/council-offices.js';
import { councilOfficesHtml } from '../../site/apps/elections/views/council-offices.js';

test('the slice is the registries\' own: posts first, committees last, no council seat', () => {
  const fresh = browserCouncilOffices(loadRegistry('offices'), loadRegistry('councils'));
  assert.deepEqual(councilOffices, fresh);
  const ards = /** @type {import('@civgraph/registries/browser/council-offices-facts.mjs').CouncilOffice[]} */ (councilOffices['ni-1973-ards']);
  assert.deepEqual(ards.slice(0, 3).map((o) => o.id), ['mayor-ards', 'deputy-mayor-ards', 'chief-executive-council-ards']);
  assert.ok(ards.slice(3).every((o) => o.kind === 'council-committee'));
  assert.ok(Object.values(councilOffices).flat().every((o) => o.kind !== 'councillor'));
});

test('an institution of three councils (Belfast) gives each council its own years', () => {
  const lordMayor = (/** @type {string} */ id) => (councilOffices[id] || []).find((o) => o.id === 'lord-mayor-belfast');
  const district = lordMayor('ni-1973-belfast');
  assert.ok(district && district.first >= 1973 && district.last <= 2014);
  assert.equal(lordMayor('ni-2014-belfast'), undefined);
});

test('the rows: linked to the office\'s page, a committee named without its council', () => {
  const rows = councilOfficeRows(councilOffices['ni-1973-ards']);
  assert.ok(rows.posts.some((r) => r.name === 'Mayor of Ards' && r.href === '/browse/offices/mayor-ards'));
  const policy = rows.committees.find((r) => r.name === 'Policy and Resources Committee');
  assert.deepEqual(policy && [policy.href, policy.years], ['/browse/offices/council-committee-ards-policy-and-resources', '2002–2004']);
  const html = councilOfficesHtml(rows);
  assert.match(html, new RegExp(`<h2 id="el-council-offices">${OFFICES_TEXT.heading}</h2>`));
  assert.equal(html.match(/<caption>/g)?.length, 2);
  assert.equal(councilOfficesHtml(councilOfficeRows(undefined)), '');
});
