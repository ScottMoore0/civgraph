// The overall figures of Northern Ireland's 2011 Alternative Vote and 2016 EU referendums
// (w55-carried, 15 Dec 2026). A draft of 13 Dec read each election's turnout from its first
// counting area (Ballymena 60.1%, Belfast East 66.2%) and so looked wrong; the records hold the
// official figures, and the overall turnout is the total poll over the electorate of every area,
// by the one turnout rule (core pollOfResults):
//   2011: 668,869 of 1,198,966, 55.8% (ARK's table of results by count centre, which carries
//         EONI's figures; the Electoral Commission gives 55.8% for Northern Ireland).
//   2016: 790,523 of 1,260,955, 62.7% (the Electoral Commission's Northern Ireland result; the
//         electorate is EONI's eligible electorate by constituency, laid over the import on 11 Nov).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { pollOfResults } from '@civgraph/core/election-poll.mjs';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'data', 'elections-source', 'data', 'elections', 'northern-ireland-referendum');

/** @param {string} date @returns {Array<Record<string, any>>} */
function areas(date) {
  const dir = path.join(DIR, date);
  return readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => {
    const file = path.join(dir, f);
    const raw = applySourceCheckedFixes(file, JSON.parse(readFileSync(file, 'utf8')));
    const m = raw.meta;
    return {
      name: raw.constituency, electorate: m.electorate, totalPoll: m.Total_Poll, validPoll: m.Valid_Poll, spoiled: m.Spoiled,
      seatsTotal: 1, votingSystem: 'ordinal', yes: raw.yes, no: raw.no, turnoutPct: m.turnout_pct,
    };
  });
}

/** @param {Array<Record<string, any>>} rows @param {string} field */
const sum = (rows, field) => rows.reduce((n, r) => n + Number(r[field]), 0);

test('2011 AV referendum in Northern Ireland: the official totals, 55.8% turnout', () => {
  const rows = areas('2011-05-05-alternative-vote');
  assert.equal(rows.length, 8);
  assert.equal(sum(rows, 'yes'), 289088);
  assert.equal(sum(rows, 'no'), 372706);
  assert.equal(sum(rows, 'validPoll'), 661794);
  assert.equal(sum(rows, 'spoiled'), 7062);
  const poll = pollOfResults(rows);
  assert.equal(poll.electorate, 1198966);
  assert.equal(poll.totalPoll, 668869);
  assert.equal(poll.overall?.pct.toFixed(1), '55.8');
  assert.equal(poll.overall?.basis, 'total-poll');
  // Not the first area's (Ballymena, 60.1%).
  assert.notEqual(poll.overall?.pct.toFixed(1), String(rows.find((r) => r.name === 'Ballymena')?.turnoutPct));
});

test('2016 EU referendum in Northern Ireland: the official totals, 62.7% turnout', () => {
  const rows = areas('2016-06-23-eu-membership');
  assert.equal(rows.length, 18);
  assert.equal(sum(rows, 'yes'), 440707);
  assert.equal(sum(rows, 'no'), 349442);
  assert.equal(sum(rows, 'validPoll'), 790149);
  assert.equal(sum(rows, 'spoiled'), 374);
  const poll = pollOfResults(rows);
  assert.equal(poll.electorate, 1260955);
  assert.equal(poll.totalPoll, 790523);
  assert.equal(poll.overall?.pct.toFixed(1), '62.7');
  // Each area's own turnout is its poll over its electorate, as printed.
  for (const r of rows) assert.equal((100 * r.totalPoll / r.electorate).toFixed(1), Number(r.turnoutPct).toFixed(1), r.name);
});
