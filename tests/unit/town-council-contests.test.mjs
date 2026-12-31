// The Republic's town, borough and urban district councils (body ireland-local-towns, stream w68-gaps): the first 20
// contests of 1967, 1974 and 1979, from newspapers of the time, the councils' own minutes and the Department's results
// books. All but Cashel's name only the members elected.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { NO_PARTY_RECORDED, isWinnersOnlyRecord, summarizeResult } from '@civgraph/core/election-domain.mjs';
import { contestStatementErrors } from '@civgraph/core/figure-sources.mjs';
import { formatElectionSubtitle } from '../../scripts/build/election-manifest/classify.mjs';
import { canonicalElectionTitle } from '../../scripts/lib/election-names.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = 'data/elections-source/data/elections/ireland-local-towns';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));

/** date/file -> electorate, total poll, spoilt votes, valid poll (the Department's volume or a newspaper, or null) @type {Record<string, (number | null)[]>} */
const POLLS = {
  '1967-06-28/arklow-urban-district-council': [3619, 2536, 62, 2474],
  '1967-06-28/athy-urban-district-council': [2402, 1585, 30, 1555],
  '1967-06-28/carrickmacross-urban-district-council': [1221, 937, 10, 927],
  '1967-06-28/clonmel-corporation': [5934, 4795, 65, 4730],
  '1967-06-28/dungarvan-urban-district-council': [3383, 2420, 63, 2357],
  '1967-06-28/ennis-urban-district-council': [3751, 2504, 66, 2438],
  '1967-06-28/kilkenny-corporation': [6360, 4711, 111, 4600],
  '1967-06-28/kinsale-urban-district-council': [1112, 811, 13, 798],
  '1967-06-28/loughrea-town-commissioners': [1980, 1297, 33, 1264],
  '1967-06-28/macroom-urban-district-council': [1401, 1118, 7, 1111],
  '1967-06-28/newbridge-town-commissioners': [2203, 1582, 32, 1550],
  '1967-06-28/tuam-town-commissioners': [2295, 1572, 18, 1554],
  '1974-06-18/loughrea-town-commissioners': [2489, 1525, 25, 1500],
  '1974-06-18/newbridge-town-commissioners': [3001, 1828, 42, 1786],
  '1974-06-18/tuam-town-commissioners': [2508, 1826, 15, 1811],
  '1979-06-07/cashel-urban-district-council': [1828, 1287, 36, 1251],
  '1979-06-07/clonmel-corporation': [7555, 5517, 116, 5401],
  '1979-06-07/loughrea-town-commissioners': [2378, 1495, 26, 1469],
  '1979-06-07/newbridge-town-commissioners': [3489, 2069, 35, 2034],
  '1979-06-07/tuam-town-commissioners': [2569, 1930, 27, 1903],
};
/** The four years read whole (Castlebar voted nine days late in 1994), from the 1994 book and volume 2 of the Department's results books: contests, councils, seats, candidates. @type {Record<string, number[]>} */
const VOLUMES = { '1994-06-09': [88, 79, 735, 1429], '1994-06-18': [1, 1, 9, 16], '1999-06-11': [88, 80, 744, 1247], '2004-06-11': [88, 80, 744, 1265], '2009-06-05': [87, 80, 744, 1267] };
/** @type {Record<string, any[]>} */
const books = Object.fromEntries(Object.keys(VOLUMES).map((date) => [date, readdirSync(path.join(ROOT, DIR, date)).map((f) => json(`${DIR}/${date}/${f}`))]));
const bookDocs = Object.values(books).flat();
const CASHEL = '1979-06-07/cashel-urban-district-council';
const docs = Object.fromEntries(Object.keys(POLLS).map((at) => [at, json(`${DIR}/${at}.json`)]));

