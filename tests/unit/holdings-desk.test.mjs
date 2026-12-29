// The owner's private page (scripts/build/holdings-page.mjs): what its lists say
// (scripts/lib/holdings-desk.mjs), each source's thread (source-thread.mjs), and that the page can
// ask for nothing. On an invented list: the real one is private and is not in the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { ago, deskOf, logEntries, namesOwner, nextStepOf, subjectWords, usedFile } from '../../scripts/lib/holdings-desk.mjs';
import { creditIndex, threadOf, threadsOf } from '../../scripts/lib/source-thread.mjs';
import { secondCopies } from '../../scripts/lib/second-copies.mjs';
import { renderPage } from '../../scripts/build/holdings-page.mjs';

const TODAY = '2026-12-25';
const row = (id, more = {}, nextStep = 'None') => ({
  id, name: `Invented ${id}`, category: 'elections', publisher: 'Nobody', url: null,
  rights: { class: 'public', terms: 'Invented', licence: 'OGL-3.0', decisions: [] },
  locations: [], hosting: 'private', replaceable: 'yes',
  completeness: { held: '1', exists: '1', gaps: 'none' },
  stage: { reached: 'raw', extracted: 'none', live: 'none', amounts: 'none', scripts: [], feeds: [] },
  upkeep: { lastChecked: '2026-12-01', how: 'invented', nextStep },
  ...more,
});
const at = (store, where, role = 'original', more = {}) => ({ store, path: where, files: 1, bytes: 2_500_000, measured: null, role, ...more });
const moved = (date) => ({ history: [{ stage: 'raw', date, by: 'session', proof: 'a list' }] });
const entry = (id, values, more = {}) => ({
  id, subject: { kind: 'contest', key: 'invented-council/1973-05-30/upper-s-ward' }, field: 'electorate',
  values: values.map(([value, source], i) => ({ ref: 'abc'[i], value, source, cited: source && `The book of ${source}` })),
  copies: [], choice: values[0][0], reason: null, state: 'open', date: '2026-12-02', entered: 'by-hand', ...more,
});
const desk = (sources, more = {}) => {
  const made = deskOf({ sources, copies: secondCopies({ sources }, () => false), log: [], used: null, today: TODAY, copyDays: 120, ...more });
  return { ...made, of: (key) => made.lists.find((l) => l.key === key) };
};
const names = (group) => group.items.map((i) => i.name.replace('Invented ', ''));

test('waiting: marked rows and disagreements oldest first, then next steps that name the owner', () => {
  const blocked = (who, since) => ({ blockedBy: { who, since, why: 'a question' } });
  const { of } = desk([
    row('late', blocked('owner', '2026-12-20')), row('early', blocked('owner', '2026-11-25')), row('else', blocked('rights', '2026-01-01')),
    row('asks', {}, 'Owner: publish?'), row('older', { upkeep: { lastChecked: '2026-11-01', how: 'x', nextStep: 'Upload (owner yes needed)' } }),
    row('undated', { upkeep: { lastChecked: 'unknown', how: 'x', nextStep: 'The owner to decide' } }),
    row('said', {}, 'Queued (owner, 15 Dec 2026): nothing to ask'), row('done', {}, 'None'),
  ], { log: [entry('q', [[1, 'late'], [2, 'early']], { state: 'owner' })] });
  const list = of('yours');
  assert.deepEqual(names(list.groups[0]), ['early', "Upper's Ward, Council, 30 May 1973: electorate", 'late']);
  assert.equal(list.groups[0].items[0].when, 'Since 25 November 2026, 30 days ago');
  assert.deepEqual(names(list.groups[1]), ['older', 'asks', 'undated']);
  assert.equal(list.groups[1].items[2].when, 'Never dated');
  assert.equal(list.count, 6);
});

test('the owner\'s earlier words are not a question to him; "as the public ledger says" is read from there', () => {
  assert.equal(namesOwner('Fetch it (owner approved, 3 Dec 2026)'), false);
  assert.equal(namesOwner('Upload it (owner yes needed)'), true);
  assert.equal(nextStepOf(row('a', { public: { nextStep: 'Take the tables' } }, 'As the public ledger says')), 'Take the tables');
  assert.deepEqual(['None', 'none.', 'Nothing', 'None left but one'].map((s) => nextStepOf(row('a', {}, s))), ['', '', '', 'None left but one']);
  assert.deepEqual(['Finished: every table is on the site', 'Not to be used: the owner said no', 'Finished pages 1 to 9; read the rest'].map((s) => nextStepOf(row('a', {}, s))), ['', '', 'Finished pages 1 to 9; read the rest']);
});

