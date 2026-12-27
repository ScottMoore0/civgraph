/**
 * The Elections app's notes on the data's known limits (site/apps/elections/lib/limits.js, EL2):
 * each note is decided from the data in front of the view and shown only where its limit applies,
 * and every sentence is keyed for translation (R10).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  COUNTED_PATTERNS, NOTE, contestLimits, counted, countsTransfers, genderBreakdownShown, genderHiddenLimit, limitHtml, pivotLimits, underReviewLimit, pivotLimitsSql, summaryLosersMissing,
  swingLimit, votesMissingNote, electionCoverageLimits, firstPrefsOnlyLimit, electorateNoteLimits,
} from '../../site/apps/elections/lib/limits.js';
import { stagesRecorded } from '@civgraph/core/stv-stages.mjs';
import { countSheet } from '../../site/apps/elections/lib/count.js';
import { esc, fmtInt } from '../../site/apps/elections/lib/format.js';

const cand = (name, firstPrefs, elected = true, extra = {}) => ({ name, firstPrefs, elected, status: elected ? 'Elected' : 'Not elected', counts: firstPrefs === null ? [] : [{ count: 1, total: firstPrefs }], ...extra });

test('a polled contest with no more candidates than seats notes its missing losers, and no other contest does', () => {
  const short = countSheet([cand('A', 500), cand('B', 400)], { seatsTotal: 2 });
  const r = contestLimits(short, {});
  assert.equal(r.losersMissing, true);
  assert.deepEqual(r.notes.map((n) => n.id), ['losers']);
  // The valid poll is the elected members' votes summed, so the note says so.
  assert.deepEqual(r.notes[0].sentences, [NOTE.losersMissing, NOTE.electedVotesOnly]);
  // A source valid poll larger than the sum: only the majority is lost.
  assert.deepEqual(contestLimits(countSheet([cand('A', 500), cand('B', 400)], { seatsTotal: 2, validPoll: 1500 }), {}).notes[0].sentences, [NOTE.losersMissing, NOTE.noMajority]);
  // The contest file's flag: the source printed only the members elected.
  assert.equal(contestLimits(short, { losersNotPrinted: true }).notes[0].sentences[0], NOTE.losersNotPrinted);

  const full = countSheet([cand('A', 500), cand('B', 400), cand('C', 100, false)], { seatsTotal: 2 });
  assert.deepEqual(contestLimits(full, {}), { notes: [], losersMissing: false, votesMissing: 0 });
  // Unopposed and no-votes contests have their own notice (lib/count.js kinds), never this one.
  const unopposed = countSheet([{ name: 'A', status: 'Elected unopposed', elected: true }], { seatsTotal: 1, contestStatus: 'uncontested' });
  assert.equal(unopposed.kind, 'unopposed');
  assert.deepEqual(contestLimits(unopposed, {}).notes, []);
  const none = countSheet([cand('A', null), cand('B', null, false)], { seatsTotal: 1 });
  assert.deepEqual(contestLimits(none, {}), { notes: [], losersMissing: false, votesMissing: 0 });
});

test('candidates with no vote figure in a polled contest are counted for their note', () => {
  const sheet = countSheet([cand('A', 500), cand('B', 400), cand('C', null, false), cand('D', null, false)], { seatsTotal: 2 });
  const r = contestLimits(sheet, {});
  assert.equal(r.votesMissing, 2);
  assert.equal(r.losersMissing, false);
  assert.deepEqual(votesMissingNote(2, fmtInt), { id: 'votes', sentences: ['2 candidates have no vote figure in the sources Civgraph holds.'] });
  assert.deepEqual(votesMissingNote(1, fmtInt)?.sentences, ['1 candidate has no vote figure in the sources Civgraph holds.']);
  assert.equal(votesMissingNote(0, fmtInt), null);
  // An auto-returned Ceann Comhairle has no poll, so no missing figure.
  const cc = countSheet([cand('CC', 0, true, { status: 'Elected (auto returned)', autoReturnedCeannComhairle: true }), cand('A', 500), cand('B', 300, false)], { seatsTotal: 2 });
  assert.equal(contestLimits(cc, {}).votesMissing, 0);
});

test('an election summary row is marked when its contest was polled but has no more candidates than seats', () => {
  assert.equal(summaryLosersMissing({ candidateCount: 9, seatsTotal: 9, validPoll: 6511, leadingVotes: 864 }), true);
  assert.equal(summaryLosersMissing({ candidateCount: 11, seatsTotal: 9, validPoll: 6511, leadingVotes: 864 }), false);
  // Returned unopposed (no votes): not a missing-losers contest.
  assert.equal(summaryLosersMissing({ candidateCount: 3, seatsTotal: 3, validPoll: 0, leadingVotes: 0 }), false);
  assert.equal(counted('electionLosers', 1, fmtInt), "Party votes and shares leave out the losing candidates' votes in 1 contest, whose losers are not on file.");
  assert.equal(counted('electionLosers', 4, fmtInt), "Party votes and shares leave out the losing candidates' votes in 4 contests, whose losers are not on file.");
});

test('the swingometer caveat comes from the registry flag: STV systems transfer, first past the post does not', () => {
  assert.equal(countsTransfers('stv-gregory'), true);
  assert.equal(countsTransfers('stv-hare'), true);
  assert.equal(countsTransfers('fptp'), false);
  assert.equal(countsTransfers(null), false);
  assert.deepEqual(swingLimit('stv-gregory'), { id: 'transfers', sentences: [NOTE.transfers] });
  assert.equal(swingLimit('fptp'), null);
});

test('the pivot notes follow the table: a note only for a dimension, filter or measure it uses, with its own counts', () => {
  const counts = { total: 1000, gender: 20, incumbent_unknown: 50, no_party: 160, unopposed: 300 };
  const base = { rows: 'party', cols: 'year', measure: 'seats', filters: {} };
  // Party by year of seats: the party note only (seats count unopposed returns, so no unopposed note).
  assert.deepEqual(pivotLimits(base, counts, fmtInt).map((n) => n.id), ['party']);
  assert.deepEqual(pivotLimits(base, counts, fmtInt)[0].sentences, [NOTE.partyAsPrinted, '160 of the 1,000 candidacies in this table have no party recorded.']);
  // Gender as a dimension: how many have it recorded, and that it is never inferred.
  const g = pivotLimits({ ...base, rows: 'gender' }, counts, fmtInt);
  assert.deepEqual(g.map((n) => n.id), ['gender']);
  assert.deepEqual(g[0].sentences, ['Gender is recorded for 20 of the 1,000 candidacies in this table.', NOTE.genderNeverInferred]);
  // A gender filter counts too.
  assert.deepEqual(pivotLimits({ ...base, rows: 'year', cols: 'none', filters: { gender: ['F'] } }, counts, fmtInt).map((n) => n.id), ['gender']);
  // Incumbency: marked as worked out, with the unknowns counted.
  const i = pivotLimits({ ...base, rows: 'incumbent', cols: 'none' }, counts, fmtInt);
  assert.deepEqual(i[0].sentences, [NOTE.incumbencyDerived, 'Incumbency is unknown for 50 of the 1,000 candidacies in this table (no person link, or no earlier election of the body on file).']);
  // A vote measure over rows with unopposed returns.
  assert.deepEqual(pivotLimits({ ...base, rows: 'year', cols: 'none', measure: 'share' }, counts, fmtInt).map((n) => n.id), ['unopposed']);
  assert.deepEqual(pivotLimits({ ...base, rows: 'year', cols: 'none', measure: 'votes' }, { ...counts, unopposed: 0 }, fmtInt), []);
  // Nothing in the table, nothing to say.
  assert.deepEqual(pivotLimits({ ...base, rows: 'gender' }, { ...counts, total: 0 }, fmtInt), []);
  // The counts' SQL carries the table's own filters.
  assert.match(pivotLimitsSql("WHERE party IN ('DUP')"), /FROM rows WHERE party IN \('DUP'\)$/);
  assert.match(pivotLimitsSql(''), /party = 'No party recorded'/);
});

test('O6: a table by gender only where at least 95% of the selection has a recorded gender', async () => {
  const { GENDER_BREAKDOWN } = await import('../../site/apps/elections/config.js');
  assert.equal(GENDER_BREAKDOWN.minCoverage, 0.95);
  assert.equal(genderBreakdownShown({ total: 1000, gender: 950 }, 0.95), true);
  assert.equal(genderBreakdownShown({ total: 1000, gender: 949 }, 0.95), false);
  assert.equal(genderBreakdownShown({ total: 0, gender: 0 }, 0.95), false, 'no rows, no table');
  const hidden = genderHiddenLimit({ total: 1000, gender: 110 }, fmtInt);
  assert.equal(hidden.id, 'gender');
  assert.deepEqual(hidden.sentences, ['Gender is recorded for 110 of the 1,000 candidacies in this table.', NOTE.genderBreakdownHidden, NOTE.genderNeverInferred]);
});

test('O10: Northern Ireland council results 1921-67 carry the under-review note, and nothing else does', async () => {
  const { UNDER_REVIEW_TEXT } = await import('@civgraph/registries/browser/election-group-lists.mjs');
  for (const [bodySlug, date] of [['antrim-county-council', '1955-06-02'], ['belfast-county-borough-council', '1964-05-20'], ['newry-urban-district-council', '1955-05-18'], ['gilford-town-commissioners', '1932-01-15']]) {
    assert.deepEqual(underReviewLimit({ bodySlug, date }), { id: 'review', sentences: [UNDER_REVIEW_TEXT.note] }, `${bodySlug} ${date}`);
  }
  for (const [bodySlug, date] of [['antrim-county-council', '1920-06-03'], ['belfast-county-borough-council', '1968-05-01'], ['local-government', '1973-05-30'], ['dail-eireann', '1927-09-15'], ['ireland-local', '1950-06-01'], ['antrim-county-council', '']]) {
    assert.equal(underReviewLimit({ bodySlug, date }), null, `${bodySlug} ${date}`);
  }
  const english = new Set(Object.values(JSON.parse(readFileSync(new URL('../../site/assets/i18n/en.json', import.meta.url), 'utf8')).strings));
  assert.ok(english.has(UNDER_REVIEW_TEXT.note), 'the note is keyed (R10)');
});

test('a note is one span a sentence, escaped, with its limit named', () => {
  const html = limitHtml({ id: 'losers', sentences: ['A <b>.', 'B.'] }, esc);
  assert.equal(html, '<p class="cg-notice" data-limit="losers"><span>A &lt;b&gt;.</span> <span>B.</span></p>');
  assert.match(limitHtml({ id: 'transfers', sentences: [NOTE.transfers] }, esc, 'el-muted'), /^<p class="el-muted" data-limit="transfers">/);
});

test('every note is keyed for translation in en.json (R10)', () => {
  const en = JSON.parse(readFileSync(new URL('../../site/assets/i18n/en.json', import.meta.url), 'utf8')).strings;
  const english = new Set(Object.values(en));
  for (const s of [...Object.values(NOTE), ...COUNTED_PATTERNS]) assert.ok(english.has(s), `not keyed: ${s}`);
});

test('decision #11: a council cleared round by round loses the note; its neighbours keep it', async () => {
  const { electionUnderReview } = await import('@civgraph/registries/browser/election-group-lists.mjs');
  const registry = JSON.parse(readFileSync(new URL('../../data/registries/election-bodies.json', import.meta.url), 'utf8'));
  const span = registry.groups.electionsHome.groups.find((/** @type {any} */ g) => g.underReview).underReview;
  assert.ok(span.cleared.length > 0, 'the registry lists cleared councils');
  assert.equal(underReviewLimit({ bodySlug: 'enniskillen-borough-council-aldermen', date: '1949-05-18' }), null);
  assert.equal(electionUnderReview('enniskillen-borough-council-aldermen', '1949-05-18'), false);
  assert.equal(electionUnderReview('enniskillen-borough-council', '1958-05-21'), true, 'the borough council itself is not cleared whole');
  assert.equal(electionUnderReview('enniskillen-rural-district-council', '1949-05-18'), true, 'a date that is no round of the council keeps the note');
  // 4 Dec 2026: BNA-cited contests count and the Impartial Reporter frame was measured, so Clogher RD (whose
  // rounds cite the Impartial Reporter) is cleared; Lisnaskea RD still has undecided data flags.
  assert.equal(electionUnderReview('clogher-rural-district-council', '1955-06-02'), false);
  assert.equal(electionUnderReview('lisnaskea-rural-district-council', '1958-06-05'), true);
  // 5 Dec 2026 (w41-one-short): ten councils one held round short were settled and cleared; Dromore UD's
  // 1955 round (its ninth member is named in no source found) keeps the note.
  for (const [body, date] of [['armagh-county-council', '1924-05-29'], ['strabane-urban-district-council', '1923-01-05'], ['larne-rural-district-council', '1927-06-02'], ['londonderry-county-borough-council-aldermen', '1946-10-16']]) {
    assert.equal(electionUnderReview(body, date), false, `${body} ${date}`);
  }
  assert.equal(electionUnderReview('dromore-urban-district-council', '1955-05-18'), true);
  assert.equal(electionUnderReview('belfast-county-borough-council', '1964-05-20'), true, 'the aldermen body is cleared, not the councillors');
  assert.equal(electionUnderReview('belfast-county-borough-council-aldermen', '1964-05-20'), false);
  // 5 Dec 2026 (w42-council-review, item 17): eight more councils pass whole on the full ledger set.
  for (const [body, date] of [['down-county-council', '1949-06-02'], ['londonderry-county-borough-council', '1946-10-16'], ['whitehead-urban-district-council', '1967-05-17']]) {
    assert.equal(electionUnderReview(body, date), false, `${body} ${date}`);
  }
  // 5 Dec 2026 (w42b-cleared-rounds): Ballymoney UD's 1929 round read on the page images, so it is cleared whole;
  // Donaghadee UD's 1964 round (four of its seven members named in no source found) keeps the note.
  assert.equal(electionUnderReview('ballymoney-urban-district-council', '1929-01-15'), false);
  assert.equal(electionUnderReview('donaghadee-urban-district-council', '1961-05-17'), false);
  assert.equal(electionUnderReview('donaghadee-urban-district-council', '1964-05-20'), true);
  // Each cleared body is a body with elections on file, and each round it lists is a round on file in the span.
  for (const { body, rounds } of span.cleared) {
    assert.ok(existsSync(new URL(`../../data/elections-source/data/elections/${body}/`, import.meta.url)), `${body} has elections`);
    assert.ok(rounds.length > 0, `${body} lists its reviewed rounds`);
    assert.equal(new Set(rounds).size, rounds.length, `${body} lists a round twice`);
    for (const date of rounds) {
      assert.ok(existsSync(new URL(`../../data/elections-source/data/elections/${body}/${date}/`, import.meta.url)), `${body} ${date} is a round on file`);
      assert.ok(date.slice(0, 4) >= span.from.slice(0, 4) && date.slice(0, 4) <= span.to.slice(0, 4), `${body} ${date} is in the span`);
      assert.equal(electionUnderReview(body, date), false, `${body} ${date}`);
    }
  }
});

