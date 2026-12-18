// Stream w48-small-data (7 Dec 2026): the Dáil bye-election counts read from newspapers must close by
// their own arithmetic and match the contest file; the History of Parliament's differing estimates
// must be the ones its pages print.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contestNotes } from '../../scripts/build/election-manifest/classify.mjs';
import { wikipediaElectorateSource } from '../../scripts/build/election-manifest/records.mjs';

/** @param {string} file @returns {any} */
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const SOURCE = 'data/elections-source/data/elections';
const COUNTS = ['1946-06-14/cork-borough', '1947-10-29/dublin-county', '1947-10-29/tipperary', '1947-10-29/waterford', '1949-11-16/donegal-west'];

test('W48-SD-01 each newspaper count sums to the valid poll and starts from the first preferences on file', () => {
  for (const key of COUNTS) {
    const sheet = json(`data/elections/dail-wikipedia-counts/${key}.json`);
    const contest = json(`${SOURCE}/dail-eireann/${key}.json`);
    assert.equal(sheet.meta.valid_poll, contest.meta.valid_poll, key);
    assert.equal(sheet.meta.quota, Math.floor(sheet.meta.valid_poll / 2) + 1, key);
    assert.deepEqual(new Map(sheet.candidates.map((/** @type {any} */ c) => [c.name, c.counts[0]]).sort()),
      new Map(contest.candidates.map((/** @type {any} */ c) => [c.name, c.first_pref]).sort()), key);
    for (let k = 0; k < sheet.numCounts; k += 1) {
      const sum = sheet.candidates.reduce((/** @type {number} */ s, /** @type {any} */ c) => s + (c.counts[k] ?? 0), 0) + (sheet.nonTransferable[k] ?? 0);
      assert.equal(sum, sheet.meta.valid_poll, `${key} count ${k + 1}`);
    }
    assert.equal(sheet.candidates.filter((/** @type {any} */ c) => c.electedAt).length, 1, key);
  }
});

test('W48-SD-02 the corrected Donegal East 1948 figures add up', () => {
  const fix = json('data/elections/corrections/source-checked-fixes.json').records
    .find((/** @type {any} */ r) => r.sourceFile === `${SOURCE}/dail-eireann/1948-12-07/donegal-east.json`);
  const [candidate, valid, quota] = fix.operations;
  const others = json(fix.sourceFile).candidates.filter((/** @type {any} */ c) => c.name !== candidate.name);
  assert.equal(others.length, 2);
  assert.equal(others.reduce((/** @type {number} */ s, /** @type {any} */ c) => s + c.first_pref, candidate.set.first_pref), valid.value);
  assert.equal(quota.value, Math.floor(valid.value / 2) + 1);
});

test('W48-SD-03 three borough electorates say the History of Parliament differs; Mayo 1846 has none', () => {
  const records = json('data/elections/corrections/wikipedia-electorates.json').records;
  assert.ok(!records.some((/** @type {any} */ r) => r.sourceFile.endsWith('/1846-03-02/mayo.json')));
  const differing = records.filter((/** @type {any} */ r) => r.differsFrom);
  assert.equal(differing.length, 3);
  const pages = json('data/elections/hop/hop-irish-constituencies.json').constituencies;
  for (const r of differing) {
    const page = pages.find((/** @type {any} */ c) => c.url === r.differsFrom.url);
    const printed = page.background.find((/** @type {any} */ b) => b.label === 'Estimated number qualified to vote').value;
    assert.ok(printed.startsWith(r.differsFrom.figure), `${r.sourceFile}: ${printed}`);
    assert.ok(!r.alsoIn, r.sourceFile);
  }
  assert.equal(wikipediaElectorateSource({ source: { title: 'Drogheda' }, differsFrom: { title: 'The History of Parliament, Drogheda', figure: 'about 650' } }),
    'Wikipedia, Drogheda; The History of Parliament, Drogheda estimates the number qualified to vote differently (about 650)');
});

test('W48-SD-04 the Electorate note credits the shown figure as well as its own note in the file', () => {
  const note = (/** @type {any} */ raw) => contestNotes(raw).find((n) => n.label === 'Electorate')?.text;
  const Constituency = { countInfo: { Total_Electorate: '878' } };
  assert.equal(note({ electorateNote: 'Number of voters: about 1,000' }), 'Number of voters: about 1,000');
  assert.equal(note({ Constituency, electorateSource: 'Wikipedia, Londonderry', electorateNote: 'Number of voters: about 1,000' }), '878: Wikipedia, Londonderry. Number of voters: about 1,000');
  assert.equal(note({ Constituency, electorateSource: 'Wikipedia, Galway; The History of Parliament estimates (about 2,100)', electorateNote: 'about 2,100 (History of Parliament)' }), '878: Wikipedia, Galway; The History of Parliament estimates (about 2,100)');
  assert.equal(note({ Constituency }), undefined);
});

