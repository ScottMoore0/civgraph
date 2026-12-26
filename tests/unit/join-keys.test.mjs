// One key, one area, in every statistic drawn on a map (scripts/check/rules/join-keys.mjs, 26 Dec 2026):
// Clonduff and Comber were both parish 19 of the map, and both were shown the sum of the two.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { joinKeyProblems, keysOf, repeatedKeys, statisticJoins, tableProblems } from '../../scripts/check/rules/join-keys.mjs';

/** The tables only the CDN held on 26 Dec 2026. Lower it as they are tested; never raise it. */
const UNREAD_CEILING = 180;

/** @param {string} rel */
const read = (rel) => readFileSync(rel, 'utf8');
/** @param {Partial<import('../../scripts/check/rules/join-keys.mjs').CensusEntry>} [change] */
const entry = (change = {}) => /** @type {import('../../scripts/check/rules/join-keys.mjs').CensusEntry} */ (/** @type {unknown} */ ({ id: 's', geography: 'parishes', joinKey: 'id', csv: 't.csv', valueColumn: 'Persons', ...change }));
const PARISHES = [{ id: 19, name: 'Clonduff' }, { id: 19, name: 'Comber' }, { id: 20, name: 'Drumgath' }];
const layers = new Map([['parishes', { id: 'parishes-vector', sourceFile: 'cache/parishes.fgb' }]]);

/**
 * The problems of one statistic, given its map's areas and its table.
 * @param {Array<{ id: unknown, name: unknown }>} areas @param {string | null} csv
 * @param {{ entry?: Parameters<typeof entry>[0], tables?: Record<string, Record<string, number>>, unread?: string[], source?: string }} [with_]
 */
function problems(areas, csv, with_ = {}) {
  const joins = statisticJoins([entry(with_.entry)]);
  const record = { maps: { parishes: { [joins[0]?.joinKey || '']: { source: with_.source || 'parishes.fgb', ...keysOf(areas, false) } } }, tables: with_.tables || {}, unread: with_.unread || [] };
  return joinKeyProblems(joins, layers, record, () => (csv === null ? null : parseCsv(csv)), () => ({})).join('\n');
}

test('two parishes with one id: the fault is found from the map, and from the table', () => {
  assert.match(problems(PARISHES, 'id,Geography,Persons\n19,Clonduff,10178\n19,Comber,10178\n20,Drumgath,5\n'), /id 19 in more than one row/);
  assert.match(problems(PARISHES, 'id,Geography,Persons\n19,Clonduff,4106\n20,Drumgath,5\n'), /id 19 of parishes is Clonduff and Comber, and all are drawn with one row/);
});

test('joined on an id each has to itself, nothing is wrong', () => {
  const own = [{ id: '19-clonduff', name: 'Clonduff' }, { id: '19-comber', name: 'Comber' }, { id: '20', name: 'Drumgath' }];
  assert.equal(problems(own, 'area_id,Geography,Persons\n19-clonduff,Clonduff,4106\n19-comber,Comber,6072\n', { entry: { joinKey: 'area_id' } }), '');
});

test('one row may stand for areas that share a key when it names them all, or when there is no row', () => {
  assert.equal(problems(PARISHES, 'id,Geography,Persons\n19,Clonduff and Comber together,10178\n'), '');
  assert.equal(problems(PARISHES, 'id,Geography,Persons\n20,Drumgath,5\n'), '');
});

test('an area drawn in pieces repeats its key and its name, which is no fault unless the name is the key', () => {
  const pieces = [{ id: 7, name: 'Dún Laoghaire' }, { id: 7, name: 'Dun Laoghaire' }, { id: null, name: 'Lough' }];
  assert.deepEqual(keysOf(pieces, false), { areas: 3, without: 1 });
  assert.deepEqual(keysOf([{ id: 'Athlone', name: 'Athlone' }, { id: 'Athlone', name: 'Athlone' }], true).shared, [{ id: 'Athlone', names: ['Athlone', 'Athlone'] }]);
  assert.deepEqual(repeatedKeys(['a', '', 'b', '', 'a', 'a']), ['a']);
});

