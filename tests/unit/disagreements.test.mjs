// The disagreement log: the rule, the states, the writer and what is taken from a correction, on
// invented entries. The real log is private and is not in the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { DISAGREEMENT_STATE, agreeing, checkDisagreementMove, gapsOf, knownToDiffer, sameFigure, settledBy } from '@civgraph/intake/disagreement-rule.mjs';
import { brokenPointers, logErrors, readLog, updateLog } from '../../scripts/lib/disagreements.mjs';
import { entriesOf, figureIn, labelIn, ownerWords, pageOf, reviewedEntry } from '../../scripts/lib/correction-disagreements.mjs';

const value = (ref, v, more = {}) => ({ ref, value: v, source: `src-${ref}`, cited: `Work ${ref}`, page: 'p. 1', ...more });
const entry = (more = {}) => ({
  id: 'made-up', subject: { kind: 'contest', key: 'a/b' }, field: 'electorate',
  values: [value('a', 100), value('b', 100), value('c', 120)], copies: [], choice: 100, reason: 'Invented.',
  state: 'open', date: '2026-12-25', entered: 'by-hand', ...more,
});
const WHY = 'Different counts.';

test('two independent sources settle it, and not without saying why they are independent', () => {
  assert.deepEqual(settledBy(entry({ independent: WHY })), { ok: true, by: 'sources' });
  assert.deepEqual(settledBy(entry()).needs, ['why the sources that agree are independent']);
  assert.equal(settledBy(entry({ independent: WHY, choice: 120 })).ok, false);
  assert.deepEqual(settledBy(entry({ choice: null, independent: WHY })).needs, ['a choice']);
});

test('a copy, a chain of copies, one shared origin and two pages of one work are one source', () => {
  const of = (copies, values = entry().values) => agreeing(entry({ copies, values })).length;
  assert.equal(of([]), 2);
  assert.equal(of([{ from: 'b', of: 'a', why: 'says so' }]), 1);
  assert.equal(of([{ from: 'a', of: 'press', why: '' }, { from: 'b', of: 'press', why: '' }]), 1);
  assert.equal(of([{ from: 'a', of: 'b', why: '' }, { from: 'b', of: 'a', why: '' }]), 1, 'a circle ends');
  assert.equal(of([], [value('a', 1e2, { source: 's', cited: 'Book, p. 4' }), value('b', 100, { source: 's', cited: 'Book, p. 9' })]), 1);
  assert.equal(of([], [value('a', 100), value('b', 100, { source: null, cited: null })]), 1, 'a figure nobody is named for is not a source');
});

test("the owner's decision settles it only with his words", () => {
  const by = (decided) => settledBy(entry({ values: [value('a', 100)], decided })).ok;
  assert.equal(by({ by: 'owner', date: '2026-12-23', words: 'I approve' }), true);
  assert.equal(by({ by: 'owner', date: '2026-12-23' }), false);
  assert.equal(by({ by: 'owner', date: '2026-12-23', words: ' ' }), false);
  assert.equal(by({ by: 'sources', date: '2026-12-23', words: 'x' }), false);
});

test('figures are compared as figures, and a measured area may be a little out', () => {
  assert.equal(sameFigure('1,234', 1234), true);
  assert.equal(sameFigure(3794, 3792), false);
  assert.equal(sameFigure(3794, 3792, 2), true);
  assert.equal(sameFigure('Fine Gael', 'fine gael'), true);
  assert.equal(sameFigure(null, null), false);
});

test('every move of the state machine, allowed and forbidden', () => {
  const settled = entry({ independent: WHY });
  for (const from of DISAGREEMENT_STATE.states) {
    for (const to of DISAGREEMENT_STATE.states) {
      assert.equal(checkDisagreementMove({ ...settled, state: from }, to).ok, DISAGREEMENT_STATE.can(from, to), `${from} -> ${to}`);
    }
  }
  assert.equal(DISAGREEMENT_STATE.can('settled', 'owner'), false);
  assert.match(checkDisagreementMove(entry(), 'settled').reason, /independent/);
  assert.match(checkDisagreementMove(entry(), 'done').reason, /not a state/);
});

