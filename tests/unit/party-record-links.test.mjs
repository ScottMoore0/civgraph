// A party beside a candidate links to the party's record, not to its wording (owner's work list,
// 26 Dec 2026): "Protestant Unionist" is the party of 1966-71 and, from 1973, a label of its own
// (George Seawright, 1985), and each must open its own page wherever the link is made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { partyPageSlug } from '@civgraph/core/party-browse-slugs.mjs';
import { partyAbbrHtml, partyAbbreviation, partyFullName, partyLabelHtml } from '@civgraph/core/party-names.mjs';
import { decodeMembers, memberEncoder } from '@civgraph/core/party-members.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { TableCellsMethods } from '../../packages/map/src/election/table-cells-methods.js';
import { leadingPartyOf } from '../../packages/map/src/entity-detail-data.mjs';
import { buildParties } from '../../scripts/build/browse-indexes/parties.mjs';
import { buildPersons } from '../../scripts/build/browse-indexes/persons.mjs';
import { stampCandidateParties } from '../../scripts/build/election-manifest/corrections.mjs';
import { idsByName, partyHref } from '../../site/apps/elections/lib/party-links.js';
import { partyChip } from '../../site/apps/elections/lib/party.js';

const NEW = 'protestant-unionist-1985';
const OLD = 'protestant-unionist';
const esc = (/** @type {string} */ s) => s;

/** @param {string} bodySlug @param {string} date @param {string} party @param {string} name @param {string} personId */
function election(bodySlug, date, party, name, personId) {
  const results = [{ constituency: 'Somewhere', seatsTotal: 1, candidates: [{ name, personId, party, firstPrefs: 100, elected: true }] }];
  stampCandidateParties(results, { bodySlug, date });
  const c = /** @type {Record<string, any>} */ (results[0]?.candidates[0]);
  const partySummary = [{ party: c['partyName'], partyId: c['partyId'], labels: [party], seats: 1, stood: 1, votes: 100 }];
  return /** @type {[string, any]} */ ([`${bodySlug}__${date}`, { key: `${bodySlug}__${date}`, body: bodySlug, date, year: Number(date.slice(0, 4)), results, partySummary }]);
}

const elections = new Map([
  election('local-government-local-government-districts', '1985-05-15', 'Protestant Unionist', 'Person One', '900001'),
  election('local-government-belfast', '1967-05-17', 'Protestant Unionist', 'Person Two', '900002'),
  election('dail-eireann', '1923-08-27', 'Republican', 'Person Three', '900003'),
  election('dail-eireann', '1922-06-16', 'Sinn Féin', 'Person Four', '900004'),
  election('local-government-local-government-districts', '1997-05-21', 'Republican', 'Person Five', '900005'),
]);
const { parties, partyNames } = buildParties(/** @type {any} */ ({ party_ids: [] }), elections);

test('every party page can be linked by its record, though another party has its every name', () => {
  assert.equal(partyNames['protestant unionist'], OLD);
  assert.ok(Object.values(partyNames).includes(NEW));
  assert.equal(partyPageSlug(partyNames, 'Protestant Unionist', { partyId: NEW }), NEW);
  assert.equal(partyPageSlug(partyNames, 'Protestant Unionist', { partyId: OLD }), OLD);
  assert.equal(partyPageSlug(partyNames, 'Protestant Unionist', { partySlug: NEW }), NEW);
  // No record, or one with no page of its own: the wording, as before. No names yet: no link.
  assert.equal(partyPageSlug(partyNames, 'Protestant Unionist'), OLD);
  assert.equal(partyPageSlug(partyNames, 'Protestant Unionist', { partyId: 'nobody' }), OLD);
  assert.equal(partyPageSlug(partyNames, 'Nobody', {}), null);
  assert.equal(partyPageSlug(null, 'Protestant Unionist', { partyId: NEW }), null);
});

test('a person\'s contest names its party page only where the wording would open another', () => {
  const { persons } = buildPersons(/** @type {any} */ (elections), parties, partyNames);
  const slugOf = (/** @type {string} */ id) => /** @type {any} */ (persons.find((p) => p.id === id))?.elections[0].partySlug;
  assert.equal(slugOf('900001'), NEW);
  assert.equal(slugOf('900002'), undefined);
  assert.equal(slugOf('900003'), 'sinn-fein');
  assert.equal(slugOf('900004'), undefined);
  assert.equal(slugOf('900005'), undefined);
});

test('Browse links a candidate by the record', async () => {
  const g = /** @type {Record<string, unknown>} */ (globalThis);
  const before = g['document'];
  if (!before) g['document'] = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {}, documentElement: { dataset: {} } };
  try {
    const { state } = await import('../../site/browse/context.js');
    const { partyLinkHtml } = await import('../../site/browse/printed-labels.js');
    /** @type {any} */ (state).partyNames = partyNames;
    assert.match(partyLinkHtml('Protestant Unionist', undefined, /** @type {any} */ ({ partyId: NEW })), /href="#\/parties\/protestant-unionist-1985"[^>]*>Protestant Unionist</);
    assert.match(partyLinkHtml('Protestant Unionist', undefined, /** @type {any} */ ({ partyId: OLD })), /href="#\/parties\/protestant-unionist"/);
    assert.match(partyLinkHtml('Republican', '<b>Republican</b>', /** @type {any} */ ({ partySlug: 'sinn-fein' })), /href="#\/parties\/sinn-fein"[^>]*><b>Republican<\/b>/);
    assert.equal(partyLinkHtml('', undefined, /** @type {any} */ ({ partyId: NEW })), '');
  } finally {
    if (!before) delete g['document'];
  }
});

