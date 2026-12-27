#!/usr/bin/env node
// @ts-check
/**
 * Two House of Commons returns on the constituencies of 1885, as statistics on their map:
 *
 *   ulster-seats-1881.csv        the religion, by the census of 1881, of the people of each new constituency of Ulster
 *                                (H.C. 1884-85 (335), lxii, 339), with the total printed for each county ("= Antrim")
 *   illiterate-voters-1885.csv   the voters who could not read or write at the general election of 1885
 *                                (H.C. 1886 (113), lii, 619)
 *
 * The run stops if a constituency's religions do not add up to its people, a county to its printed total, or the
 * illiterate voters to the 98,404 at 79 contests the return adds them to. The share of illiterate voters is of the
 * votes the site gives for the contest, none for Cork City, where each voter had two votes.
 *
 *   node scripts/ingest/parliamentary-papers/build-seats-1885.mjs [--check]      then npm run build:data-entries
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/config/node';

const HERE = 'scripts/ingest/parliamentary-papers';
const ENTRIES = 'data/database/data-entries/seats-1885.json';
const CONTESTS = 'data/elections-source/data/elections/house-of-commons-of-the-united-kingdom/1885-11-24';
const RELIGION_CSV = 'data/census/derived/ireland-1881-westminster-constituency-ulster-religion-2026-12-27.csv';
const ILLITERATE_CSV = 'data/census/derived/ireland-1885-illiterate-voters-westminster-constituency-2026-12-27.csv';
const SEATS = 101;

const read = (/** @type {string} */ name) => /** @type {Record<string, string>[]} */ (parseCsv(readFileSync(path.join(REPO_ROOT, HERE, name), 'utf8')).rows);
const csvOf = (/** @type {string[][]} */ rows) => `${rows.map((r) => r.map((v) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\n')}\n`;
const percent = (/** @type {number} */ n, /** @type {number} */ of) => ((100 * n) / of).toFixed(1);
/** "NORTH ANTRIM", as the map has it, for a reader. */
const nameOf = (/** @type {string} */ seat) => {
  const cased = seat === seat.toUpperCase() ? seat.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : seat;
  return cased.replace(/^Belfast (\w+)$/, '$1 Belfast').replace(/^St (Stephens|Patricks)/, (_, saint) => `St ${saint.replace(/s$/, '’s')}`);
};
const DENOMINATIONS = /** @type {const} */ (['catholic', 'episcopalian', 'presbyterian', 'methodist', 'other', 'refused']);

/** @param {Record<string, string>[]} rows @returns {string[]} what does not add up */
export function religionFaults(rows) {
  /** @type {string[]} */
  const out = [];
  let from = 0;
  rows.forEach((r, i) => {
    const sum = DENOMINATIONS.reduce((n, d) => n + Number(r[d]), 0);
    if (sum !== Number(r['population'])) out.push(`${r['constituency']}: the religions add to ${sum}, ${r['population']} printed`);
    if (!r['constituency']?.startsWith('= ')) return;
    for (const d of [...DENOMINATIONS, 'population']) {
      const seats = rows.slice(from, i).reduce((n, s) => n + Number(s[d]), 0);
      if (seats !== Number(r[d])) out.push(`${r['constituency']} ${d}: the seats add to ${seats}, ${r[d]} printed`);
    }
    from = i + 1;
  });
  return out;
}

/** The file of a constituency's contest at the general election of 1885. @param {string} seat */
export function contestFile(seat) {
  const lower = seat.toLowerCase();
  const [, side, place] = /^(north-east|south-east|north|south|east|west|mid) (.+)$/.exec(lower) ?? [];
  const belfast = /^belfast (\w)/.exec(lower)?.[1];
  const division = { 'college green': 'dublin-college-green', 'st stephens green': 'dublin-st-stephen-s-green', 'st patricks': 'dublin-st-patrick-s' }[lower];
  if (belfast) return `belfast-${belfast}`;
  if (division) return division;
  if (!side || !place) return lower.replace(/ /g, '-');
  const short = { 'north-east': 'ne', 'south-east': 'se', mid: 'mid' }[side] ?? side[0];
  return `${place === 'dublin' ? 'dublin-county' : place}-${short}`;
}

