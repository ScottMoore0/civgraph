// The source tables counted in the Statistics section's line (scripts/build/catalogue/source-tables.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { countSourceTables, sourceTables } from '../../scripts/build/catalogue/source-tables.mjs';

const tables = (table, title = '') => sourceTables({ id: 'x', table, source: { title } });

test('each table by its publisher\'s code, or its codes', () => {
  assert.deepEqual(tables('KS402NI and MS-E15').tables, ['KS402NI', 'MS-E15']);
  assert.deepEqual(tables('KS102').tables, ['KS102NI']);
  assert.deepEqual(tables('Tables 4 and 5').tables, ['1981 Table 4', '1981 Table 5']);
  assert.deepEqual(tables('NIMDM2017').tables, ['NIMDM2017']);
  assert.deepEqual(tables('HC 1901 vol. LXIV p. 413').tables, ['HC 1901 vol. LXIV p. 413']); // a parliamentary return (w62-1901-cork)
  assert.deepEqual(tables('HC 1824 (577)').tables, ['HC 1824 (577)']); // a paper that is one table throughout: the census of 1821
  assert.deepEqual([...tables('1891 Return 126 of 1894').tables, ...tables('1893 Return 126 of 1894').tables], ['Return 126 of 1894', 'Return 126 of 1894']); // counted once
  assert.deepEqual(tables('HC 1901 p. 413').unknown, ['HC 1901 p. 413']);
  assert.deepEqual(tables('1936 Volume 1 Table 11').tables, ['1936 Volume 1 Table 11']); // a printed census volume
  assert.deepEqual(tables('1936 Volume 1').unknown, ['1936 Volume 1']);
  assert.deepEqual(tables('Harrison 1972 p. xvi').tables, ['Harrison 1972 p. xvi']); // the Boundaries Commissioner's report (w64-harrison)
  assert.deepEqual(tables('Ulster street directories').unknown, ['Ulster street directories']); // no statistic draws on them since the county books took their place (w69-fill-gaps)
});

test('a paper of returns once by its session and number, a Command paper by its volume and page', () => {
  for (const code of ['H.C. 1844 (435)', 'H.C. 1847-8 (691)', 'H.C. 1859 (140-I)', 'H.C. 1841 (108, 108*)']) assert.deepEqual(tables(code), { tables: [code.replace('H.C.', 'HC')], unknown: [] });
  assert.deepEqual(tables('H.C. 1841 (108').unknown, ['H.C. 1841 (108']); // a number cut short
  assert.deepEqual(tables('H.C. 1824 (577)').tables, tables('HC 1824 (577)').tables); // one paper, however it is written
  assert.deepEqual(tables('Command paper 1844', 'Returns of parliamentary electors (Command paper 1844, xliii, 323)').tables, ['Command paper 1844, xliii, 323']);
  assert.deepEqual(tables('Command paper 1844', 'Returns of parliamentary electors').unknown, ['Command paper 1844']);
});

test('a Small Area table once for each census, a Flexible Table Builder table by its variable', () => {
  assert.deepEqual(tables('KS102NI; T1_1', 'CSO, Census 2011, Small Area Population Statistics').tables, ['KS102NI', '2011 T1_1']);
  assert.deepEqual(tables('T1_1', 'CSO, Census 2016 and Census 2022, Small Area Population Statistics').tables, ['2016 T1_1', '2022 T1_1']);
  assert.deepEqual(tables('Flexible Table Builder, HH_TENURE_AGG7').tables, tables('Flexible Table Builder (Tenure)').tables);
});

test('a table is counted once however many maps are made from it; what is not known is reported, not guessed', () => {
  const entries = [{ id: 'a', table: 'KS402NI' }, { id: 'b', table: 'KS402NI and MS-E15' }, { id: 'c', table: 'irish.xlsx' }];
  assert.deepEqual(countSourceTables(entries), { count: 2, problems: [] });
  const { count, problems } = countSourceTables([...entries, { id: 'd', table: 'T1_1' }, { id: 'e', table: 'a page somewhere' }, { id: 'f' }]);
  assert.equal(count, 2);
  assert.deepEqual(problems.map((p) => p.slice(0, 2)), ['d:', 'e:', 'f:']);
});

test('the census county books of 1851 to 1911 by the census their title names (w64-townlands)', () => {
  const book = (year) => `Census of Ireland, ${year}, county books: religion in each parish (Central Statistics Office copies)`;
  assert.deepEqual(tables('1851 townland table', book(1851)).tables, ['1851 townland table']);
  assert.deepEqual(tables('Townland tables', book('1851 and 1911')).tables, ['1851 townland table', '1911 townland table']);
  assert.deepEqual(tables('Table XXIX', book(1901)).tables, ['1901 Table XXIX']);
  assert.deepEqual(tables('Table XXXIV', 'Census of Ireland, 1901, county books, Table XXXIV (Central Statistics Office copies)').tables, ['1901 Table XXXIV']);
  assert.notDeepEqual(tables('Table XXIX', book(1901)).tables, tables('Table XXIX', book(1911)).tables); // the same number in two censuses is two tables
  assert.deepEqual(tables('Table XXIX').unknown, ['Table XXIX']); // no census named: reported, not guessed
  assert.deepEqual(tables('Townland tables', 'a page somewhere').unknown, ['Townland tables']);
});

test('a table of the Northern Ireland censuses\' general volume is one table, whatever is drawn from it', () => {
  const table = (id) => ({ id, table: '1951 General Report Table 11', source: { title: 'Registrar General for Northern Ireland' } });
  assert.deepEqual(countSourceTables([table('stormont'), table('westminster'), { ...table('x'), table: '1937 General Summary Table 12' }]), { count: 2, problems: [] });
  assert.deepEqual(countSourceTables([{ ...table('ced'), table: '1926 County Reports Table 5' }]), { count: 1, problems: [] });
  assert.deepEqual(countSourceTables([{ ...table('ded'), table: '1936 Volume 3 Part 1 Table 12' }, { ...table('ward'), table: '1981 Summary Report Table 4' }]), { count: 2, problems: [] });
});

test('the household returns of 1901 and 1911 are forms, not a table (w64-returns); an entry of no table from anywhere else is still reported', () => {
  const returns = { id: 'r', source: { url: 'https://nationalarchives.ie/collections/search-the-census/' } };
  assert.deepEqual(countSourceTables([returns, { id: 'a', table: 'KS402NI' }]), { count: 1, problems: [] });
  assert.deepEqual(countSourceTables([{ id: 'g', source: { url: 'https://example.org/' } }]).problems.map((p) => p.slice(0, 2)), ['g:']);
  assert.deepEqual(countSourceTables([{ ...returns, table: 'a page somewhere' }]).problems.map((p) => p.slice(0, 2)), ['r:']); // a table named is still checked
});