test('the Elections app\'s chips link by the record, or by the same name beside one that has it', () => {
  assert.match(partyChip('Protestant Unionist', '#d46a4c', NEW), /^<span class="cg-party" data-party-id="protestant-unionist-1985">/);
  assert.match(partyChip('Protestant Unionist', '#d46a4c'), /^<span class="cg-party"><span/);
  assert.equal(partyHref('Protestant Unionist', partyNames, NEW), `/browse/parties/${NEW}`);
  assert.equal(partyHref('Protestant Unionist', partyNames), `/browse/parties/${OLD}`);
  const ids = idsByName([{ name: 'A', partyId: 'a' }, { name: 'A', partyId: null }, { name: 'B', partyId: 'b' }, { name: 'B', partyId: 'b-2' }]);
  assert.equal(ids.get('A'), 'a');
  assert.equal(ids.get('B'), null);
});

test('the map\'s tables open the record the open election counts the label under', () => {
  const manager = (/** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ date) => Object.assign(Object.create(TableCellsMethods.prototype), {
    activeBundle: { date, partySummary: [{ party: name, partyId: id, labels: ['Protestant Unionist'] }, { party: 'UUP', partyId: 'uup' }] },
  });
  const of1985 = manager(NEW, 'Protestant Unionist', '1985-05-15');
  const of1967 = manager(OLD, 'Protestant Unionist Party', '1967-05-17');
  const button = (/** @type {any} */ m) => m.renderElectionEntityButton('party', 'Protestant Unionist', m.partyLabel('Protestant Unionist'));
  assert.match(button(of1985), /data-election-entity-key="protestant-unionist-1985">Protestant Unionist<\/button>/);
  assert.match(button(of1967), /data-election-entity-key="protestant-unionist"><abbr class="party-abbr" title="Protestant Unionist Party">Prot U<\/abbr>/);
  assert.equal(of1985.partyRecordKey('Somebody Else'), 'Somebody Else');
  assert.equal(leadingPartyOf({ candidates: [{ name: 'E', party: 'Protestant Unionist', partyId: NEW, firstPrefs: 10 }] })['partyId'], NEW);
});

test('a wording that was a party\'s until a date is not spelled out as that party after it', () => {
  for (const date of [undefined, '1967-05-17', '1971-09-30', 0, 12]) assert.equal(partyFullName('Protestant Unionist', date), 'Protestant Unionist Party');
  for (const date of ['1971-10-01', '1985-05-15', '1997-05-21']) {
    assert.equal(partyFullName('Protestant Unionist', date), 'Protestant Unionist');
    assert.equal(partyAbbreviation('Protestant Unionist', date), 'Protestant Unionist');
    assert.equal(partyLabelHtml('Protestant Unionist', esc, date), 'Protestant Unionist');
    assert.equal(partyAbbrHtml('Protestant Unionist', esc, date), 'Protestant Unionist');
    assert.equal(partyFullName('UUP', date), 'Ulster Unionist Party');
  }
  // Each such date is the resolver's: the label is this party's the day before, another record's from it.
  const registry = /** @type {any} */ (loadRegistry('parties'));
  const resolver = createPartyResolver(registry);
  const dated = registry.abbreviations.flatMap((/** @type {any} */ row) => Object.entries(row.spellingsUntil || {}).map(([label, date]) => ({ label, date, fullName: row.fullName })));
  assert.ok(dated.length > 0);
  for (const { label, date, fullName } of dated) {
    const dayBefore = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
    const [was, is] = [dayBefore, date].map((d) => resolver.resolve(label, { date: d }).id);
    assert.notEqual(was, is, label);
    assert.equal(was, resolver.resolve(fullName, { date }).id, label);
  }
});

test('a party\'s member list carries the record a contest is counted under', () => {
  const encoder = memberEncoder();
  const member = encoder.member({ slug: 'x-1', name: 'X', elections: [
    { key: 'a__1985-05-15', date: '1985-05-15', party: 'Protestant Unionist', partySlug: NEW },
    { key: 'b__1981-05-20', date: '1981-05-20', party: 'DUP' },
  ] }, 1);
  assert.equal(/** @type {any} */ (member[2][1]).length, 7);
  const [decoded] = decodeMembers({ dictionaries: encoder.dictionaries, members: [member] });
  assert.deepEqual(decoded?.elections.map((r) => [r.party, r.partySlug, r.title]), [['Protestant Unionist', NEW, undefined], ['DUP', undefined, undefined]]);
});
