// The w58-academic ledger import (scripts/ingest/facts/import_academic_ledger.py; owner's decisions of 18 Dec
// 2026): How Ireland Voted 2002-2016 occupations are the book's own phrase, cited to volume and page, one first
// occupation per TD (undated) and the other volumes' wordings dated to their election; phrases printed over two
// lines are whole.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const occ = JSON.parse(readFileSync('data/elections/persons/reference-occupations.json', 'utf8'));
const mine = Object.entries(occ.people).flatMap(([pid, rows]) => rows
  .filter((r) => /^r\d{2}-\d{4}[a-z]?$/.test(r.source?.fact || ''))
  .map((r) => ({ pid, ...r })));

test('every How Ireland Voted 2002-2016 occupation names its volume, page and DOI', () => {
  assert.ok(mine.length >= 287);
  for (const r of mine) {
    assert.match(r.source.title, /^How Ireland Voted (2002|2007|2011|2016)/, r.source.fact);
    assert.match(String(r.source.page), /^\d+$/, r.source.fact);
    assert.match(r.source.doi, /^10\.\d+\//, r.source.fact);
    assert.ok(r.value.trim().length > 1 && !/ﬁ|\s{2}/.test(r.value), r.source.fact);
  }
});

test('a TD gets one first occupation from these volumes; the dated entries carry the election year', () => {
  const first = new Map();
  for (const r of mine.filter((x) => !x.asAt)) first.set(r.pid, (first.get(r.pid) || 0) + 1);
  assert.equal(first.size, 245);
  assert.ok([...first.values()].every((n) => n === 1));
  const dated = mine.filter((x) => x.asAt);
  assert.equal(dated.length, 42);
  for (const r of dated) assert.equal(r.asAt, r.source.title.slice(18, 22), r.source.fact);
});

test('a phrase printed over two lines is held whole', () => {
  const byFact = new Map(mine.map((r) => [r.source.fact, r.value]));
  assert.equal(byFact.get('r01-0039a'), 'Chief executive of Federation of Transport Operators');
  assert.equal(byFact.get('r08-0118a'), 'Pensions consultant and senior account executive');
});

const tenures = JSON.parse(readFileSync('data/offices/tenures/academic-w59.json', 'utf8')).tenures;
const stage5 = JSON.parse(readFileSync('data/offices/tenures/journal-stage5.json', 'utf8')).tenures;
const nonCandidates = JSON.parse(readFileSync('data/elections/persons/non-candidate-persons.json', 'utf8')).persons;
const factsOf = (t) => t.citations.map((c) => c.fact || '');

test('yearbook tenures: snapshots give in post by, never a start; no stale list is used', () => {
  assert.ok(tenures.length > 400);
  const used = new Set(tenures.flatMap(factsOf));
  assert.ok(!used.has('r04-0083'));
  assert.ok(![...used].some((f) => /^r15-/.test(f) && tenures.some((t) => t.officeId.startsWith('parades-commission') && factsOf(t).includes(f))));
  for (const t of tenures) {
    assert.ok(t.citations.length > 0, t.id);
    assert.ok(!(t.start && t.startBy), t.id);
  }
});

test('tenures settled by research cite two independent records beside the work', () => {
  const settled = tenures.filter((t) => factsOf(t).some((f) => f.startsWith('w59-academic:')));
  assert.equal(settled.length, 10); // 6 of 18 Dec + Foster and McGuinness 2016-17, Browne (w60-data), and Givan's Justice term of 2020-21 (owner, 21 Dec 2026)
  for (const t of settled) assert.ok(t.citations.filter((c) => c.kind !== 'academic').length >= 2, t.id);
  const foster = settled.find((t) => t.personId === '57642' && t.officeId === 'ni-executive-minister-enterprise-trade-and-investment');
  assert.deepEqual([foster.start, foster.end], ['2008-06-09', '2011-05-16']);
  const mallon = settled.find((t) => t.personId === '54816');
  assert.deepEqual([mallon.start, mallon.end], ['1999-11-29', '2001-07-01']);
  assert.ok(!stage5.some((t) => t.id === 'ni-deputy-first-minister:54816:by-2001'), 'the stage-5 tenure is taken over');
});

test('persons registered by this step are in its block and each holds a tenure', () => {
  const mine = nonCandidates.filter((p) => +p.personId >= 905001 && +p.personId <= 905999);
  assert.equal(mine.length, 71);
  const holders = new Set(tenures.map((t) => t.personId));
  for (const p of mine) assert.ok(holders.has(p.personId), p.displayName);
});

// w60-data (owner decision B7, 20 Dec 2026): the rows that waited on the page images, and offices two sources settle.
test('rows read off a poor print are filed once the page image confirms or corrects them', () => {
  const office = new Map(tenures.flatMap((t) => factsOf(t).map((f) => [f, t.officeId])));
  const person = new Map(tenures.flatMap((t) => factsOf(t).map((f) => [f, t.personId])));
  const D = 'ni-assembly-committee-deputy-chair-';
  for (const [fact, pid, committee] of [
    ['r21-0049', '13828', 'business'], ['r21-0051', '58186', 'committee-of-the-centre'], ['r21-0053', '99412', 'public-accounts'],
    ['r21-0055', '21520', 'standards-and-privileges'], ['r21-p88-audit', '101355', 'audit']]) {
    assert.equal(office.get(fact), D + committee, fact);
    assert.equal(person.get(fact), pid, fact);
  }
  assert.ok(!office.has('r21-0047'), 'the Presiding Officer is not on that page');
  assert.equal(office.get('r05-0043'), 'sinn-fein-spokesperson-brexit');
});

test('First Minister and deputy First Minister, 12 May 2016 to 9 January 2017; Browne chairs Procedures from 13 April 2010', () => {
  const fm = tenures.find((t) => t.id === 'ni-first-minister:57642:2016-05-12');
  const dfm = tenures.find((t) => t.id === 'ni-deputy-first-minister:6976:2016-05-12');
  assert.deepEqual([fm.end, fm.ended, dfm.end, dfm.ended], ['2017-01-09', null, '2017-01-09', 'resigned']);
  assert.equal(stage5.find((t) => t.id === 'ni-first-minister:57642:2016-01').stillInPostOn, undefined, 'in post on 31 Dec 2016 is the later term');
  const browne = tenures.find((t) => t.officeId === 'ni-assembly-committee-chair-procedures' && t.personId === '57185');
  assert.deepEqual([browne.start, browne.stillInPostOn], ['2010-04-13', '2010-12-31']);
});

test('the Ulster Unionist leadership passed from David Trimble to Reg Empey on 24 June 2005, on two newspapers', () => {
  const trimble = JSON.parse(readFileSync('data/offices/tenures/journal-articles.json', 'utf8')).tenures.find((t) => t.id === 'uup-leader:84615:1995-09-08');
  const empey = stage5.find((t) => t.id === 'uup-leader:24489:by-2007-03');
  assert.deepEqual([trimble.end, trimble.endPrecision, trimble.stillInPostOn], ['2005-06-24', 'day', undefined]);
  assert.deepEqual([empey.start, empey.startPrecision, empey.startBy], ['2005-06-24', 'day', undefined]);
  for (const t of [trimble, empey]) assert.ok(new Set(t.citations.filter((c) => c.kind === 'newspaper').map((c) => c.publisher)).size >= 2, t.id);
});

test("Paul Givan chairs the Committee for Justice from 14 January 2020 to 14 June 2021, and the 2020 yearbook row is cited there, not on his 2011 term", () => {
  const term = tenures.find((t) => t.id === 'ni-assembly-committee-chair-justice:98200:2020-01-14');
  assert.deepEqual([term.start, term.end, term.began, term.ended], ['2020-01-14', '2021-06-14', 'appointed', 'resigned']);
  assert.ok(term.citations.some((c) => c.fact === 'r17-0051'));
  assert.ok(term.citations.filter((c) => /Minutes of Proceedings/.test(c.title)).length >= 2);
  const first = stage5.find((t) => t.id === 'ni-assembly-committee-chair-justice:98200:by-2011-12-31');
  assert.ok(!first.citations.some((c) => c.fact === 'r17-0051'));
});