test('stuck: held up with its reason, moved too long ago, and no date said plainly', () => {
  const { of } = desk([
    row('held', { blockedBy: { who: 'outside', since: '2026-12-15', why: 'a reply' } }),
    row('old', moved('2026-11-25'), 'Extract it'), row('new', moved('2026-11-26'), 'Extract it'),
    row('finished', moved('2026-01-01')), row('nodate', {}, 'Extract it'), row('his', {}, 'Owner to say'),
  ]);
  const [held, old, undated] = of('stuck').groups;
  assert.deepEqual(held.items.map((i) => [i.text, i.when]), [['Someone outside Civgraph: a reply', 'Since 15 December 2026, 10 days ago']]);
  assert.deepEqual([names(old), old.items[0].when], [['old'], 'Last moved 25 November 2026, 30 days ago']);
  assert.deepEqual(names(undated), ['nodate']);
  assert.match(undated.note, /nobody recorded when they last moved/);
  assert.equal(of('stuck').count, 2, 'one with no date is not counted as stuck');
});

test('at risk: one copy of what cannot all be had again, and copies not matched for the list\'s days', () => {
  const two = (verified) => ({ locations: [at('C', 'C:/a'), at('E', 'E:/a', 'copy', verified ? { verified } : {})] });
  const sources = [
    row('part', { replaceable: 'part', locations: [at('r2', 'data/x/')] }), row('gone', { replaceable: 'no', locations: [at('C', 'C:/b')] }),
    row('again', { locations: [at('C', 'C:/c')] }), row('unsure', { replaceable: 'unknown', locations: [at('C', 'C:/d')] }),
    row('stale', two('2026-08-27')), row('fresh', two('2026-08-28')), row('never', two()),
  ];
  const list = desk(sources, { away: ['H:/copy'] }).of('risk');
  assert.deepEqual(list.groups.map(names), [['gone', 'part'], ['stale'], ['never'], ['unsure']]);
  assert.equal(list.groups[0].items[1].text, 'Only one copy of: data/x/ (Cloudflare)');
  assert.equal(list.groups[1].items[0].when, 'Last matched 27 August 2026, 120 days ago');
  assert.equal(list.count, 4, 'what is only not known is not counted');
  assert.match(list.missing, /Not connected just now: H:\/copy/);
});

test('disagreements: open ones counted by kind, and those with two figures with the clearest first', () => {
  const log = [
    entry('ours', [[1200, 'a']], { heldBefore: 1100 }),
    entry('two', [[1175741, 'a'], ['1175403', 'b'], [null, 'c']], { field: 'party of Mary Example, electorate' }),
    entry('named', [[5, 'a'], [null, 'b']]), entry('same', [[1200, 'a'], ['1,200', 'b']], { field: 'checked, nothing changed' }),
    entry('closed', [[1, 'a'], [2, 'b']], { state: 'settled' }),
  ];
  const { of, differences } = desk([row('a'), row('b')], { log, bodies: { 'invented-council': 'The council' } });
  const list = of('disagreements');
  assert.equal(list.count, 4);
  assert.deepEqual(list.groups[0].counts.map((c) => c.split(' ')[0]), ['1', '1', '2']);
  assert.deepEqual(list.groups[1].counts, ['4 election contests']);
  assert.deepEqual(list.groups[2].counts, ['electorate 3', 'checked, nothing changed 1', 'party 1']);
  assert.deepEqual(differences.map((d) => d.sources), [true, false]);
  const [two, ours] = differences;
  assert.equal(two.subject, "Upper's Ward, The council, 30 May 1973");
  assert.deepEqual(two.figures, [{ value: '1,175,741', by: 'Invented a' }, { value: '1,175,403', by: 'Invented b' }]);
  assert.match(two.silent, /not noted: The book of c\.$/, 'a figure nobody noted is said to be so, never filled in');
  assert.deepEqual(ours.figures[1], { value: '1,100', by: 'What Civgraph had before' });
  assert.deepEqual(two.ids, ['a', 'b', 'c']);
});

test('a contest\'s key reads as words, with the council of a coded area', () => {
  const words = (key, kind = 'contest') => subjectWords({ subject: { kind, key } }, { 'local-government': 'NI local' });
  assert.equal(words('local-government/1973-05-30/lg73-nod-area-c'), 'Area C, North Down, NI local, 30 May 1973');
  assert.equal(words('invented-council/1914/south-and-west'), 'South and West, Invented Council, 1914');
  assert.equal(words('eds-1911', 'map'), 'Eds 1911');
});

