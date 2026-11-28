// Browse's record pages (site/browse/record-model.js, Browse review phase 0, 28 Nov 2026): text
// repairs, the header's facts, the facts panel's order and references, grouped sources and the
// register entries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  contestOutcome, countWords, decodeEntities, enDashYears, groupElectionSources, headerRows, isCompiledInReference,
  mergeInterestCategories, orderStatements, personElectedBodies, publicReferences, publicSubtitle, qualifierText,
  registerSources, repairText, statementDate, yearSpan,
} from '../../site/browse/record-model.js';
import { placeNameKey, slugify } from '../../packages/core/src/format.js';

const fmt = { formatNumber: (/** @type {number} */ n) => n.toLocaleString('en-GB'), formatDate: (/** @type {string} */ d) => `<${d}>` };

test('entities are decoded and the broken pound signs, dashes and apostrophes repaired', () => {
  assert.equal(decodeEntities('Election 2001 &#124; Results &#124; Northern Ireland'), 'Election 2001 | Results | Northern Ireland');
  assert.equal(decodeEntities('Director, F&eacute;ile an Phobail &amp; more &#x2013; x'), 'Director, Féile an Phobail & more – x');
  assert.equal(decodeEntities('&bogus; stays'), '&bogus; stays');
  assert.equal(repairText('Gross Annual remuneration: \ufffd9,600.'), 'Gross Annual remuneration: £9,600.');
  assert.equal(repairText('9th \ufffd 16th December'), '9th – 16th December');
  assert.equal(repairText('Register of Members\ufffd Interests'), 'Register of Members’ Interests');
  // Inside a word the letter cannot be known: it stays.
  assert.equal(repairText('Se\ufffdn Lynch'), 'Se\ufffdn Lynch');
  assert.equal(repairText(null), '');
});

test('counts, year spans and subtitles read as the site writes them', () => {
  assert.equal(countWords(1, 'contest'), '1 contest');
  assert.equal(countWords(15, 'contest'), '15 contests');
  assert.equal(countWords(2, 'candidacy', 'candidacies', String), '2 candidacies');
  assert.equal(yearSpan(1982, 2016), '1982–2016');
  assert.equal(yearSpan(1990, 1990), '1990');
  assert.equal(yearSpan(null, 2001), '2001');
  assert.equal(yearSpan(null, null), '');
  assert.equal(enDashYears('Sinn Féin / 1982-2016'), 'Sinn Féin / 1982–2016');
  assert.equal(publicSubtitle('30 constituencies; 30 unmatched'), '30 constituencies');
  assert.equal(publicSubtitle('Sinn Féin / 1982-2016 / 15 contests'), 'Sinn Féin · 1982–2016 · 15 contests');
  assert.equal(publicSubtitle('Placeholder; 2 constituencies'), '2 constituencies');
});

test("a person's elected bodies come from their contests, in the order first won", () => {
  const person = {
    bodies: ['House of Commons of the United Kingdom', 'Northern Ireland Assembly', 'Dáil Éireann', 'Northern Ireland Forum for Political Dialogue'],
    elections: [
      { key: 'dail-eireann__2011-02-25', date: '2011-02-25', elected: true },
      { key: 'house-of-commons-of-the-united-kingdom__1983-06-09', date: '1983-06-09', elected: true },
      { key: 'northern-ireland-assembly__1982-10-20', date: '1982-10-20', elected: true },
      { key: 'northern-ireland-forum-for-political-dialogue__1996-05-30', date: '1996-05-30', elected: false },
    ],
  };
  assert.deepEqual(personElectedBodies(person, slugify), ['Northern Ireland Assembly', 'House of Commons of the United Kingdom', 'Dáil Éireann']);
  assert.deepEqual(personElectedBodies({}, slugify), []);
});

