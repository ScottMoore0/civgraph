import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CANDIDACY_COLUMNS, CONTEST_COLUMNS, articleCites, attribution, citationText, classifySource, contestReuse, contestRows, countRows,
  democracyClubBallotId, hasStages, isSupporting, personIdColumns, privateValues, sameArticle, sourceHost, wikipediaArticle, withheldFields,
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
  assert.equal(classifySource(terms, { url: 'https://irelandelection.com/x' }).set, 'cc-by');
  assert.equal(classifySource(terms, { url: 'https://www.electoralcalculus.co.uk/x' }).set, null);
  assert.equal(classifySource(terms, { url: 'https://en.wikipedia.org/wiki/X' }).set, 'share-alike');
  assert.equal(classifySource(terms, { url: 'https://electionsni.org/x' }).set, 'share-alike');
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

test('a contest resting only on share-alike sources goes into the share-alike files, cited and credited to the article (owner, 1 Dec 2026)', () => {
  const r = contestReuse(terms, [
    { url: 'https://en.wikipedia.org/wiki/Wicklow_(UK_Parliament_constituency)', origin: 'import' },
    { url: 'https://en.wikipedia.org/wiki/Wicklow_(UK_Parliament_constituency)#1832', origin: 'correction', checked: true },
    { title: 'Parliamentary Election Results in Ireland', publisher: 'Royal Irish Academy', origin: 'bibliography', checked: false },
  ]);
  assert.equal(r.set, 'share-alike');
  assert.equal(r.reason, null);
  assert.equal(r.citation, "Wikipedia, 'Wicklow (UK Parliament constituency)'");
  assert.equal(r.credit, "Wikipedia contributors, 'Wicklow (UK Parliament constituency)'");
  assert.deepEqual(r.rules.map((x) => x.id), ['wikipedia']);
});

test('a Wikipedia row names the work its article cites for the table, only when the citations come from that article', () => {
  const sources = [
    { url: 'https://en.wikipedia.org/wiki/Belfast_West_(Assembly_constituency)', origin: 'correction' },
    { title: 'NI Assembly Election 1998', publisher: 'EONI', url: 'https://www.eoni.org.uk/x', origin: 'wikipedia-citation', scope: 'this contest', checked: false },
    { title: 'Northern Ireland ELECTIONS: West Belfast', url: 'https://www.ark.ac.uk/elections/awb.htm', origin: 'wikipedia-citation', scope: 'article', checked: true },
  ];
  const r = contestReuse(terms, sources, { tableArticle: 'Belfast West (Assembly constituency)' });
  assert.equal(r.citation, "Wikipedia, 'Belfast West (Assembly constituency)', citing NI Assembly Election 1998 (EONI)");
  assert.doesNotMatch(r.citation, /not seen/);
  // Harvested from another article (a council election page, not this biography): no "citing".
  assert.equal(contestReuse(terms, sources, { tableArticle: '1998 Northern Ireland Assembly election' }).citation, "Wikipedia, 'Belfast West (Assembly constituency)'");
  assert.equal(contestReuse(terms, sources).citation, "Wikipedia, 'Belfast West (Assembly constituency)'");
  assert.deepEqual(articleCites(sources), ['NI Assembly Election 1998 (EONI)']);
  assert.equal(wikipediaArticle({ url: 'https://en.wikipedia.org/wiki/Galway_(D%C3%A1il_constituency)#1921' }), 'Galway (Dáil constituency)');
  assert.equal(wikipediaArticle({ title: 'A book' }), 'A book');
  assert.ok(sameArticle('Belfast_West_(Assembly_constituency)', 'belfast west (assembly constituency)'));
});

test('DHLGH open data and ElectionsNI are share-alike too, credited to their source', () => {
  const r = contestReuse(terms, [{ url: 'https://opendata.housing.gov.ie/dataset/local-elections-2019', origin: 'import' }]);
  assert.equal(r.set, 'share-alike');
  assert.match(r.credit, /Department of Housing/);
  assert.equal(contestReuse(terms, [{ url: 'https://electionsni.org/x', origin: 'import' }]).set, 'share-alike');
});