test('new versions: newer than ours, and the ones to look at by hand', () => {
  const watch = (seen, how = 'http') => ({ watch: { how, url: 'https://a.example', every: 'quarter', ...(seen ? { seen: { date: TODAY, ...seen } } : { note: 'barred' }) } });
  const list = desk([
    row('newer', watch({ value: '2026-12-20T10:00:00Z', held: '2026-12-01' })), row('same', watch({ value: '2026-12-01', held: '2026-12-01' })),
    row('changed', watch({ value: 'v12', changed: '2026-12-20' })), row('hand', watch(null, 'by-hand')), row('unasked', watch(null)), row('none'),
  ]).of('versions');
  assert.deepEqual(list.groups.map(names), [['newer', 'changed'], ['hand'], ['unasked']]);
  assert.deepEqual(list.groups[0].items.map((i) => i.text), ['Now: 20 December 2026. Ours: 1 December 2026.', 'Now: v12. Ours: not recorded.']);
  assert.equal(list.groups[1].items[0].when, 'Every three months');
  assert.match(desk([row('none')]).of('versions').missing, /No source is being watched/);
  assert.match(desk([row('book'), row('none')], { settled: [{ why: 'finished', ids: ['book'] }] }).of('versions').intro, /1 need no watching.*1 are not decided/);
});

const used = (month = '2026-12') => ({ asOf: TODAY, sources: [{ id: 'a', state: 'used', found: {}, examples: ['citations: x/1973/y.json'], words: '3 contests', differs: 'the list says no' }], unused: { month, picks: [{ id: 'a', use: 'A use', size: 'S', needs: 'A look' }] } });

test('the month\'s unused sources; another month\'s are said to be so', () => {
  const list = desk([row('a')], { used: used() }).of('unused');
  assert.deepEqual(list.groups[0].items, [{ id: 'a', name: 'Invented a', text: 'A use', when: 'Small job. First: A look' }]);
  assert.equal(list.missing, undefined);
  assert.match(desk([row('a')], { used: used('2026-11') }).of('unused').missing, /These are from November 2026/);
});

test('a file that is not there, or is not what it should be, leaves a sentence and never an error', () => {
  const { of, differences } = desk([row('a')], { log: null, used: null });
  assert.match(of('disagreements').missing, /not on this computer or cannot be read/);
  assert.match(of('yours').missing, /Disagreements that need you are not included/);
  assert.match(of('unused').missing, /nothing to suggest/);
  assert.deepEqual([of('disagreements').count, of('unused').count, differences], [null, null, []]);
  for (const read of [logEntries, usedFile, creditIndex]) for (const bad of [null, 3, 'x', [], {}, { entries: {}, sources: 7 }, { sources: { a: { maps: 1 } } }]) assert.equal(read(bad), null);
  assert.equal(logEntries({ entries: [entry('ok', [[1, 'a']]), null, { id: 'half' }] }).length, 1, 'one broken entry does not lose the rest');
  assert.ok(usedFile(used()));
});

test('how long ago', () => assert.deepEqual([TODAY, '2026-12-24', '2026-12-01', '2027-01-01'].map((d) => ago(d, TODAY)), ['today', '1 day ago', '24 days ago', 'a date still to come']));

test('a source\'s thread: names elsewhere, download, moves, error rate, use, disagreements', () => {
  const source = row('a', {
    ...moved('2026-12-03'), aka: { leads: ['site:a.example'], batches: ['b1', 'b2'] }, quality: { date: '2026-12-04', sample: 400, errors: 3, how: 'by eye' },
    download: { date: '2026-12-03', from: 'https://a.example', licence: 'OGL', licenceRead: '2026-12-02', manifest: 'a.tsv' },
    disclosure: 'never', locations: [at('H', 'H:/a', 'original', { measured: '2026-12-03' })],
  });
  const index = { sources: { a: { maps: { credits: 2, on: ['m1', 'm2'] } } } };
  const log = [entry('x', [[1, 'a'], [2, 'a']]), entry('y', [[1, 'a'], [2, 'b']], { state: 'settled' }), entry('z', [[1, 'b']])];
  const lines = new Map(threadsOf({ sources: [source], copies: secondCopies({ sources: [source] }, () => false), used: used(), log, index }).a);
  assert.deepEqual(lines.get('Names elsewhere'), ['site:a.example (in the list of leads)', 'b1, b2 (in import batches)']);
  assert.deepEqual(lines.get('May we say we hold it'), ['No. It is never mentioned']);
  assert.deepEqual(lines.get('Downloaded').slice(0, 2), ['3 December 2026, from https://a.example', 'Licence as read on 2 December 2026: OGL']);
  assert.deepEqual(lines.get('History'), ['3 December 2026: Downloaded, in a work session. Proof: a list']);
  assert.deepEqual(lines.get('Error rate'), ['3 errors in 400 checked (0.8%), 4 December 2026. by eye']);
  assert.deepEqual(lines.get('Where the site uses it'), ['Used: 3 contests.', 'For example: x/1973/y', 'Does not match the list: the list says no.', '2 credits on 2 maps']);
  assert.deepEqual(lines.get('Disagreements'), ['1 open, 1 settled']);
  assert.deepEqual(lines.get('Copies'), ['Drive H: H:/a (original, 1 file, 2.5 MB, counted 3 December 2026)']);
  assert.deepEqual(lines.get('Only one copy of'), ['H:/a']);
});

