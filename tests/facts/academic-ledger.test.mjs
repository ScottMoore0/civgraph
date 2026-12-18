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
