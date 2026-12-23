/** The Elections app's "Rejected ballot papers" and "Postal and proxy votes" sections and its recall petition page (w63-figures). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { contestBallotPapers, statisticsByElection } from '@civgraph/core/ballot-paper-statistics.mjs';
import { BALLOT_PAPERS_TEXT as T, ballotPapersHtml, contestBallotPapersHtml } from '../../site/apps/elections/lib/ballot-papers.js';
import { esc, fmtDate, fmtInt, fmtPct } from '../../site/apps/elections/lib/format.js';
import { RECALL_PETITION_TEXT, recallPetitionHtml } from '../../site/apps/elections/views/recall-petition.js';

/** @param {string} file */
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const byKey = statisticsByElection(JSON.parse(read('data/elections/ballot-paper-statistics.json')), (file) => JSON.parse(read(file)).rows);
const f = { esc, fmtInt, fmtPct, fmtDate };
const stats = (/** @type {string} */ key) => /** @type {any} */ (byKey.get(key));
const W = 'house-of-commons-of-the-united-kingdom__';
const count = (/** @type {string} */ html, /** @type {RegExp} */ re) => (html.match(re) || []).length;

test('an election with no statistics has no section', () => {
  assert.equal(ballotPapersHtml(null, f, 'x'), '');
  assert.equal(contestBallotPapersHtml(null, null, f), '');
});

test('a Westminster election: every constituency and the total, the booklet\'s terms, the page, the CSV', () => {
  const html = ballotPapersHtml(stats(`${W}2001-06-07`), f, 'w2001');
  assert.equal(count(html, /data-ballot-row/g), 36);
  assert.equal(count(html, /data-ballot-total/g), 2);
  for (const term of [T.officialMark, T.moreThanOneCandidate, T.identifiable, T.uncertain, 'Issued under Regulation 76(2)', T.proxies]) assert.ok(html.includes(`>${esc(term)}</th>`), term);
  assert.ok(html.includes('7,038') && html.includes('31,104') && html.includes('10,015'));
  assert.ok(html.includes(', p. 30') && html.includes(', p. 33-35, proxy votes, p. 32'));
  assert.ok(html.includes('download="w2001-rejected-ballot-papers.csv"') && html.includes('download="w2001-postal-votes.csv"'));
  assert.ok(html.includes(esc(T.separate)) && html.includes('Open Government Licence v3.0'));
});

test('postal votes alone are not headed "and proxy votes", and nothing says proxies are held', () => {
  const html = ballotPapersHtml(stats('northern-ireland-assembly__1982-10-20'), f, 'a1982');
  assert.ok(html.includes(`>${T.postalOnlyHeading}</h2>`) && !html.includes(T.postalHeading) && !html.includes(esc(T.separate)));
  assert.equal(count(html, /<th scope="col"/g), 4);
});

test('the 1998 referendum: turnout by constituency, postal and proxy votes, and no rejected reasons', () => {
  const html = ballotPapersHtml(stats('northern-ireland-referendum__1998-05-22-belfast-agreement'), f, 'r1998');
  assert.ok(html.includes('1,175,741') && html.includes('953,583') && html.includes('81.10%'));
  assert.ok(!html.includes('data-ballot-papers="rejected"'));
  assert.equal(count(html, /data-ballot-row/g), 36);
});

test('the 1973 border poll: reasons as a list, "question" not "candidate", and the search extracts marked', () => {
  const s = stats('northern-ireland-referendum__1973-03-08-border-poll');
  const html = ballotPapersHtml(s, f, 'r1973');
  assert.ok(html.includes(T.moreThanOneQuestion) && !html.includes(T.moreThanOneCandidate));
  assert.ok(html.includes('3,333') && html.includes('5,973'));
  assert.equal(count(html, /data-search-extract/g), 2);
  assert.ok(!html.includes('Open Government'));
  assert.equal(contestBallotPapersHtml(contestBallotPapers(s, 'Northern Ireland'), s, f), html);
});

test('a contest shows its own figures, nil as 0', () => {
  const s = stats(`${W}2001-06-07`);
  const html = contestBallotPapersHtml(contestBallotPapers(s, 'Belfast East'), s, f);
  assert.ok(html.includes('>202</td>') && html.includes('>933</td>') && html.includes('>224</td>') && html.includes('>0</td>'));
  assert.ok(contestBallotPapersHtml(contestBallotPapers(stats('northern-ireland-assembly__2003-11-26'), 'Foyle'), stats('northern-ireland-assembly__2003-11-26'), f).includes('page 2 of the PDF'));
});

test('a recall petition has signatures, signing sheets and its real dates, and no votes, seats or ballots', () => {
  const petition = { incumbent: 'Ian Paisley Jr', incumbentParty: 'Democratic Unionist Party', electorate: 75428, signed: 7099, threshold: 7543, triggered: false, opened: '2018-08-08', closed: '2018-09-19', declared: '2018-09-20', rejectedSheets: { officialMark: 0, uncertain: 14, total: 14 } };
  const detail = /** @type {any} */ ({ key: 'house-of-commons-of-the-united-kingdom__2018-09-19', title: '2018 North Antrim recall petition', body: 'House of Commons of the United Kingdom', bodySlug: 'house-of-commons-of-the-united-kingdom' });
  const html = recallPetitionHtml({ detail, petition, name: 'North Antrim', onContest: false, sources: '' });
  for (const part of ['7,099', '7,543', '75,428', '9.4%', '08 Aug 2018 to 19 Sep 2018', '20 Sep 2018', RECALL_PETITION_TEXT.rejected]) assert.ok(html.includes(part), part);
  assert.doesNotMatch(html, /7,090|7,113|\bvotes?\b|ballot|seats|spoil/i);
});

test('every word is in the translation sources', () => {
  const strings = read('data/i18n/strings/elections.txt').replace(/\r\n/g, '\n');
  for (const text of [...Object.values(T), ...Object.values(RECALL_PETITION_TEXT)]) assert.ok(strings.includes(` ${text} ¦`), text);
});
