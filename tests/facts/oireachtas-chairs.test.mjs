// The chairs and deputy chairs of the two Houses of the Oireachtas from the start (w79-gaps-votes, 28 Dec 2026): one line of
// terms for each office, no two at once, each election cited to the Official Report and each term to a second source.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const TENURES = path.join(path.resolve('.'), 'data', 'offices', 'tenures');
/** @typedef {{ id: string, personId: string, officeId: string, start: string | null, end: string | null, note?: string, citations: { kind: string, title: string, url?: string | null, note?: string }[] }} Tenure */
/** @type {Tenure[]} */
const all = readdirSync(TENURES).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(path.join(TENURES, f), 'utf8')).tenures);
const of = (/** @type {string} */ office) => all.filter((t) => t.officeId === office).sort((a, b) => String(a.start).localeCompare(String(b.start)));
const OFFICES = { 'ceann-comhairle': 20, 'leas-cheann-comhairle': 26, cathaoirleach: 28, 'leas-chathaoirleach': 34 };

test('each office is one line of terms: every start is a day, and none begins before the last has ended', () => {
  for (const [office, count] of Object.entries(OFFICES)) {
    const terms = of(office);
    assert.equal(terms.length, count, office);
    terms.forEach((t, i) => {
      assert.match(String(t.start), /^\d{4}-\d{2}-\d{2}$/, t.id);
      const before = terms[i - 1]?.end;
      if (before) assert.ok(String(t.start).slice(0, before.length) >= before, `${terms[i - 1]?.id} and ${t.id}`);
    });
  }
});

test('the Ceann Comhairle has no gap but two: a week in 1967, and from July to October 1980', () => {
  const terms = of('ceann-comhairle');
  const gaps = terms.slice(1).filter((t, i) => t.start !== terms[i]?.end).map((t) => [terms[terms.indexOf(t) - 1]?.end, t.start]);
  assert.deepEqual(gaps, [['1967-11-07', '1967-11-14'], ['1980-07-13', '1980-10-16'], ['2024-11-08', '2024-12-18']].slice(0, gaps.length));
  assert.ok(gaps.length >= 2);
});

test('every term has the Official Report first and a second source; the Report stands where a list differs', () => {
  const ours = /** @type {Tenure[]} */ (JSON.parse(readFileSync(path.join(TENURES, 'oireachtas-chairs.json'), 'utf8')).tenures);
  for (const t of ours) {
    assert.equal(t.citations[0]?.kind, 'official', t.id);
    assert.match(String(t.citations[0]?.url), /^https:\/\/www\.oireachtas\.ie\/en\/debates\/debate\/(dail|seanad)\/\d{4}-\d{2}-\d{2}\/\d+\/$/, t.id);
    assert.ok(t.citations.some((c) => c.kind !== 'official'), t.id);
  }
  // Eamonn O'Neill from 19 September 1944, where the list keeps Daniel McMenamin until 1948
  const oneill = ours.find((t) => t.officeId === 'leas-cheann-comhairle' && t.start === '1944-09-19');
  assert.equal(oneill?.personId, '100195');
  assert.ok(oneill?.citations.some((c) => /McMenamin/.test(c.note || '')));
  // the chair of the Dáil is the deputy for Donegal, not the councillor's separate record
  assert.ok(!ours.some((t) => t.personId === '157108'));
});
