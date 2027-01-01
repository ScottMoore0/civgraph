// Moving a source between stages, a finished publish, and joining leads to rows, on an invented list
// and invented leads: the real ones are private and are not in the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { batchRows, goLive, moveSource, publishedCommit, rehearse } from '../../scripts/lib/holdings-move.mjs';
import { masterErrors } from '../../scripts/lib/holdings.mjs';
import { nameLeads, parseJoins, promoteLeads, toJudge, writeLeads } from '../../scripts/lib/leads.mjs';

const place = (p, role = 'original') => ({ store: p.slice(0, 1), path: p, files: 1, bytes: 1, measured: '2026-12-01', role });
const row = (id, { reached = 'not-held', rights = 'public', locations = [], extracted = 'none', ...more } = {}) => ({
  id, name: `Invented ${id}`, category: 'elections', publisher: 'Nobody', url: null,
  rights: { class: rights, terms: 'Invented', licence: 'OGL-3.0', decisions: [] },
  locations, hosting: 'private', replaceable: 'no',
  completeness: { held: '1', exists: '1', gaps: 'none' },
  stage: { reached, extracted, live: 'none', amounts: 'none', scripts: [], feeds: [] },
  upkeep: { lastChecked: '2026-12-01', how: 'invented', nextStep: 'None' },
  ...more,
});
const list = (...sources) => ({ schemaVersion: 1, asOf: '2026-12-01', staleAfterDays: 30, roots: [], folders: [], sources });
const here = () => true;
const download = { date: '2026-12-01', from: 'https://a.example', licence: 'OGL', licenceRead: '2026-12-01', manifest: 'D:/a/manifest.json' };
const move = (to, date, more = {}) => ({ to, by: 'session', proof: `why ${to}`, date, ...more });

test('a source goes from a download to the site, one line of history a move', () => {
  const master = list(row('alpha', { locations: [place('D:/a'), place('H:/a', 'copy')] }));
  moveSource(master, 'alpha', move('raw', '2026-12-01', { row: { download } }), here);
  moveSource(master, 'alpha', move('stored', '2026-12-02'), here);
  moveSource(master, 'alpha', move('extracted', '2026-12-03', { row: { extracted: 'all' } }), here);
  moveSource(master, 'alpha', move('checked', '2026-12-04', { row: { quality: { date: '2026-12-04', sample: 250, errors: 1, how: 'by eye' } } }), here);
  assert.deepEqual(goLive(master, ['alpha'], { commit: 'abc1234', date: '2026-12-05' }, here), { moved: ['alpha'], left: [] });
  const [alpha] = master.sources;
  assert.deepEqual(alpha.history.map((m) => [m.stage, m.date, m.by]), [
    ['raw', '2026-12-01', 'session'], ['stored', '2026-12-02', 'session'], ['extracted', '2026-12-03', 'session'],
    ['checked', '2026-12-04', 'session'], ['live', '2026-12-05', 'publish'],
  ]);
  assert.equal(alpha.history[4].proof, 'published in commit abc1234');
  assert.deepEqual([alpha.stage.reached, alpha.stage.extracted, alpha.stage.live], ['live', 'all', 'part']);
  assert.deepEqual(masterErrors(master), []);
  moveSource(master, 'alpha', move('checked', '2026-12-06', { proof: 'taken down: an error' }), here);
  assert.equal(alpha.stage.reached, 'checked');
});

test('a refused move changes nothing', () => {
  const refused = (source, request, exists, why) => {
    const master = list(source);
    const before = structuredClone(master);
    assert.throws(() => moveSource(master, source.id, request, exists), why);
    assert.deepEqual(master, before);
  };
  refused(row('alpha'), move('raw', '2026-12-01'), here, /record its download first/);
  refused(row('alpha'), move('raw', '2026-12-01', { row: { download } }), () => false, /no file list at D:\/a\/manifest\.json/);
  refused(row('alpha', { reached: 'raw', locations: [place('D:/a')] }), move('stored', '2026-12-01'), here, /no second copy/);
  refused(row('alpha', { reached: 'raw' }), move('checked', '2026-12-01'), here, /not allowed/);
  refused(row('alpha', { reached: 'checked' }), move('live', '2026-12-01'), here, /only a finished publish/);
  refused(row('alpha', { reached: 'raw', history: [{ stage: 'raw', date: '2026-12-09', by: 'session', proof: 'p' }] }), move('not-held', '2026-12-01'), here, /before its last move/);
  assert.throws(() => moveSource(list(), 'alpha', move('raw', '2026-12-01'), here), /not in the holdings list/);
});