test('the files, the index and the table are the same contests: 20 of 1967 to 1979, and the books of 1994, 1999, 2004 and 2009', () => {
  const files = readdirSync(path.join(ROOT, DIR)).flatMap((date) => readdirSync(path.join(ROOT, DIR, date)).map((f) => `${date}/${f.replace(/\.json$/, '')}`));
  assert.deepEqual(files.filter((f) => !(f.slice(0, 10) in VOLUMES)).sort(), Object.keys(POLLS).sort());
  assert.equal(files.length, 20 + 89 + 88 + 88 + 87);
  /** @type {{ slug: string, dates: { date: string, constituencies: string[] }[] }} */
  const body = json('data/elections-source/data/elections_index.json').bodies.find((/** @type {{ slug: string }} */ b) => b.slug === 'ireland-local-towns');
  assert.deepEqual(body.dates.flatMap((d) => d.constituencies.map((c) => `${d.date} ${c}`)).sort(), [...Object.values(docs), ...bookDocs].map((d) => `${d.date} ${d.constituency}`).sort());
});

test('nine seats each (twelve in a corporation), filled; the poll figures are the printed ones and add up; every figure names its source', () => {
  for (const [at, [electorate, total, spoiled, valid]] of Object.entries(POLLS)) {
    const doc = docs[at];
    assert.deepEqual(contestStatementErrors(doc), [], at);
    const r = summarizeResult(doc, doc.constituency);
    const seats = at.endsWith('-corporation') ? 12 : 9;
    assert.equal(r.seatsTotal, seats, at);
    // Athy's ninth member has a name the scan does not show clearly, and Clonmel's twelfth of 1979 is not in the extract: both are left out.
    const oneShort = ['1967-06-28/athy-urban-district-council', '1979-06-07/clonmel-corporation'].includes(at);
    assert.equal(r.seatsWon, oneShort ? seats - 1 : seats, at);
    assert.deepEqual([r.electorate, r.totalPoll, r.spoiled, r.validPoll], [electorate, total, spoiled, valid], at);
    if (valid && spoiled) assert.equal(Number(valid) + Number(spoiled), total, at);
  }
});

test('1967 parties: no council has more members of a party than the Department\'s tables, and where not all are given the Department\'s seats by party are beside them', () => {
  // Fianna Fáil, Fine Gael, Labour, others: Table B, pp. 6 to 8.
  const seats = { arklow: [4, 1, 0, 4], athy: [3, 2, 1, 3], carrickmacross: [4, 2, 0, 3], clonmel: [5, 3, 4, 0], dungarvan: [3, 2, 2, 2], ennis: [3, 2, 0, 4], kilkenny: [4, 3, 2, 3], kinsale: [1, 2, 2, 4], loughrea: [4, 1, 0, 4], macroom: [3, 3, 2, 1], newbridge: [4, 3, 2, 0], tuam: [4, 3, 0, 2] };
  const blank = ['athy', 'loughrea', 'newbridge', 'tuam'];
  for (const [town, book] of Object.entries(seats)) {
    const at = Object.keys(docs).find((k) => k.startsWith(`1967-06-28/${town}-`)) ?? '';
    const held = [0, 0, 0, 0];
    for (const g of docs[at].Constituency.countGroup) if (g.Party_Name) held[(['Fianna Fáil', 'Fine Gael', 'Irish Labour'].indexOf(g.Party_Name) + 4) % 4] += 1;
    if (blank.includes(town)) { assert.ok(held.every((n, i) => n <= (book[i] ?? 0)), town); assert.deepEqual(docs[at].alsoGiven.filter((/** @type {any} */ g) => g.value !== null).map((/** @type {any} */ g) => g.value), book.filter((n) => n), town); } else assert.deepEqual(held, book, town);
  }
});

test('a list of the elected says so, and has no votes and no shares', () => {
  for (const [at, doc] of Object.entries(docs)) {
    const r = summarizeResult(doc, doc.constituency);
    assert.equal(isWinnersOnlyRecord(r), at !== CASHEL, at);
    if (at === CASHEL) continue;
    assert.ok(r.candidates.every((c) => c.elected && c.firstPrefs === null), at);
    assert.equal(r.leadingPct, null, at);
  }
});

