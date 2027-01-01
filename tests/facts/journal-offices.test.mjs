// The journal-articles offices import (scripts/ingest/facts/import_journal_offices.py; owner approvals of
// 4 Dec 2026): how a stage-3 group of yearbook lists becomes tenures (a start, the first list as "in post
// by", the last list as "still in post on", never an end), that a group stage 3 matched to several person
// ids is never imported without the owner, and the shape of the committed files.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve('.');
const IMPORTER = path.join(ROOT, 'scripts', 'ingest', 'facts', 'import_journal_offices.py');
const hasPython = spawnSync('python', ['--version']).status === 0;
const skip = !hasPython && 'python is not installed';
const readJson = (/** @type {string} */ rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

/** Run Python with the importer loaded (its main() does not run) and return the JSON it prints. @param {string} code */
function py(code) {
  const r = spawnSync('python', ['-c', `import json, runpy, sys\nm = runpy.run_path(sys.argv[1])\n${code}`, IMPORTER], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const fact = (id, { start = '', end = '', asAt = '', note = '' } = {}) => ({ fact_id: id, confidence: 'high', start, end, as_at: asAt, note });

test('yearbook lists: the first is "in post by", the last "still in post on"; a start opens a tenure, an end closes it', { skip }, () => {
  const facts = [
    fact('a', { asAt: '1989-12-31' }), fact('b', { asAt: '1990-12-31' }), fact('c', { asAt: '1991-12-31' }),
    fact('d', { start: '1993-01-12' }), fact('e', { end: '1994-12-15', note: 'resigned' }),
  ];
  const out = py(`print(json.dumps(sorted(m['segments'](${JSON.stringify(facts)}), key=lambda s: s['start'] or s['startBy'])))`);
  assert.equal(out.length, 2);
  assert.deepEqual([out[0].start, out[0].startBy, out[0].still, out[0].end], [null, '1989-12-31', '1991-12-31', null]);
  assert.deepEqual([out[1].start, out[1].end, out[1].ended], ['1993-01-12', '1994-12-15', 'resigned']);
});

test('lists more than 400 days apart are two tenures, each with its own dates', { skip }, () => {
  const facts = [fact('a', { asAt: '1989-12-31' }), fact('b', { asAt: '1992-12-31' })];
  const out = py(`print(json.dumps(m['segments'](${JSON.stringify(facts)})))`);
  assert.deepEqual(out.map((s) => [s.startBy, s.still]), [['1989-12-31', null], ['1992-12-31', null]]);
});

test('an open tenure overlaps only as far as a source shows it running; a successor starting the day it ends does not', { skip }, () => {
  const out = py(`
a = {'start': None, 'startBy': '1989-12-31', 'end': None, 'stillInPostOn': '1991-12-31'}
b = {'start': '1997-07-08', 'end': '2002-06-06'}
c = {'start': '1990-11-13', 'end': '1993-01-12'}
d = {'start': '1993-01-12', 'end': '1994-12-15'}
print(json.dumps([m['overlaps'](a, b), m['overlaps'](a, c), m['overlaps'](c, d)]))`);
  assert.deepEqual(out, [false, true, false]);
});

test('a group stage 3 matched to several person ids is never imported: it goes to the owner', { skip }, () => {
  const out = py(`
class Rec:
    def member_in(self, pid, y0, y1, party=None, bodies=()): return True, True
    def summary(self, pid, bodies=()): return pid
    def person(self, pid): return {'name': 'John Wilson'}
    def names(self): return {}
    tenures = {}
ev = runpy.run_path(sys.argv[1].replace('import_journal_offices.py', 'journal_offices_evidence.py'))
group = {'civgraph_person': '100976;109755', 'office_key': 'ie-minister-for-defence', 'party': 'FF', 'person': 'John Wilson'}
v = ev['resolve'](Rec(), group, [{'start': '1992-02-11', 'end': '', 'as_at': ''}], 'ie')
print(json.dumps([v[0], v[1]]))`);
  assert.deepEqual(out, ['unclear: several candidate ids (stage 3)', null]);
});

test('the committed tenures: an end and a still-in-post date never together, every one cited, registered persons in their block', () => {
  const files = ['data/offices/tenures/journal-articles.json', 'data/offices/tenures/irish-parliament.json', 'data/offices/tenures/irish-parliament-offices.json', 'data/offices/tenures/journal-stage5.json', 'data/offices/tenures/academic-w59.json', 'data/offices/tenures/academic-w59-judges.json', 'data/offices/tenures/academic-w59-leaders.json',
    'data/offices/tenures/academic-w59-pre1801.json', 'data/offices/tenures/academic-w60-protectorate.json', 'data/offices/tenures/ni-yearbooks.json', 'data/offices/tenures/books-office-holders.json', 'data/offices/tenures/ulster-directories.json', 'data/offices/tenures/council-directories.json', 'data/offices/tenures/council-minute-books.json',
    'data/offices/tenures/directory-1981-whos-who-1973.json', 'data/offices/tenures/books-limerick-mayors.json', 'data/offices/tenures/books-limerick-sheriffs.json', 'data/offices/tenures/dictionary-of-irish-biography-2009.json',
    'data/offices/tenures/books-old-mayors.json', 'data/offices/tenures/books-county-histories.json', 'data/offices/tenures/academic-papers.json', 'data/offices/tenures/udaras-na-gaeltachta.json', 'data/offices/tenures/belfast-gazette.json', 'data/offices/tenures/drogheda-corporation-1649-1842.json', 'data/offices/tenures/journal-drogheda-mayors.json', 'data/offices/tenures/dublin-mayors-1787-1883.json', 'data/offices/tenures/thom-1884-state-offices.json', 'data/offices/tenures/almanacks-magistrates.json', 'data/offices/tenures/thom-lieutenants-judges.json', 'data/offices/tenures/belfast-gazette-bodies.json', 'data/offices/tenures/haydn-bishops.json', 'data/offices/tenures/catholic-bishops.json', 'data/offices/tenures/church-of-ireland-bishops-1923.json', 'data/offices/tenures/diocesan-histories.json', 'data/offices/tenures/municipal-corporations-1835.json', 'data/offices/tenures/almanacks-governors-1769-1832.json', 'data/offices/tenures/almanacks-clerks-crown-peace-1769-1832.json', 'data/offices/tenures/almanacks-coroners-1769-1832.json', 'data/offices/tenures/almanacks-1832-county-officers.json'];
  const tenures = files.flatMap((f) => readJson(f).tenures);
  assert.ok(tenures.length > 400, 'tenures load');
  for (const t of tenures) {
    assert.ok(!(t.end && t.stillInPostOn), `${t.id}: an end and a still-in-post date`);
    assert.ok(t.citations.length, `${t.id}: no citation`);
    assert.ok(t.matchedBy, `${t.id}: no evidence for the person`);
  }
  const persons = readJson('data/elections/persons/non-candidate-persons.json').persons.filter((p) => Number(p.personId) >= 902001);
  const holders = new Set(tenures.map((t) => t.personId));
  for (const p of persons) assert.ok(holders.has(p.personId), `${p.personId} ${p.displayName}: registered here but holds nothing here`);
  // the owner's rule (4 Dec 2026): a peer named only by his title is not registered (as the Irish Parliament import).
  // Lord Anthony Hamilton is a younger son too, as the Belfast Gazette names him.
  // Duke is the forename of Duke Crofton, esq., of Lakefield (Thom's Directory 1857, p. 890); a younger son is Lord with his own name
  for (const p of persons) assert.ok(['Duke Crofton', 'Lord John T. Browne', 'Lord Maurice Fitzgerald', 'Lord Anthony Hamilton', 'Lord Robert Bertie', 'Lord Robert FitzGerald'].includes(p.displayName) || !/^(the\s+)?(\d+\w*\s+)?(duke|earl|marquess|marquis|viscount|lord|baron)\b/i.test(p.displayName), `${p.displayName}: title only`);
});

test('the Irish Parliament importer refuses a run that would move a published person id', { skip }, () => {
  const ip = path.join(ROOT, 'scripts', 'ingest', 'facts', 'import_irish_parliament.py');
  const r = spawnSync('python', ['-c', `import json, runpy, sys
m = runpy.run_path(sys.argv[1])
before = [{'personId': '900171', 'key': 'abel ram', 'displayName': 'Abel Ram'}, {'personId': '900172', 'key': 'abraham creighton', 'displayName': 'Abraham Creighton'}]
same = [dict(p) for p in before]
renumbered = [{'personId': '900171', 'key': 'abraham creighton', 'displayName': 'Abraham Creighton'}]
print(json.dumps([m['moved_published_ids'](before, same), m['moved_published_ids'](before, renumbered), m['NEXT_BLOCK']]))`, ip], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const [same, renumbered, nextBlock] = JSON.parse(r.stdout);
  assert.deepEqual(same, []);
  assert.deepEqual(renumbered, ['900171 Abel Ram', '900172 Abraham Creighton']);
  assert.equal(nextBlock, 902001);
});

test('a filled unclear list: a decided row carries its decision and evidence; a blank decision stays unclear', { skip }, () => {
  const out = py(`import csv, os, tempfile
d = tempfile.mkdtemp()
p = os.path.join(d, 'unclear.csv')
with open(p, 'w', encoding='utf-8-sig', newline='') as fh:
    w = csv.writer(fh)
    w.writerow(['group key', 'decision (person id, or "none")', 'decision evidence'])
    w.writerow(['k1', '101872', 'decided by research (two sources): a; b'])
    w.writerow(['k2', 'new: John Bowes, 1st Baron Bowes', 'decided by research (two sources): c; d'])
    w.writerow(['k3', '', 'not settled: one source'])
print(json.dumps(m['load_decisions'](p)))`);
  assert.deepEqual(out, {
    k1: ['101872', 'decided by research (two sources): a; b'],
    k2: ['new: John Bowes, 1st Baron Bowes', 'decided by research (two sources): c; d'],
  });
});

test('stage 5, party leaderships (w55-stage5): a held tenure is only cited; this import\'s own gains the date and keeps its id', { skip }, () => {
  const r = spawnSync('python', ['-c', `import json, runpy, sys
m = runpy.run_path(sys.argv[1])
g = m['leadership'].__globals__
g['LEADERSHIP'] = {'f1': [('S', 'x-leader', '1', '2010-03', None), ('C', 'x-leader', '1', '2010-06', None)],
                   'f2': [('S', 'x-leader', '2', '2011', 'elected')], 'f3': [('E', 'x-leader', '3', '2012-05', 'resigned')]}
held = {('x-leader', '1'): [{'id': 'x-leader:1:2010', 'personId': '1', 'officeId': 'x-leader', 'start': '2010', 'startPrecision': 'year',
                             'end': '2011', 'endPrecision': 'year', 'began': None, 'ended': None, 'citations': []}]}
mine = {'id': 'x-leader:2:by-2014-05', 'personId': '2', 'officeId': 'x-leader', 'start': None, 'startPrecision': None, 'end': None,
        'endPrecision': None, 'began': None, 'ended': None, 'startBy': '2014-05', 'citations': []}
new = [mine]
facts = {k: {'confidence': 'high', 'date': '', 'year': ''} for k in ('f1', 'f2', 'f3')}
def add(t, fids): t['citations'].extend({'fact': f} for f in fids)
m['leadership'](facts, held, new, set(), lambda fids: [{'fact': f} for f in fids], add, [], {'x-leader'})
h = held[('x-leader', '1')][0]
print(json.dumps([h['start'], [c['fact'] for c in h['citations']], mine['id'], mine['start'], 'startBy' in mine, mine['began'],
                  [(t['id'], t['end'], t['ended']) for t in new[1:]]]))`, path.join(ROOT, 'scripts', 'ingest', 'facts', 'import_journal_stage5_offices.py')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), ['2010', ['f1', 'f1'], 'x-leader:2:by-2014-05', '2011', false, 'elected', [['x-leader:3:to-2012-05', '2012-05', 'resigned']]]);
});

test('the plugin step passes the decisions and the id map the import needs; without the decisions it stops in plain words', { skip }, async () => {
  const { default: plugin } = await import('../../scripts/ingest/facts/plugin.mjs');
  const argv = plugin.steps['journal-offices'].argv;
  assert.equal(argv[argv.indexOf('--decisions') + 1], '{input:journalOfficesDecisions}');
  assert.equal(argv[argv.indexOf('--id-map') + 1], '{input:journalOfficesIdMap}');
  const none = spawnSync('python', [IMPORTER, '--stage3', 'x', '--irish-parliament', 'x', '--stage4', 'x', '--records', 'x', '--report', 'x'], { encoding: 'utf8' });
  assert.notEqual(none.status, 0);
  assert.match(none.stderr, /--decisions/);
  const missing = spawnSync('python', ['-c', "import runpy, sys\nm = runpy.run_path(sys.argv[1])\nm['load_decisions']('no-such-file.csv')", IMPORTER], { encoding: 'utf8' });
  assert.match(missing.stderr, /FAIL: --decisions: no such file/);
});

test('the import rewrites its own rows where they stand: a later import\'s rows keep their places', { skip }, () => {
  const out = py(`
held = [{'id': 'a'}, {'id': 'mine-1', 'v': 1}, {'id': 'b'}, {'id': 'mine-gone'}, {'id': 'c'}]
print(json.dumps(m['in_place'](held, {'mine-1', 'mine-gone', 'mine-2'}, [{'id': 'mine-2'}, {'id': 'mine-1', 'v': 2}])))`);
  assert.deepEqual(out, [{ id: 'a' }, { id: 'mine-1', v: 2 }, { id: 'b' }, { id: 'c' }, { id: 'mine-2' }]);
});
