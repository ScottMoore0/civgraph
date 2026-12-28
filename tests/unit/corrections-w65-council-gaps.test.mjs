// The 38 contests of the Republic's council elections of 1967, 1974 and 1979 that Civgraph lacked (stream
// w65-council-gaps): 28 areas of June 1967, and the boroughs of Dun Laoghaire, Galway and Sligo, from newspapers of
// the time, IrelandElection.com and the Department's results books. Figures are as printed; where they miss the valid
// poll the record says by how many votes, and that sentence is a draft in data/owner-wording.json.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';
import { irishCouncilUnits } from '../../scripts/build/elections-app/bodies-model.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BODY = 'data/elections-source/data/elections/ireland-local/';
const BATCH = 'w65-council-gaps-2026-12-24';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
/** The contest as the build reads it. @param {string} at @returns {any} */
const contestOf = (at) => applySourceCheckedFixes(path.join(ROOT, BODY, `${at}.json`), json(`${BODY}${at}.json`));
/** @type {any[]} */
const RECORDS = json('data/elections/corrections/source-checked-fixes.json').records.filter((/** @type {any} */ r) => r.batch === BATCH);

/** date/file -> seats, valid poll, first preferences added up, candidates, marked elected @type {Record<string, [number, number, number, number, number]>} */
const AREAS = {
  '1967-06-28/cork-south-east': [5, 7565, 7565, 15, 5],
  '1967-06-28/cork-north-west': [5, 5083, 5083, 13, 5],
  '1967-06-28/cork-north-central': [5, 5880, 5880, 14, 5],
  '1967-06-28/cork-south-central': [5, 6964, 6964, 16, 5],
  '1967-06-28/drogheda': [7, 8806, 8806, 14, 7],
  '1967-06-28/ardee': [5, 6121, 6121, 10, 5],
  '1967-06-28/dundalk': [8, 9472, 9472, 21, 8],
  '1967-06-28/clonmel': [5, 6453, 6453, 9, 5],
  '1967-06-28/tipperary': [5, 6571, 6571, 10, 5],
  '1967-06-28/fethard': [6, 7422, 7422, 13, 6],
  '1967-06-28/kilmacthomas': [5, 4645, 4645, 10, 5],
  '1967-06-28/dungarvan': [7, 6063, 6063, 18, 7],
  '1967-06-28/new-ross': [5, 7611, 7611, 10, 0],
  '1967-06-28/gorey': [5, 8675, 8675, 13, 5],
  '1967-06-28/baltinglass': [4, 3850, 3850, 6, 4],
  '1967-06-28/wicklow': [5, 5570, 5570, 13, 5],
  '1967-06-28/bray': [6, 8071, 8071, 20, 6],
  '1967-06-28/arklow': [6, 6870, 6870, 16, 6],
  '1967-06-28/cork-north-east': [5, 7949, 7949, 14, 5],
  '1967-06-28/cahir': [5, 5351, 5351, 10, 5],
  '1967-06-28/ennis': [7, 9190, 9190, 12, 7],
  '1967-06-28/kilrush': [7, 7434, 7434, 11, 7],
  '1974-06-18/dun-laoghaire-no-1': [5, 6442, 6442, 11, 5],
  '1974-06-18/dun-laoghaire-no-2': [5, 5189, 5189, 9, 5],
  '1974-06-18/dun-laoghaire-no-3': [5, 6407, 6407, 14, 5],
  '1979-06-07/dun-laoghaire-no-3': [5, 6825, 6825, 13, 5],
  '1979-06-07/sligo-east-ward': [4, 2442, 2442, 10, 4],
  '1979-06-07/sligo-north-ward': [4, 2146, 2146, 11, 4],
  '1979-06-07/sligo-west-ward': [4, 2394, 2394, 10, 4],
  '1967-06-28/cork-south-west': [6, 9950, 9950, 16, 6],
  '1967-06-28/cashel': [5, 6225, 6222, 11, 5],
  '1967-06-28/tinnahinch': [5, 3815, 3825, 10, 5],
  '1967-06-28/carrickmacross': [5, 5784, 5792, 11, 5],
  '1967-06-28/dun-laoghaire-no-1': [5, 6023, 6026, 16, 5],
  '1967-06-28/dun-laoghaire-no-3': [5, 6235, 6234, 19, 5],
  '1979-06-07/dun-laoghaire-no-1': [5, 7575, 7578, 12, 5],
  '1974-06-18/galway-borough': [12, 11131, 11129, 37, 12],
  '1974-06-18/sligo-borough': [12, 6368, 6366, 31, 12],
};
const near = Object.entries(AREAS).filter(([, [, valid, sum]]) => valid !== sum).map(([at]) => at);

