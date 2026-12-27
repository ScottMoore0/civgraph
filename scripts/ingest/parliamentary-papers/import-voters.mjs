#!/usr/bin/env node
// @ts-check
/**
 * The number of people who voted at Irish contests of 1831 to 1859, from three House of Commons returns, as the
 * total poll of contests that show none.
 *
 * voters-returns.csv holds one line a contest. A figure is given only where it fits the votes the contest holds
 * (a one-seat contest: the votes cast; a two-seat one: between half the votes and all of them, and no fewer than
 * the first candidate's), so the run stops if a contest's votes change under it. A contest another batch has
 * corrected is left to that batch.
 *
 *   node scripts/ingest/parliamentary-papers/import-voters.mjs [--write]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { PAPERS } from './build-electors-tables.mjs';
import { withRecords } from './fixes-text.mjs';

export const BATCH = 'parliamentary-voters-2026-12-27';
const FIXES = 'data/elections/corrections/source-checked-fixes.json';
const ROWS = 'scripts/ingest/parliamentary-papers/voters-returns.csv';
const CONTESTS = 'data/elections-source/data/elections/house-of-commons-of-the-united-kingdom';
const NOTE = 'The number of people who voted at Irish contests of 1831-1859, from the returns of 1833 (H.C. 1833 (177), xxvii, 289), 1836 (H.C. 1836 (321), xliii, 513) and 1860 (H.C. 1860 (128), lv, 261), shown as the total poll, read twice from the page images (scripts/ingest/parliamentary-papers/voters-returns.csv). Only contests that show no total poll, and only where the figure fits the votes held: the votes cast in a one-seat contest, between half of them and all of them in a two-seat one. The rule is that of w58-persons-polled-2026-12-17.';

/** @typedef {{ ret: string, contest: string, area: string, voters: number, page: string }} Row */

/** @param {string} text @returns {Row[]} */
export function votersOf(text) {
  return text.trim().split(/\r?\n/).slice(1).map((line) => {
    const [ret = '', contest = '', area = '', voters = '', page = ''] = line.split(',');
    if (!PAPERS[ret] || !/^18\d\d-\d\d-\d\d\/[a-z-]+$/.test(contest) || !/^\d+$/.test(voters) || !/^\d+$/.test(page)) throw new Error(`voters-returns.csv: ${line}`);
    return { ret, contest, area, voters: Number(voters), page };
  });
}

/** Whether so many voters can have cast these votes. @param {number} voters @param {number[]} votes @param {number} seats */
export function fits(voters, votes, seats) {
  const cast = votes.reduce((n, v) => n + v, 0);
  return cast > 0 && voters <= cast && voters >= Math.max(Math.ceil(cast / seats), ...votes);
}

/** @param {Row} row */
export function record(row) {
  const paper = /** @type {(typeof PAPERS)[string]} */ (PAPERS[row.ret]);
  return {
    batch: BATCH,
    sourceFile: `${CONTESTS}/${row.contest}.json`,
    source: { title: `${paper.title} (${paper.cite}), p. ${row.page}`, publisher: 'House of Commons', url: `https://archive.org/details/${paper.item}-1001`, kind: 'official', accessed: '2026-12-27' },
    category: 'figures',
    operations: [{ op: 'set', path: 'Constituency.countInfo.Total_Poll', value: String(row.voters) }],
  };
}

const number = (/** @type {unknown} */ v) => Number(String(v ?? '').replace(/,/g, '')) || 0;

/** Why a row cannot be filed, or ''. @param {Row} row @param {Set<string>} corrected the contests another batch corrects */
export function fault(row, corrected) {
  const file = `${CONTESTS}/${row.contest}.json`;
  if (corrected.has(file)) return 'another batch corrects it';
  const at = path.join(REPO_ROOT, file);
  if (!existsSync(at)) return 'no such contest file';
  const { countInfo, countGroup } = JSON.parse(readFileSync(at, 'utf8')).Constituency;
  if (number(countInfo.Total_Poll)) return `the contest gives a total poll of ${countInfo.Total_Poll}`;
  const votes = countGroup.filter((/** @type {{ Count_Number: string }} */ c) => c.Count_Number === '1').map((/** @type {{ Candidate_First_Pref_Votes: string }} */ c) => number(c.Candidate_First_Pref_Votes));
  return fits(row.voters, votes, number(countInfo.Number_Of_Seats) || 1) ? '' : `${row.voters} voters do not fit the votes ${votes.join(', ')}`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const rows = votersOf(readFileSync(path.join(REPO_ROOT, ROWS), 'utf8'));
  const text = readFileSync(path.join(REPO_ROOT, FIXES), 'utf8');
  const others = new Set(/** @type {{ batch: string, sourceFile: string }[]} */ (JSON.parse(text).records).filter((r) => r.batch !== BATCH).map((r) => r.sourceFile));
  const wrong = rows.flatMap((r, i) => [fault(r, others), rows.findIndex((o) => o.contest === r.contest) < i ? 'twice' : ''].filter(Boolean).map((w) => `${r.contest}: ${w}`));
  if (wrong.length) throw new Error(`${wrong.length} rows do not fit the site:\n  ${wrong.join('\n  ')}`);
  console.log(`${rows.length} contests are given the number who voted.`);
  if (process.argv.includes('--write')) writeFileSync(path.join(REPO_ROOT, FIXES), withRecords(text, BATCH, NOTE, rows.map(record)));
}