test('owner, 5 Dec 2026, item 19: a cleared council loses the note only on its reviewed rounds; a round added later is under review', async () => {
  const { electionUnderReview } = await import('@civgraph/registries/browser/election-group-lists.mjs');
  const registry = JSON.parse(readFileSync(new URL('../../data/registries/election-bodies.json', import.meta.url), 'utf8'));
  const span = registry.groups.electionsHome.groups.find((/** @type {any} */ g) => g.underReview).underReview;
  const listed = new Map(span.cleared.map((/** @type {{ body: string, rounds: string[] }} */ c) => [c.body, c.rounds]));
  // Down CC's reviewed rounds are the 14 county polls 1924-67; a by-election or a round filed later on any
  // other date in the span (here 1950-03-01, and a year-only key) is not among them, so it keeps the note.
  assert.ok(listed.get('down-county-council')?.includes('1949-06-02'));
  assert.equal(electionUnderReview('down-county-council', '1949-06-02'), false, 'a reviewed round');
  for (const date of ['1950-03-01', '1950']) {
    assert.ok(!listed.get('down-county-council')?.includes(date));
    assert.equal(electionUnderReview('down-county-council', date), true, `a round added later (${date}) starts under review`);
  }
  // Strabane's reviewed rounds include year-only keys; another year in the span is not reviewed.
  assert.equal(electionUnderReview('strabane-urban-district-council', '1926'), false);
  assert.equal(electionUnderReview('strabane-urban-district-council', '1927'), true);
  // Rounds before 1921-01-01 (and after 1967) are outside the window whatever the lists say.
  assert.equal(electionUnderReview('down-county-council', '1920-06-03'), false);
  assert.equal(electionUnderReview('strabane-urban-district-council', '1920'), false);
  assert.equal(electionUnderReview('down-county-council', '1973-05-30'), false);
  // Every cleared council lists rounds, and no council is both cleared and listed round by round.
  const byRound = new Set(span.clearedRounds.bodies.map((/** @type {{ body: string }} */ c) => c.body));
  for (const [body, rounds] of listed) {
    assert.ok(Array.isArray(rounds) && rounds.length > 0, `${body} lists its rounds`);
    assert.ok(!byRound.has(body), `${body} is cleared whole and round by round`);
  }
});

