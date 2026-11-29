import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CANDIDACY_COLUMNS, CONTEST_COLUMNS, attribution, citationText, classifySource, contestReuse, contestRows, countRows,
  democracyClubBallotId, hasStages, isSupporting, personIdColumns, privateValues, sourceHost, withheldFields,
} from '../../scripts/build/elections-app/open-data-model.mjs';

const terms = JSON.parse(readFileSync(new URL('../../data/elections/open-data-terms.json', import.meta.url), 'utf8'));

test('a source host comes from its URL, a Wayback copy counts as the page it copies, else the host field', () => {
  assert.equal(sourceHost({ url: 'https://www.ark.ac.uk/elections/fa98.htm' }), 'ark.ac.uk');
  assert.equal(sourceHost({ url: 'https://web.archive.org/web/2010/http://www.eoni.org.uk/results.htm' }), 'eoni.org.uk');
  assert.equal(sourceHost({ host: 'WWW.Thegazette.co.uk' }), 'thegazette.co.uk');
  assert.equal(sourceHost({ title: 'A book' }), null);
});

test('the terms classify by host, then publisher; anything else is facts', () => {
  assert.equal(classifySource(terms, { url: 'https://en.wikipedia.org/wiki/X' }).cls, 'share-alike');
  assert.equal(classifySource(terms, { url: 'https://opendata.housing.gov.ie/dataset/x' }).cls, 'share-alike');
  assert.equal(classifySource(terms, { url: 'https://www.gov.ie/en/publication/x' }).cls, 'open');
  assert.equal(classifySource(terms, { url: 'https://irelandelection.com/x' }).included, false);
  assert.equal(classifySource(terms, { url: 'https://electionsireland.org/result.cfm' }).cls, 'credit');
  assert.equal(classifySource(terms, { url: 'http://www.ark.ac.uk/elections/x' }).rule?.id, 'ark');
  assert.equal(classifySource(terms, { publisher: 'Wikimedia Foundation' }).cls, 'share-alike');
  assert.equal(classifySource(terms, { publisher: 'Belfast News-Letter (via the British Newspaper Archive)' }).cls, 'facts');
  assert.equal(classifySource(terms, { publisher: 'Electoral Office for Northern Ireland (via the Internet Archive)' }).cls, 'open');
});

test('only checked, imported or corrected sources support figures; Wikipedia article footnotes never do', () => {
  assert.ok(isSupporting({ checked: true }));
  assert.ok(isSupporting({ origin: 'import' }));
  assert.ok(isSupporting({ origin: 'correction' }));
  assert.ok(!isSupporting({ origin: 'bibliography', checked: false }));
  assert.ok(!isSupporting({ origin: 'wikipedia-citation', scope: 'article', checked: true }));
});

test('a contest resting only on share-alike sources is withheld, with the reason', () => {
  const r = contestReuse(terms, [
    { url: 'https://en.wikipedia.org/wiki/Wicklow', origin: 'import' },
    { url: 'https://en.wikipedia.org/wiki/Wicklow', origin: 'correction', checked: true },
    { title: 'Parliamentary Election Results in Ireland', publisher: 'Royal Irish Academy', origin: 'bibliography', checked: false },
  ]);
  assert.equal(r.included, false);
  assert.match(String(r.reason), /Wikipedia/);
});

test('a contest checked against a printed source is in, citing that source first', () => {
  const walker = { title: 'Parliamentary Election Results in Ireland', publisher: 'Royal Irish Academy', origin: 'web-check', checked: true };
  const r = contestReuse(terms, [{ url: 'https://en.wikipedia.org/wiki/X', origin: 'import' }, walker]);
  assert.equal(r.included, true);
  assert.equal(r.cite, walker);
  assert.deepEqual(r.rules, []);
});

test('a contest on ElectionsIreland is in, with its credit', () => {
  const r = contestReuse(terms, [{ url: 'https://electionsireland.org/result.cfm?election=2020&cons=32', origin: 'import', checked: false }]);
  assert.equal(r.included, true);
  assert.deepEqual(r.rules.map((x) => x.id), ['electionsireland']);
  assert.ok(!contestReuse(terms, []).included);
});

test('citations, ballot ids and person ids', () => {
  assert.equal(citationText({ title: 'Northern Whig, 18 May 1961, p. 1', publisher: 'Northern Whig', url: null }), 'Northern Whig, 18 May 1961, p. 1. Northern Whig');
  assert.equal(democracyClubBallotId([{ url: 'https://candidates.democracyclub.org.uk/elections/local.ards-and-north-down.bangor-central.2019-05-02/' }]), 'local.ards-and-north-down.bangor-central.2019-05-02');
  assert.equal(democracyClubBallotId([{ url: 'https://candidates.democracyclub.org.uk/elections/local.2019-05-02/' }]), null);
  const ids = personIdColumns(terms, { sourcePersonId: 'ei:8517', officialPersonIds: ['oireachtas:Kathleen-Funchion.D.2016-10-03', 'democracyclub:699'] }, { qid: 'Q1', confidence: 'high' });
  assert.equal(ids['electionsireland_id'], '8517');
  assert.equal(ids['oireachtas_member_code'], 'Kathleen-Funchion.D.2016-10-03');
  assert.equal(ids['democracyclub_person_id'], '699');
  assert.equal(ids['wikidata_qid'], 'Q1');
  assert.equal(personIdColumns(terms, {}, { qid: 'Q2', confidence: 'medium' })['wikidata_qid'], null);
});

