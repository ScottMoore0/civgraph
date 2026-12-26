// The Irish Parliament importer (scripts/ingest/facts/import_irish_parliament.py) merges with what others added
// (w59-pre1801, owner approval of 18 Dec 2026). Before, a run rewrote the irish-house-of-commons entry of the
// elections index from its own four polls, so a poll file another step or a hand added (the Drogheda by-election of
// 1798) dropped out of the index, and it rewrote every tenure, so citations other steps put on them were lost.
// write_polls and keep_tagged_citations are run here on copies in a temporary folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const IMPORTER = path.resolve('scripts', 'ingest', 'facts', 'import_irish_parliament.py');
const hasPython = spawnSync('python', ['--version']).status === 0;
const skip = !hasPython && 'python is not installed';

/** Run one function of the importer (its main() does not run) on JSON arguments. @param {string} fn @param {unknown[]} args */
function call(fn, args) {
  const r = spawnSync('python', ['-c', `import json, runpy, sys
m = runpy.run_path(sys.argv[1])
print(json.dumps(m[sys.argv[2]](*json.loads(sys.argv[3]))))`, IMPORTER, fn, JSON.stringify(args)], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const BODY = 'irish-house-of-commons';
const handPoll = {
  Constituency: { countInfo: { Constituency_Name: 'Drogheda', Number_Of_Seats: '1', Total_Poll: '358' }, countGroup: [] },
  kind: 'by-election', pollDate: '1798-03-16', note: 'added by another step',
};
const ownPoll = { date: '1767-11-11', constituency: 'County Louth' };
const ownDoc = { Constituency: { countInfo: { Constituency_Name: 'County Louth' }, countGroup: [] }, kind: 'by-election', pollDate: '1767-11-11' };

test('a run keeps a poll file it does not own, and its date in the index, byte for byte', { skip }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ip-merge-'));
  try {
    const elections = path.join(dir, 'elections');
    const handFile = path.join(elections, BODY, '1798-03-16', 'drogheda.json');
    mkdirSync(path.dirname(handFile), { recursive: true });
    const handText = `${JSON.stringify(handPoll, null, 1)}\n`;
    writeFileSync(handFile, handText);
    const indexFile = path.join(dir, 'elections_index.json');
    const other = { name: 'Dáil Éireann', slug: 'dail-eireann', dates: [{ date: '1918-12-14', constituencies: ['Louth'] }] };
    writeFileSync(indexFile, `${JSON.stringify({ bodies: [
      { name: 'Irish House of Commons', slug: BODY, dates: [{ date: '1798-03-16', constituencies: ['Drogheda'] }] }, other] }, null, 2)}\n`);

    call('write_polls', [[[ownPoll, ownDoc]], elections, indexFile]);
    const first = readFileSync(indexFile, 'utf8');
    const index = JSON.parse(first);
    assert.equal(readFileSync(handFile, 'utf8'), handText, 'the hand-added poll file is untouched');
    assert.deepEqual(index.bodies.find((/** @type {{ slug: string }} */ b) => b.slug === BODY).dates, [
      { date: '1798-03-16', constituencies: ['Drogheda'] },
      { date: '1767-11-11', constituencies: ['County Louth'] },
    ]);
    assert.deepEqual(index.bodies[1], other, 'other bodies are untouched');
    assert.deepEqual(JSON.parse(readFileSync(path.join(elections, BODY, '1767-11-11', 'county-louth.json'), 'utf8')), ownDoc);

    call('write_polls', [[[ownPoll, ownDoc]], elections, indexFile]);
    assert.equal(readFileSync(indexFile, 'utf8'), first, 'a second run writes the index byte for byte');
    assert.equal(readFileSync(handFile, 'utf8'), handText);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a constituency another step added on one of its own dates is kept beside its own', { skip }, () => {
  const dates = call('merge_body_dates', [[{ date: '1767-11-11', constituencies: ['Dundalk'] }], { '1767-11-11': ['County Louth'] }]);
  assert.deepEqual(dates, [{ date: '1767-11-11', constituencies: ['Dundalk', 'County Louth'] }]);
});

test("citations other steps tagged on its tenures survive a re-run; a tenure they cite on that the run drops is named", { skip }, () => {
  const own = { kind: 'academic', title: 'its own source', fact: '27729412#23' };
  const added = { kind: 'academic', title: 'Corcoran 1984', page: '322', fact: 'r28-0018@w59-pre1801' };
  const old = [
    { id: 'irish-commons-drogheda:901466:by-1791', citations: [own, added] },
    { id: 'irish-commons-ardee:900790:by-1773', citations: [own] },
    { id: 'irish-commons-gone:900001:1700', citations: [added] },
  ];
  const fresh = [
    { id: 'irish-commons-drogheda:901466:by-1791', citations: [own] },
    { id: 'irish-commons-ardee:900790:by-1773', citations: [own] },
  ];
  const r = spawnSync('python', ['-c', `import json, runpy, sys
m = runpy.run_path(sys.argv[1])
new, old = json.loads(sys.argv[2]), json.loads(sys.argv[3])
lost = m['keep_tagged_citations'](new, old)
lost2 = m['keep_tagged_citations'](new, old)
print(json.dumps({'new': new, 'lost': lost, 'lost2': lost2}))`, IMPORTER, JSON.stringify(fresh), JSON.stringify(old)], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.new[0].citations, [own, added], 'the tagged citation follows the run\'s own, once (run twice)');
  assert.deepEqual(out.new[1].citations, [own], 'an untagged citation is the run\'s own: nothing is carried');
  assert.deepEqual(out.lost, ['irish-commons-gone:900001:1700']);
});

test('a tenure whose seat another source settles is filed under that seat (Hardman, Drogheda 1797)', { skip }, () => {
  const tenures = [
    { id: 'irish-commons-member:126008:1797', officeId: 'irish-commons-member', personId: '126008' },
    { id: 'irish-commons-member:126019:1797', officeId: 'irish-commons-member', personId: '126019' },
  ];
  const [hardman, parnell] = call('file_decided_seats', [tenures]);
  assert.equal(hardman.id, 'irish-commons-drogheda:126008:1797');
  assert.equal(hardman.officeId, 'irish-commons-drogheda');
  assert.ok(hardman.note);
  assert.deepEqual(parnell, tenures[1]);
});

test('the terms of several men on one record: each man has his own, and the importer would file them so again', { skip }, () => {
  const { tenures } = JSON.parse(readFileSync('data/offices/tenures/irish-parliament.json', 'utf8'));
  const persons = new Map(JSON.parse(readFileSync('data/elections/persons/non-candidate-persons.json', 'utf8')).persons.map((/** @type {any} */ p) => [p.personId, p]));
  const seats = (/** @type {string} */ pid) => tenures.filter((/** @type {any} */ t) => t.personId === pid).map((/** @type {any} */ t) => `${t.officeId.slice(14)} ${t.start || t.startBy}-${t.end || ''}`);
  assert.deepEqual(seats('901307'), ['naas 1713-1730'], 'the architect, died 1730');
  assert.deepEqual([seats('927001'), seats('927002')], [['naas 1731-1759'], ['lanesborough 1727-1758']], 'Burgh of Oldtown; Burgh of Bert');
  assert.deepEqual([seats('900435'), seats('927003')], [['drogheda 1692-1710'], ['drogheda 1717-11-08-1726']], 'two Edward Singletons');
  assert.deepEqual([seats('900803'), seats('927004'), seats('927005')], [['dunleer 1783-1790'], ['dunleer 1790-1792'], ['dunleer 1782-', 'ennis 1784-']], 'three Fosters');
  assert.deepEqual([seats('927006'), seats('125550').includes('monaghan 1761-')], [['monaghan 1761-'], false], 'Richard Dawson, born 1762, held no seat of 1761');
  for (const t of tenures) {
    const p = persons.get(t.personId);
    if (/^9270/.test(t.personId)) assert.ok(p && t.citations.every((/** @type {any} */ c) => p.citations.some((/** @type {any} */ q) => q.fact === c.fact)), t.id);
    if (p?.died && t.start) assert.ok(t.start.slice(0, 4) <= p.died.slice(0, 4), `${t.id} begins after ${p.died}`);
  }
  const [oldtown, bert] = call('file_decided_seats', [[
    { id: 'irish-commons-naas:901307:1731', officeId: 'irish-commons-naas', personId: '901307', start: '1731', citations: [] },
    { id: 'irish-commons-lanesborough:901307:by-1736-03-18', officeId: 'irish-commons-lanesborough', personId: '901307', start: null, startBy: '1736-03-18', citations: [] },
  ]]);
  assert.deepEqual([oldtown.id, bert.id, bert.startBy], ['irish-commons-naas:927001:1731', 'irish-commons-lanesborough:927002:1727', undefined]);
});
