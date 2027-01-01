// The fuller source record, the stage rules and the one writer of the holdings list, on an invented
// list: the real one is private and is not in the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { byName, masterErrors, unknownSourceIds, watchDecisions } from '../../scripts/lib/holdings.mjs';
import { updateMaster } from '../../scripts/lib/holdings-write.mjs';
import { SOURCE_STAGE, checkSourceMove } from '@civgraph/intake/source-stages.mjs';

const row = (id, more = {}) => ({
  id, name: `Invented ${id}`, category: 'elections', publisher: 'Nobody', url: null,
  rights: { class: 'public', terms: 'Invented', licence: 'OGL-3.0', decisions: [] },
  locations: [], hosting: 'private', replaceable: 'yes',
  completeness: { held: '1', exists: '1', gaps: 'none' },
  stage: { reached: 'raw', extracted: 'none', live: 'none', amounts: 'none', scripts: [], feeds: [] },
  upkeep: { lastChecked: '2026-12-01', how: 'invented', nextStep: 'None' },
  ...more,
});
const list = (...sources) => ({ schemaVersion: 1, asOf: '2026-12-01', staleAfterDays: 30, roots: [], folders: [], sources });
const full = () => row('alpha', {
  aka: { leads: ['site:a.example'], plugins: ['alpha-old'] },
  match: { citations: 'a\\.example', counts: ['x'] },
  download: { date: '2026-12-01', from: 'https://a.example', licence: 'OGL', licenceRead: '2026-12-01', manifest: 'alpha.tsv' },
  history: [{ stage: 'raw', date: '2026-12-01', by: 'session', proof: 'alpha.tsv' }],
  quality: { date: '2026-12-02', sample: 100, errors: 1, how: 'by eye' },
  watch: { how: 'http', url: 'https://a.example/file', every: 'month' },
  blockedBy: { who: 'owner', since: '2026-12-02', why: 'terms' },
});

test('a row with the fuller record fits, and so does an old row', () => {
  assert.deepEqual(masterErrors(list(full(), row('beta'))), []);
});