/** @param {string} seat @returns {{ votes: number, seats: number }} */
function contest(seat) {
  const { countInfo, countGroup } = JSON.parse(readFileSync(path.join(REPO_ROOT, CONTESTS, `${contestFile(seat)}.json`), 'utf8')).Constituency;
  const votes = countGroup.filter((/** @type {{ Count_Number: string }} */ c) => c.Count_Number === '1').reduce((/** @type {number} */ n, /** @type {{ Candidate_First_Pref_Votes: string }} */ c) => n + (Number(String(c.Candidate_First_Pref_Votes).replace(/,/g, '')) || 0), 0);
  return { votes, seats: Number(countInfo.Number_Of_Seats) || 1 };
}

const SHARED = {
  type: 'data-entry', category: 'data-population', description: '', logarithmic: false, geography: 'pc-1885-ireland', joinKey: 'C1885', csvKeyColumn: 'Constituency',
  areaType: 'Westminster constituency 1885', jurisdiction: 'ireland', provider: 'House of Commons', unit: 'percent', ramp: 'viridis', legendNote: 'The boundaries are those of 1885.',
};
const licence = (/** @type {string} */ year) => ({ name: `Public domain (a parliamentary paper of ${year}); facts only from the scan, which is CC BY-NC-ND 3.0`, short: 'Public domain', url: 'https://creativecommons.org/publicdomain/mark/1.0/' });
const blank = (/** @type {number} */ shown) => [['blank', `${SEATS - shown} of ${SEATS} constituencies`]];

const FAITHS = [
  { column: 'Roman_Catholic', from: 'catholic', topic: 'roman-catholics-historic', label: 'Roman Catholics', word: 'roman catholics', id: 'catholic', breaks: [10, 25, 50, 75, 90, 95, 99] },
  { column: 'Church_of_Ireland', from: 'episcopalian', topic: 'church-of-ireland-historic', label: 'Church of Ireland', word: 'church of ireland', id: 'churchofireland', breaks: [1, 5, 10, 20, 30, 50] },
  { column: 'Presbyterian', from: 'presbyterian', topic: 'presbyterians-historic', label: 'Presbyterians', word: 'presbyterians', id: 'presbyterian', breaks: [1, 5, 10, 25, 50, 75] },
  { column: 'Methodist', from: 'methodist', topic: 'methodists-historic', label: 'Methodists', word: 'methodists', id: 'methodist', breaks: [0.5, 1, 2, 5, 10, 20] },
];

