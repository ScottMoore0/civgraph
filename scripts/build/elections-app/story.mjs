/**
 * The body stories and records tables of the Elections app (phases I-3 and I-6 of the benchmark
 * improvements, approved 29 Nov 2026), read from the records build and shaped by story-model.mjs.
 * data.mjs --extracts writes them beside the pivot extracts (story-<sha256:12>.json,
 * records-<sha256:12>.json, named in index.json `tables`); data.mjs --check rebuilds them in memory.
 * Only what the records API already serves: election and contest names, party ids, figures,
 * candidates' names, person ids and each contest's first source.
 */
import { paperIsOneVote } from '@civgraph/core/turnout.mjs';
import { summaryPollStatus } from '@civgraph/core/unopposed.mjs';
import { pagesOnlyContest, votingSystemsWithTransfers } from '@civgraph/registries/browser/election-type-names.mjs';
import { ELECTIONS_HOME_ORDER, electionUnderReview, electionsHomeGroup } from '@civgraph/registries/browser/election-group-lists.mjs';
import { parseMeta } from './model.mjs';
import { bodyStories, recordsTables } from './story-model.mjs';

/** @typedef {import('@civgraph/storage/node').SqliteHandle} SqliteHandle */

/** @param {unknown} v */
const n = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * @param {SqliteHandle} db
 * @returns {Array<{ key: string, body_slug: string, body: string, display_title: string, date: string, kind: string, contest_type: string, voting_system: string, placeholder: number | null }>}
 */
function electionsOf(db) {
  return /** @type {any[]} */ (db.prepare('SELECT key, body_slug, body, display_title, date, kind, contest_type, voting_system, placeholder FROM r_elections ORDER BY body_slug, date, key').all());
}

/** The body stories table (story-model.mjs bodyStories). @param {SqliteHandle} db */
export function storyTable(db) {
  const detailOf = db.prepare('SELECT detail FROM election_details WHERE election_key = ?');
  const summaryOf = db.prepare('SELECT summary FROM election_summaries WHERE election_key = ?');
  /** @type {import('./story-model.mjs').StoryElection[]} */
  const list = [];
  for (const el of electionsOf(db)) {
    if (el.kind !== 'general' || el.contest_type !== 'election') continue;
    const d = /** @type {{ detail?: string } | undefined} */ (detailOf.get(el.key));
    const s = /** @type {{ summary?: string } | undefined} */ (summaryOf.get(el.key));
    const detail = d?.detail ? JSON.parse(d.detail) : {};
    const summary = s?.summary ? JSON.parse(s.summary) : {};
    const pools = new Set((detail.resultEntries || []).filter((/** @type {any} */ e) => e.resultKind === 'regional-list').map((/** @type {any} */ e) => e.resultName));
    list.push({
      key: el.key, bodySlug: el.body_slug, body: el.body, title: el.display_title || el.key, date: el.date, kind: el.kind, contestType: el.contest_type,
      placeholder: Boolean(el.placeholder),
      parties: (detail.partySummary || []).map((/** @type {any} */ p) => ({ partyId: p.partyId || null, party: String(p.party || ''), seats: Number(p.seats) || 0, colour: p.colour || null })),
      seats: n(detail.totals?.seats),
      validPoll: n(detail.totals?.validPoll),
      // The 1996 Forum's regional pool repeats the constituencies' poll, and the Seanad panels'
      // electors vote in all five: neither is added up.
      contests: (summary.results || []).filter((/** @type {any} */ r) => !pools.has(r.featureName)).map((/** @type {any} */ r) => ({
        electorate: pagesOnlyContest(el.body_slug, r.constituency) ? null : n(r.electorate), totalPoll: n(r.totalPoll),
        // A contest with no more candidates on file than seats lacks its losers' votes.
        validPoll: Number(r.candidateCount) > Number(r.seatsTotal) ? n(r.validPoll) : null,
        oneVote: paperIsOneVote({ seats: r.seatsTotal, votingSystem: el.voting_system }, votingSystemsWithTransfers),
        polled: summaryPollStatus(r) !== 'unopposed',
      })),
    });
  }
  return bodyStories(list);
}

