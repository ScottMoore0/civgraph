// The polling days of the Republic's staggered local election years (1934, 1955, 1960): each
// settled day a statistics-only round of its own councils (packages/core/src/council-statistics.mjs
// pollDayRounds; data/elections/roi-local-poll-dates.json), and the day's block on the Elections
// app's page (site/apps/elections/lib/council-statistics.js pollDayHtml). Stream
// w52-local-stat-dates, owner's "1" of 10 Dec 2026.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pollDayKey, pollDayRounds, statisticsElectionKey } from '@civgraph/core/council-statistics.mjs';
import { ROI_STAGGERED_LOCAL_YEARS, isRoiStaggeredRound } from '@civgraph/core/roi-local-years.mjs';
import { COUNCIL_STATS_TEXT, councilStatisticsHtml, pollDayHtml } from '../../site/apps/elections/lib/council-statistics.js';

const doc = JSON.parse(readFileSync(new URL('../../data/elections/roi-local-department-statistics.json', import.meta.url), 'utf8'));
const dates = JSON.parse(readFileSync(new URL('../../data/elections/roi-local-poll-dates.json', import.meta.url), 'utf8'));
const days = pollDayRounds(doc, dates);
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = {
  esc,
  fmtInt: (/** @type {unknown} */ v) => (v === null || v === undefined ? '—' : String(v)),
  fmtPct: (/** @type {unknown} */ v) => (v === null || v === undefined ? '—' : `${Number(v).toFixed(1)}%`),
  fmtDate: (/** @type {string} */ d) => d,
  electionUrl: (/** @type {string} */ key) => `/elections/${key.replace('__', '-')}/`,
};

test('a poll-dates file entry is filed only when settled, and on a staggered year with no election of its own', () => {
  for (const year of dates.years) {
    assert.ok(ROI_STAGGERED_LOCAL_YEARS.includes(year.year), String(year.year));
    const round = doc.rounds.find((/** @type {any} */ r) => r.year === year.year);
    assert.equal(statisticsElectionKey(round), null, `${year.year} has no election of its own`);
    const ids = new Set(year.sources.map((/** @type {any} */ s) => s.id));
    for (const c of year.councils) {
      assert.ok(['settled', 'probable', 'held', 'no-election'].includes(c.status), `${year.year} ${c.name}`);
      // the Department lists every council the file dates
      assert.ok(round.rows.some((/** @type {any} */ r) => r.name === c.name && r.kind === c.kind), `${year.year} ${c.kind} ${c.name}`);
      if (c.status === 'settled') {
        assert.match(c.date, /^\d{4}-\d{2}-\d{2}$/);
        assert.equal(c.date.slice(0, 4), String(year.year));
        // two independent sources (the owner's standing rule)
        assert.ok(new Set(c.sources).size >= 2, `${year.year} ${c.name} has two sources`);
      }
      for (const id of c.sources || []) assert.ok(ids.has(id), `${year.year} ${c.name} cites ${id}`);
    }
  }
});

test('each settled day is a round of the ireland-local scheme (OT28), holding only that day\'s councils', () => {
  const keys = days.map((d) => d.key);
  assert.deepEqual(keys, [...new Set(keys)].sort());
  for (const day of days) {
    assert.equal(day.key, pollDayKey(day.date));
    assert.ok(isRoiStaggeredRound({ bodySlug: 'ireland-local', date: day.date }), day.key);
    const year = dates.years.find((/** @type {any} */ y) => y.year === day.year);
    const rows = day.table.groups.flatMap((g) => g.rows.map((r) => `${g.kind}|${r.name}`));
    const settled = year.councils.filter((/** @type {any} */ c) => c.status === 'settled' && c.date === day.date).map((/** @type {any} */ c) => `${c.kind}|${c.name}`);
    assert.deepEqual(rows.sort(), settled.sort(), day.key);
    // the year's printed totals are not this day's
    assert.deepEqual(day.table.totals, []);
    assert.equal(day.table.licence, 'CC BY-SA 4.0');
    assert.ok(day.table.pollDay?.sources.length, `${day.key} cites its sources`);
    assert.ok(!day.table.groups.some((g) => g.rows.some((r) => r.noElection)), 'no-election rows are not a day\'s');
  }
});

