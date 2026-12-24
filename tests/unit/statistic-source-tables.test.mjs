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
  assert.deepEqual(tables('HC 1901 p. 413').unknown, ['HC 1901 p. 413']);
  assert.deepEqual(tables('1936 Volume 1 Table 11').tables, ['1936 Volume 1 Table 11']); // a printed census volume
  assert.deepEqual(tables('1936 Volume 1').unknown, ['1936 Volume 1']);
  assert.deepEqual(tables('Harrison 1972 p. xvi').tables, ['Harrison 1972 p. xvi']); // the Boundaries Commissioner's report (w64-harrison)
  assert.deepEqual(tables('Ulster street directories').tables, ['Ulster street directories']); // the towns of the street directories (w64-directories)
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