test('a thread without its files says so, and leaves out what another part has not made yet', () => {
  const lines = new Map(threadOf(row('a'), {}));
  assert.deepEqual([lines.get('Where the site uses it'), lines.get('Disagreements'), lines.get('History'), lines.get('Error rate')], [['Not worked out yet.'], ['The disagreements file is not here.'], ['No dated moves recorded.'], ['Not measured.']]);
  assert.deepEqual(lines.get('May we say we hold it'), ['Not decided'], 'the row does not say, so it waits for the owner');
});

const EVIL = '</script><script src="https://evil.example/x.js"></script><!--<img src=x onerror=1>';
const page = () => {
  const hostile = (value) => (typeof value === 'string' ? `${value}${EVIL}` : Array.isArray(value) ? value.map(hostile) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hostile(v)])) : value);
  const sources = [row('a', { ...moved('2026-12-03'), locations: [at('C', 'C:/a')] }, 'Owner to say')];
  const made = desk(sources, { log: [entry('two', [[1, 'a'], [2, 'b']])], used: used() });
  const threads = threadsOf({ sources, used: null, log: null });
  return renderPage(hostile({ asOf: '2026-12-01', sources, folders: [{ path: 'C:/x', class: 'work', note: 'n' }] }), new Map([[`a${EVIL}`, { status: 'no', lastMatched: null, single: [EVIL] }]]), hostile({ desk: { lists: made.lists, differences: made.differences }, threads, made: 'today', notes: ['a note'] }));
};

test('no text can close the page\'s script element', () => {
  const html = page();
  assert.equal(html.match(/<script/gi).length, 2);
  assert.equal(html.match(/<\/script/gi).length, 2);
  assert.ok(!html.includes('<!--') && !html.includes('<img'));
  const data = JSON.parse(/<script type="application\/json" id="data">([^<]*)<\/script>/.exec(html)[1]);
  assert.ok(data.master.sources[0].name.endsWith(EVIL), 'and it is still there to be drawn, as text');
});

test('the page allows no request, and its script makes none', () => {
  const html = page();
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.deepEqual(Object.fromEntries(policy.split(';').map((d) => { const [name, ...from] = d.trim().split(' '); return [name, from.join(' ')]; })), {
    'default-src': "'none'", 'style-src': "'unsafe-inline'", 'script-src': "'unsafe-inline'", 'base-uri': "'none'", 'form-action': "'none'",
  });
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<style'), 'the policy comes before anything it governs');
  const own = html.replace(/<script type="application\/json"[^>]*>[^<]*<\/script>/, '');
  assert.doesNotMatch(own, /https?:|url\(|@import|<(link|img|iframe|form|object|embed)\b|\bsrc\s*=|fetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import\(|window\.open|innerHTML|insertAdjacentHTML|document\.write/);
});

test('holdings:page makes the page with a broken row and no other file, and writes nothing else', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'holdings-page-'));
  try {
    const list = path.join(dir, 'sources.json');
    writeFileSync(list, JSON.stringify({ schemaVersion: 1, asOf: '2026-12-01', staleAfterDays: 30, copyTo: path.join(dir, 'copy'), roots: [], folders: [], sources: [row('good'), row('bad', { hosting: 'perhaps' })] }));
    writeFileSync(path.join(dir, 'disagreements.json'), '{ not json');
    const before = readFileSync(list, 'utf8');
    const run = () => spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/build/holdings.mjs'), '--page-only'], { cwd: REPO_ROOT, encoding: 'utf8', env: { ...process.env, CIVGRAPH_HOLDINGS_DIR: dir } });
    const ran = run();
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(ran.stderr, /FLAG: bad: hosting/);
    assert.match(ran.stderr, /FLAG: disagreements\.json left out/);
    const html = readFileSync(path.join(dir, 'holdings.html'), 'utf8');
    assert.match(html, /1 source left out because the list has a mistake in it: bad\./);
    assert.match(html, /Invented good/);
    assert.equal(readFileSync(list, 'utf8'), before);
    assert.deepEqual(readdirSync(dir).sort(), ['copy', 'disagreements.json', 'holdings.html', 'sources.json']);
    assert.deepEqual(readdirSync(path.join(dir, 'copy')), ['holdings.html']);
    assert.ok(existsSync(path.join(dir, 'copy', 'holdings.html')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