test('1934: the county councils on 26 June with Waterford county borough; the rest said, not filed', () => {
  const d = days.find((x) => x.key === 'ireland-local__1934-06-26');
  assert.ok(d);
  const names = d.table.groups.flatMap((g) => g.rows.map((r) => `${g.kind}|${r.name}`));
  assert.equal(names.filter((n) => n.startsWith('county|')).length, 23);
  assert.ok(names.includes('county-borough|Waterford'));
  assert.deepEqual(d.table.pollDay?.noElection, ['Kilkenny', 'Laoighis', 'Tipperary S.R.', 'Waterford']);
  assert.deepEqual(d.table.pollDay?.unfiled, ['Cork county borough']);
  assert.deepEqual(d.table.pollDay?.held?.map((h) => h.council), ['Dublin county borough']);
  assert.deepEqual(d.table.pollDay?.otherDays, [{ key: 'ireland-local__1934-11-08', date: '1934-11-08' }]);
});

test('1934, 8 November: Limerick county borough alone, its first election under the 1934 Act (round 2)', () => {
  const d = days.find((x) => x.key === 'ireland-local__1934-11-08');
  assert.ok(d);
  const rows = d.table.groups.flatMap((g) => g.rows.map((r) => `${g.kind}|${r.name}|${r.electorate}`));
  assert.deepEqual(rows, ['county-borough|Limerick|12806']);
  assert.deepEqual(d.table.pollDay?.otherDays, [{ key: 'ireland-local__1934-06-26', date: '1934-06-26' }]);
});

test('1955 has every council on a proved day; 1960 keeps its two probables off the days (round 2)', () => {
  const y55 = dates.years.find((/** @type {any} */ y) => y.year === 1955);
  assert.ok(y55.councils.every((/** @type {any} */ c) => c.status === 'settled'));
  assert.equal(y55.councils.find((/** @type {any} */ c) => c.name === 'Mayo').date, '1955-06-23');
  const y60 = dates.years.find((/** @type {any} */ y) => y.year === 1960);
  assert.deepEqual(y60.councils.filter((/** @type {any} */ c) => c.status !== 'settled').map((/** @type {any} */ c) => `${c.kind}|${c.name}`), ['county|Wexford', 'county-borough|Cork']);
});

test('a probable day is not filed', () => {
  const synthetic = { years: [{ year: 1934, sources: [{ id: 'a', cite: 'A' }], councils: [{ name: 'Carlow', kind: 'county', date: '1934-06-26', status: 'probable', sources: ['a'] }] }] };
  assert.deepEqual(pollDayRounds(doc, synthetic), []);
  assert.deepEqual(pollDayRounds(doc, null), []);
});

test('the page block: sources, links to the year\'s other days, councils not shown', () => {
  assert.equal(pollDayHtml(null, f), '');
  const d60 = days.filter((x) => x.year === 1960);
  assert.ok(d60.length >= 2);
  const html = councilStatisticsHtml(d60[0].table, f);
  assert.match(html, /data-poll-day>/);
  assert.match(html, new RegExp(COUNCIL_STATS_TEXT.dayLead.replace(/[.()]/g, '\\$&')));
  assert.doesNotMatch(html, /data-council-total/);
  for (const other of d60.slice(1)) assert.ok(html.includes(`href="/elections/${other.key.replace('__', '-')}/"`), other.key);
  const d34 = /** @type {(typeof days)[number]} */ (days.find((x) => x.key === 'ireland-local__1934-06-26'));
  const html34 = pollDayHtml(d34.table.pollDay, f);
  assert.match(html34, /No election this year: Kilkenny, Laoighis, Tipperary S\.R\., Waterford\./);
  assert.match(html34, /Not shown on any polling day, as their day is not proved by two sources: Cork county borough\./);
  assert.match(html34, /Dublin county borough is not shown on any polling day: there was no Dublin City election in 1934 \(under the Local Government \(Dublin\) Act 1930/);
  assert.match(html34, /<a href="https:\/\/www\.irishstatutebook\.ie\/eli\/1934\/si\/104\/made\/en\/print" rel="noopener">/);
});
