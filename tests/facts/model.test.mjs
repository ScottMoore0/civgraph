// The facts model (docs/facts-model.md): schemas, the rules a schema cannot state, the loader
// and its lookups.   node --test tests/facts/
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  browsePartySlugResolver, checkFactsModel, datedFactCitations, datedFactEvents, formatFactDate, formatSpan, indexFactsModel, loadFactsModel, notAfter, precisionOf, schemaErrors,
} from '../../scripts/lib/facts-model.mjs';

const cite = { kind: 'book', title: 'Elliott and Flackes (1999), Dictionary, p. 469', publisher: 'Blackstaff Press', url: null, page: '469', citation: 'Elliott & Flackes (1999), p. 469' };

function tinyModel(overrides = {}) {
  const institutions = [{ id: 'party-uup', name: 'Ulster Unionist Party', kind: 'party', jurisdiction: 'northern-ireland', partyId: 'uup' }];
  const offices = [{ id: 'uup-leader', name: 'Leader, Ulster Unionist Party', institution: 'party-uup', jurisdiction: 'northern-ireland', kind: 'party-leader', partyId: 'uup', start: null, startPrecision: null, end: null, endPrecision: null, nameHistory: [], citations: [] }];
  const tenures = [{ id: 'uup-leader:84615:1995-09-08', personId: '84615', officeId: 'uup-leader', start: '1995-09-08', startPrecision: 'day', end: null, endPrecision: null, began: 'elected', ended: null, contest: 'uup-leadership__1995-09-08', citations: [cite] }];
  const events = [{ id: 'uup:founded:1905-03-03', partyId: 'uup', date: '1905-03-03', precision: 'day', type: 'founded', citations: [cite] }];
  const affiliations = [{ id: '84615:vanguard:to-1978:party', personId: '84615', partyId: 'vanguard', kind: 'party', start: null, startPrecision: null, startEvent: null, end: '1978', endPrecision: 'year', endEvent: 'defected-to', citations: [cite] }];
  const nonCandidates = [{ personId: '900001', key: 'peter brooke', displayName: 'Peter Brooke', aliases: ['Peter Brooke'], officialPersonIds: ['wikidata:Q334257'], basis: ['secretary-of-state-ni'], citations: [cite] }];
  const model = { institutions, offices, tenures, events, affiliations, nonCandidates, ...overrides };
  model.officesDoc = { schemaVersion: 1, description: 'x', institutions: model.institutions, offices: model.offices };
  model.tenureDocs = { 'parties.json': { schemaVersion: 1, description: 'x', tenures: model.tenures } };
  model.eventsDoc = { schemaVersion: 1, description: 'x', events: model.events };
  model.affiliationsDoc = { schemaVersion: 1, description: 'x', affiliations: model.affiliations };
  model.nonCandidatesDoc = { schemaVersion: 1, description: 'x', idBlock: { from: 900001, to: 999999 }, persons: model.nonCandidates };
  return model;
}
const refs = {
  personIds: new Set(['84615']),
  partyIds: new Set(['uup', 'vanguard']),
  electionKeys: new Set(['uup-leadership__1995-09-08']),
  candidateOfficialIds: new Map([['ukparliament:657', '80677']]),
};

test('the committed facts files pass their schemas and rules', async () => {
  const model = loadFactsModel();
  assert.ok(model.tenures.length > 300, 'tenures load');
  assert.deepEqual(await schemaErrors(model), []);
  assert.deepEqual(checkFactsModel(model), []);
});

test('a well-formed small model passes', async () => {
  const model = tinyModel();
  assert.deepEqual(await schemaErrors(model), []);
  assert.deepEqual(checkFactsModel(model, refs), []);
});

test('schemas reject a book citation without a page, an unknown begin, a malformed date', async () => {
  const noPage = { ...cite };
  delete noPage.page;
  const errors = await schemaErrors(tinyModel({
    tenures: [{ ...tinyModel().tenures[0], began: 'crowned', start: '1995-13', citations: [noPage] }],
  }));
  assert.ok(errors.some((e) => /began/.test(e)), errors.join('\n'));
  assert.ok(errors.some((e) => /start/.test(e)), errors.join('\n'));
  assert.ok(errors.some((e) => /page/.test(e)), errors.join('\n'));
});