test('what an entry does not say is counted', () => {
  assert.deepEqual(gapsOf(entry()), []);
  assert.deepEqual(gapsOf(entry({ choice: null, reason: null, values: [{ ref: 'a', value: null, source: null, cited: 'x' }] })), ['the figure chosen', 'a source for the other figure', 'what a named source gives', 'a page', 'a row in the source list', 'a reason']);
  assert.equal(knownToDiffer(entry()), true);
  assert.equal(knownToDiffer(entry({ values: [value('a', 100)] })), false);
  assert.equal(knownToDiffer(entry({ values: [value('a', 100)], heldBefore: 90 })), true);
});

const row = (id) => ({
  id, name: id, category: 'elections', publisher: 'Nobody', url: null, rights: { class: 'public', terms: 'x', licence: 'OGL-3.0', decisions: [] },
  locations: [], hosting: 'private', replaceable: 'yes', completeness: { held: '1', exists: '1', gaps: 'none' },
  stage: { reached: 'raw', extracted: 'none', live: 'none', amounts: 'none', scripts: [], feeds: [] },
  upkeep: { lastChecked: '2026-12-01', how: 'x', nextStep: 'None' },
});
function folder(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'disagreements-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'copy'));
  writeFileSync(path.join(dir, 'sources.json'), JSON.stringify({ schemaVersion: 1, asOf: '2026-12-01', staleAfterDays: 30, copyTo: path.join(dir, 'copy').replace(/\\/g, '/'), roots: [], folders: [], sources: ['src-a', 'src-b', 'src-c'].map(row) }));
  return dir;
}

test('the writer starts the log, backs it up, copies it and refuses a new error', (t) => {
  const dir = folder(t);
  assert.equal(readLog(dir), null);
  assert.equal(updateLog('add', (log) => { log.entries.push(entry()); }, { dir }).copied, true);
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'copy', 'disagreements.json'), 'utf8')), readLog(dir));
  const before = readFileSync(path.join(dir, 'disagreements.json'), 'utf8');
  assert.throws(() => updateLog('settle', (log) => { log.entries[0].state = 'settled'; }, { dir }), /marked settled, but it needs/);
  assert.throws(() => updateLog('add', (log) => { log.entries.push(entry()); }, { dir }), /entered twice/);
  assert.equal(readFileSync(path.join(dir, 'disagreements.json'), 'utf8'), before);
  updateLog('note', (log) => { log.entries[0].readerNote = { text: 'A draft.' }; }, { dir, today: '2026-12-25' });
  assert.equal(readdirSync(dir).includes('disagreements.json.bak-2026-12-25-note'), true);
  assert.equal(existsSync(path.join(dir, 'disagreements.json.lock')), false);
  assert.throws(() => updateLog('add', () => {}, { dir: path.join(dir, 'copy') }), /nowhere for the log/);
});

test('the shape is checked, and so is every pointer', () => {
  const log = (...entries) => ({ schemaVersion: 1, entries });
  assert.deepEqual(logErrors(log(entry())), []);
  assert.equal(logErrors(log(entry({ guess: 1 }))).length, 1);
  assert.match(logErrors(log(entry({ copies: [{ from: 'z', of: 'a', why: 'x' }] })))[0], /copies names z/);
  assert.match(logErrors(log(entry({ values: [value('a', 1), value('a', 2)] })))[0], /one letter/);
  const there = (file) => (file.endsWith('/x.json') ? new Set(['one.json']) : null);
  const pointed = (file, sourceFile) => brokenPointers(log(entry({ correction: { file: `data/elections/corrections/${file}`, sourceFile } })), { sources: ['src-a', 'src-b'].map(row) }, there);
  assert.deepEqual(pointed('x.json', 'one.json'), ['made-up: source src-c has no row in the holdings list']);
  assert.match(pointed('x.json', 'two.json')[1], /has no correction of two\.json/);
  assert.match(pointed('y.json', 'one.json')[1], /y\.json does not exist/);
});