test('a name elsewhere cannot be another row\'s id; a rule must be a regular expression; a watch needs an address', () => {
  assert.match(masterErrors(list(full(), row('beta', { aka: { plugins: ['alpha'] } }))).join(), /beta: plugins alpha is a row's own id/);
  assert.deepEqual(masterErrors(list(full(), row('beta', { aka: { plugins: ['alpha-old'] } }))), [], 'two rows may share a name');
  assert.match(masterErrors(list(row('beta', { match: { maps: '(' } }))).join(), /match\.maps is not a regular expression/);
  assert.match(masterErrors(list(row('beta', { match: { none: 'private', maps: 'x' } }))).join(), /nothing to look for/);
  assert.match(masterErrors(list(row('beta', { watch: { how: 'http', every: 'month' } }))).join(), /watch has no url/);
  assert.match(masterErrors(list(row('beta', { watch: { how: 'json', url: 'https://a.example', every: 'week' } }))).join(), /needs a key/);
});

test('a history is in order and ends at the stage the row is at', () => {
  const move = (stage, date) => ({ stage, date, by: 'session', proof: 'p' });
  assert.match(masterErrors(list(row('beta', { history: [move('raw', '2026-12-02'), move('raw', '2026-12-01')] }))).join(), /out of order/);
  assert.match(masterErrors(list(row('beta', { history: [move('stored', '2026-12-02')] }))).join(), /stage is raw but its history ends at stored/);
});

test('a source is found by its own id and by its names elsewhere, each in its own place', () => {
  const master = list(full(), row('beta', { aka: { plugins: ['alpha-old'], batches: ['census'] } }));
  const ids = (kind, name) => byName(master, kind).get(name)?.map((s) => s.id);
  assert.deepEqual(ids('plugins', 'alpha-old'), ['alpha', 'beta']);
  assert.deepEqual(ids('plugins', 'beta'), ['beta']);
  assert.equal(ids('batches', 'alpha-old'), undefined);
  assert.deepEqual(unknownSourceIds(master, ['alpha', 'alpha-old', 'census', 'site:a.example', 'gamma']), ['site:a.example', 'gamma']);
});

const facts = { rights: 'public', replaceable: 'no', secondCopy: 'yes', extracted: 'all', download: { manifest: 'm' }, quality: { sample: 100, errors: 0 } };
const why = { by: 'session', proof: 'p' };

test('every move the table does not list is refused, and every one it lists is allowed with its proof', () => {
  for (const from of SOURCE_STAGE.states) {
    for (const to of SOURCE_STAGE.states) {
      const by = to === 'live' ? 'publish' : 'session';
      assert.equal(checkSourceMove(from, to, facts, { by, proof: 'p' }).ok, SOURCE_STAGE.transitions[from].includes(to), `${from} -> ${to}`);
    }
  }
  assert.equal(checkSourceMove('raw', 'nowhere', facts, why).ok, false);
});

test('a move forward without its proof is refused; a move back needs only its reason', () => {
  const refused = (from, to, less, by = 'session') => {
    const r = checkSourceMove(from, to, { ...facts, ...less }, { by, proof: 'p' });
    assert.equal(r.ok, false, `${from} -> ${to}`);
    return r.reason;
  };
  assert.match(refused('not-held', 'raw', { download: undefined }), /record its download/);
  assert.match(refused('raw', 'stored', { secondCopy: 'part' }), /second copy of only part/);
  assert.match(refused('stored', 'extracted', { extracted: 'none' }), /nothing has been taken/);
  assert.match(refused('extracted', 'checked', { quality: undefined }), /error rate/);
  assert.match(refused('unknown', 'checked', { quality: undefined }), /error rate/);
  assert.match(refused('checked', 'live', {}), /only a finished publish/);
  assert.match(refused('checked', 'live', { rights: 'never-public' }, 'publish'), /rights are never-public/);
  assert.equal(checkSourceMove('raw', 'stored', { ...facts, secondCopy: 'no', replaceable: 'yes' }, why).ok, true);
  assert.equal(checkSourceMove('checked', 'raw', { ...facts, download: undefined }, why).ok, true);
  assert.equal(checkSourceMove('checked', 'raw', facts, { by: 'session', proof: ' ' }).ok, false);
});

test('the writer changes the list whole, keeps the old one, and refuses a change that breaks it', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'holdings-'));
  const file = path.join(dir, 'sources.json');
  try {
    writeFileSync(file, `${JSON.stringify(list(row('alpha')), null, 1)}\n`);
    const first = readFileSync(file, 'utf8');
    const options = { dir, today: '2026-12-25', waitMs: 50 };
    assert.equal(updateMaster('trial', () => 7, options).written, false);
    assert.throws(() => updateMaster('trial', (m) => { m.sources.push(row('alpha')); }, options), /listed twice/);
    assert.equal(readFileSync(file, 'utf8'), first);
    assert.deepEqual(updateMaster('trial', (m) => { m.sources.push(row('beta')); return 'done'; }, options), { result: 'done', written: true });
    assert.equal(readFileSync(`${file}.bak-2026-12-25-trial`, 'utf8'), first);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).sources.length, 2);
    assert.deepEqual(readdirSync(dir).sort(), ['sources.json', 'sources.json.bak-2026-12-25-trial']);
    writeFileSync(`${file}.lock`, '');
    assert.throws(() => updateMaster('trial', (m) => { m.sources.pop(); }, options), /being changed by another program/);
    assert.ok(existsSync(`${file}.lock`), 'a lock that is not ours is left alone');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a source needs no watch, is watched, or is undecided; it cannot be two of them', () => {
  const watch = { how: 'http', url: 'https://a.example', every: 'week' };
  const master = { ...list(row('w', { watch }), row('h', { watch: { how: 'by-hand', every: 'year' } }), row('book'), row('new')), settled: [{ why: 'finished', ids: ['book'] }] };
  const d = watchDecisions(master);
  for (const [k, ids] of Object.entries({ asked: ['w'], byHand: ['h'], settled: ['book'] })) assert.deepEqual(d[k].map((s) => s.id), ids);
  assert.ok(d.undecided.some((s) => s.id === 'new'));
  assert.deepEqual(masterErrors(master), []);
  const wrong = masterErrors({ ...master, settled: [{ why: 'finished', ids: ['book', 'w', 'gone', 'book'] }] }).join();
  for (const says of [/w: has a watch and is also under settled/, /gone is not a row/, /book is there twice/]) assert.match(wrong, says);
});