test('an electorate read from Wikipedia is left empty, with the turnout worked from it', () => {
  assert.deepEqual(withheldFields(terms, { electorateSource: 'Wikipedia, Galway Borough' }), ['electorate', 'turnout_pct']);
  assert.deepEqual(withheldFields(terms, { electorateSource: 'Number of voters, 1831 (History of Parliament)' }), []);
});

test('contest rows carry the citation, credit, ids and figures, in the published columns', () => {
  const el = { key: 'dail-eireann__2020-02-08', slug: 'dail-eireann-2020-02-08', display_title: '2020 general election', body: 'Dáil Éireann', body_slug: 'dail-eireann', kind: 'general', voting_system: 'stv-hare', date: '2020-02-08', year: 2020 };
  const contest = { seq: 1, name: 'Carlow Kilkenny', slug: 'carlow-kilkenny', seats_total: 5, electorate: 114343, quota: 12274, turnout_pct: 64.88, meta: { validPoll: 73643 } };
  const cands = [
    { name: 'Kathleen Funchion', person_id: 100306, party_label: 'Sinn Féin', party_id: 'sinn-fein', first_prefs: 17493, final_votes: 17493, elected: 1, status: 'Made Quota', meta: { sourcePersonId: 'ei:8517', counts: [{ count: 1, total: 17493 }], partyName: 'Sinn Féin' } },
    { name: 'A Candidate', person_id: null, party_label: '', first_prefs: 500, final_votes: 600, elected: 0, excluded: 1, status: 'Excluded', meta: { counts: [{ count: 1, total: 500 }, { count: 2, total: 600, transfers: 100 }] } },
  ];
  const reuse = contestReuse(terms, [{ url: 'https://electionsireland.org/result.cfm?election=2020&cons=32', origin: 'import' }]);
  const rows = contestRows({ terms, el, contest, cands, reuse, status: 'recorded', withheld: ['electorate'], gss: null, ballotId: null, origin: 'https://civgraph.net', facts: { stages: 2 } });
  assert.equal(rows.candidacies.length, 2);
  const [a] = rows.candidacies;
  assert.deepEqual(Object.keys(a).sort(), [...CANDIDACY_COLUMNS].sort());
  assert.deepEqual(Object.keys(rows.contest).sort(), [...CONTEST_COLUMNS].sort());
  assert.equal(a?.['electionsireland_id'], '8517');
  assert.equal(a?.['outcome'], 'elected');
  assert.equal(a?.['electorate'], null);
  assert.equal(rows.contest['electorate'], null);
  assert.equal(a?.['credit'], 'ElectionsIreland.org (https://electionsireland.org/)');
  assert.equal(a?.['civgraph_url'], 'https://civgraph.net/elections/dail-eireann-2020-02-08/carlow-kilkenny/');
  const counts = countRows(el, contest, cands);
  assert.equal(counts.length, 3);
  assert.ok(hasStages(counts));
});

test('no address, postcode, Eircode, email or phone number gets through', () => {
  assert.deepEqual(privateValues(['candidate'], [{ candidate: 'John Smith' }]), []);
  assert.equal(privateValues(['candidate'], [{ candidate: 'John Smith, BT9 5AB' }]).length, 1);
  assert.equal(privateValues(['candidate'], [{ candidate: 'x@example.com' }]).length, 1);
  assert.equal(privateValues(['candidate'], [{ candidate: 'D02 X285' }]).length, 1);
  assert.deepEqual(privateValues(['source'], [{ source: 'BT9 5AB' }]), []);
});

test('the attribution names the credits and statements of the sources used, and every excluded source', () => {
  const ark = terms.rules.find((/** @type {{ id: string }} */ r) => r.id === 'ark');
  const ogl = terms.rules.find((/** @type {{ id: string }} */ r) => r.id === 'ogl');
  const a = attribution(terms, [ogl, ark]);
  assert.equal(a.licence.id, 'CC-BY-4.0');
  assert.equal(a.credits.length, 1);
  assert.equal(a.statements.length, 1);
  assert.ok(a.excluded.some((x) => x.name === 'Wikipedia'));
  assert.ok(a.excluded.some((x) => x.name === 'ElectionsNI'));
});