test('a see names offices that exist, of two churches', () => {
  const model = tinyModel();
  model.officesDoc.sees = [{ see: 'Kildare', offices: ['uup-leader', 'bishop-of-nowhere'] }, { see: 'Meath', offices: ['uup-leader', 'uup-leader'] }];
  const errors = checkFactsModel(model, refs);
  assert.ok(errors.some((e) => e === 'see Kildare: unknown office bishop-of-nowhere'), errors.join('\n'));
  assert.ok(errors.some((e) => e === 'see Meath: its offices are all of one church'), errors.join('\n'));
});

test('rules catch references, precision, order and the registered block', () => {
  const base = tinyModel();
  const errors = checkFactsModel(tinyModel({
    tenures: [
      { ...base.tenures[0], officeId: 'no-such-office' },
      { ...base.tenures[0], id: 'uup-leader:84615:1995-09-08:2', start: '1995-09', startPrecision: 'day', end: '1990', endPrecision: 'year' },
      { ...base.tenures[0], id: 'uup-leader:84615:1995-09-08:3', personId: '1', contest: 'uup-leadership__2001-01-01' },
    ],
    nonCandidates: [{ ...base.nonCandidates[0], personId: '142000', officialPersonIds: ['ukparliament:657'] }],
  }), refs);
  const has = (re) => assert.ok(errors.some((e) => re.test(e)), `${re} in:\n${errors.join('\n')}`);
  has(/unknown office no-such-office/);
  has(/month-precise, recorded as day/);
  has(/ends \(1990\) before it starts/);
  has(/unknown person 1/);
  has(/unknown contest/);
  has(/outside the registered block/);
  has(/shares ukparliament:657 with candidate 80677/);
});

test('a still-in-post date is not an end: never with one, never before the start', async () => {
  const base = tinyModel();
  const ok = tinyModel({ tenures: [{ ...base.tenures[0], stillInPostOn: '2000-03-25' }] });
  assert.deepEqual(await schemaErrors(ok), []);
  assert.deepEqual(checkFactsModel(ok, refs), []);
  const errors = checkFactsModel(tinyModel({
    tenures: [
      { ...base.tenures[0], end: '2005-06-24', endPrecision: 'day', stillInPostOn: '2000-03-25' },
      { ...base.tenures[0], id: 'uup-leader:84615:1995-09-08:2', stillInPostOn: '1990' },
    ],
  }), refs);
  assert.ok(errors.some((e) => /both an end and a still-in-post date/.test(e)), errors.join('\n'));
  assert.ok(errors.some((e) => /still in post \(1990\) before it starts/.test(e)), errors.join('\n'));
});

test('a duplicate id and an affiliation with neither party nor label are errors', () => {
  const base = tinyModel();
  const errors = checkFactsModel(tinyModel({
    events: [base.events[0], base.events[0]],
    affiliations: [{ ...base.affiliations[0], partyId: null }],
  }), refs);
  assert.ok(errors.some((e) => /duplicate id uup:founded/.test(e)));
  assert.ok(errors.some((e) => /neither a party nor a label/.test(e)));
});

test('dates keep the precision they were given', () => {
  assert.equal(precisionOf('1974'), 'year');
  assert.equal(precisionOf('1974-05'), 'month');
  assert.equal(precisionOf('1974-05-28'), 'day');
  assert.equal(formatFactDate('1974-05-28'), '28 May 1974');
  assert.equal(formatFactDate('1974-05'), 'May 1974');
  assert.equal(formatSpan('1972-03', '1974-01'), 'March 1972 – January 1974');
  assert.equal(formatSpan(null, '1987-09'), 'until September 1987');
  assert.equal(formatSpan('1998', null), 'from 1998');
  assert.equal(formatSpan('1997-03', null, { stillInPostOn: '2000-02-03' }), 'from March 1997; still in post on 3 February 2000');
  assert.equal(formatSpan(null, null, { startBy: '1989-12-31', stillInPostOn: '1991' }), 'in post by 31 December 1989; still in post in 1991');
  assert.equal(formatSpan('1990', '1993', { stillInPostOn: '1992' }), '1990 – 1993');
  assert.ok(notAfter('1974', '1974-05'));
  assert.ok(!notAfter('1975', '1974-05'));
});