/** The records table (story-model.mjs recordsTables). @param {SqliteHandle} db */
export function recordsTable(db) {
  // Results under review (owner O10) are no record; careers are counted in the home page's first
  // group (parliaments, assemblies and offices), where a person id is one person across bodies.
  const elections = new Map(electionsOf(db).filter((e) => e.contest_type === 'election' && !e.placeholder && !electionUnderReview(e.body_slug, e.date)).map((e) => [e.key, e]));
  const careerGroup = ELECTIONS_HOME_ORDER[0];
  const contestRows = /** @type {any[]} */ (db.prepare('SELECT election_key, seq, name, slug, source_file, seats_total, quota, turnout_pct, majority, meta FROM contests ORDER BY election_key, seq').all());
  const candidates = new Map(/** @type {any[]} */ (db.prepare('SELECT election_key, contest_seq, COUNT(*) AS n FROM candidacies GROUP BY election_key, contest_seq').all()).map((r) => [`${r.election_key}#${r.contest_seq}`, r.n]));
  const countsOf = new Map(/** @type {any[]} */ (db.prepare('SELECT election_key, contest_seq, MAX(count_number) AS n FROM r_counts GROUP BY election_key, contest_seq').all()).map((r) => [`${r.election_key}#${r.contest_seq}`, r.n]));
  const finalOf = db.prepare(`SELECT k.name, k.elected, k.unopposed, r.total_votes AS total FROM r_counts r
    JOIN candidacies k ON k.election_key = r.election_key AND k.contest_seq = r.contest_seq AND k.ord = r.candidacy_ord
    WHERE r.election_key = ? AND r.contest_seq = ? AND r.count_number = ?`);
  const firstSource = new Map();
  for (const c of /** @type {any[]} */ (db.prepare('SELECT subject_key, title, host, url FROM citations WHERE subject_type = \'contest\' ORDER BY subject_key, ord').all())) {
    if (!firstSource.has(c.subject_key) && (c.title || c.host || c.url)) firstSource.set(c.subject_key, { title: String(c.title || c.host || c.url || ''), url: c.url || null });
  }
  /** @type {import('./story-model.mjs').RecordContest[]} */
  const contests = [];
  for (const c of contestRows) {
    const el = elections.get(c.election_key);
    if (!el) continue;
    const meta = parseMeta(c.meta) || {};
    const k = `${c.election_key}#${c.seq}`;
    const counts = Number(countsOf.get(k)) || 0;
    const stv = /^stv/.test(el.voting_system || '');
    contests.push({
      election: el.key, electionTitle: el.display_title || el.key, body: el.body, bodySlug: el.body_slug, date: el.date, contest: c.name, contestSlug: c.slug,
      system: el.voting_system || '', seats: Number(c.seats_total) || 0, quota: n(c.quota), majority: n(c.majority),
      validPoll: n(meta.validPoll) ?? n(meta.totalVotes), turnout: n(c.turnout_pct), candidates: Number(candidates.get(k)) || 0, counts,
      source: firstSource.get(String(c.source_file || '').replace(/^data\/elections-source\/data\/elections\//, '')) || null,
      final: stv && counts > 1 ? /** @type {any[]} */ (finalOf.all(c.election_key, c.seq, counts)).map((r) => ({ name: r.name, elected: r.elected === 1 || r.unopposed === 1, total: n(r.total) })) : null,
      pagesOnly: pagesOnlyContest(el.body_slug, c.name),
    });
  }
  const personSlug = new Map(/** @type {any[]} */ (db.prepare('SELECT id, slug FROM person_cards').all()).map((r) => [String(r.id), r.slug]));
  const cands = /** @type {any[]} */ (db.prepare('SELECT election_key, person_id, name, elected, unopposed FROM candidacies WHERE person_id IS NOT NULL AND (elected = 1 OR unopposed = 1)').all())
    .flatMap((r) => {
      const el = elections.get(r.election_key);
      return el && electionsHomeGroup(el.body_slug) === careerGroup ? [{ personId: String(r.person_id), personSlug: personSlug.get(String(r.person_id)) || null, name: r.name, date: el.date, body: el.body, elected: true }] : [];
    });
  return recordsTables(contests, cands);
}