test("a contest's outcome follows the record's elected flag", () => {
  assert.equal(contestOutcome({ status: 'Made Quota', elected: true }), 'Elected (reached the quota)');
  assert.equal(contestOutcome({ status: 'Elected', elected: true }), 'Elected');
  // The 1996 Forum regional list: the table said "Elected", the facts "elected: No".
  assert.equal(contestOutcome({ status: 'Elected at constituency', elected: false }), 'Not elected (elected in a constituency)');
  assert.equal(contestOutcome({ status: 'Elected', elected: false }), 'Not elected');
  assert.equal(contestOutcome({ status: 'Excluded', elected: false }), 'Not elected (excluded)');
  assert.equal(contestOutcome({ status: '', elected: true }), 'Elected');
  assert.equal(contestOutcome({}), '');
});

test('the header keeps curated facts, drops the title repeated and the statements they already say', () => {
  const rows = headerRows(
    [['Name', 'Gerry Adams'], ['Born', ''], ['Parties', 'Sinn Féin'], ['Contests', 15]],
    [['member of political party or label', 'Sinn Féin'], ['political office', 'MP'], ['Parties', 'x']],
    { title: 'Gerry Adams' },
  );
  assert.deepEqual(rows, [['Parties', 'Sinn Féin'], ['Contests', 15], ['political office', 'MP']]);
});

test("a property's values are ordered by their date, the undated last", () => {
  const s = (/** @type {string | null} */ date, /** @type {string} */ id) => ({ id, qualifiers: date ? [{ propertyId: 'cg:property:date', valueText: date }] : [] });
  const ordered = orderStatements([s('2010-03-09', 'a'), s(null, 'u'), s('2006-02-14', 'b'), s('2009-11-25', 'c')]);
  assert.deepEqual(ordered.map((x) => x.id), ['b', 'c', 'a', 'u']);
  assert.equal(statementDate({ valueType: 'date', valueText: '1948-10-06' }), '1948-10-06');
  assert.equal(statementDate({}), '');
});

test("references: Civgraph's own index is never listed, and each source is listed once", () => {
  const refs = [
    { sourceTitle: 'BBC', sourceUrl: 'http://news.bbc.co.uk/x' },
    { sourceTitle: 'BBC again', sourceUrl: 'http://news.bbc.co.uk/x' },
    { sourceId: 'cg:source:civgraph-browse-person-index', sourceTitle: 'Civgraph Browse person index', sourceKind: 'generated-browse-index' },
    { sourceTitle: 'Walker', date: '1992' },
  ];
  assert.equal(isCompiledInReference(refs[2]), true);
  assert.deepEqual(publicReferences(refs).map((r) => r.sourceTitle), ['BBC', 'Walker']);
});

test('qualifiers are formatted: numbers, dates, results, and votes on a first-past-the-post seat', () => {
  const statement = { valueId: 'cg:candidature:cg-person-x-cg-contest-house-of-commons-of-the-united-ki-1', qualifiers: [{ propertyId: 'cg:property:elected', valueText: 'Yes' }] };
  assert.deepEqual(qualifierText({ propertyId: 'cg:property:first-preference-votes', propertyLabel: 'first preference votes', valueType: 'number', valueLabel: '25662' }, { ...fmt, statement }), { label: 'votes', value: '25,662' });
  assert.deepEqual(qualifierText({ propertyId: 'cg:property:first-preference-votes', propertyLabel: 'first preference votes', valueType: 'number', valueLabel: '10661' }, { ...fmt, statement: { valueId: 'cg:candidature:dail' } }), { label: 'first preference votes', value: '10,661' });
  assert.deepEqual(qualifierText({ propertyId: 'cg:property:date', propertyLabel: 'date', valueType: 'date', valueLabel: '2005-05-05' }, fmt), { label: 'date', value: '<2005-05-05>' });
  assert.deepEqual(qualifierText({ propertyId: 'cg:property:candidature-status', propertyLabel: 'candidature status', valueLabel: 'Made Quota' }, { ...fmt, statement }), { label: 'result', value: 'Elected (reached the quota)' });
  assert.equal(qualifierText({ propertyId: 'cg:property:elected', valueLabel: 'Yes' }, fmt), null);
  assert.equal(qualifierText({ propertyId: 'cg:property:name', valueLabel: 'x' }, fmt), null);
  // The pipeline's own counts are not facts a reader needs (Browse review C3).
  assert.equal(qualifierText({ propertyId: 'cg:property:source-row-count', valueLabel: '1' }, fmt), null);
  assert.deepEqual(qualifierText({ propertyId: 'cg:property:source', propertyLabel: 'source', valueLabel: 'Election 2001 &#124; Results' }, fmt), { label: 'source', value: 'Election 2001 | Results' });
});

