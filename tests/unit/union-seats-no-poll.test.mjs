/**
 * The 1801 Union seats as "no poll" (owner decision #5, 30 Nov 2026): the 64 seats filed under
 * house-of-commons-of-the-united-kingdom/1801-01-01 are the members each seat had on 1 January
 * 1801, not an election. Their countInfo says Candidates_Recorded "union"; core reads them as
 * uncontested with no poll, and every page words them "no poll", never "returned unopposed" and
 * never "only the winners are on record".
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { contestStatusForResult, summarizeResult } from '@civgraph/core/election-domain.mjs';
import { contestPollStatus, isUncontestedResult, isUnionRollRecord, isWinnersOnlyRecord, summaryPollStatus, UNION_ROLL } from '@civgraph/core/unopposed.mjs';
import { countSheet } from '../../site/apps/elections/lib/count.js';
import { NOTE, contestLimits, unionRoll, winnersOnly } from '../../site/apps/elections/lib/limits.js';
import { MAP_TEXT, contestMargin } from '../../site/apps/elections/lib/map-modes.js';
import { loadLanguageStrings } from '../../scripts/i18n/bundles.mjs';

const DIR = path.join(process.cwd(), 'data/elections-source/data/elections/house-of-commons-of-the-united-kingdom/1801-01-01');
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
const read = (/** @type {string} */ f) => JSON.parse(readFileSync(path.join(DIR, f), 'utf8'));

test('the 64 Union seats are filed as union, not as winners-only contests', () => {
  assert.equal(FILES.length, 64);
  for (const f of FILES) {
    const raw = read(f);
    assert.equal(raw.kind, 'union', f);
    assert.equal(raw.Constituency.countInfo.Candidates_Recorded, UNION_ROLL, f);
  }
});

test('core: a Union seat had no poll: uncontested, poll status no poll, from the contest and its summary row', () => {
  assert.equal(isUnionRollRecord({ countInfo: { Candidates_Recorded: 'union' } }), true);
  assert.equal(isUnionRollRecord({ candidatesRecorded: 'union' }), true);
  assert.equal(isUnionRollRecord({ candidatesRecorded: 'winners' }), false);
  assert.equal(isUnionRollRecord(null), false);
  const result = summarizeResult(read('armagh.json'), 'Armagh');
  assert.equal(result.candidatesRecorded, 'union');
  assert.equal(isWinnersOnlyRecord(result), false);
  assert.equal(contestStatusForResult(result), 'uncontested');
  assert.equal(isUncontestedResult(result), true);
  assert.equal(contestPollStatus({ ...result, contestStatus: 'contested' }), 'unopposed', 'the field wins over a stored status');
  assert.ok(result.candidates?.every((c) => c.status === 'Elected'), 'the members read Elected, never Elected unopposed');
  const row = { validPoll: 0, leadingVotes: 0, candidateCount: 1, seatsTotal: 2, candidatesRecorded: 'union' };
  assert.equal(summaryPollStatus(row), 'unopposed');
});

test('the Elections app: the contest note says no poll, and the map says no poll (Union)', () => {
  const result = summarizeResult(read('armagh.json'), 'Armagh');
  const contest = { ...result, contestStatus: contestStatusForResult(result) };
  const sheet = countSheet(/** @type {Array<Record<string, unknown>>} */ (result.candidates), { seatsTotal: 1, contestStatus: contest.contestStatus });
  assert.equal(sheet.kind, 'unopposed');
  assert.equal(winnersOnly(contest), false);
  assert.equal(unionRoll(contest), true);
  assert.deepEqual(contestLimits(sheet, contest), { notes: [{ id: 'union', sentences: [NOTE.unionRoll] }], losersMissing: false, votesMissing: 0 });
  assert.match(NOTE.unionRoll, /^No poll: /);
  assert.deepEqual(contestMargin(/** @type {any} */ ({ poll: 'unopposed', union: true, candidates: [] })), { reason: MAP_TEXT.union });
  assert.deepEqual(contestMargin(/** @type {any} */ ({ poll: 'unopposed', union: false, candidates: [] })), { reason: MAP_TEXT.unopposed });
  const english = loadLanguageStrings('en').strings;
  assert.equal(english['elections.limits.union_roll'], NOTE.unionRoll);
  assert.equal(english['elections.map.union'], MAP_TEXT.union);
});