test('figures taken from the DHLGH results books put the contest in the share-alike files, whatever else supports it', () => {
  const ei = { url: 'https://electionsireland.org/result.cfm?election=2019L&cons=1', origin: 'import' };
  const book = { title: 'Local Elections 2019, p. 25', url: 'https://opendata.housing.gov.ie/dataset/x.pdf#page=25', origin: 'import', checked: true };
  const r = contestReuse(terms, [ei, book]);
  assert.equal(r.set, 'share-alike');
  assert.match(r.citation, /Local Elections 2019, p\. 25/);
  assert.match(r.credit, /Department of Housing/);
  assert.match(r.credit, /ElectionsIreland/);
  assert.equal(contestReuse(terms, [ei, { ...book, origin: 'correction', checked: false }]).set, 'share-alike');
  // only compared with the book: the figures are the other source's
  assert.equal(contestReuse(terms, [ei, { ...book, origin: 'web-check' }]).set, 'cc-by');
});

test('a contest whose counts are taken from Wikipedia is share-alike and credits it; one that only cites Wikipedia stays (owner, 7 Dec 2026)', () => {
  const ei = { url: 'https://electionsireland.org/result.cfm?election=1951&cons=42', origin: 'import' };
  const article = { title: 'Clare (Dáil constituency)', publisher: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Clare_(D%C3%A1il_constituency)', origin: 'import', checked: false };
  const r = contestReuse(terms, [ei, { ...article, counts: true }]);
  assert.equal(r.set, 'share-alike');
  assert.match(r.credit, /^Wikipedia contributors, 'Clare/);
  assert.match(r.credit, /ElectionsIreland/);
  assert.equal(contestReuse(terms, [ei, article]).set, 'cc-by');
  assert.equal(contestReuse(terms, [ei, { ...article, origin: 'correction' }]).set, 'cc-by');
  // its counts replaced from an official sheet: back in the CC BY files
  assert.equal(contestReuse(terms, [ei, { url: 'https://opac.oireachtas.ie/x.pdf', origin: 'import', counts: true }]).set, 'cc-by');
});

test('a contest withheld: on a no-licence compilation only, or on no source, with the reason', () => {
  const r = contestReuse(terms, [{ url: 'https://www.electoralcalculus.co.uk/x', origin: 'import' }, { url: 'https://en.wikipedia.org/wiki/X', scope: 'article', origin: 'wikipedia-citation', checked: true }]);
  assert.equal(r.set, null);
  assert.equal(r.reason, 'rests only on Electoral Calculus (cross-check only)');
  assert.equal(contestReuse(terms, []).reason, 'no source supports its figures');
});

test('a contest whose result was checked against a printed source is in the CC BY files, citing that source first, even beside Wikipedia', () => {
  const walker = { title: 'Parliamentary Election Results in Ireland', publisher: 'Royal Irish Academy', origin: 'web-check', checked: true, check: 'Compared candidates, votes, winner with the book. All agree.' };
  const r = contestReuse(terms, [{ url: 'https://en.wikipedia.org/wiki/X', origin: 'import' }, walker]);
  // a check that does not say what was compared can't be told from Wikipedia
  assert.equal(contestReuse(terms, [{ url: 'https://en.wikipedia.org/wiki/X', origin: 'import' }, { ...walker, check: null }]).set, 'share-alike');
  assert.equal(r.set, 'cc-by');
  assert.equal(r.cite, walker);
  assert.deepEqual(r.rules, []);
  assert.equal(r.citation, citationText(walker));
});

test('a contest on ElectionsIreland or IrelandElection.com is in the CC BY files, with its credit', () => {
  const r = contestReuse(terms, [{ url: 'https://electionsireland.org/result.cfm?election=2020&cons=32', origin: 'import', checked: false }]);
  assert.equal(r.set, 'cc-by');
  assert.deepEqual(r.rules.map((x) => x.id), ['electionsireland']);
  assert.equal(r.credit, 'ElectionsIreland.org (https://electionsireland.org/)');
  assert.equal(contestReuse(terms, [{ url: 'https://irelandelection.com/x', origin: 'import' }]).set, 'cc-by');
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

test('an electorate read from Wikipedia is left empty in the CC BY files, with the turnout worked from it, and kept in the share-alike files', () => {
  assert.deepEqual(withheldFields(terms, { electorateSource: 'Wikipedia, Galway Borough' }), ['electorate', 'turnout_pct']);
  assert.deepEqual(withheldFields(terms, { electorateSource: 'Wikipedia, Galway Borough' }, 'cc-by'), ['electorate', 'turnout_pct']);
  assert.deepEqual(withheldFields(terms, { electorateSource: 'Wikipedia, Galway Borough' }, 'share-alike'), []);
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
  assert.ok(a.excluded.some((x) => x.name === 'Electoral Calculus'));
  assert.ok(!a.excluded.some((x) => x.name === 'Wikipedia'));
  assert.ok(a.elsewhere.some((x) => x.name === 'Wikipedia'));
  assert.ok(a.elsewhere.some((x) => x.name === 'ElectionsNI'));
  const wp = terms.rules.find((/** @type {{ id: string }} */ r) => r.id === 'wikipedia');
  const s = attribution(terms, [wp], 'share-alike');
  assert.equal(s.licence.id, 'CC-BY-SA-4.0');
  assert.ok(s.credits.some((c) => c.startsWith('Wikipedia contributors')));
  assert.ok(!s.elsewhere.some((x) => x.name === 'Wikipedia'));
});

test('a share-alike contest\'s rows carry its citation and credit, and keep a Wikipedia electorate', () => {
  const el = { key: 'house-of-commons-of-the-united-kingdom__1832-12-08', slug: 'x', display_title: '1832 general election', body: 'House of Commons', body_slug: 'house-of-commons-of-the-united-kingdom', kind: 'general', voting_system: 'fptp', date: '1832-12-08', year: 1832 };
  const contest = { seq: 3, name: 'Down', slug: 'down', seats_total: 2, electorate: 3000, turnout_pct: 60, meta: {} };
  const cands = [{ name: 'A Member', person_id: 1, party_label: 'Conservative', first_prefs: 900, final_votes: 900, elected: 1, meta: {} }];
  const reuse = contestReuse(terms, [{ url: 'https://en.wikipedia.org/wiki/Down_(UK_Parliament_constituency)', origin: 'import' }]);
  const rows = contestRows({ terms, el, contest, cands, reuse, status: 'cited', withheld: withheldFields(terms, { electorateSource: 'Wikipedia, Down' }, 'share-alike'), gss: null, ballotId: null, origin: 'https://civgraph.net' });
  assert.equal(rows.contest['source'], "Wikipedia, 'Down (UK Parliament constituency)'");
  assert.equal(rows.contest['credit'], "Wikipedia contributors, 'Down (UK Parliament constituency)'");
  assert.equal(rows.contest['electorate'], 3000);
  assert.equal(rows.candidacies[0]?.['source_url'], 'https://en.wikipedia.org/wiki/Down_(UK_Parliament_constituency)');
});

test('the release writes each set to its own files under its own licence, and --check holds it', async () => {
  const { mkdtempSync, rmSync, writeFileSync: write } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { writeRelease, checkRelease, SHARE_ALIKE_BULK } = await import('../../scripts/build/elections-app/open-data.mjs');
  const el = { key: 'dail-eireann__1923-08-27', slug: 'dail-eireann-1923', display_title: '1923 general election', body: 'Dáil Éireann', body_slug: 'dail-eireann', kind: 'general', voting_system: 'stv-hare', date: '1923-08-27', year: 1923 };
  const cands = [{ name: 'A Member', person_id: 1, party_label: 'Cumann na nGaedheal', first_prefs: 900, final_votes: 900, elected: 1, meta: {} }];
  const make = (/** @type {any[]} */ sources, /** @type {number} */ seq) => {
    const reuse = contestReuse(terms, sources);
    const contest = { seq, name: `Area ${seq}`, slug: `area-${seq}`, seats_total: 1, meta: {} };
    const rows = contestRows({ terms, el, contest, cands, reuse, status: 'cited', withheld: [], gss: null, ballotId: null, origin: 'https://civgraph.net' });
    return { reuse, rows, json: { ...rows.contest, sources: [], candidates: rows.candidacies } };
  };
  const cc = make([{ url: 'https://electionsireland.org/result.cfm?x=1', origin: 'import' }], 1);
  const sa = make([{ url: 'https://en.wikipedia.org/wiki/Limerick_(D%C3%A1il_constituency)', origin: 'import' }], 2);
  const set = (/** @type {any} */ c) => ({ candidacies: c.rows.candidacies, contests: [c.rows.contest], counts: [], jsonContests: [c.json] });
  const release = {
    elections: [{ el, withheld: [{ election_key: el.key, contest_seq: 3, contest: 'Area 3', date: el.date, reason: 'no source supports its figures' }], sets: { 'cc-by': set(cc), 'share-alike': set(sa) } }],
    attribution: attribution(terms, cc.reuse.rules, 'cc-by'),
    shareAlike: attribution(terms, sa.reuse.rules, 'share-alike'),
  };
  const dir = mkdtempSync(join(tmpdir(), 'open-data-'));
  try {
    const index = writeRelease(release, dir, terms);
    assert.equal(index.totals.contests, 1);
    assert.equal(index.totals.contestsShareAlike, 1);
    assert.equal(index.totals.contestsWithheld, 1);
    const e = index.elections[0];
    assert.equal(e.files.shareAlikeJson, `elections/${el.key}-share-alike.json`);
    const byPath = new Map(index.files.map((f) => [f.path, f]));
    assert.equal(byPath.get(`${SHARE_ALIKE_BULK}-contests.csv.gz`)?.licence, 'CC-BY-SA-4.0');
    assert.equal(byPath.get(`elections/${el.key}.json`)?.licence, 'CC-BY-4.0');
    assert.ok(index.bulk.every((f) => !f.path.includes('share-alike')));
    assert.ok(index.shareAlike.bulk.every((f) => f.licence === 'CC-BY-SA-4.0'));
    const { readFileSync: read } = await import('node:fs');
    const main = JSON.parse(read(join(dir, e.files.json), 'utf8'));
    assert.equal(main.contests.length, 1);
    assert.equal(main.shareAlike.json, e.files.shareAlikeJson);
    const shared = JSON.parse(read(join(dir, e.files.shareAlikeJson), 'utf8'));
    assert.equal(shared.licence.id, 'CC-BY-SA-4.0');
    assert.match(shared.contests[0].source, /^Wikipedia, 'Limerick \(Dáil constituency\)'$/);
    const pkg = JSON.parse(read(join(dir, 'datapackage.json'), 'utf8'));
    assert.equal(pkg.resources.find((/** @type {any} */ r) => r.name === 'share-alike-contests').licenses[0].name, 'CC-BY-SA-4.0');
    assert.match(read(join(dir, 'README.txt'), 'utf8'), /share-alike files: Creative Commons Attribution-ShareAlike 4\.0/);
    assert.deepEqual(checkRelease(dir, terms).problems, []);
    // A share-alike contest put into the CC BY file is caught.
    const tampered = { ...main, contests: [...main.contests, shared.contests[0]] };
    write(join(dir, e.files.json), `${JSON.stringify(tampered)}\n`);
    const problems = checkRelease(dir, terms).problems;
    assert.ok(problems.some((p) => /not the bytes/.test(p)));
    assert.ok(problems.some((p) => /\(share-alike\), in the cc-by files/.test(p)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
