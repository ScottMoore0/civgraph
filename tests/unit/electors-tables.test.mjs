// The tables of the House of Commons returns of electors, 1825 to 1884 (stream w72-papers; owner, 27 Dec 2026):
// every table adds up to what its paper prints, or says why not, and the files are those the readings give.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { faults, outputs, parseReturns, readTables } from '../../scripts/ingest/parliamentary-papers/build-electors-tables.mjs';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { loansTable } from '../../scripts/ingest/parliamentary-papers/lgb-loans.mjs';
import { byBarony } from '../../scripts/ingest/parliamentary-papers/electors-by-barony.mjs';

const at = (/** @type {string} */ file) => new URL(`../../${file}`, import.meta.url);
const text = readTables();
const returns = parseReturns(text);
const table = (/** @type {string} */ name) => /** @type {ReturnType<typeof parseReturns>[number]} */ (returns.find((r) => r.table === name));

test('ELTAB-01 a misread figure is caught by its column, or by its line', () => {
  assert.deepEqual(returns.flatMap(faults), []);
  const wrong = text.replace(/^(Bantry, Cork\|6\|)72 /m, '$173 ');
  assert.ok(wrong !== text);
  assert.deepEqual(parseReturns(wrong).flatMap(faults), ['1842-electors-barony Bantry, Cork: classes add to 72, 73 printed', '1842-electors-barony Electors: adds to 4314, 4313 printed']);
});

test('ELTAB-02 the files are those the readings give', () => {
  for (const [file, body] of outputs(text)) assert.ok(existsSync(at(file)) && readFileSync(at(file), 'utf8') === body, file);
});

test('ELTAB-03 a barony is the one of its name in the 1831 census: the men the paper prints for it are the census’s, or fewer where a borough is left out', () => {
  const r = table('1842-electors-barony');
  const men = r.columns.indexOf('Men_20_and_over_1831');
  const census = readFileSync(at('scripts/ingest/census/explorer/ireland-1821-1831-baronies.csv'), 'utf8').split('\n').map((l) => l.split(','));
  const head = /** @type {string[]} */ (census[0]);
  const printed = new Map(census.filter((c) => c[0] === '1831').map((c) => [`${String(c[head.indexOf('county')]).replace("'s County", "'s")}|${c[head.indexOf('barony')]}`, Number(c[head.indexOf('men_20')])]));
  let same = 0;
  const more = [];
  for (const [key, lines] of byBarony(r.lines)) {
    const [county, names = ''] = key.split('|');
    const was = names.split(';').reduce((n, name) => n + Number(printed.get(`${county}|${name}`)), 0);
    const is = lines.reduce((n, l) => n + (Number(l.figures[men]) || 0), 0);
    if (is === was) same += 1;
    else if (is > was) more.push(key);
  }
  assert.ok(same >= 250, `${same} the same`);
  // The town of Coleraine lay in both of its baronies; Demifore is a slip of the press.
  assert.deepEqual(more, ['Londonderry|Coleraine Half', 'Westmeath|Demifore']);
});