test('the index groups tenures by person and office, and offices by party', () => {
  const index = indexFactsModel(tinyModel());
  assert.equal(index.tenuresByPerson.get('84615').length, 1);
  assert.equal(index.tenuresByOffice.get('uup-leader')[0].personId, '84615');
  assert.deepEqual(index.officesByParty.get('uup').map((o) => o.id), ['uup-leader']);
  assert.equal(index.eventsByParty.get('uup')[0].type, 'founded');
});

test('registry ids resolve to Browse party slugs through their labels', () => {
  const resolve = browsePartySlugResolver(
    [{ id: 'uup', name: 'Ulster Unionist Party', aliases: ['UUP'] }, { id: 'vanguard', name: 'Vanguard Unionist Progressive Party', aliases: [] }, { id: 'ghost', name: 'Nobody', aliases: [] }],
    { 'vanguard unionist progressive party': 'vanguard-unionist-progressive-party' },
    new Set(['uup', 'vanguard-unionist-progressive-party']),
  );
  assert.equal(resolve('uup'), 'uup');
  assert.equal(resolve('vanguard'), 'vanguard-unionist-progressive-party');
  assert.equal(resolve('ghost'), null);
});

test('a founding or dissolution date is cited only by events that give it to its precision', () => {
  const a = { title: 'A' }; const b = { title: 'B' }; const c = { title: 'C' }; const d = { title: 'D' }; const e = { title: 'E' };
  const events = [
    { type: 'founded', date: '1970-04', citations: [a] },        // month only: no reference for a day
    { type: 'founded', date: '1970-04-21', citations: [b] },     // party-events names the type
    { kind: 'founded', date: '1970-04-21', citations: [c] },     // party-lineage names the kind
    { type: 'renamed', date: '1970-04-21', citations: [d] },     // another kind of event
    { type: 'split-from', date: '1975', citations: [e] },        // a founding by a split
  ];
  assert.deepEqual(datedFactCitations('founded', '1970-04-21', 'day', events), [b, c]);
  assert.deepEqual(datedFactCitations('founded', '1970-04-21', 'month', events), [a]);
  // a padded year-precise date, and a day-recorded date that is only a year
  assert.deepEqual(datedFactCitations('founded', '1975-01-01', 'year', events), [e]);
  assert.deepEqual(datedFactCitations('founded', '1975', 'day', events), [e]);
  assert.deepEqual(datedFactCitations('dissolved', '1970-04-21', 'day', events), []);
  assert.deepEqual(datedFactCitations('dissolved', '1984', 'day', [{ type: 'dissolved', date: '1984', citations: [a] }]), [a]);
  assert.deepEqual(datedFactCitations('founded', '', 'day', events), []);
});

test('the events that give a founding or end date are those of a founding or ending kind: a launch, a convention, a deregistration', () => {
  const launched = { type: 'launched', date: '2007-12-07' };
  const registered = { type: 'registered', date: '2007-12-07' };
  const convention = { type: 'convention', date: '1905-11-28' };
  const reunited = { type: 'reunited', date: '1970-03-15' };
  const deregistered = { type: 'deregistered-voluntarily', date: '2008-09-04' };
  const struck = { kind: 'struck-off', date: '1985' };
  const merged = { type: 'merged-into', date: '1970-03-15' };
  const defunct = { type: 'reported-defunct', date: '1983-05-11' };
  const congress = { type: 'congress', date: '1970-03-14' };
  const all = [launched, registered, convention, reunited, deregistered, struck, merged, defunct, congress];
  assert.deepEqual(datedFactEvents('founded', '2007-12-07', 'day', all), [launched], 'a registration is no founding');
  assert.deepEqual(datedFactEvents('founded', '1905-11-28', 'day', all), [convention]);
  assert.deepEqual(datedFactEvents('founded', '1970-03-15', 'day', all), [reunited]);
  assert.deepEqual(datedFactEvents('dissolved', '1970-03-15', 'day', all), [merged]);
  assert.deepEqual(datedFactEvents('dissolved', '2008-09-04', 'day', all), [deregistered]);
  assert.deepEqual(datedFactEvents('dissolved', '1985-01-01', 'year', all), [struck]);
  assert.deepEqual(datedFactEvents('dissolved', '1983-05-11', 'day', all), [defunct], 'an end known only as reported defunct');
  assert.deepEqual(datedFactEvents('founded', '1970-03-14', 'day', all), [], 'a congress is no founding');
});