test('Cashel 1979: twenty candidates; the one first count the article does not print is blank', () => {
  const r = summarizeResult(docs[CASHEL], 'Cashel Urban District Council');
  assert.equal(r.candidates.length, 20);
  assert.equal(r.quota, 126);
  assert.deepEqual(r.candidates.filter((c) => c.firstPrefs === null).map((c) => c.name), ['Michael Browne']);
  const of = (/** @type {string} */ party) => r.candidates.filter((c) => c.party === party).reduce((sum, c) => sum + Number(c.firstPrefs), 0);
  // The article's own party totals; the independents' is 496 with the figure it does not print.
  assert.deepEqual(['Fianna Fáil', 'Fine Gael', 'Irish Labour'].map(of), [356, 291, 108]);
});

test('a town council is counted as a council, on no map, and its year has a title of its own', () => {
  const entry = { body: 'Town councils (Ireland)', bodySlug: 'ireland-local-towns', date: '1979-06-07', constituencies: ['Cashel Urban District Council'] };
  assert.equal(canonicalElectionTitle(entry), '1979 Irish town council elections');
  assert.equal(formatElectionSubtitle(/** @type {any} */ (entry), [{}, {}, {}, {}], 4, false), '4 councils');
  assert.equal(formatElectionSubtitle(/** @type {any} */ (entry), [{}], 1, false), '1 council');
  for (const [date, [contests, councils]] of Object.entries(VOLUMES)) {
    const constituencies = (books[date] ?? []).map((d) => d.constituency);
    assert.equal(formatElectionSubtitle(/** @type {any} */ ({ ...entry, date, constituencies }), constituencies.map(() => ({})), Number(contests), false), councils === 1 ? '1 council' : `${councils} councils`);
  }
});

test('people: each member has a declared key, his name and his council; only the six men printed with a title join a person already held', () => {
  const rows = readFileSync(path.join(ROOT, 'data/elections/persons/label-blanked-identity-keys.csv'), 'utf8').split('\n').filter((l) => l.startsWith('ireland-local-towns__'));
  assert.equal(rows.filter((l) => !OF_VOLUMES.test(l)).length, Object.values(docs).reduce((n, d) => n + d.Constituency.countGroup.length, 0));
  assert.deepEqual(rows.filter((l) => /,(ei|ie):\d+,/.test(l) && !OF_VOLUMES.test(l)).map((l) => l.split(',').slice(2, 4)).sort(), [['D. P. Honan', 'ie:6740'], ['Michael Carty', 'ei:8484'], ['S. Treacy', 'ei:488'], ['S. Treacy', 'ei:488'], ['Seamus Pattison', 'ei:1'], ['T. Kyne', 'ei:2368'], ['V. J. McHugh', 'ei:2389']]);
});

test('what the sources say beside the list is rows of a table, and a source is named by its title alone', () => {
  for (const doc of [...Object.values(docs), ...bookDocs]) {
    const at = `${doc.date} ${doc.constituency}`;
    assert.equal(doc.sourceNote, undefined, at);
    for (const g of doc.alsoGiven ?? []) {
      if (['votes', 'party', 'name'].includes(g.figure) || (g.of && g.count)) assert.ok(doc.Constituency.countGroup.some((/** @type {any} */ c) => c.candidateName === g.of), `${at}: ${g.of}`);
    }
    // In brackets a title has only a place, a description of the volume or an archive's reference.
    for (const s of [doc.source, ...(doc.sources ?? [])]) for (const [, words] of s.title.matchAll(/\(([^()]*)\)/g)) assert.match(words, /^(Cork|typescript tables A to C|February 1975|b|(KCA|LTC1|TTC)[-/].*)$/, `${at}: ${s.title}`);
  }
});