test('a publish moves only what is checked and may be shown, and says why the rest stay', () => {
  const master = list(row('alpha', { reached: 'extracted' }), row('beta', { reached: 'checked', rights: 'never-public' }), row('gamma', { reached: 'live' }));
  const { moved, left } = goLive(master, ['alpha', 'beta', 'gamma', 'delta'], { commit: 'abc1234', date: '2026-12-05' }, here);
  assert.deepEqual(moved, []);
  assert.match(left.join('\n'), /alpha: extracted -> live: not allowed[\s\S]*beta: .*never-public[\s\S]*gamma: already live[\s\S]*delta: not in/);
});

test('the rows of a batch are found by their names, once it is published with an approval', () => {
  const master = list(row('alpha', { aka: { batches: ['census'] } }), row('beta', { aka: { batches: ['census'], plugins: ['old'] } }));
  const batch = { id: 'b', status: 'published', approvals: [{ step: 'publish' }], sources: [{ id: 'census' }, { id: 'old' }, { id: 'nobody' }] };
  assert.deepEqual(batchRows(master, batch), { ids: ['alpha', 'beta'], unknown: ['nobody'] });
  assert.throws(() => batchRows(master, { ...batch, status: 'uploaded' }), /not published/);
  assert.throws(() => batchRows(master, { ...batch, approvals: [{ step: 'upload' }] }), /no approval/);
});

test('a commit counts as published only when the public branch holds it', () => {
  const full = 'a'.repeat(40);
  const git = (published) => (args) => (args[0] === 'rev-parse' ? full : published ? '' : null);
  assert.equal(publishedCommit('aaaaaaa', git(true)), 'a'.repeat(10));
  assert.throws(() => publishedCommit('aaaaaaa', git(false)), /not on origin\/main/);
  assert.throws(() => publishedCommit('aaaaaaa', () => null), /not a commit/);
  assert.throws(() => publishedCommit('', git(true)), /not a commit/);
});

test('a rehearsed change is judged like a written one', () => {
  assert.equal(rehearse(list(row('alpha')), () => 3), 3);
  assert.throws(() => rehearse(list(row('alpha')), (m) => { m.sources.push(row('alpha')); }), /listed twice/);
});

const lead = (id, more = {}) => ({ id, stage: '1-identified', held: [], promoted: false, note: 'é', ...more });
const lines = (...leads) => `${leads.map((l) => JSON.stringify(l)).join('\n')}\n`;

test('an obtained lead names its rows and they name it; the other lines are left as they were', () => {
  const master = list(row('alpha', { reached: 'live' }), row('beta', { reached: 'unknown', locations: [place('D:/b')] }), row('empty'));
  const text = `{"id": "site:b.example",  "held": []}\n${lines(lead('site:a.example'))}`;
  const joins = [{ lead: 'site:a.example', sources: ['alpha', 'beta'] }];
  assert.equal(nameLeads(master, joins), 2);
  assert.equal(nameLeads(master, joins), 0);
  assert.deepEqual(master.sources[1].aka, { leads: ['site:a.example'] });
  const done = promoteLeads(text, joins);
  assert.equal(done.changed, 1);
  assert.equal(done.text.split('\n')[0], text.split('\n')[0]);
  const { promoted, held, stage, note } = JSON.parse(done.text.split('\n')[1]);
  assert.deepEqual({ promoted, held, stage, note }, { promoted: ['alpha', 'beta'], held: ['alpha', 'beta'], stage: 'held', note: 'é' });
  assert.deepEqual(promoteLeads(done.text, joins), { text: done.text, changed: 0 });
  assert.throws(() => promoteLeads(text, [{ lead: 'site:c.example', sources: ['alpha'] }]), /not in the leads file/);
  assert.throws(() => nameLeads(master, [{ lead: 'x', sources: ['empty'] }]), /nothing of empty is held/);
  assert.throws(() => nameLeads(master, [{ lead: 'x', sources: ['nobody'] }]), /not in the holdings list/);
});

