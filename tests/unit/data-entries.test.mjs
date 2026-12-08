// The statistics' part files and the file joined from them (packages/registries/src/data-entries.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { databaseFileErrors, databaseValueErrors } from '@civgraph/registries/database.mjs';
import { entryErrors, geographyErrors, joinedErrors, joinParts, readParts } from '@civgraph/registries/data-entries.mjs';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';

const parts = readParts(REPO_ROOT);
const existing = parts.find((p) => p.part === 'existing').dataEntries;
const sample = () => structuredClone(existing.find((e) => e.id === 'data-2021-no-car-lgd'));

test('the part files are valid and join in order, existing first', () => {
  assert.deepEqual(databaseFileErrors('data-entries', REPO_ROOT), []);
  assert.equal(parts[0].part, 'existing');
  const joined = JSON.parse(joinParts(parts)).dataEntries;
  assert.equal(joined.length, parts.reduce((n, p) => n + p.dataEntries.length, 0));
  assert.equal(joined[0].id, existing[0].id);
});

test('the 87 published statistics keep their ids', () => {
  assert.equal(existing.length, 87);
  // sha256 of the 87 ids in order, as data-entries.json held them before the part files (8 Dec 2026).
  assert.equal(createHash('sha256').update(existing.map((e) => e.id).join('\n')).digest('hex').slice(0, 16), 'ef803434ae96c97c');
  for (const e of existing) assert.equal(e.slug, e.id);
});

test('an entry is refused for a missing topic, a description, an unknown field or unit', () => {
  const errorsOf = (change) => {
    const entry = sample();
    change(entry);
    return databaseValueErrors('data-entries', { dataEntries: [entry] }, { root: REPO_ROOT });
  };
  assert.deepEqual(errorsOf(() => {}), []);
  assert.ok(errorsOf((e) => { delete e.topic; }).length);
  assert.ok(errorsOf((e) => { e.description = 'Written text.'; }).length);
  assert.ok(errorsOf((e) => { e.legendnote = 'x'; }).length);
  assert.ok(errorsOf((e) => { e.unit = 'bananas'; }).length);
});

test('year or period, rising breaks, and an estimate that says how it was made', () => {
  assert.match(entryErrors({ ...sample(), period: '2011–2021' }).join(), /a year or a period/);
  assert.match(entryErrors({ ...sample(), breaks: [10, 10] }).join(), /breaks must rise/);
  assert.match(entryErrors({ ...sample(), estimate: true }).join(), /needs a legendNote/);
  assert.deepEqual(entryErrors({ ...sample(), breaks: [10, 20], estimate: true, legendNote: 'Moved from wards by population.' }), []);
});

test('one label, theme and unit a topic; one area type a boundary map; one set of breaks to compare years by', () => {
  const other = (change) => joinedErrors([sample(), { ...sample(), id: 'ni-2011-no-car-lgd', year: 2011, ...change }]).join();
  assert.equal(other({}), '');
  assert.match(other({ topicLabel: 'No car' }), /topicLabel of topic no-car/);
  assert.match(other({ unit: 'count' }), /unit of topic no-car/);
  assert.match(other({ areaType: 'Ward 2014' }), /areaType of lgd-2012/);
  assert.match(other({ breaks: [10, 20] }), /breaks of no-car by LGD 2014/);
  assert.match(joinedErrors([sample(), sample()]).join(), /listed twice/);
});

test('an island statistic, drawn on two maps, has an areaType of its own, and one only', () => {
  const island = (id, change) => ({ ...sample(), id, geography: 'local-authorities-2024', areaType: 'Council area', parts: [{ geography: 'local-authorities-2024' }, { geography: 'lgd-2012' }], ...change });
  const county = { ...sample(), id: 'roi-2022-no-car-la', geography: 'local-authorities-2024', areaType: 'Local authority 2024' };
  assert.deepEqual(joinedErrors([sample(), county, island('a', {})]), []);
  const turned = { parts: [{ geography: 'lgd-2012' }, { geography: 'local-authorities-2024' }], geography: 'lgd-2012', areaType: 'LGD 2014' };
  assert.match(joinedErrors([island('a', {}), island('b', turned)]).join(), /areaType of lgd-2012 [+] local-authorities-2024/);
  assert.match(joinedErrors([county, { ...county, id: 'c', areaType: 'Council area' }]).join(), /areaType of local-authorities-2024 is/);
});

test('a statistic on a grouped map lists the maps it is made of', () => {
  const maps = [{ id: 'lgd-2012' }, { id: 'eds-2022', isGroup: true, variants: [{ id: 'eds-connacht-2022' }, { id: 'eds-ulster-2022' }] }];
  const on = (change) => geographyErrors([{ ...sample(), ...change }], maps).join();
  assert.equal(on({}), '');
  assert.match(on({ geography: 'eds-2022' }), /is a grouped map: list its maps in parts/);
  assert.equal(on({ geography: 'eds-2022', parts: [{ geography: 'eds-connacht-2022' }, { geography: 'eds-ulster-2022' }] }), '');
  assert.match(on({ geography: 'eds-2022', parts: [{ geography: 'eds-connacht-2022' }, { geography: 'eds-connacht-2022' }] }), /in parts twice/);
  assert.match(on({ geography: 'eds-2022', parts: [{ geography: 'eds-2022' }, { geography: 'nowhere' }] }), /nowhere is not a map.*part eds-2022 is a grouped map/);
  const entry = { ...sample(), geography: 'eds-2022', parts: [{ geography: 'eds-connacht-2022', valueColumn: 'x' }, { geography: 'eds-ulster-2022' }] };
  assert.ok(databaseValueErrors('data-entries', { dataEntries: [entry] }, { root: REPO_ROOT }).length);
});

test('a statistic may have several providers, each once', () => {
  const errors = (provider) => databaseValueErrors('data-entries', { dataEntries: [{ ...sample(), provider }] }, { root: REPO_ROOT });
  assert.deepEqual(errors(['NISRA', 'CSO']), []);
  assert.ok(errors(['NISRA', 'NISRA']).length && errors(['NISRA']).length && errors([]).length);
});