test('owner, 5 Dec 2026: the note is lifted round by round; a council\'s held rounds keep it', async () => {
  const { electionUnderReview } = await import('@civgraph/registries/browser/election-group-lists.mjs');
  const registry = JSON.parse(readFileSync(new URL('../../data/registries/election-bodies.json', import.meta.url), 'utf8'));
  const span = registry.groups.electionsHome.groups.find((/** @type {any} */ g) => g.underReview).underReview;
  const listed = span.clearedRounds.bodies;
  // Passing rounds of councils with other rounds held lose the note; their held rounds keep it.
  assert.equal(electionUnderReview('enniskillen-borough-council', '1949-05-18'), false, 'a passing round');
  assert.equal(underReviewLimit({ bodySlug: 'enniskillen-borough-council', date: '1949-05-18' }), null);
  assert.equal(electionUnderReview('enniskillen-borough-council', '1958-05-21'), true, 'held round 1958-05-21');
  assert.equal(electionUnderReview('antrim-county-council', '1927-06-02'), false);
  assert.equal(electionUnderReview('antrim-county-council', '1955-06-02'), true, 'held by an open review');
  assert.equal(electionUnderReview('belfast-county-borough-council', '1921-01-20'), false);
  assert.equal(electionUnderReview('belfast-county-borough-council', '1964-05-20'), true);
  // A round known only by its year is in the span by its year: Strabane's 1926 passes, and its 1920 round is
  // before the span. Its last held round (1923) was settled by w41-one-short, so Strabane is cleared whole.
  assert.equal(electionUnderReview('strabane-urban-district-council', '1926'), false);
  assert.equal(electionUnderReview('strabane-urban-district-council', '1923-01-05'), false);
  assert.equal(electionUnderReview('strabane-urban-district-council', '1920'), false);
  // The list's shape: no council both cleared whole and round by round; every listed round is a round on file
  // (an election folder of the council) inside the span, listed once.
  const whole = new Set(span.cleared.map((/** @type {{ body: string }} */ c) => c.body));
  const seen = new Set();
  let rounds = 0;
  for (const { body, rounds: dates } of listed) {
    assert.ok(!whole.has(body), `${body} is cleared whole and round by round`);
    assert.ok(!seen.has(body), `${body} listed twice`);
    seen.add(body);
    assert.equal(new Set(dates).size, dates.length, `${body} lists a round twice`);
    for (const date of dates) {
      rounds++;
      assert.ok(existsSync(new URL(`../../data/elections-source/data/elections/${body}/${date}/`, import.meta.url)), `${body} ${date} is a round on file`);
      assert.ok(date.slice(0, 4) >= span.from.slice(0, 4) && date.slice(0, 4) <= span.to.slice(0, 4), `${body} ${date} is in the span`);
      assert.equal(electionUnderReview(body, date), false, `${body} ${date}`);
    }
  }
  assert.ok(rounds > 0, 'the passing rounds are listed');
});

