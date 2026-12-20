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

test('yearbook tenures: snapshots give in post by, never a start; no stale list or image-check row is used', () => {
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
  assert.equal(settled.length, 6);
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
