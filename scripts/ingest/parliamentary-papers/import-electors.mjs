// @ts-check
/**
 * The House of Commons returns of electors in Ireland, 1830 to 1884, on the Westminster contests
 * (w67-electors-1803-87; owner, 25 Dec 2026: "Voter numbers, 1803 to 1887: take them from the
 * parliamentary papers we hold").
 *
 * electors-returns.csv holds one row a contest: the figure as printed for its county or borough, its
 * page, and what it is used for. Every figure was read twice, by separate looks at the page, and
 * stands there only where both agree.
 *
 *   agrees  the contest already shows this figure: the return is cited beside it as a checked source;
 *   fills   the contest shows none and the return is of the register in force: the figure is given;
 *   last    the contest shows none and no return is of its own register: the last count before the election is
 *           given, with its date (owner, 26 Dec 2026: "Yeah sure");
 *   entitled  the contest is a borough's at the general election of 1830, and shows none: the number its clerk
 *           returned that spring as entitled to vote is given, with the day of his return (the same answer; Armagh's 13, "I approve", 26 Dec 2026);
 *   corrects  the contest shows another figure, and the evidence against that one is in CORRECTED below.
 *
 * Any other return that differs from the site is never a row: it is listed for the owner. The contest's
 * present figure is read from a records build, and the run stops where it is not what the row says.
 * This step's own records are taken out first, so a second run writes the same files.
 *
 *   node scripts/ingest/parliamentary-papers/import-electors.mjs --records SQLITE [--write]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { openSqliteHandle } from '@civgraph/storage/node';

const BATCH = 'parliamentary-returns-2026-12-25';
const READ = '2026-12-25';
const BODY = 'house-of-commons-of-the-united-kingdom';
const PREFIX = 'data/elections-source/data/elections/';
const WEB_CHECKED = path.join(REPO_ROOT, 'data', 'elections', 'web-checked-sources.json');
const FIXES = path.join(REPO_ROOT, 'data', 'elections', 'corrections', 'source-checked-fixes.json');
const ROWS = path.join(REPO_ROOT, 'scripts', 'ingest', 'parliamentary-papers', 'electors-returns.csv');
const AGREES_NOTE = "House of Commons returns of the electors of Ireland's counties and boroughs, 1830 to 1884: each contest whose electorate a return prints the same, for the register in force or the last one returned before the election. Read from the printed pages, each figure twice; a figure that differs is listed for the owner and changes nothing. Facts and citations only.";
const FILLS_NOTE = 'The number of electors at 25 by-elections of 1841 to 1873 that held none, and at the general elections of 1841 in Belfast and 1847 in Cork City that showed another figure, from House of Commons returns of the register in force when each was held; at 24 more contests of 1834 to 1885, the last count before the election; and in 12 boroughs at the general election of 1830, the number returned that spring as entitled to vote (owner, 26 Dec 2026). The date of the count stands beside each figure. Each figure was read twice from the printed page (stream w67-electors-1803-87). Facts and citations only; the scans are not republished.';

/**
 * The papers. `paper` is the citation in the form the site uses; `counts` is what the figure is a number of.
 * @type {Record<string, { item: string, title: string, paper: string, counts: string }>}
 */