test('the leads to judge are those marked held or matched to a row that holds something, and not yet joined', () => {
  const master = list(row('alpha', { reached: 'raw' }), row('made', { reached: 'unknown', locations: [place('D:/m', 'derived')] }), row('empty'));
  const text = lines(lead('l1', { held: ['alpha', 'empty'] }), lead('l2', { held: ['empty', 'made'] }), lead('l3', { stage: 'held' }), lead('l4'), lead('l5', { held: ['alpha'], promoted: ['alpha'] }));
  assert.deepEqual(toJudge(text, master), [{ lead: 'l1', sources: ['alpha'] }, { lead: 'l3', sources: [] }]);
});

test('joins are read from a file, a line each', () => {
  assert.deepEqual(parseJoins('# note\r\nsite:a.example\talpha, beta\r\n\n'), [{ lead: 'site:a.example', sources: ['alpha', 'beta'] }]);
  assert.throws(() => parseJoins('site:a.example alpha\n'), /not a lead, a tab/);
});

test('the leads file is written whole, with the old one kept', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'leads-'));
  const file = path.join(dir, 'leads.jsonl');
  try {
    const text = lines(lead('l1'), lead('l2'));
    writeFileSync(file, text);
    assert.equal(writeLeads(file, [], '2026-12-25'), 0);
    assert.deepEqual(readdirSync(dir), ['leads.jsonl']);
    assert.equal(writeLeads(file, [{ lead: 'l1', sources: ['alpha'] }], '2026-12-25'), 1);
    assert.equal(readFileSync(path.join(dir, 'backup', 'leads.jsonl.bak-2026-12-25-promoted'), 'utf8'), text);
    assert.equal(readFileSync(file, 'utf8').split('\n')[1], text.split('\n')[1]);
    assert.deepEqual(readdirSync(dir).sort(), ['backup', 'leads.jsonl']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the commands say what they would do, and write only with --yes', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'holdings-move-'));
  const file = path.join(dir, 'sources.json');
  const leads = path.join(dir, 'leads.jsonl');
  const run = (script, ...args) => {
    const done = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/build', script), ...args], { encoding: 'utf8', env: { ...process.env, CIVGRAPH_HOLDINGS_DIR: dir } });
    return { code: done.status, out: `${done.stdout}${done.stderr}` };
  };
  try {
    writeFileSync(leads, lines(lead('l1', { held: ['alpha'] })));
    const first = `${JSON.stringify({ ...list(row('alpha', { reached: 'raw', replaceable: 'yes', locations: [place('D:/a')] })), leadsFile: leads }, null, 1)}\n`;
    writeFileSync(file, first);
    const args = ['alpha', 'stored', '--proof', 'at a.example'];
    assert.match(run('holdings-move.mjs', ...args).out, /raw -> stored[\s\S]*Nothing was written/);
    assert.match(run('holdings-lead.mjs', '--held').out, /l1\talpha\n1 lead/);
    assert.match(run('holdings-lead.mjs', 'l1', 'alpha').out, /1 changed in the leads file, 1 name/);
    assert.equal(readFileSync(file, 'utf8'), first);
    assert.equal(run('holdings-move.mjs', ...args, '--yes').code, 0);
    assert.equal(run('holdings-lead.mjs', 'l1', 'alpha', '--yes').code, 0);
    const [alpha] = JSON.parse(readFileSync(file, 'utf8')).sources;
    assert.deepEqual([alpha.stage.reached, alpha.history.length, alpha.aka.leads], ['stored', 1, ['l1']]);
    assert.deepEqual(JSON.parse(readFileSync(leads, 'utf8')).promoted, ['alpha']);
    const refused = run('holdings-move.mjs', 'alpha', 'checked', '--proof', 'p', '--yes');
    assert.equal(refused.code, 1);
    assert.match(refused.out, /FAIL: alpha: stored -> checked: not allowed/);
    assert.match(run('holdings-move.mjs', 'alpha', 'live', '--by', 'publish').out, /FAIL: nothing: not a commit/);
    assert.match(run('holdings-live.mjs', '--ids', 'alpha').out, /FAIL: nothing: not a commit/);
    assert.match(run('holdings-move.mjs', 'alpha', 'raw', '--sample', '3').out, /FAIL: --sample, --errors and --how go together/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