test('a map or a table that nobody has tested fails, and so does a record that is out of date', () => {
  const areas = [{ id: 20, name: 'Drumgath' }];
  assert.match(problems(areas, 'id\n20\n', { source: 'parishes-old.fgb' }), /parishes: id has not been tested in parishes\.fgb/);
  assert.match(problems(areas, null), /t\.csv: id has not been tested, and the table is not here/);
  assert.equal(problems(areas, null, { tables: { 't.csv': { id: 1 } } }), '');
  assert.equal(problems(areas, null, { unread: ['t.csv'] }), '');
  assert.match(problems(areas, null, { tables: { 't.csv': { id: 1 } }, unread: ['t.csv'] }), /must leave the unread list/);
  assert.match(problems(areas, 'id\n20\n', { unread: ['gone.csv'] }), /gone\.csv: on the unread list, but no statistic uses it/);
  assert.match(problems(areas, 'id\n20\n', { tables: { 'gone.csv': { id: 1 } } }), /gone\.csv: no statistic reads it by id any more/);
  assert.match(problems(PARISHES, null, { tables: { 't.csv': { id: 1 } } }), /put it in git/);
  assert.match(problems(areas, 'code\n20\n'), /has no column id/);
});

test('a crosswalk may not send two rows to one area', () => {
  const [join] = statisticJoins([entry({ joinKey: 'W72_ID', joinCrosswalk: 'x.json' })]);
  assert.ok(join);
  const table = parseCsv('W72_ID\n1\n2\n');
  assert.deepEqual(tableProblems(join, table, [], { map: { 1: 10, 2: 11 } }), []);
  assert.match(tableProblems(join, table, [], { map: { 1: 10, 2: 10 } }).join(), /two rows to area 10/);
});

test('every part of a grouped map is a join of its own, and the row number needs no test', () => {
  const joins = statisticJoins([entry({ parts: [{ geography: 'connacht', joinKey: 'area_id' }, { geography: 'munster', joinKey: 'civ_fid' }] }), entry({ id: 't', geography: 'connacht', joinKey: 'area_id', csvKeyColumn: 'id' })]);
  assert.deepEqual(joins.map((j) => [j.geography, j.joinKey, j.csvKeyColumn, j.entry]), [['connacht', 'area_id', 'area_id', 's'], ['munster', 'civ_fid', 'civ_fid', 's'], ['connacht', 'area_id', 'id', 't']]);
  const munster = statisticJoins([entry({ geography: 'munster', joinKey: 'civ_fid' })]);
  assert.deepEqual(joinKeyProblems(munster, layers, { maps: {}, tables: {}, unread: [] }, () => parseCsv('civ_fid\n1\n'), () => ({})), []);
});

test('the tables nobody has tested only grow fewer', () => {
  assert.ok(JSON.parse(read('data/database/statistic-join-keys.json')).unread.length <= UNREAD_CEILING);
});

test('parish religion 1891 to 1911: the eight parishes that share four ids have their own printed figures', () => {
  // Persons and Roman Catholics. Kilturra is its parts in Mayo and in Sligo.
  /** @type {Record<string, number[][]>} */
  const printed = {
    '19-clonduff': [[4106, 2817], [3505, 2440], [3153, 2231]], '19-comber': [[6072, 264], [6003, 268], [6351, 276]],
    '33-garvaghy': [[2183, 793], [1794, 633], [1667, 574]], '33-inch': [[1204, 401], [1017, 340], [961, 316]],
    '418-kilturra': [[1795, 1754], [1451, 1423], [1357, 1336]], '418-kilvarnet': [[1028, 820], [894, 698], [768, 593]],
    '578-clonkeen': [[796, 796], [721, 720], [672, 672]], '578-clontuskert': [[1412, 1273], [1287, 1156], [1228, 1095]]
  };
  [1891, 1901, 1911].forEach((year, i) => {
    const { rows } = parseCsv(read(`data/census/derived/ireland-${year}-parish-religion-2026-12-26.csv`));
    assert.deepEqual(repeatedKeys(rows.map((row) => String(row['area_id']))), [], String(year));
    for (const [id, figures] of Object.entries(printed)) {
      const row = rows.find((r) => r['area_id'] === id);
      assert.deepEqual([Number(row?.['Persons']), Number(row?.['Catholic'])], figures[i], `${id} ${year}`);
    }
  });
});