test("an election's untitled pages of one site are one source row", () => {
  const rows = groupElectionSources([
    { title: 'Irish Elections 1922-44', host: 'www.tcd.ie', url: 'https://www.tcd.ie/x.pdf', contests: 30 },
    { title: null, host: 'electionsireland.org', url: 'https://electionsireland.org/result.cfm?cons=1', contests: 1 },
    { title: null, host: 'electionsireland.org', url: 'https://electionsireland.org/result.cfm?cons=2', contests: 1 },
    { title: null, host: 'www.electionsireland.org', url: 'https://electionsireland.org/result.cfm?cons=3', contests: 1 },
    { title: null, host: 'ark.ac.uk', url: 'https://ark.ac.uk/a', contests: 2 },
  ]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], { title: 'electionsireland.org', host: 'electionsireland.org', url: 'https://electionsireland.org/', contests: 3, pages: 3, archiveUrl: null, urlDead: null });
  assert.equal(rows[2].url, 'https://ark.ac.uk/a');
});

test('register categories that differ only in case are one, and sources are listed once', () => {
  const merged = mergeInterestCategories([
    { category: 'Unremunerated Interests', interestText: 'Director, F&eacute;ile an Phobail', isNone: false, sourceRefs: [{ sourceUrl: 'https://a' }] },
    { category: 'Directorships', interestText: 'None', isNone: true },
    { category: 'Unremunerated interests', interestText: 'Director, Féile an Phobail', isNone: false, sourceRefs: [{ sourceUrl: 'https://b' }] },
  ]);
  assert.deepEqual(merged.map((i) => i.category), ['Unremunerated Interests', 'Directorships']);
  assert.equal(merged[0].interestText, 'Director, Féile an Phobail');
  const sources = registerSources({
    sourceRefs: [{ sourceTitle: 'Register 2010', sourceUrl: 'https://a', date: '2010-11-29' }],
    interests: [{ sourceRefs: [{ sourceTitle: 'Register 2010', sourceUrl: 'https://a' }, { sourceTitle: 'PDF', date: '2010-11-29' }, { sourceTitle: 'PDF', date: '2010-11-29' }] }],
  });
  assert.deepEqual(sources, [{ title: 'Register 2010', url: 'https://a', date: '2010-11-29', format: '' }, { title: 'PDF', url: '', date: '2010-11-29', format: '' }]);
  // One edition published as a PDF and as a web page is two sources, each saying which.
  const both = registerSources({ sourceRefs: [{ sourceTitle: 'Register', sourceUrl: 'https://x/r.pdf', date: '2010' }, { sourceTitle: 'Register', sourceUrl: 'https://x/r.htm', date: '2010' }] });
  assert.deepEqual(both.map((x) => x.format), ['PDF', 'web page']);
});

test('a place name key ignores word order, case, accents and "&"', () => {
  assert.equal(placeNameKey('West Belfast'), placeNameKey('Belfast West'));
  assert.equal(placeNameKey('Fermanagh & South Tyrone'), placeNameKey('Fermanagh and South Tyrone'));
  assert.equal(placeNameKey('Dún Laoghaire'), placeNameKey('dun laoghaire'));
  assert.notEqual(placeNameKey('Belfast West'), placeNameKey('Belfast East'));
  assert.equal(placeNameKey(null), '');
});
