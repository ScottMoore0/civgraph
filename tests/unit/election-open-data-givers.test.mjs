import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { reachOf, recordedGivers } from '../../scripts/build/elections-app/open-data-givers.mjs';
import { contestReuse, withheldFields } from '../../scripts/build/elections-app/open-data-model.mjs';

const terms = JSON.parse(readFileSync(new URL('../../data/elections/open-data-terms.json', import.meta.url), 'utf8'));

// The citations are those of the contests' own records (publish of 29 Dec 2026).
const imported = 'recorded when the contest was imported; not checked against the figures';
const wikipedia = (/** @type {string} */ page) => ({ url: `https://en.wikipedia.org/wiki/${page}`, origin: 'import', checked: false, check: imported });
const walker = { title: 'Parliamentary Election Results in Ireland, 1801-1922', publisher: 'Royal Irish Academy', origin: 'bibliography', scope: 'this contest', checked: false, check: 'the volume covers this body and date; its figures have not been checked against ours' };
const paper = (/** @type {string} */ title, /** @type {string} */ id, /** @type {object} */ more) => ({ title, publisher: 'House of Commons', url: `https://archive.org/details/${id}`, scope: 'this contest', checked: true, ...more });

test('Londonderry, 26 May 1842: the return of electors gives the electorate only, so the contest is Wikipedia\'s', () => {
  const sources = [
    wikipedia('Londonderry_(UK_Parliament_constituency)'),
    paper('Returns of parliamentary electors in Ireland, 1842-3 (Parliamentary Papers 1844, xliii, 323), p. 18', 'op1246130-1001', { origin: 'correction', supplies: ['electorate'], check: 'checked against this source, and corrected: electorate' }),
    walker,
  ];
  const r = contestReuse(terms, sources, { figures: { electorate: 2 }, result: { candidates: [{ name: 'Robert Bateson Jnr', votes: null, elected: true }], electorate: true } });
  assert.equal(r.set, 'share-alike');
  assert.equal(r.citation, "Wikipedia, 'Londonderry (UK Parliament constituency)'");
  assert.equal(r.credit, "Wikipedia contributors, 'Londonderry (UK Parliament constituency)'");
});

test('County Dublin, 1806: a return that gives the poll; the record names Walker for who stood and who won, so CC BY, citing him', () => {
  const sources = [
    paper('Return of the number of electors polled at contested elections in Ireland since 1805 (H.C. 1829 (208), xxii, 1), p. 10', 'op1244488-1001', { origin: 'correction', supplies: ['figures'], check: 'checked against this source, and corrected: figures' }),
    { title: 'The History of Parliament: the House of Commons 1790-1820', origin: 'bibliography', scope: 'this contest', checked: true, check: 'members returned read from this page and agreed with ours; so did every figure it prints' },
    walker,
  ];
  const result = { candidates: [{ name: 'Hans Hamilton', votes: 545, elected: true }, { name: 'Frederick John Falkiner', votes: 455, elected: true }, { name: 'Luke White', votes: 357 }] };
  const r = contestReuse(terms, sources, { figures: { totalPoll: 1, candidates: 3, elected: 3 }, result });
  assert.equal(r.set, 'cc-by');
  assert.equal(r.cite, walker);
});

test('Bandon, 1832: Walker\'s printed votes agree in full, so CC BY and cited to him, beside Wikipedia and a return of electors', () => {
  const read = { ...walker, checked: true, check: '3 figure(s) read from the volume and agreed with ours' };
  const sources = [
    paper('Return of the electors registered … at the last general election (H.C. 1833 (177), xxvii, 289), p. 6', 'op1244941-1001', { origin: 'web-check', check: 'All agree: electorate 266 (electors registered at the general election of December 1832).' }),
    read,
    wikipedia('Bandon_(UK_Parliament_constituency)'),
  ];
  const result = { candidates: [{ name: 'William Smyth Bernard', votes: 133, elected: true }, { name: 'Jacob Biggs', votes: 100 }], electorate: true };
  const r = contestReuse(terms, sources, { result });
  assert.equal(r.set, 'cc-by');
  assert.equal(r.cite, read);
  // two agreed figures may be the electorate and one man's votes: it can't be told
  assert.equal(contestReuse(terms, sources.map((s) => (s === read ? { ...read, check: '2 figure(s) read from the volume and agreed with ours' } : s)), { result }).set, 'share-alike');
});