const RETURNS = {
  '1830-522': { item: 'op1244687', title: 'Returns of the number of persons entitled to vote at the election of Members for cities and boroughs in Ireland', paper: 'H.C. 1830 (522), xxxi, 321', counts: 'persons entitled to vote, as returned' },
  '1833-177': { item: 'op1244941', title: 'Return of the electors registered in each county, city, town and borough in Ireland at the last general election', paper: 'H.C. 1833 (177), xxvii, 289', counts: 'electors registered at the general election of December 1832' },
  '1841-108': { item: 'op1245778', title: 'Returns of the number of electors on the register for each county, city, town and borough in Ireland', paper: 'H.C. 1841 (108), xx, 559', counts: 'electors who could vote at any election before 1 May 1841' },
  '1843-203': { item: 'op1246004', title: 'Return of the number of parliamentary electors registered in Ireland in 1835, 1837 and 1843', paper: 'H.C. 1843 (203), l, 259', counts: 'electors registered on 1 February 1843' },
  '1844-435': { item: 'op1246131', title: 'Abstracts of returns of the number of parliamentary electors registered in Ireland in 1835, 1837 and 1844', paper: 'H.C. 1844 (435), xliii, 503', counts: 'electors registered on 1 February 1844' },
  '1844-435-years': { item: 'op1246131', title: 'Abstracts of returns of the number of parliamentary electors registered in Ireland in 1835, 1837 and 1844', paper: 'H.C. 1844 (435), xliii, 503', counts: 'electors registered from 1 February 1836 to 1 February 1844' },
  '1844-xliii-323': { item: 'op1246130', title: 'Returns of parliamentary electors in Ireland, 1842-3', paper: 'Parliamentary Papers 1844, xliii, 323', counts: 'electors on the register in January 1842 who could vote then or within six months' },
  '1846-469-1845': { item: 'op1246370', title: 'Returns of the number of parliamentary electors registered in Ireland in 1835, 1837, 1845 and 1846', paper: 'H.C. 1846 (469), xlii, 215', counts: 'electors registered on 1 February 1845' },
  '1846-469-1846': { item: 'op1246370', title: 'Returns of the number of parliamentary electors registered in Ireland in 1835, 1837, 1845 and 1846', paper: 'H.C. 1846 (469), xlii, 215', counts: 'electors registered on 1 February 1846' },
  '1846-469-1845-years': { item: 'op1246370', title: 'Returns of the number of parliamentary electors registered in Ireland in 1835, 1837, 1845 and 1846', paper: 'H.C. 1846 (469), xlii, 215', counts: 'electors registered from 1 February 1837 to 1 February 1845' },
  '1846-469-1845-entitled': { item: 'op1246370', title: 'Returns of the number of parliamentary electors registered in Ireland in 1835, 1837, 1845 and 1846', paper: 'H.C. 1846 (469), xlii, 215', counts: 'electors entitled to vote on 2 February 1845' },
  '1846-469-1846-entitled': { item: 'op1246370', title: 'Returns of the number of parliamentary electors registered in Ireland in 1835, 1837, 1845 and 1846', paper: 'H.C. 1846 (469), xlii, 215', counts: 'electors entitled to vote on 2 February 1846' },
  '1847-470-1837': { item: 'op1246664', title: 'Returns of the number of electors registered in Ireland in 1837 and 1847', paper: 'H.C. 1847 (470), lvi, 189', counts: 'electors registered on 1 February 1837' },
  '1847-470-1847': { item: 'op1246664', title: 'Returns of the number of electors registered in Ireland in 1837 and 1847', paper: 'H.C. 1847 (470), lvi, 189', counts: 'electors registered on 1 February 1847' },
  '1847-470-1839-47': { item: 'op1246664', title: 'Returns of the number of electors registered in Ireland in 1837 and 1847', paper: 'H.C. 1847 (470), lvi, 189', counts: 'electors registered from 1 February 1839 to 1 February 1847' },
  '1848-691-1837': { item: 'op1246518', title: 'Returns of the number of electors registered in Ireland in 1837 and 1848', paper: 'H.C. 1847-8 (691), lvii, 203', counts: 'electors registered on 1 February 1837' },
  '1848-691-1847': { item: 'op1246518', title: 'Returns of the number of electors registered in Ireland in 1837 and 1848', paper: 'H.C. 1847-8 (691), lvii, 203', counts: 'electors registered on 1 February 1847' },
  '1849-210': { item: 'op1246862', title: 'Abstract of return of the number of persons on the registries in Ireland as parliamentary electors in January 1849', paper: 'H.C. 1849 (210), xlix, 465', counts: 'electors on the registers in January 1849 who could vote then' },
  '1851-383': { item: 'op1247203', title: 'Abstract return of the number of registered electors in each county, city, town and borough in Ireland', paper: 'H.C. 1851 (383), l, 879', counts: 'electors registered under the Act of 1850, returned in 1851' },
  '1853-957': { item: 'op1247322', title: 'Abstract of return of the number of electors on the register of 1852-53 in each county, city and borough in Ireland', paper: 'H.C. 1852-3 (957), lxxxiii, 413', counts: 'electors on the register of 1852-53' },
  '1859-140': { item: 'op1248227', title: 'Return of the number of electors in every county, city and borough in Ireland', paper: 'H.C. 1859 (140-I), xxiii, 145', counts: 'electors on the register in force in March 1859' },
  '1860-128': { item: 'op1248367', title: 'Returns of the area, population and number of parliamentary voters in each county and borough in Ireland', paper: 'H.C. 1860 (128), lv, 261', counts: 'voters on the register in March 1860' },
  '1866-369': { item: 'op1249152', title: 'Returns of the number of electors in every parliamentary city and borough in Ireland', paper: 'H.C. 1866 (369), lvii, 761', counts: 'electors in May 1866' },
  '1869-233': { item: 'op1249569', title: 'Returns of the municipal and parliamentary franchise in the boroughs of Ireland that have a town council', paper: 'H.C. 1868-9 (233), l, 203', counts: 'electors at the last revision before March 1869' },
  '1871-373': { item: 'op1249772', title: 'Return of the number on the register of parliamentary electors in each county in Ireland', paper: 'H.C. 1871 (373), lvi, 579', counts: 'electors on the register in force in July 1871' },
  '1874-45': { item: 'op1250128', title: 'Returns from the parliamentary boroughs and counties of Ireland of area, valuation, population and number of electors', paper: 'H.C. 1874 (45), liii, 557', counts: 'electors on the register in force in 1873' },
  '1884-164': { item: 'op1251800', title: 'Return of the population, valuation and registered voters of each county, city and borough in Ireland', paper: 'H.C. 1884 (164), lxii, 221', counts: 'registered voters, returned in 1884' },
};

