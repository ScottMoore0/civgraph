// The Irish Parliament importer's seat resolver (scripts/ingest/facts/import_irish_parliament.py,
// resolve_constituency). Until 5 Dec 2026 it read "Queen's County" and "King's County" as a county named
// "Queen's" or "King's" and refused them: eight seat facts of the journal articles were left unmapped
// ("county not recognised"), and the Union-seat and later-UK-seat lookups, which resolve Westminster's
// contest names "Queen's County" and "King's County" the same way, held no members for either county.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve('.');
const IMPORTER = path.join(ROOT, 'scripts', 'ingest', 'facts', 'import_irish_parliament.py');
const hasPython = spawnSync('python', ['--version']).status === 0;
const skip = !hasPython && 'python is not installed';

/** Resolve each printed seat with the importer loaded (its main() does not run). @param {string[]} seats */
function resolve(seats) {
  const r = spawnSync('python', ['-c', `import json, runpy, sys
m = runpy.run_path(sys.argv[1])
print(json.dumps([list(m['resolve_constituency'](s)) for s in json.loads(sys.argv[2])]))`, IMPORTER, JSON.stringify(seats)], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test("King's County and Queen's County in every printed form, and by their later names", { skip }, () => {
  const queens = ["Queen's County", "MP for Queen's County", 'MP for Queen’s Co.', "Queen's Co.", "Queen's Co", 'Queens County',
    "Co. Queen's", "County Queen's", "County Queen's County", 'Laois', 'Leix', 'Laois county'];
  const kings = ["King's County", 'MP for King’s Co.', 'MP for King’s County', "King's Co.", 'Kings County', 'County Kings', 'Offaly'];
  for (const [seat, [name, why]] of queens.map((s, i) => [s, resolve(queens)[i]])) assert.deepEqual([name, why], ["County Queen's County", null], seat);
  for (const [seat, [name, why]] of kings.map((s, i) => [s, resolve(kings)[i]])) assert.deepEqual([name, why], ["County King's County", null], seat);
});

test('the other counties, the boroughs and the refusals are as before', { skip }, () => {
  const seats = ['County Westmeath', 'Co. Cork', 'Co Cork', 'Kerry county', 'Londonderry County', 'County Derry', 'Donegal county',
    'Maryborough', 'Philipstown', 'Dublin', 'St Canice', 'St. Canice', 'St Johnstown, Co. Donegal', 'Fethard (Co. Tipperary)',
    'County Atlantis', 'Kingsale', "Queen's County or Maryborough", ''];
  assert.deepEqual(resolve(seats), [
    ['County Westmeath', null], ['County Cork', null], ['County Cork', null], ['County Kerry', null], ['County Londonderry', null],
    ['County Londonderry', null], ['County Donegal', null], ['Maryborough', null], ['Philipstown', null], ['Dublin City', null],
    ['St Canice', null], ['St Canice', null], ['St Johnstown (County Donegal)', null], ['Fethard (County Tipperary)', null],
    [null, 'county not recognised'], [null, 'not a seat of the Irish House of Commons'], [null, 'seat not stated or not one seat'],
    [null, 'seat not stated or not one seat'],
  ]);
});

test("the Union-seat lookup files Westminster's King's County and Queen's County members of 1801", { skip }, () => {
  const r = spawnSync('python', ['-c', `import json, runpy, sys, sqlite3, tempfile, os
m = runpy.run_path(sys.argv[1])
d = tempfile.mkdtemp()
f = os.path.join(d, 'records.sqlite')
con = sqlite3.connect(f)
con.executescript("""
create table contests (election_key text, seq integer, name text);
create table candidacies (election_key text, contest_seq integer, person_id text, name text, elected integer);
insert into contests values ('house-of-commons-of-the-united-kingdom__1801-01-01', 0, 'Queen''s County');
insert into contests values ('house-of-commons-of-the-united-kingdom__1801-01-01', 1, 'King''s County');
insert into contests values ('house-of-commons-of-the-united-kingdom__1802-07-05', 0, 'Queen''s County');
insert into candidacies values ('house-of-commons-of-the-united-kingdom__1801-01-01', 0, '159289', 'Sir John Parnell', 1);
insert into candidacies values ('house-of-commons-of-the-united-kingdom__1801-01-01', 1, '126540', 'Sir Lawrence Parsons', 1);
insert into candidacies values ('house-of-commons-of-the-united-kingdom__1802-07-05', 0, '125000', 'Henry Parnell', 1);
""")
con.commit(); con.close()
union, uk = m['load_records'](f)
print(json.dumps({'union': {k: v for k, v in union.items()}, 'uk': {k: v for k, v in uk.items()}}))`, IMPORTER], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const { union, uk } = JSON.parse(r.stdout);
  assert.deepEqual(union, { "County Queen's County": [['159289', 'Sir John Parnell']], "County King's County": [['126540', 'Sir Lawrence Parsons']] });
  assert.deepEqual(uk["County Queen's County"], [['159289', 'Sir John Parnell', 1801], ['125000', 'Henry Parnell', 1802]]);
});