// The House of Commons return of freeholders registered up to 1 May 1831 (Parliamentary Papers 1831,
// vol. XVI, p. 197), as read from the page images: county, £50, £20 and £10 freeholders, total.
const FREEHOLDERS_1831 = `antrim 752 395 1296 2443
county-armagh 295 231 1087 1613
county-carlow 321 97 193 611
cavan 462 344 781 1587
clare 579 293 930 1802
county-cork 2280 452 447 3179
donegal 66 92 811 969
down 887 338 1902 3127
county-dublin 1223 496 109 1828
fermanagh 273 251 920 1444
county-galway 897 299 1812 3008
kerry 632 355 178 1165
kildare 682 122 190 994
county-kilkenny 767 798 383 1948
king-s-county 788 202 318 1308
leitrim 336 181 554 1071
county-limerick 1418 1126 1369 3913
county-londonderry 488 215 836 1539
county-longford 204 85 463 752
county-louth 295 113 380 788
mayo 583 346 335 1264
meath 784 160 302 1246
monaghan 464 254 946 1664
queen-s-county 941 183 303 1427
roscommon 468 357 470 1295
county-sligo 399 315 299 1013
tipperary 2015 411 475 2901
tyrone 265 316 701 1282
county-waterford 458 476 488 1422
westmeath 395 163 366 924
county-wexford 661 328 697 1686
wicklow 314 122 513 949`.split('\n').map((line) => line.split(' '));

test('W48-SD-05 the 1831 general election: every county electorate is the return of freeholders, and so are the five by-elections after it; Dublin University and Galway Borough have none', () => {
  const body = `${SOURCE}/house-of-commons-of-the-united-kingdom`;
  const dir = `${body}/1831-04-28`;
  const wikipedia = new Set(json('data/elections/corrections/wikipedia-electorates.json').records.map((/** @type {any} */ r) => r.sourceFile));
  const fixes = json('data/elections/corrections/source-checked-fixes.json').records;
  const fixOf = (/** @type {string} */ file) => {
    const own = fixes.filter((/** @type {any} */ r) => r.sourceFile === file);
    assert.equal(own.length, 1, file);
    assert.ok(!wikipedia.has(file), file);
    return Object.fromEntries(own[0].operations.map((/** @type {any} */ op) => [op.path, op.value]));
  };
  assert.equal(FREEHOLDERS_1831.length, 32);
  for (const [county, fifty, twenty, ten, total] of FREEHOLDERS_1831) {
    assert.equal(Number(fifty) + Number(twenty) + Number(ten), Number(total), county);
    const file = `${dir}/${county}.json`;
    const set = fixOf(file);
    assert.equal(set['Constituency.countInfo.Total_Electorate'], total, county);
    assert.match(set['electorateSource'], /^Freeholders registered up to 1 May 1831 \(House of Commons return/, county);
    // Two seats, so at most two votes an elector: the votes need no more electors than are registered.
    const { countInfo, countGroup } = json(file).Constituency;
    const votes = countGroup.reduce((/** @type {number} */ s, /** @type {any} */ c) => s + Number(String(c.Total_Votes || 0).replace(',', '')), 0);
    assert.ok(votes / 2 <= Number(total), county);
    assert.equal(countInfo.Total_Poll, '', county);
  }
  for (const [byElection, county] of [['1831-07-25/roscommon', 'roscommon'], ['1831-08-11/county-meath', 'meath'], ['1831-09-27/county-wexford', 'county-wexford'],
    ['1831-09-28/county-louth', 'county-louth'], ['1832-08-08/county-tipperary', 'tipperary']]) {
    assert.deepEqual(fixOf(`${body}/${byElection}.json`), fixOf(`${dir}/${county}.json`), byElection);
  }
  const galway = `${dir}/galway-borough.json`;
  assert.ok(!wikipedia.has(galway));
  assert.equal(contestNotes(json(galway)).find((n) => n.label === 'Electorate')?.text, 'Estimated number qualified to vote: about 2,100 in 1831 (History of Parliament)');
  // No electorate; the 80 who voted came later (Stooks Smith, one seat, equal to the votes: w59-papers round 2, owner yes of 18 Dec 2026).
  assert.deepEqual(fixOf(`${dir}/dublin-university.json`), { electorateNote: 'The History of Parliament gives 96 as the full number of electors', 'Constituency.countInfo.Total_Poll': '80' });
});