test('each contest has its seats, valid poll, quota, candidates and members', () => {
  assert.equal(Object.keys(AREAS).length, 38);
  assert.equal(RECORDS.length, 38);
  for (const [at, [seats, valid, sum, candidates, elected]] of Object.entries(AREAS)) {
    const doc = contestOf(at);
    /** @type {any[]} */
    const rows = doc.candidates;
    assert.equal(doc.seats, seats, `${at}: seats`);
    assert.equal(Number(doc.meta.valid_poll), valid, `${at}: valid poll`);
    assert.equal(Number(doc.meta.quota), Math.floor(valid / (seats + 1)) + 1, `${at}: quota`);
    assert.equal(rows.length, candidates, `${at}: candidates`);
    assert.equal(rows.reduce((n, c) => n + c.first_pref, 0), sum, `${at}: votes`);
    assert.equal(rows.filter((c) => c.status === 'Elected').length, elected, `${at}: members`);
    assert.ok(elected === seats || elected === 0, `${at}: all the members or none`);
  }
  const unmarked = Object.entries(AREAS).filter(([, a]) => a[4] === 0).map(([at]) => at.split('/')[1]).sort();
  assert.deepEqual(unmarked, ['new-ross']);
});

test('the eight printed lists that miss the valid poll say by how many votes, and their page shows both figures', () => {
  assert.equal(near.length, 8);
  const tables = json('data/elections/corrections/note-tables.json').records;
  const words = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  for (const at of near) {
    const [, valid, sum] = /** @type {[number, number, number, number, number]} */ (AREAS[at]);
    const out = Math.abs(sum - valid);
    const reason = RECORDS.find((r) => r.sourceFile === `${BODY}${at}.json`).reason;
    assert.ok(reason.includes(`which add up to ${sum.toLocaleString('en-IE')}, ${words[out] || out} ${sum > valid ? 'more' : 'fewer'} than the valid poll of ${valid.toLocaleString('en-IE')}`), `${at}: ${reason}`);
    const table = tables.find((/** @type {any} */ t) => t.sourceFile === `ireland-local/${at}.json`);
    assert.equal(table.official?.validPoll ?? table.from.find((/** @type {any} */ l) => l.of === 'validPoll').sources[0].says, valid, at);
  }
});

test('Cork city of 1967: its six wards add up to the Department\'s totals, and the North East record gives both printed pairs of figures', () => {
  const book = json('data/elections/roi-local-department-statistics.json').rounds.find((/** @type {any} */ r) => r.year === 1967).rows.find((/** @type {any} */ r) => r.name === 'Cork' && r.kind === 'county-borough');
  const wards = Object.keys(AREAS).filter((at) => at.includes('/cork-')).map(contestOf);
  const total = (/** @type {(d: any) => number} */ f) => wards.reduce((n, d) => n + Number(f(d)), 0);
  assert.equal(wards.length, 6);
  assert.deepEqual([total((d) => d.seats), total((d) => d.meta.valid_poll), total((d) => d.meta.spoiled)], [book.seats, book.validPoll, book.invalid]);
  const votes = Object.fromEntries(contestOf('1967-06-28/cork-north-east').candidates.map((/** @type {any} */ c) => [c.name, c.first_pref]));
  assert.deepEqual([votes['Stephen D. Barrett'], votes['Liam Burke']], [1633, 512]);
  const reason = RECORDS.find((r) => r.sourceFile.endsWith('/cork-north-east.json')).reason;
  for (const figure of ['1,633', '512', '1,533', '612']) assert.ok(reason.includes(figure), figure);
});

test('South Tipperary of 1967 adds up to the Department\'s totals for the county, with Cahir\'s valid poll and Cashel\'s electorate as filed', () => {
  const book = json('data/elections/roi-local-department-statistics.json').rounds.find((/** @type {any} */ r) => r.year === 1967).rows.find((/** @type {any} */ r) => r.name === 'Tipperary S.R.');
  const areas = ['cahir', 'cashel', 'clonmel', 'fethard', 'tipperary'].map((a) => contestOf(`1967-06-28/${a}`));
  const total = (/** @type {(d: any) => number} */ f) => areas.reduce((n, d) => n + Number(f(d)), 0);
  assert.deepEqual([total((d) => d.seats), total((d) => d.meta.valid_poll), total((d) => d.meta.spoiled), total((d) => d.meta.electorate)], [book.seats, book.validPoll, book.invalid, book.electorate]);
});