/** the key rows of the volumes' candidates: the batch, and after it the fact that ties the candidate to a person held */
const OF_VOLUMES = /,w68-roi-volumes(: [^",]+)?$/;
/** the first-count row of each candidate @param {any} doc @returns {any[]} */
const candidatesOf = (doc) => doc.Constituency.countGroup.filter((/** @type {any} */ g) => g.Candidate_Id && g.Count_Number === '1');
const number = (/** @type {string} */ v) => Number(v || 0);

test('1994 to 2009: the seats and candidates the volumes count, every figure with its source, and the poll of each contest adds up', () => {
  for (const [date, [contests, councils, seats, candidates]] of Object.entries(VOLUMES)) {
    const docsOf = books[date] ?? [];
    assert.deepEqual([docsOf.length, new Set(docsOf.map((d) => d.constituency.split(', ').pop())).size, docsOf.reduce((n, d) => n + number(d.Constituency.countInfo.Number_Of_Seats), 0), docsOf.reduce((n, d) => n + candidatesOf(d).length, 0)], [contests, councils, seats, candidates], date);
  }
  for (const doc of bookDocs) {
    const at = `${doc.date} ${doc.constituency}`;
    const info = doc.Constituency.countInfo;
    assert.deepEqual(contestStatementErrors(doc), [], at);
    assert.match(doc.source.title, /^Local Elections,? (1994|(1999|2004|2009).*Volume 2), pp?\. \d+(-\d+)?$/, at);
    const elected = candidatesOf(doc).filter((g) => g.Status === 'Elected');
    assert.equal(elected.length, number(info.Number_Of_Seats), at);
    if (!info.Valid_Poll) { assert.ok(elected.every((g) => g.unopposed && g.Total_Votes === ''), at); assert.ok(['1994-06-09 Cootehill Town Commissioners', '1999-06-11 Loughrea Town Commissioners'].includes(at), at); continue; }
    // The book of 1994 gives the spoilt votes of a council with areas in one sum: the area has none, and a note has the sum.
    if (doc.date.startsWith('1994') && doc.constituency.includes(', ')) {
      assert.ok(!info.Spoiled && !info.Total_Poll && doc.alsoGiven.some((/** @type {any} */ g) => g.figure === 'spoiled' && g.whole), at);
    } else assert.equal(number(info.Valid_Poll) + number(info.Spoiled), number(info.Total_Poll), at);
    assert.ok(number(info.Total_Electorate) > number(info.Total_Poll || info.Valid_Poll), at);
    assert.equal(number(info.Quota), Math.floor(number(info.Valid_Poll) / (elected.length + 1)) + 1, at);
    // Kilkenny's sheet of 1999 heads 6,906 first preferences with a valid poll of 6,903, and the contest says so.
    assert.equal(candidatesOf(doc).reduce((n, g) => n + number(g.Candidate_First_Pref_Votes), 0), at === '1999-06-11 Kilkenny Corporation' ? 6906 : number(info.Valid_Poll), at);
    assert.deepEqual(elected.map((g) => number(g.Order_Of_Election)).sort((a, b) => a - b), elected.map((_, i) => i + 1), at);
  }
});

test('1994 to 2009: each total is the last one plus the transfer, but where the book misprints one of them and the contest has it both ways', () => {
  const odd = new Set();
  for (const doc of bookDocs) {
    const at = `${doc.date} ${doc.constituency}`;
    const last = new Map();
    for (const g of doc.Constituency.countGroup) {
      const who = g.Candidate_Id || 'non-transferable';
      const count = number(g.Count_Number);
      /** the figure worked out for this cell @param {string} figure */
      const right = (figure) => (doc.alsoGiven ?? []).find((/** @type {any} */ a) => a.figure === figure && a.count === g.Count_Number && (a.of ?? 'Non-transferable') === g.candidateName)?.value;
      const held = last.get(who);
      const joined = held?.at === count - 1 || who === 'non-transferable';
      const total = right('count') ?? (g.Total_Votes === '' ? null : number(g.Total_Votes));
      const transfer = right('transfer') ?? number(g.Transfers);
      if (right('count') !== undefined || right('transfer') !== undefined) odd.add(at);
      for (const a of doc.alsoGiven ?? []) if (a.figure !== 'validPoll' && a.count === g.Count_Number && (a.of ?? 'Non-transferable') === g.candidateName) assert.equal(a.shown ?? 0, number(a.figure === 'count' ? g.Total_Votes : g.Transfers), `${at}, count ${count}: ${g.candidateName}, as printed`);
      if (count > 1 && total !== null && (joined || !held)) assert.equal(total, (held?.votes ?? 0) + transfer, `${at}, count ${count}: ${g.candidateName}`);
      last.set(who, { at: count, votes: total ?? (held?.votes ?? 0) + transfer });
    }
  }
  assert.equal(odd.size, 16, [...odd].join('; '));
});

test('1994 to 2009: every candidate has a declared key, and one key on one day is one person in two areas of one council', () => {
  const rows = readFileSync(path.join(ROOT, 'data/elections/persons/label-blanked-identity-keys.csv'), 'utf8').split('\n').filter((l) => OF_VOLUMES.test(l));
  assert.equal(rows.length, 1445 + 1247 + 1265 + 1267);
  // a key that is a person already held says which second fact ties them, and no other key does
  assert.deepEqual(rows.filter((l) => /,ei:\d+,,/.test(l) !== /,w68-roi-volumes: (party|.+ (1991|1994|1999|2004|2009|2014))$/.test(l)), []);
  /** @type {Record<string, string[]>} */
  const days = {};
  for (const row of rows) {
    const [election, area, , key] = (row.match(/("[^"]*"|[^,]*)(,|$)/g) ?? []).map((/** @type {string} */ v) => v.replace(/,$/, '').replace(/^"|"$/g, ''));
    (days[`${election} ${key}`] ??= []).push(String(area));
  }
  const twice = Object.entries(days).filter(([, areas]) => areas.length > 1);
  assert.ok(twice.every(([, areas]) => new Set(areas).size === areas.length && new Set(areas.map((a) => a.split(', ')[1])).size === 1 && areas.every((a) => a.includes(', '))), JSON.stringify(twice));
  assert.equal(twice.length, 8);
});

test('1994 to 2009: no party printed is Independent only where the book counts it with the Non-Party candidates, and no name before marriage is shown', () => {
  // The 1994 book counts the candidates it prints no party for under "Others" and never as Non-Party: none is recorded for them,
  // but for two whose label its list of the members elected prints.
  const of1994 = bookDocs.filter((d) => d.date.startsWith('1994'));
  const blank = of1994.flatMap(candidatesOf).filter((g) => g.Party_As_Printed === '');
  assert.equal(blank.filter((g) => !g.Party_Name).length, 95);
  assert.deepEqual(blank.filter((g) => g.Party_Name).map((g) => [g.candidateName, g.Party_Name]).sort(), [['John Maguire', 'Independent'], ['Roddy McGuinn', 'Fianna Fáil']]);
  assert.ok(of1994.every((d) => (d.partyLabels === 'none-recorded') === candidatesOf(d).some((g) => !g.Party_Name)));
  const later = bookDocs.filter((d) => !d.date.startsWith('1994'));
  const open = later.filter((d) => d.partyLabels);
  assert.deepEqual(open.map((d) => [d.date, d.constituency, d.partyLabels]), [['2004-06-11', 'Midleton Town Council', 'none-recorded']]);
  assert.deepEqual(later.flatMap(candidatesOf).filter((g) => !g.Party_Name).map((g) => g.candidateName), ['Margaret Trundle']);
  const { candidates } = summarizeResult(open[0], open[0].constituency);
  assert.deepEqual(candidates.filter((c) => c.party === NO_PARTY_RECORDED).map((c) => c.name), ['Margaret Trundle']);
  assert.deepEqual(bookDocs.flatMap(candidatesOf).filter((g) => /\bn[eé]e\b/i.test(g.candidateName)), []);
});
