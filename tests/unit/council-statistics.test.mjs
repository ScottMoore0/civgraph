// The council table of a Republic local election (packages/core/src/council-statistics.mjs), built
// from the Department of Housing's statistics (data/elections/roi-local-department-statistics.json;
// stream w52-local-stat-rounds, owner's "1. B" of 10 Dec 2026).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { councilStatisticsByElection, councilStatisticsTable, statisticsElectionKey, workedTurnout } from '../../packages/core/src/council-statistics.mjs';

const doc = JSON.parse(readFileSync(new URL('../../data/elections/roi-local-department-statistics.json', import.meta.url), 'utf8'));
const byKey = councilStatisticsByElection(doc);

test('only the rounds Civgraph holds an election for get a table, by election key', () => {
  assert.deepEqual([...byKey.keys()], ['ireland-local__1942-08-19', 'ireland-local__1950-09-20', 'ireland-local__1967-06-28']);
  assert.equal(statisticsElectionKey({ ...doc.rounds[0], election: null }), null);
  // each key is an election folder of the contest files
  for (const key of byKey.keys()) assert.ok(readFileSync(new URL(`../../data/elections-source/data/elections/${key.replace('__', '/')}/_index.json`, import.meta.url)));
});

test('every row of the Department is kept, grouped by kind, with no figure made up', () => {
  for (const [key, table] of byKey) {
    const round = doc.rounds.find((/** @type {any} */ r) => statisticsElectionKey(r) === key);
    const rows = table.groups.flatMap((g) => g.rows);
    assert.equal(rows.length, round.rows.length, key);
    for (const r of rows) {
      const src = round.rows.find((/** @type {any} */ x) => x.name === r.name && table.groups.find((g) => g.rows.includes(r))?.kind === x.kind);
      assert.ok(src, `${key} ${r.name}`);
      assert.equal(r.electorate, src.electorate ?? null);
      assert.equal(r.poll, src.noElection ? null : (src.validPoll ?? src.poll ?? null));
      if (src.noElection) assert.equal(r.turnoutPct, null);
    }
    assert.equal(table.licence, 'CC BY-SA 4.0');
    assert.match(table.url, /^https:\/\/opendata\.housing\.gov\.ie\/dataset\//);
    assert.ok(table.where, `${key} says where the rows are`);
  }
});

test('the councils with no election say so (1942 Clare and Dublin; 1950 Dublin and Kerry)', () => {
  const none = (/** @type {string} */ key) => /** @type {NonNullable<ReturnType<typeof byKey.get>>} */ (byKey.get(key)).groups.flatMap((g) => g.rows).filter((r) => r.noElection).map((r) => r.name);
  assert.deepEqual(none('ireland-local__1942-08-19'), ['Clare', 'Dublin']);
  assert.deepEqual(none('ireland-local__1950-09-20'), ['Dublin', 'Kerry']);
  assert.deepEqual(none('ireland-local__1967-06-28'), []);
});

test('the printed turnouts recorded as misprints are carried with the figure as printed', () => {
  const marked = [...byKey.values()].flatMap((t) => t.groups.flatMap((g) => g.rows.filter((r) => r.misprint).map((r) => `${t.year} ${r.name} ${r.printedPercent} ${r.turnoutPct?.toFixed(1)}`)));
  assert.deepEqual(marked, ['1942 Limerick 63.4 76.0', '1942 Wexford 45.6 46.9', '1950 Cork 64.4 64.7', '1950 Limerick 61.2 61.4']);
  // and 1934's four, which have no election page yet
  const r1934 = councilStatisticsTable(doc.rounds[0], doc);
  assert.deepEqual(r1934.groups.flatMap((g) => g.rows.filter((r) => r.misprint).map((r) => r.name)), ['Carlow', 'Dublin', 'Kerry', 'Leitrim']);
});

test('turnout: votes cast where given (1967), else the poll as given; valid poll is named as such', () => {
  const t67 = /** @type {NonNullable<ReturnType<typeof byKey.get>>} */ (byKey.get('ireland-local__1967-06-28'));
  assert.equal(t67.turnoutBasis, 'votes-cast');
  assert.equal(t67.pollBasis, 'valid-poll');
  const carlow = t67.groups[0]?.rows.find((r) => r.name === 'Carlow');
  assert.equal(carlow?.votesCast, 14599);
  assert.equal(carlow?.poll, 14328);
  assert.equal(carlow?.turnoutPct?.toFixed(2), (100 * 14599 / 19514).toFixed(2));
  assert.deepEqual(t67.groups.map((g) => g.kind), ['county', 'county-borough', 'borough-or-urban-district']);
  assert.equal(byKey.get('ireland-local__1942-08-19')?.pollBasis, 'as-given');
  assert.equal(byKey.get('ireland-local__1950-09-20')?.turnoutBasis, 'valid-poll');
  assert.equal(workedTurnout(null, 100), null);
  assert.equal(workedTurnout(5, 0), null);
  assert.equal(workedTurnout(150, 100), null);
  assert.equal(workedTurnout(50, 100), 50);
});

test('the printed totals are those of the table, with their notes', () => {
  const t42 = /** @type {NonNullable<ReturnType<typeof byKey.get>>} */ (byKey.get('ireland-local__1942-08-19'));
  assert.deepEqual(t42.totals.map((t) => [t.what, t.electorate, t.poll]), [['county councils', 1338709, 718513], ['county boroughs', 377948, 168135]]);
  assert.ok(t42.notes.some((n) => n.includes('1,308,709')));
});