// ------------------------------------------------------------------ coverage (w46-elections-ready)
// Owner, 6 Dec 2026, "Do 1-3", item 3: where an election is on file in part, its page says so,
// counted from its own data.

test('core stagesRecorded: moving totals or a later transfer are a recorded count; padded or first-preference-only counts are missing; one count that filled every seat is enough', () => {
  const real = [{ firstPrefs: 900, counts: [{ count: 1, total: 900 }, { count: 2, total: 1000 }] }, { firstPrefs: 500, counts: [{ count: 1, total: 500 }, { count: 2, total: 400 }] }];
  assert.equal(stagesRecorded(real, { seats: 1, quota: 1001 }), 'recorded');
  const padded = [{ firstPrefs: 900, counts: [{ count: 1, total: 900 }, { count: 2, total: 900 }] }, { firstPrefs: 500, counts: [{ count: 1, total: 500 }, { count: 2, total: 500 }] }];
  assert.equal(stagesRecorded(padded, { seats: 1, quota: 701 }), 'first-count');
  assert.equal(stagesRecorded(padded, { seats: 1, quota: 1000 }), 'missing');
  // No quota on file: the Droop quota of the first preferences (1,400 votes, one seat: 701).
  assert.equal(stagesRecorded([{ firstPrefs: 900, counts: [{ count: 1, total: 900 }] }, { firstPrefs: 500, counts: [{ count: 1, total: 500 }] }], { seats: 1, quota: null }), 'first-count');
  assert.equal(stagesRecorded([{ firstPrefs: 600 }, { firstPrefs: 500 }, { firstPrefs: 400 }], { seats: 1, quota: 0 }), 'missing');
  const transferOnly = [{ firstPrefs: 900, counts: [{ count: 1, total: 900 }, { count: 2, total: 900, transfers: 12 }] }];
  assert.equal(stagesRecorded(transferOnly, { seats: 1, quota: 1000 }), 'recorded');
});