export function outputs() {
  const printed = read('ulster-seats-1881.csv');
  const wrong = religionFaults(printed);
  const voters = read('illiterate-voters-1885.csv');
  const known = voters.filter((v) => v['illiterate_voters'] !== '');
  const sum = known.reduce((n, v) => n + Number(v['illiterate_voters']), 0);
  if (sum !== 98404 || known.length !== 79) wrong.push(`illiterate voters: ${sum} at ${known.length} contests; the return adds them to 98,404 at 79`);
  if (wrong.length) throw new Error(wrong.join('\n'));

  const seats = printed.filter((r) => !r['constituency']?.startsWith('= '));
  const religion = [['Constituency', 'Geography', 'Population_1881', ...FAITHS.flatMap((f) => [f.column, `${f.column}_pct`]), 'Other', 'Not_stated', 'Page'],
    ...seats.map((r) => [String(r['constituency']), nameOf(String(r['constituency'])), String(r['population']), ...FAITHS.flatMap((f) => [String(r[f.from]), percent(Number(r[f.from]), Number(r['population']))]), String(r['other']), String(r['refused']), String(r['page'])])];
  const illiterate = [['Constituency', 'Geography', 'Illiterate_voters_1885', 'Votes_cast_1885', 'Illiterate_voters_pct', 'Page', 'Note']];
  for (const v of voters) {
    const seat = String(v['constituency']);
    const { votes, seats: members } = contest(seat);
    if ((votes > 0) !== (v['illiterate_voters'] !== '')) throw new Error(`${seat}: the return and the site do not agree on whether there was a contest`);
    const share = members === 1 && votes ? percent(Number(v['illiterate_voters']), votes) : '';
    illiterate.push([seat, nameOf(seat), String(v['illiterate_voters']), votes ? String(votes) : '', share, String(v['page']), String(v['note'])]);
  }
  const entries = [
    ...FAITHS.map((f) => ({
      ...SHARED, id: `ireland-1881-${f.id}-westminster`, slug: `ireland-1881-${f.id}-westminster`, name: `${f.label} 1881 (by Westminster constituency, Ulster)`, valueColumn: `${f.column}_pct`, valueLabel: `${f.label} (%)`,
      tableColumns: ['Geography', 'Population_1881', ...FAITHS.map((x) => x.column), 'Other', 'Not_stated', 'Page'], columnLabels: { Not_stated: 'Information refused', Page: 'Page in the paper' },
      keywords: ['census', 'historic', 'data', 'religion', f.word, 'constituency', 'westminster', 'ulster', '1881'], table: 'H.C. 1884-85 (335)',
      source: { title: 'Return of the religious denominations of the population in each constituency formed in Ulster by the Redistribution of Seats Act, 1885 (H.C. 1884-85 (335), lxii, 339), pp. 2–3', url: 'https://archive.org/details/op1251623-1001', licence: licence('1885') },
      csv: RELIGION_CSV, year: 1881, topic: f.topic, topicLabel: `${f.label} (early censuses)`, theme: 'religion', domain: [0, 100], breaks: f.breaks, numeratorColumn: f.column, denominator: { column: 'Population_1881', label: 'people' }, noteFields: blank(seats.length),
    })),
    {
      ...SHARED, id: 'ireland-1885-illiterate-voters-westminster', slug: 'ireland-1885-illiterate-voters-westminster', name: 'Illiterate voters 1885 (by Westminster constituency)', valueColumn: 'Illiterate_voters_pct', valueLabel: 'Illiterate voters, % of votes cast (calculated by Civgraph)',
      tableColumns: ['Geography', 'Illiterate_voters_1885', 'Votes_cast_1885', 'Page', 'Note'], columnLabels: { Page: 'Page in the paper' }, keywords: ['historic', 'data', 'literacy', 'illiterate', 'voters', 'election', 'constituency', 'westminster', '1885'], table: 'H.C. 1886 (113)',
      source: { title: 'Return showing the number of illiterate voters who recorded their votes at the last general election in Ireland (H.C. 1886 (113), lii, 619), pp. 1–5', url: 'https://archive.org/details/op1251966-1001', licence: licence('1886') },
      csv: ILLITERATE_CSV, year: 1885, topic: 'illiterate-voters', topicLabel: 'Illiterate voters', theme: 'population', domain: [0, 60], breaks: [5, 10, 15, 20, 25, 30, 40], numeratorColumn: 'Illiterate_voters_1885', denominator: { column: 'Votes_cast_1885', label: 'votes cast' }, noteFields: blank(illiterate.slice(1).filter((r) => r[4]).length),
    },
  ];
  return new Map([[RELIGION_CSV, csvOf(religion)], [ILLITERATE_CSV, csvOf(illiterate)], [ENTRIES, `${JSON.stringify({ dataEntries: entries }, null, 2)}\n`]]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const check = process.argv.includes('--check');
  const changed = [...outputs()].filter(([file, body]) => { const at = path.join(REPO_ROOT, file); return !existsSync(at) || readFileSync(at, 'utf8') !== body; });
  if (!check) for (const [file, body] of changed) writeFileSync(path.join(REPO_ROOT, file), body);
  console.log(`seats of 1885: ${changed.length} ${check ? 'not as built' : 'written'}`);
  if (check && changed.length) process.exit(1);
}