test('ELTAB-04 a county whose figure the same paper contradicts by more than a tenth has the other figure in its Note, and a misread figure there is still caught', () => {
  /** @param {string} name @param {string} area @param {string} column */
  const figure = (name, area, column) => Number(table(name).lines.find((l) => l.area === area)?.figures[table(name).columns.indexOf(column)]);
  const baronies = (/** @type {string} */ name, /** @type {string} */ column, /** @type {string} */ county) => table(name).lines.filter((l) => l.area.endsWith(`, ${county}`)).reduce((n, l) => n + (Number(l.figures[table(name).columns.indexOf(column)]) || 0), 0);
  const noted = [];
  for (const [year, other] of /** @type {[number, (county: string) => number][]} */ ([
    [1844, (c) => baronies('1844-electors-barony', 'Electors', c)], [1845, (c) => baronies('1846-electors-barony', 'Electors_1845', c)], [1846, (c) => baronies('1846-electors-barony', 'Electors', c)],
    [1847, (c) => figure('1847-electors-entitled', `${c} county`, 'Entitled_1847')], [1848, (c) => figure('1848-register-lists', `${c} county`, 'On_register_1848')],
  ])) {
    for (const l of table(`${year}-electors`).lines.filter((x) => x.area.endsWith(' county'))) {
      const [is, was] = [Number(l.figures[0]), other(l.area.replace(' county', ''))];
      const far = Math.abs(is - was) > 0.1 * Math.min(is, was);
      assert.equal(l.note.includes(`Also printed: ${was.toLocaleString('en-GB')} `), far, `${year} ${l.area}: ${is} and ${was}, note "${l.note}"`);
      if (far) noted.push(`${year} ${l.area}`);
    }
  }
  assert.equal(noted.length, 30);
  assert.ok(noted.includes('1844 Mayo county') && noted.includes('1846 Tyrone county') && noted.includes('1847 Armagh county'));
  const wrong = text.replace(/^(Mayo county\|4\|)752 /m, '$1753 ');
  assert.ok(wrong !== text);
  assert.ok(parseReturns(wrong).flatMap(faults).some((f) => /^1844-electors Mayo county: classes add to 752, 753 printed/.test(f)));
});

test('ELTAB-05 the parts of the unions in two or more counties add up to each union, and each line to its area and valuation', () => {
  const r = table('1872-union-county-parts');
  assert.deepEqual([r.lines.length, r.totals.length], [152, 69]);
  const wrong = text.replace('Ardee / Louth|2|65909 31 ', 'Ardee / Louth|2|65909 32 ');
  assert.deepEqual(parseReturns(wrong).flatMap(faults), ['1872-union-county-parts Ardee / Louth Land_acres: adds to 65941, 65940 printed', '1872-union-county-parts Land_exempt_acres: adds to 39, 38 printed']);
});

test('ELTAB-06 every poor relief table of the Local Government Board adds up line by line and province by province', () => {
  const years = returns.filter((r) => /-poor-relief-union$/.test(r.table));
  assert.deepEqual(years.map((r) => [r.year, r.lines.length, r.totals.length]), [
    [1882, 163, 4], [1883, 163, 4], [1884, 163, 4], [1885, 163, 4], [1886, 162, 4], [1887, 161, 4], [1889, 161, 4],
    [1890, 160, 4], [1891, 160, 4], [1892, 159, 4], [1893, 159, 4], [1894, 159, 4], [1895, 159, 4], [1896, 159, 4],
  ]);
  const wrong = text.replace('Antrim / Antrim|228-235|', 'Antrim / Antrim|228-235|9');
  assert.equal(parseReturns(wrong).flatMap(faults).length, 2);
});

test('ELTAB-07 the workhouses held in the year what their unions together report, and a line from an earlier report is cited to it', () => {
  const year = table('1859-1896-workhouse-admissions-year');
  for (const r of returns.filter((t) => /-poor-relief-union$/.test(t.table))) {
    const ireland = r.totals.reduce((n, [, workhouse]) => n + Number(workhouse), 0);
    assert.equal(String(ireland), year.lines.find((l) => l.area === String(r.year))?.figures[8], String(r.year));
  }
  const file = String(outputs(text).get('data/census/derived/ireland-1859-1896-workhouse-admissions-year-2026-12-27.csv')).split('\n');
  assert.match(String(file.find((l) => l.startsWith('1859,'))), /,7,.*eleventh report, 1883 \[C\. 3581\]/);
  assert.match(String(file.find((l) => l.startsWith('1896,'))), /,10,.*twenty-fifth report, 1897 \[C\. 8599\]/);
});

test('ELTAB-08 the four tables of 1896 and 1897 hold every union, or every district and scheme, the report lists', () => {
  const sizes = ['1897-labourers-cottages-union', '1896-unsound-mind-union', '1897-children-at-nurse-union', '1896-infectious-disease-district'].map((name) => [table(name).lines.length, table(name).totals.length]);
  assert.deepEqual(sizes, [[111, 4], [159, 4], [159, 4], [37, 2]]);
  // Unions are spelled one way in every table of the reports.
  const names = new Set(table('1882-poor-relief-union').lines.map((l) => l.area));
  assert.deepEqual(returns.filter((r) => r.paper.startsWith('lgb-') && r.areas === 'union-part').flatMap((r) => r.lines.filter((l) => !names.has(l.area)).map((l) => `${r.table} ${l.area}`)), []);
});