test('an election page states its partial coverage, counted from its rows, and says nothing where nothing is missing', () => {
  const fmt = (/** @type {number} */ v) => String(v);
  const stv = { votingSystem: 'stv-hare' };
  const polled = (stagesRecorded = 'recorded') => ({ validPoll: 1000, leadingVotes: 400, stagesRecorded });
  assert.ok(countsTransfers('stv-hare'), 'the registry says STV transfers votes');
  // Nothing partial: no notes.
  assert.deepEqual(electionCoverageLimits(stv, [polled(), polled('first-count')], fmt), []);
  // Contests with a poll but no stage-by-stage count.
  const stages = electionCoverageLimits(stv, [polled(), polled('missing'), polled('missing'), polled('first-count')], fmt);
  assert.deepEqual(stages, [{ id: 'stages', sentences: ['2 of the 4 contests with a poll have no stage-by-stage count in the sources Civgraph holds: their pages give the first preferences only, without transfers.'] }]);
  assert.match(electionCoverageLimits(stv, [polled(), polled('missing')], fmt)[0].sentences[0], /^1 of the 2 contests with a poll has no stage-by-stage count/);
  // A first-past-the-post election never gets the stages note.
  assert.deepEqual(electionCoverageLimits({ votingSystem: 'fptp' }, [polled('missing')], fmt), []);
  // Votes not recorded (the Seanad's panels), unopposed returns, and every seat without a poll.
  const winners = { candidatesRecorded: 'winners' };
  const seanad = electionCoverageLimits(stv, [winners, winners, polled()], fmt);
  assert.deepEqual(seanad[0], { id: 'coverage-votes', sentences: ['Votes are not recorded for 2 of the 3 contests: the sources Civgraph holds give only the members elected.', 'Shares are of the votes cast where there was a poll.'] });
  assert.deepEqual(electionCoverageLimits(stv, [winners, winners], fmt)[0].sentences, ['Votes are not recorded for 2 of the 2 contests: the sources Civgraph holds give only the members elected.']);
  // Its losing candidates on file (North Down Area C, 5 December 1973): only the votes are missing.
  assert.deepEqual(electionCoverageLimits(stv, [{ ...polled(), validPoll: 0, leadingVotes: 0, seatsTotal: 1, candidateCount: 4, votesNotRecorded: true }, polled()], fmt)[0].sentences,
    ['Votes are not recorded for 1 of the 2 contests in the sources Civgraph holds.', 'Shares are of the votes cast where there was a poll.']);
  assert.deepEqual(electionCoverageLimits({ votingSystem: 'fptp' }, [{ validPoll: 0, leadingVotes: 0, candidateCount: 1, seatsTotal: 1 }], fmt), [{ id: 'coverage-votes', sentences: ['No votes were cast: every seat was filled without a poll.'] }]);
  // The Republic's local elections: N of M areas, N alone where M is not on file, nothing when all.
  const rows = [polled(), polled(), polled()];
  assert.deepEqual(electionCoverageLimits({ ...stv, localElectoralAreas: { total: 176 } }, rows, fmt), [{ id: 'areas', sentences: ['Results for 3 of the 176 local electoral areas that voted in this election.'] }]);
  assert.deepEqual(electionCoverageLimits({ ...stv, localElectoralAreas: { total: null } }, rows, fmt), [{ id: 'areas', sentences: ['Results for 3 local electoral areas. How many areas voted in this election is not on file.'] }]);
  assert.deepEqual(electionCoverageLimits({ ...stv, localElectoralAreas: { total: 3 } }, rows, fmt), []);
  // A pre-1973 council round's completeness line comes first, as written.
  const round = electionCoverageLimits({ votingSystem: 'fptp', completenessNote: 'Results for 3 of 22 district electoral divisions. The others are not yet found in the sources searched.' }, [polled()], fmt);
  assert.deepEqual(round, [{ id: 'completeness', sentences: ['Results for 3 of 22 district electoral divisions. The others are not yet found in the sources searched.'] }]);
});