test('the check and the commands run on an invented log, and pass where there is none', (t) => {
  const dir = folder(t);
  const run = (file, ...args) => spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts', file), ...args], { encoding: 'utf8', env: { ...process.env, CIVGRAPH_HOLDINGS_DIR: dir } });
  assert.match(run('check/rules/disagreements.mjs').stdout, /no log on this machine/);
  const file = path.join(dir, 'entry.json');
  const { id: _id, state: _state, date: _date, ...given } = entry();
  writeFileSync(file, JSON.stringify(given));
  assert.match(run('build/disagreements.mjs', 'add', file).stdout, /nothing written/);
  assert.equal(readLog(dir), null);
  assert.match(run('build/disagreements.mjs', 'add', file, '--yes').stdout, /a-b-electorate/);
  assert.equal(run('build/disagreements.mjs', 'settle', 'a-b-electorate', '--yes').status, 2);
  assert.equal(run('build/disagreements.mjs', 'settle', 'a-b-electorate', '--owner', 'Yes', '--yes').status, 2, 'his words need their date');
  assert.equal(readLog(dir).entries[0].state, 'open');
  assert.equal(run('build/disagreements.mjs', 'settle', 'a-b-electorate', '--independent', WHY, '--yes').status, 0);
  assert.equal(readLog(dir).entries[0].state, 'settled');
  assert.match(run('check/rules/disagreements.mjs').stdout, /1 entries, 1 settled/);
});

const context = (imported = null) => ({
  file: 'data/elections/corrections/source-checked-fixes.json', imported, date: '2026-12-25',
  rowOf: (c) => (/Book/.test(c.title ?? '') ? 'book' : null), sameParty: (a, b) => a.replace('Ind.', 'Independent') === b,
});
const fix = (more) => ({ sourceFile: 'data/elections-source/data/elections/x/2000-01-01/area.json', batch: 'one', operations: [], source: { title: 'Site', publisher: 'S' }, additionalSources: [{ title: 'Book, p. 12', publisher: 'Department of Books' }], ...more });
const set = (field, v) => ({ op: 'set', path: `Constituency.countInfo.${field}`, value: v });

test("a check against the results book gives the book's figure and the site's", () => {
  const [d, ...rest] = entriesOf(fix({ operations: [set('Valid_Poll', '10274')], reason: "The page lists all 9 candidates with first preferences summing to the valid poll of 10276. Checked on 1 May 2026 against the Department's results book (p. 12), which gives A Person's first preferences 5 (not 6); valid poll 10,274 (not 10,276)." }), context());
  assert.equal(rest.length, 0);
  assert.deepEqual(d.values.map((v) => [v.value, v.source, v.page]), [[10276, null, undefined], [10274, 'book', 'p. 12']]);
  assert.deepEqual([d.field, d.choice, d.state], ['valid poll', '10274', 'open']);
});

test('the other figure is credited to the first source only where the sentences say so', () => {
  const reason = "Checked on 1 May 2026 against the Department's results book (p. 12), which gives the electorate 50 (not 60).";
  const [d] = entriesOf(fix({ operations: [set('Total_Electorate', '50')], reason }), context());
  assert.deepEqual(d.values.map((v) => [v.value, v.cited]), [[null, 'Site'], [50, 'Book, p. 12; Department of Books'], [60, null]]);
  const [own] = entriesOf(fix({ operations: [set('Total_Electorate', '50')], reason, source: { title: 'Book, p. 12', publisher: 'Department of Books' }, additionalSources: [{ title: 'Other' }] }), context());
  assert.deepEqual(own.values.map((v) => v.value), [50, null, 60]);
});

test('nothing is made up: no figure in the words, none in the entry', () => {
  const imported = { Constituency: { countInfo: { Total_Electorate: '900' } } };
  const [d] = entriesOf(fix({ alsoBatches: ['two'], operations: [set('Total_Electorate', '950')], reason: 'Corrected.' }), context(imported));
  assert.deepEqual(d.values.map((v) => v.value), [null, null]);
  assert.equal(d.heldBefore, '900', 'the old figure is kept apart, with no source');
  const [bare] = entriesOf(fix({ operations: [{ op: 'replaceCandidates' }] }), context());
  assert.deepEqual([bare.field, bare.choice, bare.reason, bare.state], ['candidates', null, null, 'open']);
  const later = "Checked on 1 May 2026 against the Department's results book (p. 12), which gives other things.";
  assert.equal(entriesOf(fix({ operations: [set('Total_Electorate', '950')], reason: later }), context(imported))[0].values[0].value, null, 'the first source is not credited with a later check');
});