test('ELTAB-09 every money table of the unions adds up line by line and province by province, and a report’s totals are those the next report repeats', () => {
  const years = returns.filter((r) => /-poor-law-money-union$/.test(r.table));
  assert.deepEqual(years.map((r) => [r.year, r.lines.length, r.totals.length]), returns.filter((r) => /-poor-relief-union$/.test(r.table)).map((r) => [r.year, r.lines.length, r.totals.length]));
  const wrong = text.replace(/^(Antrim \/ Antrim\|220-221\|)5206 /m, '$15207 ');
  assert.ok(wrong !== text);
  assert.equal(parseReturns(wrong).flatMap(faults).length, 2);
  // The provinces in 1896: the poor rate, and all expenses, as the table of years prints them for Ireland.
  const last = table('1896-poor-law-money-union');
  const spent = last.totals.reduce((n, [, ...t]) => n + Number(t[last.columns.indexOf('Medical_charities_pounds')]), 0);
  assert.equal(String(spent), table('1880-1896-medical-charities-money-province').lines.find((l) => l.area === '1896')?.figures[4]);
});

test('ELTAB-10 the electoral divisions of 1842 add up to the tenements the paper prints for each union and each barony', () => {
  const r = table('1842-tenements-division');
  assert.deepEqual([r.lines.length, r.lines.filter((l) => l.figures[0] !== '.').length, r.totals.length], [2523, 2475, 127]);
  const wrong = text.replace('Abbeyleix / Abbeyleix / Queen\'s / Cullinagh|39|', 'Abbeyleix / Abbeyleix / Queen\'s / Cullinagh|39|1');
  assert.ok(wrong !== text);
  assert.equal(parseReturns(wrong).flatMap(faults).length, 2);
  /** @type {Map<string, number>} */
  const added = new Map();
  /** @param {string} key @param {string | undefined} f */
  const add = (key, f) => added.set(key, (added.get(key) ?? 0) + (Number(f) || 0));
  for (const l of r.lines) {
    const [, union, county, barony = ''] = l.area.split(' / ');
    add(`${union}`, l.figures[0]);
    add(`${barony.replace(/^Half /, '').replace(/, (outside|between).*$/, '')}, ${county}`, l.figures[0]);
  }
  // The other two tables of the paper that count them: by union on its page 169, by barony on its first pages.
  for (const l of table('1842-valuation-union').lines) if (Number(l.figures[1])) assert.equal(added.get(l.area) ?? 0, Number(l.figures[1]) - (l.area === 'Scariff' ? 50 : 0), l.area);
  const electors = table('1842-electors-barony');
  const same = electors.lines.filter((l) => added.get(l.area) === Number(l.figures[electors.columns.indexOf('Tenements')]));
  assert.ok(same.length >= 180, `${same.length} baronies`);
});

test('ELTAB-11 the dispensary districts add up to their union, and the unions to their province, in every year', () => {
  const years = returns.filter((r) => /-dispensary-districts$/.test(r.table));
  assert.equal(years.length, 14);
  for (const r of years) {
    const unions = table(`${r.year}-dispensaries-union`);
    assert.deepEqual([r.lines.length >= 720, r.totals.length], [true, unions.lines.length], r.table);
    const cases = r.columns.indexOf('Cases_on_dispensary_tickets');
    assert.deepEqual(r.totals.map((t) => t[cases + 1]), unions.lines.map((l) => l.figures[unions.columns.indexOf('Cases_on_dispensary_tickets')]), r.table);
  }
});