test('Wicklow of 1967 adds up to the Department\'s totals for the county', () => {
  const book = json('data/elections/roi-local-department-statistics.json').rounds.find((/** @type {any} */ r) => r.year === 1967).rows.find((/** @type {any} */ r) => r.name === 'Wicklow');
  const areas = ['arklow', 'baltinglass', 'bray', 'wicklow'].map((a) => contestOf(`1967-06-28/${a}`));
  const total = (/** @type {(d: any) => number} */ f) => areas.reduce((n, d) => n + Number(f(d)), 0);
  assert.equal(total((d) => d.seats), book.seats);
  assert.equal(total((d) => d.meta.valid_poll), book.validPoll);
  assert.equal(total((d) => d.meta.spoiled), book.invalid);
  assert.equal(total((d) => d.meta.electorate), book.electorate);
});

test('each day lists its contests once, each with its file, and says what is not held', () => {
  const dates = json('data/elections-source/data/elections_index.json').bodies.flatMap((/** @type {any} */ b) => (b.slug === 'ireland-local' ? b.dates : []));
  for (const [date, held, total] of /** @type {const} */ ([['1967-06-28', 136, undefined], ['1974-06-18', 149, 149], ['1979-06-07', 157, 158]])) {
    const day = dates.find((/** @type {any} */ d) => d.date === date);
    assert.equal(new Set(day.constituencies).size, held, date);
    assert.equal(day.constituencies.length, held, date);
    assert.equal(day.totalAreas, total, `${date}: Dun Laoghaire No 2 of 1979 is not held`);
    const index = json(`${BODY}${date}/_index.json`);
    for (const at of Object.keys(AREAS).filter((a) => a.startsWith(date))) {
      const entry = index.filter((/** @type {any} */ e) => `${date}/${e.file}` === `${at}.json`);
      assert.equal(entry.length, 1, at);
      assert.ok(day.constituencies.includes(entry[0].name), at);
      assert.ok(existsSync(path.join(ROOT, BODY, `${at}.json`)), at);
    }
  }
});

test('the two corporations are councils of their own', () => {
  const registry = json('data/registries/councils.json').councils;
  const ie = irishCouncilUnits(registry, [{ name: 'Sligo Corporation', date: '1979-06-07' }, { name: 'Dun Laoghaire Corporation', date: '1974-06-18' }]);
  assert.equal(ie.unitOf('Sligo Corporation', '1979-06-07'), 'ireland-local-sligo-corporation');
  assert.equal(ie.units.get('ireland-local-sligo-corporation')?.predecessorOf, 'ie-2014-sligo');
  assert.equal(ie.unitOf('Dun Laoghaire Corporation', '1974-06-18'), 'ireland-local-dun-laoghaire-corporation');
  const change = json('data/elections/irish-council-changes.json').councils.find((/** @type {any} */ c) => c.name === 'Dun Laoghaire Corporation');
  assert.deepEqual(change.dividedInto, ['ie-2014-dun-laoghaire-rathdown']);
});

test('no title, address or doubled name', () => {
  for (const at of Object.keys(AREAS)) {
    const names = contestOf(at).candidates.map((/** @type {any} */ c) => `${c.name} ${c.first_pref}`);
    assert.equal(new Set(names).size, names.length, at);
    for (const c of contestOf(at).candidates) assert.doesNotMatch(c.name, /,|\d|^(Mrs|Miss|Dr)\b|\b(Street|Road|Avenue|Park|Co\.)\b/, `${at}: ${c.name}`);
  }
});

test('a source is named by its title alone: what it gives is kept beside the title, for us, never in brackets in it', () => {
  // In brackets a title has only a place, a ward or electoral area, a description of the volume or an archive's reference.
  const NAMED = /^(Cork|Clonmel|(East|North|West) Ward|Tinnahinch|Carrickmacross|Galway|Sligo Corporation|typescript tables A to C|February 1975|WCCA\/WCC\/M34)$/;
  const all = json('data/elections/corrections/source-checked-fixes.json').records;
  let beside = 0;
  for (const r of all) for (const s of [r.source, ...(r.additionalSources || [])]) {
    if (!s?.title || (r.batch !== BATCH && !s.gives)) continue;
    for (const [, words] of s.title.matchAll(/\(([^()]*)\)/g)) assert.match(words, NAMED, `${r.sourceFile}: ${s.title}`);
    if (s.gives === undefined) continue;
    beside += 1;
    assert.ok(typeof s.gives === 'string' && s.gives.trim() && !s.title.includes(s.gives), `${r.sourceFile}: ${s.title}`);
  }
  assert.ok(beside >= 149, `${beside} sources have what they give beside the title`);
});