test('County Cork, 2 July 1847: share-alike, with its electorate; a CC BY file would keep it too, as the paper prints it', () => {
  const sources = [
    wikipedia('County_Cork_(UK_Parliament_constituency)'),
    paper('Returns of the number of electors registered in Ireland in 1837 and 1848 (H.C. 1847-8 (691), lvii, 203), p. 8', 'op1246518-1001', { origin: 'web-check', check: 'All agree: electorate 4,474 (electors registered on 1 February 1847).' }),
    walker,
  ];
  const figures = { electorate: 1 };
  const result = { candidates: [{ name: 'Maurice Power', votes: 833, elected: true }, { name: 'Nicholas Leader', votes: 544 }], electorate: true };
  const said = { electorateSource: "Wikipedia, 'County Cork (UK Parliament constituency)'" };
  assert.equal(contestReuse(terms, sources, { figures, result }).set, 'share-alike');
  assert.deepEqual(withheldFields(terms, said, 'share-alike', { sources, figures, electorate: 4474 }), []);
  assert.deepEqual(withheldFields(terms, said, 'cc-by', { sources, figures, electorate: 4474 }), []);
  assert.deepEqual(withheldFields(terms, said, 'cc-by', { sources, figures, electorate: 4400 }), ['electorate', 'turnout_pct']);
  assert.deepEqual(withheldFields(terms, null, 'cc-by', { sources, figures: { validPoll: 1 } }), ['valid_poll']);
});

test('the record\'s own word comes first: a result it gives to Wikipedia is share-alike whatever was compared, one it gives to a book is not', () => {
  const checked = { title: 'Belfast West (count spreadsheet)', url: 'https://www.ark.ac.uk/elections/x.xlsx', origin: 'web-check', scope: 'this contest', checked: true, check: "Compared candidate names, electorate, valid poll, seats, votes (2 candidates) with ARK's count spreadsheet for this contest. All agree." };
  const result = { candidates: [{ name: 'A', votes: 10, elected: true }, { name: 'B', votes: 5 }] };
  const sources = [wikipedia('X'), checked];
  assert.equal(contestReuse(terms, sources, { result }).set, 'cc-by');
  assert.equal(contestReuse(terms, sources, { result, figures: { 'votes@A': 1 } }).set, 'share-alike');
  assert.equal(contestReuse(terms, sources, { result, figures: { all: 2 } }).cite, checked);
  assert.equal(contestReuse(terms, sources, { result, figures: { 'party@A': 1 } }).set, 'cc-by');
  // later counts that nothing gives a source for
  assert.equal(contestReuse(terms, sources, { result: { ...result, counts: true } }).set, 'share-alike');
});

test('what a source gives, from what it supplied or was compared for', () => {
  const result = { candidates: [{ name: 'John Martin', votes: 1578, elected: true }, { name: 'George Greville-Nugent', votes: 411 }], electorate: true };
  const web = (/** @type {string} */ check, scope = 'this contest') => reachOf({ origin: 'web-check', checked: true, scope, check }, result);
  assert.equal(web('All agree: electorate 1,578 (returned in 1852).'), 'none');
  assert.equal(web('All agree: John Martin 1,578 votes.'), 'part');
  assert.equal(web('All agree: John Martin 1,578 votes; George Greville-Nugent 411 votes.'), 'all');
  assert.equal(web('All agree: all seats 105.', 'this election'), 'none');
  assert.equal(web("Every candidate's figure as Civgraph has (Martin 1,578; Greville-Nugent 411)."), 'all');
  assert.equal(web('Compared party first-preference totals, members returned, electorate with the book. All agree.'), 'part');
  const unopposed = { candidates: [{ name: 'William Shaw', votes: null, elected: true }] };
  assert.equal(reachOf({ origin: 'web-check', checked: true, check: 'Returned unopposed, as Civgraph has: Cork Examiner, 12 January 1885, p. 2, names the member as returned.' }, unopposed), 'all');
  assert.equal(reachOf({ origin: 'web-check', checked: true, check: 'All agree: William Shaw stood.' }, unopposed), 'part');
  assert.equal(reachOf({ origin: 'correction', supplies: ['party labels'] }, result), 'none');
  assert.equal(reachOf({ origin: 'correction', supplies: ['candidates, votes and winners'] }, result), 'all');
  // consulted for a correction another source settled; without that other source, it can't be told
  const consulted = { origin: 'correction', supplies: ['who was elected'], check: 'also consulted for the correction of the who was elected' };
  assert.equal(reachOf(consulted, result, [{ origin: 'correction', supplies: ['who was elected'], check: 'checked against this source, and corrected: who was elected' }, consulted]), 'none');
  assert.equal(reachOf(consulted, result, [consulted]), 'part');
  assert.equal(recordedGivers([consulted], { candidates: 1, elected: 1 }, result).whole, false);
  assert.equal(recordedGivers([consulted], { candidates: 1, elected: 1, votes: 1 }, result).whole, true);
});
