// A party beside a candidate links to the party's record, not to its wording (owner's work list,
// 26 Dec 2026): "Protestant Unionist" is the party of 1966-71 and, from 1973, a label of its own
// (George Seawright, 1985), and each must open its own page wherever the link is made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { partyMembers } from '@civgraph/api/handlers/parties/members.js';
import { polls } from '@civgraph/api/handlers/elections/outgoing.js';
import { outgoingMembers } from '@civgraph/core/outgoing-members.mjs';
import { partyPageSlug, partyRecordKey, personPartyPages } from '@civgraph/core/party-browse-slugs.mjs';
import { partyAbbrHtml, partyAbbreviation, partyFullName, partyLabelHtml } from '@civgraph/core/party-names.mjs';
import { decodeMembers, memberEncoder } from '@civgraph/core/party-members.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { personBody } from '@civgraph/ui/templates/records/person.js';
import { TableCellsMethods } from '@civgraph/map/election/table-cells-methods.js';
import { leadingPartyOf } from '@civgraph/map/entity-detail-data.mjs';
import { addListFacets, buildParties } from '../../scripts/build/browse-indexes/parties.mjs';
import { buildElections } from '../../scripts/build/browse-indexes/elections.mjs';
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

test('"Open on the map" opens the latest contest the map can show, and is absent where it can show none', () => {
  const two = new Map([
    election('seanad-eireann', '1929-06-20', 'Farmers', 'Person Six', '900006'),
    election('seanad-eireann', '1931-12-06', 'Farmers', 'Person Seven', '900007'),
    election('dail-eireann', '1927-06-09', 'Farmers', 'Person Seven', '900007'),
  ]);
  const withoutMap = new Set(['seanad-eireann__1929-06-20', 'seanad-eireann__1931-12-06']);
  const built = buildParties(/** @type {any} */ ({ party_ids: [] }), two, withoutMap);
  const { persons } = buildPersons(/** @type {any} */ (two), built.parties, built.partyNames, withoutMap);
  const person = (/** @type {string} */ id) => /** @type {any} */ (persons.find((p) => p.id === id));
  assert.ok(!person('900006').interactiveUrl);
  assert.ok(!person('900006').elections[0].interactiveUrl);
  assert.equal(person('900007').interactiveUrl, '/maps/#layers=election-dail-eireann-1927-06-09');
  assert.equal(Object.values(built.partyDetails)[0]?.interactiveUrl, '/maps/#layers=election-dail-eireann-1927-06-09');
  const page = (/** @type {any} */ record) => String(personBody(record).body);
  assert.doesNotMatch(page(person('900006')), /Open on the map/);
  assert.match(page(person('900007')), /Open on the map/);
  // the election's own record, from the manifest's word
  const entry = (/** @type {boolean} */ placeholder) => ({ key: 'seanad-eireann__1929-06-20', body: 'Seanad Éireann', bodySlug: 'seanad-eireann', date: '1929-06-20', placeholder });
  assert.equal(buildElections({ elections: [entry(true)] }, new Set())[0]?.interactiveUrl, undefined);
  assert.equal(buildElections({ elections: [entry(false)] }, new Set())[0]?.interactiveUrl, '/maps/#layers=election-seanad-eireann-1929-06-20');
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

test('Browse lists a person under the party each contest is counted under, not every party with the wording', () => {
  const card = (/** @type {any[]} */ elections, /** @type {string[]} */ ...others) => ({ elections, parties: [...elections.map((e) => ({ name: e.party })), ...others.map((name) => ({ name }))] });
  assert.deepEqual(personPartyPages(card([{ party: 'Protestant Unionist', partySlug: NEW }]), partyNames), [NEW]);
  assert.deepEqual(personPartyPages(card([{ party: 'Protestant Unionist' }]), partyNames), [OLD]);
  assert.deepEqual(personPartyPages(card([{ party: 'Protestant Unionist', partySlug: NEW }, { party: 'Protestant Unionist' }], 'Sinn Féin', 'Nobody'), partyNames), [NEW, OLD, 'sinn-fein']);
  assert.deepEqual(personPartyPages({}, partyNames), []);
});

test('the People filter counts and asks by the record', () => {
  const twice = new Map([...elections, election('local-government-belfast', '1987-01-08', 'Protestant Unionist', 'Person Six', '900006')]);
  const built = buildParties(/** @type {any} */ ({ party_ids: [] }), twice);
  const { persons } = buildPersons(/** @type {any} */ (twice), built.parties, built.partyNames);
  const { party } = addListFacets(/** @type {any} */ (built.parties), /** @type {any} */ (built.partyDetails), persons, twice, built.partyNames);
  assert.deepEqual(party.find((p) => p.value === NEW), { value: NEW, label: 'Protestant Unionist', count: 2, key: `id:${NEW}`, names: ['Protestant Unionist'] });
  // One person each: below the two a menu entry needs, and Persons One and Six are not Paisley's party's.
  assert.equal(party.find((p) => p.value === OLD), undefined);
  assert.deepEqual(/** @type {any} */ (built.parties.find((p) => p.slug === OLD))?.decades, ['1960s']);
});

test('a party\'s member list is read by the record, and by the names from a records load without it', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('CREATE TABLE person_card_parties (party TEXT, slug TEXT, PRIMARY KEY (party, slug)); CREATE TABLE person_cards (slug TEXT PRIMARY KEY, ord INTEGER, card TEXT); CREATE TABLE party_cards (slug TEXT PRIMARY KEY, card TEXT, detail TEXT)');
  for (const [slug, title] of [[NEW, 'Protestant Unionist'], [OLD, 'Protestant Unionist Party']]) sqlite.prepare('INSERT INTO party_cards VALUES (?, ?, NULL)').run(String(slug), JSON.stringify({ title, observedNames: ['Protestant Unionist'] }));
  const people = [{ slug: 'one', page: NEW }, { slug: 'two', page: OLD }];
  people.forEach(({ slug }, ord) => {
    sqlite.prepare('INSERT INTO person_cards VALUES (?, ?, ?)').run(slug, ord, JSON.stringify({ name: slug, elections: [] }));
    sqlite.prepare('INSERT INTO person_card_parties VALUES (?, ?)').run('Protestant Unionist', slug);
  });
  const db = /** @type {any} */ ({
    first: async (/** @type {string} */ sql, /** @type {any[]} */ args = []) => sqlite.prepare(sql).get(...args) || null,
    all: async (/** @type {string} */ sql, /** @type {any[]} */ args = []) => sqlite.prepare(sql).all(...args),
  });
  const found = async (/** @type {string} */ slug) => {
    const { body } = /** @type {any} */ (await partyMembers(db, new URL('https://example.test/?limit=10'), slug));
    return [body.total, body.members.map((/** @type {any[]} */ m) => m[0])];
  };
  assert.deepEqual(await found(NEW), [2, ['one', 'two']]);
  for (const { slug, page } of people) sqlite.prepare('INSERT INTO person_card_parties VALUES (?, ?)').run(partyRecordKey(page), slug);
  assert.deepEqual(await found(NEW), [1, ['one']]);
  assert.deepEqual(await found(OLD), [1, ['two']]);
  sqlite.close();
});

test('a sitting member who lost or did not stand carries the party record', () => {
  const seat = (/** @type {string} */ electionKey, /** @type {any} */ candidate) => polls(
    [{ key: electionKey, date: electionKey, kind: 'general' }],
    [{ electionKey, seq: 0, name: 'A', slug: 'a', seats: 1, notes: null, area: null }],
    [{ electionKey, seq: 0, personSlug: null, colour: null, unopposed: null, status: null, sourceId: null, officialIds: null, elected: 1, ...candidate }],
  )[0];
  const previous = seat('1985-05-15', { name: 'Person One', personId: '1', party: 'Protestant Unionist', partyId: NEW });
  const current = seat('1989-05-17', { name: 'Person Two', personId: '2', party: 'DUP', partyId: 'dup' });
  const out = outgoingMembers(/** @type {any} */ ({ previous, between: [], current }));
  assert.deepEqual(out.notStanding.map((m) => [m.name, m.party, m.partyId]), [['Person One', 'Protestant Unionist', NEW]]);
});

test('the Christian Centrist Party is the Christian Solidarity Party under its name until October 1994', () => {
  const CSP = 'comhar-criostai-christian-solidarity';
  const registry = /** @type {any} */ (loadRegistry('parties'));
  const resolver = createPartyResolver(registry);
  for (const label of ['Christian Centrist Party', 'Christian Centrist', 'Christian Solidarity Party', 'C.S.P.', 'Comhar Criostai/Christian Solidarity', 'christian-centrist']) {
    assert.equal(resolver.resolve(label, { body: 'dail-eireann', date: '1992-11-25' }).id, CSP, label);
  }
  const party = registry.entities.entities.find((/** @type {any} */ e) => e.id === CSP);
  assert.deepEqual(party.nameHistory.map((/** @type {any} */ n) => [n.name, n.from, n.until]), [
    ['Christian Principles Party', '1991-04', '1992-10-23'], ['Christian Centrist Party', '1992-10-23', '1994-10'], ['Comhar Críostaí–Christian Solidarity Party', '1994-10', undefined]]);
  for (const n of party.nameHistory) assert.ok(n.citations.length, n.name);
  // One page: the old one's addresses open it, and it has no record or colour of its own.
  const built = buildParties(/** @type {any} */ ({ party_ids: [] }), new Map([
    election('dail-eireann', '1992-11-25', 'Christian Centrist Party', 'Person Seven', '900007'),
    election('dail-eireann', '1997-06-06', 'Comhar Criostai/Christian Solidarity', 'Person Eight', '900008')]));
  const page = /** @type {any} */ (built.partyDetails[CSP]);
  assert.deepEqual([page.firstYear, page.lastYear, page.totals.stood, page.colour], [1992, 1997, 2, '#ffff99']);
  for (const slug of ['christian-centrist', 'christian-centrist-party']) {
    assert.ok(page.previousSlugs.includes(slug), slug);
    assert.equal(built.partyDetails[slug], undefined, slug);
  }
  assert.equal(built.partyNames['christian centrist party'], CSP);
});

test('the 1985 label is an independent\'s in the election texts, and still counts as unionist', () => {
  const text = /** @type {any} */ (loadRegistry('election-text'));
  assert.ok(NEW in text.independents && !(NEW in text.parties));
  assert.ok(text.blocs.unionist.includes(NEW) && text.blocs.unionist.includes(OLD));
});