/** What the figure was read from. The scans lose digits: a printed total nobody can make out is not cited as read. @type {Record<string, { note: string }>} */
const BASES = {
  total: { note: '' },
  classes: { note: '; no total is printed, and the classes printed add to it' },
  'classes-legible': { note: '; the total is not clear in the scan, and the classes printed add to it' },
};

const WALKER = 'Parliamentary Election Results in Ireland, 1801-1922, ed. B. M. Walker (Royal Irish Academy, 1978)';
/**
 * Why a return's figure replaces the one shown: Belfast's has a second, independent source; Cork City's old
 * figure is printed by a later return as the count of another date.
 * @type {Record<string, { was: number, reason: string, also: { title: string, publisher: string, url?: string, kind: string }[] }>}
 */
const CORRECTED = {
  '1841-06-29/belfast': {
    was: 5907,
    reason: "The electorate was shown as 5,907 (from Wikipedia's election box). The House of Commons return of electors who could vote before 1 May 1841 (p. 4) and Walker (p. 69) both print 4,234.",
    also: [{ title: `${WALKER}, p. 69`, publisher: 'Royal Irish Academy', kind: 'academic' }],
  },
  '1847-07-29/cork-city': {
    was: 3574,
    reason: 'The electorate was shown as 3,574 (Wikipedia; Walker, p. 76, prints the same). The House of Commons return of 1848 (p. 9) gives that number for 1 February 1848, after the election. For 1 February 1847, the register in force, it and the return of 1847 (p. 5) both print 4,965.',
    also: [{ title: 'Returns of the number of electors registered in Ireland in 1837 and 1848 (H.C. 1847-8 (691), lvii, 203), p. 9', publisher: 'House of Commons', url: 'https://archive.org/details/op1246518-1001', kind: 'official' }],
  },
};

/** `date`: the day a borough's own return was signed, in the paper of 1830; empty elsewhere; `read`: the day the page was read. @typedef {{ use: string, ret: string, contest: string, area: string, figure: number, basis: string, page: string, date: string, read: string }} Row */

/** @param {string} text @returns {Row[]} */
export function rowsOf(text) {
  return text.trim().split(/\r?\n/).slice(1).map((line) => {
    const [use = '', ret = '', contest = '', area = '', figure = '', basis = '', page = '', date = '', read = ''] = line.split(',');
    if (!['agrees', 'fills', 'last', 'entitled', 'corrects'].includes(use) || !RETURNS[ret] || !/^\d+$/.test(figure) || !/^\d+$/.test(page) || !BASES[basis] || (use === 'entitled') !== (ret === '1830-522' && Boolean(date)) || (use === 'corrects' && !CORRECTED[contest])) throw new Error(`electors-returns.csv: ${line}`);
    return { use, ret, contest, area, figure: Number(figure), basis, page, date, read: read || READ };
  });
}

/** The return as a source, at the figure's page. @param {Row} row */
export function sourceOf({ ret, page }) {
  const { item, title, paper } = /** @type {(typeof RETURNS)[string]} */ (RETURNS[ret]);
  return { title: `${title} (${paper}), p. ${page}`, publisher: 'House of Commons', url: `https://archive.org/details/${item}-1001`, kind: 'official' };
}

/** @param {Row} row */
const countsOf = (row) => `${RETURNS[row.ret]?.counts}${row.date && ` ${row.date.length > 4 ? 'on' : 'in'} ${row.date}`}${BASES[row.basis]?.note}`;

/** @param {Row} row */
export const agreement = (row) => ({
  batch: BATCH,
  file: `${BODY}/${row.contest}.json`,
  ...sourceOf(row),
  scope: 'this contest',
  checked: true,
  compared: ['electorate'],
  disagreements: [],
  check: `All agree: electorate ${row.figure.toLocaleString('en-GB')} (${countsOf(row)}).`,
  accessed: row.read,
});