test('ELTAB-12 the assets, seed potatoes and loans add up to the penny, a halfpenny counts, and a wrong penny is caught', () => {
  assert.deepEqual(returns.filter((r) => /-poor-law-assets-union$/.test(r.table)).map((r) => r.lines.length), [159, 159, 159, 159]);
  assert.deepEqual([table('1891-seed-potato-loans-union').lines.length, table('1895-seed-potato-loans-union').lines.length], [110, 101]);
  const wrong = text.replace('Bailieborough / Cavan|115-116|12 10 834.0.0 ', 'Bailieborough / Cavan|115-116|12 10 834.0.1 ');
  assert.ok(wrong !== text);
  assert.equal(parseReturns(wrong).flatMap(faults).length, 1);
  assert.ok(returns.some((r) => r.lines.some((l) => l.figures.some((f) => /h$/.test(f)))));
  const loans = readFileSync(at('scripts/ingest/parliamentary-papers/lgb-loans.txt'), 'utf8');
  assert.equal(loansTable(loans).rows.length, 825);
  assert.throws(() => loansTable(loans.replace(/^# (1890)\|(\d)/m, '# $1|9$2')), /1890 adds to/);
});

test('ELTAB-13 no table of the Local Government Board names a person', () => {
  for (const r of returns.filter((t) => t.paper.startsWith('lgb-'))) assert.doesNotMatch(r.columns.join(' '), /name|officer$|pension/i, r.table);
});

test('ELTAB-14 every table without a map is listed for the Downloads page, once, with its paper', () => {
  const files = outputs(text);
  const { tables } = JSON.parse(String(files.get('data/database/statistic-tables.json')));
  const mapped = new Set(JSON.parse(String(files.get('data/database/data-entries/electors-1825-1884.json'))).dataEntries.map((/** @type {{ csv: string }} */ e) => e.csv));
  const listed = tables.map((/** @type {{ csv: string }} */ t) => t.csv);
  assert.deepEqual([...files.keys()].filter((f) => f.endsWith('.csv') && !mapped.has(f) && !listed.includes(f)), []);
  assert.equal(new Set(listed).size, listed.length);
  assert.equal(new Set(tables.map((/** @type {{ id: string }} */ t) => t.id)).size, listed.length);
  const loans = tables.find((/** @type {{ id: string }} */ t) => t.id === 'ireland-1883-1897-sanitary-loans');
  assert.equal(loans.source.title, 'Local Government Board for Ireland, reports of 1883, 1884, 1885, 1886, 1887, 1888, 1890, 1891, 1892, 1893, 1894, 1895, 1896, 1897');
  for (const t of tables) assert.match(t.source.url, /^https:\/\/archive\.org\/details\/op\d+-1001$/, t.id);
});

test('ELTAB-15 a barony the map draws elsewhere than in 1842 is blank, with Drogheda, and no other count is drawn on two areas', () => {
  const files = outputs(text);
  const { dataEntries } = /** @type {{ dataEntries: { id: string, csv: string, unit: string, joinKey: string, valueColumn: string, valueLabel: string, tableColumns: string[], noteFields: string[][] }[] }} */ (JSON.parse(String(files.get('data/database/data-entries/electors-1825-1884.json'))));
  assert.equal(dataEntries.length, 21);
  assert.deepEqual(dataEntries.filter((e) => e.joinKey !== 'COUNTY').map((e) => [e.id, e.unit]), [['ireland-1842-tenements-valued-barony', 'percent']]);
  const [tenements] = dataEntries.filter((e) => e.unit === 'percent');
  const notes = Object.fromEntries(tenements?.noteFields ?? []);
  const rows = parseCsv(String(files.get(String(tenements?.csv)))).rows;
  assert.equal(notes['blank'], `${339 - rows.length} of 339 baronies`);
  assert.equal(notes['combined'], '96 of 317 baronies');
  assert.equal(notes['notOnMap'], 'Dublin: Donore, St. Sepulchre');
  assert.match(String(notes['changed']), /Dublin: Castleknock, Coolock, Nethercross, Newcastle, Rathdown, Uppercross; Galway: Athenry; Kildare: Naas South, Offaly East, Offaly West/);
  assert.ok(rows.every((r) => r['Geography'] && r['Under_5_pct'] && r['Geography'] !== 'Drogheda'));
  assert.equal(rows.find((r) => r['civ_fid'] === '132')?.['Geography'], 'Iveagh Lower, Lower Half');
  for (const e of dataEntries.filter((x) => x.joinKey === 'COUNTY')) {
    assert.deepEqual(e.noteFields.slice(0, 3).map(([field]) => field), ['boundaries', 'qualification', 'notCounted'], e.id);
    const counties = parseCsv(String(files.get(e.csv))).rows;
    assert.deepEqual([counties.length, new Set(counties.map((r) => r['COUNTY'])).size], [32, 32], e.id);
    assert.equal(e.tableColumns.includes('Note'), counties.some((r) => r['Note']), e.id);
  }
});

test('ELTAB-16 the years a register covers, who could vote, and what a slip of the press left beside it', () => {
  const { dataEntries } = JSON.parse(String(outputs(text).get('data/database/data-entries/electors-1825-1884.json')));
  const of = (/** @type {number} */ year) => dataEntries.find((/** @type {{ id: string }} */ e) => new RegExp(`^ireland-${year}-(registered-freeholders|parliamentary-electors)-county$`).test(e.id));
  assert.match(of(1844).valueLabel, /registered from 1 February 1836 to 1 February 1844$/);
  assert.match(of(1835).valueLabel, /registered up to 1 February 1835$/);
  assert.match(of(1842).valueLabel, /registered and entitled to vote, 1842-43$/);
  // The page has "in January, 1842"; the label waits for the owner, the rows do not.
  assert.deepEqual(['1842-electors-counties', '1842-electors-boroughs', '1842-electors-barony'].map((name) => table(name).basis), Array(3).fill('registered and entitled to vote, January 1842'));
  // H.C. 1844 (435) prints the counties of 1837 and 1844 on p. 4, their cities on p. 6, and the boroughs of 1837 on p. 7 and of 1844 on p. 8.
  const pages = (/** @type {string} */ name) => ['Mayo county', 'Cork city', 'Armagh borough'].map((area) => table(name).lines.find((l) => l.area === area)?.page);
  assert.deepEqual(['1835-electors', '1837-electors', '1844-electors'].map(pages), [['3', '5', '7'], ['4', '6', '7'], ['4', '6', '8']]);
  assert.doesNotMatch(text, /H\.C\. 1844 \(435\), p\. 3\)|\|; /);
  assert.doesNotMatch(of(1884).valueLabel, /February/);
  assert.deepEqual([1825, 1831, 1849, 1851].map((y) => of(y).noteFields[1][1].split(/[ ;(]/)[0]), ['40s.', '£10', '£10', '£12']);
  assert.equal(of(1853).columnLabels.Freeholders_10_and_5, 'Freeholders, £10 and £5');
  const cork = (/** @type {string} */ name, /** @type {string} */ area) => table(name).lines.find((l) => l.area === `${area}, Cork`);
  assert.deepEqual(['Kinalea', 'Kinataloon', 'Kinsale', 'Orrery and Kilmore'].map((a) => cork('1842-electors-barony', a)?.figures[0]), ['49', '192', '113', '53']);
  for (const [name, area] of /** @type {[string, string][]} */ ([['1842-electors-barony', 'Kinalea'], ['1842-electors-barony', 'Kinataloon'], ['1842-electors-barony', 'Kinsale'], ['1842-electors-barony', 'Orrery and Kilmore'], ['1844-electors-barony', 'Carbery, East, West Div.'], ['1844-electors-barony', 'Carbery, West, East Div.']])) assert.match(String(cork(name, area)?.note), /^Also printed: /, area);
});

test('ELTAB-17 a table read by the number of the image in the scan says Image, not Page', () => {
  const files = [...outputs(text)].filter(([, body]) => /^[^\n]*,Image,/.test(body)).map(([name]) => name);
  assert.equal(files.length, 69);
  assert.ok(files.every((f) => !/labourers-cottages-union-2026/.test(f) || !f.includes('ireland-1897')));
});