test('a contest counted by STV with first preferences only says the later counts are not on file; one settled on the first count does not', () => {
  const sheet = countSheet([cand('A', 500, true), cand('B', 400, false), cand('C', 100, false)], { seatsTotal: 1, quota: 501, votingSystem: 'stv' });
  assert.equal(sheet.kind, 'single');
  assert.deepEqual(firstPrefsOnlyLimit(sheet, 'stv-hare'), { id: 'first-prefs-only', sentences: [NOTE.firstPrefsOnly] });
  assert.equal(firstPrefsOnlyLimit(sheet, 'fptp'), null);
  const settled = countSheet([cand('A', 600, true), cand('B', 400, false)], { seatsTotal: 1, quota: 501, votingSystem: 'stv' });
  assert.equal(firstPrefsOnlyLimit(settled, 'stv-hare'), null);
});

test('a contest shows its notes from electorate-notes.json, and none of its other notes', () => {
  const ours = { label: 'Electorate', text: 'The lists of electors were long. (Hoppen)', note: 'ireland-1833-49' };
  assert.deepEqual(electorateNoteLimits([{ label: 'Electorate', text: '956 electors.' }, { label: 'Note', text: 'Other.' }, ours]), [{ id: 'electorate', sentences: [ours.text] }]);
  assert.deepEqual(electorateNoteLimits(undefined), []);
  assert.deepEqual(electorateNoteLimits([{ label: 'Electorate', text: ' ', note: 'ireland-1833-49' }]), []);
});