/** @param {Row} row */
export function fill(row) {
  const counts = countsOf(row);
  const why = row.use === 'corrects' ? CORRECTED[row.contest] : undefined;
  return {
    batch: BATCH,
    sourceFile: `${PREFIX}${BODY}/${row.contest}.json`,
    source: { ...sourceOf(row), accessed: row.read },
    ...(why ? { additionalSources: why.also.map((s) => ({ ...s, accessed: row.read })), figureSources: { electorate: 1 }, reason: why.reason } : {}),
    category: 'electorate',
    operations: [
      { op: 'set', path: 'Constituency.countInfo.Total_Electorate', value: String(row.figure) },
      { op: 'set', path: 'electorateSource', value: `${counts[0]?.toUpperCase()}${counts.slice(1)} (House of Commons return, ${RETURNS[row.ret]?.paper}, p. ${row.page})` },
    ],
  };
}

/**
 * What the sources of an earlier batch's correction gave, counted from 1: a contest has one correction
 * record, so an electorate for one of these goes into the record it has.
 * @type {Record<string, Record<string, number>>}
 */
const JOINS = {
  '1830-07-29/dublin-university': { 'votes@John Henry North': 1, totalPoll: 1 },
  '1830-07-29/londonderry-city': { totalPoll: 1 },
  '1830-07-29/wexford': {},
  '1830-07-29/youghal': { totalPoll: 1 },
  '1834-05-17/monaghan': { totalPoll: 1 },
};

/**
 * An earlier batch's correction with a row's electorate put in: its figure, its label and its source. Twice is
 * the same as once.
 * @param {any} record @param {Row} row
 */
export function joined(record, row) {
  const mine = fill(row);
  const paths = new Set(mine.operations.map((o) => o.path));
  const others = (record.additionalSources ?? []).filter((/** @type {{ title?: string }} */ s) => s.title !== mine.source.title);
  return {
    ...record,
    // The number of electors is known now.
    ...(record.reason ? { reason: record.reason.replace('; the number of electors is not known.', '.') } : {}),
    operations: [...record.operations.filter((/** @type {{ path?: string }} */ o) => !paths.has(o.path ?? '')), ...mine.operations],
    alsoBatches: [...new Set([...(record.alsoBatches ?? []), BATCH])],
    additionalSources: [...others, mine.source],
    figureSources: { ...JOINS[row.contest], electorate: others.length + 2 },
  };
}

/** A record as source-checked-fixes.json writes it. @param {unknown} record */
const written = (record) => JSON.stringify(record, null, 2).replace(/^/gm, '    ');

/** The electorate each contest shows in a records build. @param {string} file @returns {Map<string, number | null>} */
function shownIn(file) {
  const db = openSqliteHandle(file, { readOnly: true });
  try {
    const found = /** @type {Array<{ source_file: string, electorate: number | null }>} */ (/** @type {unknown} */ (db.prepare('SELECT source_file, electorate FROM contests WHERE source_file LIKE ?').all(`${PREFIX}${BODY}/18%`)));
    return new Map(found.map((r) => [r.source_file, r.electorate]));
  } finally {
    db.close();
  }
}

/**
 * The corrections file with this batch's note and records put in, the rest of its text as it was: its
 * accents are written two ways, so writing the whole of it anew would touch thousands of other lines. The
 * batch keeps its place, so a later batch stays after it.
 * @param {string} text @param {ReturnType<typeof fill>[]} fills
 */