test('a label is read beside its candidate, and a paper with the official sheet settles it', () => {
  const party = { op: 'candidate', name: 'A Person', set: { Party_Name: 'Independent Unionist' } };
  const cites = (paper) => fix({
    alsoBatches: ['two'], operations: [party], reason: 'x', source: { title: 'Sheet (PDF p. 3: A Person printed "Ind. Unionist")', publisher: 'Electoral Office for Northern Ireland' },
    additionalSources: [{ title: `Paper (A Person, "${paper}")`, publisher: 'Irish Newspaper Archives' }],
  });
  const [same] = entriesOf(cites('Ind. Unionist'), context());
  assert.deepEqual([same.state, same.decided?.by, same.values[0].reads, same.values[0].page], ['settled', 'sources', 'Ind. Unionist', 'PDF p. 3']);
  const [other] = entriesOf(cites('U'), context());
  assert.deepEqual([other.state, other.values[1].value], ['open', 'U']);
});

test("the owner's words are taken only where they are quoted, dated and about one change", () => {
  assert.deepEqual(ownerWords(fix({ reason: 'So. Owner approval of 12 Dec 2026 ("Proved ones").' })), { words: 'Proved ones', date: '2026-12-12' });
  assert.equal(ownerWords(fix({ reason: 'Owner approval, 4 Dec 2026.' })), null);
  const reason = 'Owner approval of 12 Dec 2026 ("Proved ones").';
  const imported = { Constituency: { countInfo: { Quota: '1', Valid_Poll: '1' } } };
  assert.equal(entriesOf(fix({ reason, operations: [set('Quota', '2')] }), context(imported))[0].state, 'settled');
  assert.deepEqual(entriesOf(fix({ reason, operations: [set('Quota', '2'), set('Valid_Poll', '3')] }), context(imported)).map((d) => d.state), ['open', 'open']);
  assert.equal(entriesOf(fix({ reason, alsoBatches: ['two'], operations: [set('Quota', '2')] }), context(imported))[0].state, 'open');
});

test('pages, figures and labels as citations print them', () => {
  assert.equal(pageOf({ title: 'Book, pp. 200-201 (Area)' }), 'pp. 200-201');
  assert.equal(pageOf({ title: 'Book' }), undefined);
  assert.equal(figureIn({ title: 'x', note: 'Gives 1,175,403 electors.' }, 'electorate'), 1175403);
  assert.equal(figureIn({ title: 'Article (State electorate 3,199,289)' }, 'electorate'), null, 'a wider area');
  assert.equal(figureIn({ title: 'x', note: 'Northern Ireland counting area electorate 1,260,955.' }, 'electorate'), null);
  assert.equal(figureIn({ title: 'Paper (electorate 10,928; poll 8,521; valid poll 8,443)' }, 'valid poll'), 8443);
  assert.equal(labelIn({ title: 'Council, 1985: A Person, LPNI, 472)' }, 'A Person'), 'LPNI');
  assert.equal(labelIn({ title: 'nobody' }, 'A Person'), null);
});

test('a file of reviewed figures gives both, and who copied whom', () => {
  const kept = reviewedEntry({
    sourceFile: 'data/elections/x/1922-06-16/y.json', field: 'electorate', currentValue: 100, proposedValue: 90, status: 'resolved-kept', resolution: 'Kept.', resolvedBy: { value: 100, locator: 'p. 7' },
    investigation: 'electionsireland.org gives 100 and states no basis; the Wikipedia constituency article repeats that figure and cites electionsireland, so it is one source twice.',
  }, 'walker-electorate-review.json', 'data/elections/corrections', '2026-12-25');
  assert.deepEqual(kept.values.map((v) => v.value), [90, 100, 100, 100]);
  assert.deepEqual(kept.copies.map((c) => [c.from, c.of]), [['d', 'c']]);
  assert.equal(agreeing(kept).length, 2);
  assert.equal(kept.state, 'open');
  assert.equal(reviewedEntry({ status: 'agrees' }, 'gallagher-dail-electorates.json', '', ''), null);
});
