// The seat-sum gate and the party ids over the local records build, as the site reads them
// (Elections review of 28 Nov 2026, phase 0.1-0.2): every candidacy carries a party id, no election's
// party table lists a party twice, and Σ party seats = Σ elected = Σ seats for every election, save
// the contests the baseline lists as short of named winners. Skipped without a build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { seatSumIssues } from '@civgraph/core/election-seat-sums.mjs';
import { isPartyInternalBody } from '../../scripts/lib/election-names.mjs';

const DB = path.join(REPO_ROOT, 'tmp/records/civgraph-records.sqlite');
const skip = !existsSync(DB) && 'no records build (npm run records:build)';
const baseline = JSON.parse(readFileSync(path.join(REPO_ROOT, 'config/election-seat-shortfalls.json'), 'utf8')).shortfalls;

/** @returns {Map<string, ReturnType<typeof seatSumIssues>>} */
function reports() {
  const db = new DatabaseSync(DB, { readOnly: true });
  try {
    /** @type {Map<string, any>} */
    const elections = new Map();
    for (const row of /** @type {any[]} */ (db.prepare('SELECT key, body_slug, meta FROM r_elections').all())) {
      const meta = JSON.parse(row.meta);
      elections.set(row.key, { key: row.key, partyInternal: isPartyInternalBody({ bodySlug: row.body_slug }), partySummary: meta.partySummary || [], contests: new Map() });
    }
    for (const row of /** @type {any[]} */ (db.prepare('SELECT election_key, seq, name, seats_total FROM contests').all())) {
      elections.get(row.election_key)?.contests.set(row.seq, { name: row.name, seats: row.seats_total, candidates: [] });
    }
    // A party-list row counts the members it returned (its seats, in the candidacy's meta; the 1996 Forum).
    for (const row of /** @type {any[]} */ (db.prepare("SELECT election_key, contest_seq, elected, party_id, json_extract(meta, '$.seats') AS seats FROM candidacies").all())) {
      elections.get(row.election_key)?.contests.get(row.contest_seq)?.candidates.push({ elected: row.elected, partyId: row.party_id, seats: row.seats });
    }
    return new Map([...elections].map(([key, e]) => [key, seatSumIssues({ ...e, contests: [...e.contests.values()] })]));
  } finally { db.close(); }
}

test('every candidacy carries a party id; party tables add up and list no party twice', { skip }, () => {
  const all = reports();
  const missing = [...all.values()].reduce((n, r) => n + r.missingPartyIds, 0);
  assert.equal(missing, 0, 'candidacies without a party id');
  const bad = [...all.values()].filter((r) => !r.ok).map((r) => `${r.key}: party ${r.partySeats}, elected ${r.elected}, seats ${r.seats} ${r.duplicateParties.join(',')}`);
  assert.deepEqual(bad, []);
  const sept1927 = all.get('dail-eireann__1927-09-15');
  assert.deepEqual([sept1927?.partySeats, sept1927?.elected, sept1927?.seats], [153, 153, 153]);
});

test('seats without a named winner are only the baseline\'s, and the baseline is current', { skip }, () => {
  const short = Object.fromEntries([...reports().values()].filter((r) => r.seats > r.elected).map((r) => [r.key, r.seats - r.elected]));
  for (const [key, n] of Object.entries(short)) assert.ok(n <= (baseline[key] ?? 0), `${key}: ${n} seats short (baseline ${baseline[key] ?? 0})`);
  for (const key of Object.keys(baseline)) assert.ok(key in short, `${key} is no longer short: shrink config/election-seat-shortfalls.json`);
});