export function withFills(text, fills) {
  const own = `    {\n      "batch": ${JSON.stringify(BATCH)},`;
  const note = `    ${JSON.stringify(BATCH)}: `;
  const said = `${note}${JSON.stringify(FILLS_NOTE)}`;
  let out = text.includes(`\n${note}`)
    ? text.split('\n').map((line) => (line.startsWith(note) ? `${said}${line.endsWith(',') ? ',' : ''}` : line)).join('\n')
    : text.replace(/^  "batches": \{\n/m, (open) => `${open}${said},\n`);
  const place = out.indexOf(own);
  for (let at = place; at >= 0; at = out.indexOf(own)) {
    const end = out.indexOf('\n    }', at) + '\n    }'.length;
    out = out[end] === ',' ? out.slice(0, at) + out.slice(end + 2) : out.slice(0, at).replace(/,\n$/, '\n') + out.slice(end + 1);
  }
  const block = fills.map(written).join(',\n');
  if (place >= 0 && out.startsWith('    {', place)) return `${out.slice(0, place)}${block},\n${out.slice(place)}`;
  const close = out.lastIndexOf('\n  ]\n}');
  if (close < 0 || out[close - 1] !== '}') throw new Error('source-checked-fixes.json: its last record was not found');
  return `${out.slice(0, close)},\n${block}${out.slice(close)}`;
}

function main() {
  const at = process.argv.indexOf('--records');
  const records = at > 0 ? process.argv[at + 1] : '';
  if (!records || !existsSync(records)) throw new Error('--records: give a records build (its SQLite file)');
  const shown = shownIn(records);
  const rows = rowsOf(readFileSync(ROWS, 'utf8'));
  const web = JSON.parse(readFileSync(WEB_CHECKED, 'utf8'));
  const fixesText = readFileSync(FIXES, 'utf8');
  const fixes = JSON.parse(fixesText);
  const others = /** @type {Array<{ batch: string, sourceFile: string }>} */ (fixes.records).filter((r) => r.batch !== BATCH);
  const corrected = new Set(others.map((r) => r.sourceFile));
  const ours = new Set(/** @type {Array<{ batch: string, sourceFile: string, alsoBatches?: string[] }>} */ (fixes.records).filter((r) => r.batch === BATCH || r.alsoBatches?.includes(BATCH)).map((r) => r.sourceFile));
  /** @type {string[]} */
  const wrong = [];
  const seen = new Set();
  for (const row of rows) {
    const file = `${PREFIX}${BODY}/${row.contest}.json`;
    if (!existsSync(path.join(REPO_ROOT, file))) wrong.push(`${row.contest}: no such contest file`);
    if (seen.has(row.contest)) wrong.push(`${row.contest}: twice in electors-returns.csv`);
    seen.add(row.contest);
    const now = shown.get(file);
    if (now === undefined) wrong.push(`${row.contest}: not in the records build`);
    else if (row.use === 'agrees' && now !== row.figure) wrong.push(`${row.contest}: the site shows ${now}, the return ${row.figure}`);
    else if (['fills', 'last', 'entitled'].includes(row.use) && now !== null && !(ours.has(file) && now === row.figure)) wrong.push(`${row.contest}: the site shows ${now} already`);
    else if (row.use === 'corrects' && now !== CORRECTED[row.contest]?.was && !(ours.has(file) && now === row.figure)) wrong.push(`${row.contest}: the site shows ${now}, not the figure corrected`);
    if (row.use !== 'agrees' && corrected.has(file) !== Boolean(JOINS[row.contest])) wrong.push(`${row.contest}: another batch's correction ${corrected.has(file) ? 'is there and JOINS does not name it' : 'is named in JOINS and is not there'}`);
  }
  if (wrong.length) throw new Error(`${wrong.length} rows do not fit the site:\n  ${wrong.join('\n  ')}`);
  const agrees = rows.filter((r) => r.use === 'agrees').map(agreement);
  const given = rows.filter((r) => r.use !== 'agrees');
  const fills = given.filter((r) => !JOINS[r.contest]).map(fill);
  console.log(`${agrees.length} electorates agree with a return; ${given.length} contests without one, or with a wrong one, are given it.`);
  if (!process.argv.includes('--write')) return;
  const batch = { id: BATCH, note: AGREES_NOTE };
  const listed = web.batches.findIndex((/** @type {{ id: string }} */ b) => b.id === BATCH);
  web.batches.splice(listed < 0 ? web.batches.length : listed, listed < 0 ? 0 : 1, batch);
  // The batch keeps its place, so a later batch stays after it.
  const isOurs = (/** @type {{ batch: string }} */ r) => r.batch === BATCH;
  const place = web.records.findIndex(isOurs);
  const kept = web.records.filter((/** @type {{ batch: string }} */ r) => !isOurs(r));
  kept.splice(place < 0 ? kept.length : place, 0, ...agrees);
  web.records = kept;
  writeFileSync(WEB_CHECKED, `${JSON.stringify(web, null, 1)}\n`);
  let after = withFills(fixesText, fills);
  const meant = others.map((record) => {
    const row = given.find((r) => JOINS[r.contest] && record.sourceFile === `${PREFIX}${BODY}/${r.contest}.json`);
    if (!row) return record;
    const next = joined(record, row);
    if (after.split(written(record)).length !== 2) throw new Error(`source-checked-fixes.json: the correction of ${row.contest} was not found as written`);
    after = after.replace(written(record), () => written(next));
    return next;
  });
  const put = /** @type {Array<{ batch: string }>} */ (JSON.parse(after).records);
  if (JSON.stringify([...put.filter((r) => !isOurs(r)), ...put.filter(isOurs)]) !== JSON.stringify([...meant, ...fills])) throw new Error('source-checked-fixes.json: the records put in are not the ones meant');
  writeFileSync(FIXES, after);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) main();
