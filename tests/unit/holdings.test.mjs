// The holdings list's code (scripts/lib/holdings.mjs), on an invented list: the real one is private
// and is not in the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driveProblems, masterErrors, prefixProblems, r2Folders, readMaster, soundPart, staleRows, toPublicLedger } from '../../scripts/lib/holdings.mjs';
import { atRisk, copyPlan, secondCopies, secondCopy, withCopy } from '../../scripts/lib/second-copies.mjs';
import { renderPage } from '../../scripts/build/holdings-page.mjs';

const at = (store, path, role = 'original', more = {}) => ({ store, path, files: 2, bytes: 10, measured: '2026-12-01', role, ...more });
const row = (id, more = {}) => ({
  id, name: `Invented ${id}`, category: 'elections', publisher: 'Nobody', url: null,
  rights: { class: 'public', terms: 'Invented', licence: 'OGL-3.0', decisions: [] },
  locations: [], hosting: 'private', replaceable: 'yes',
  completeness: { held: '1 of 2', exists: '2', gaps: '1' },
  stage: { reached: 'raw', extracted: 'none', live: 'none', amounts: 'none', scripts: [], feeds: [] },
  upkeep: { lastChecked: '2026-12-01', how: 'invented', nextStep: 'None' },
  ...more,
});
const words = {
  category: 'elections', access: 'open', mirrored: { status: 'partial', approxSize: null, asOf: null },
  extracted: { status: 'none', what: 'Nothing', counts: {}, targets: [] }, remaining: 'All', nextStep: 'None',
};
const list = () => ({
  schemaVersion: 1, asOf: '2026-12-01', staleAfterDays: 30,
  ledger: { asOf: '2026-12-01', description: 'd', policy: 'p', liveStores: {} },
  roots: [{ path: 'Z:/', files: false, ignore: ['tmp-.*'] }],
  folders: [{ path: 'Z:/work', class: 'work', note: 'scratch' }],
  sources: [
    row('alpha', { locations: [at('google-drive', 'Z:/shelf/alpha'), at('r2', 'data/alpha/'), at('d1', 'x', 'derived')], public: { ...words, match: { hosts: ['a.example'] }, rightsNote: 'A note' } }),
    row('beta', { rights: { class: 'never-public', terms: 'Invented </script>', decisions: [] }, locations: [at('r2', 'data/sources/beta/')] }),
  ],
});

test('the invented list fits the schema; broken ones do not', () => {
  assert.deepEqual(masterErrors(list()), []);
  const twice = list();
  twice.sources.push(row('alpha'));
  assert.match(masterErrors(twice).join(), /alpha: listed twice/);
  const leak = list();
  leak.sources[1].public = words;
  assert.match(masterErrors(leak).join(), /beta: has a public entry but its rights are never-public/);
  const odd = list();
  odd.sources[0].rights.class = 'perhaps';
  assert.ok(masterErrors(odd).length);
});

test('an unlisted folder and a missing place are flagged; ignored names, files and listed parents are not', () => {
  const names = [['shelf', true], ['work', true], ['tmp-1', true], ['new', true], ['loose.zip', false]];
  const disk = { list: () => names.map(([name, dir]) => ({ name, dir })), exists: (p) => p !== 'Z:/shelf/alpha' };
  assert.deepEqual(driveProblems(list(), disk), { unlisted: ['Z:/new'], gone: ['Z:/shelf/alpha'], skipped: [] });
});

test('an unplugged drive is skipped, not reported as gone', () => {
  assert.deepEqual(driveProblems(list(), { list: () => null, exists: () => false }), { unlisted: [], gone: [], skipped: ['Z:/'] });
});

test('rows are stale after the list\'s own number of days', () => {
  assert.deepEqual(staleRows(list(), new Date('2026-12-20')), []);
  assert.equal(staleRows(list(), new Date('2027-02-01')).length, 2);
});

test('R2 prefixes are compared both ways', () => {
  assert.deepEqual(r2Folders(list()), ['', 'data/', 'data/sources/']);
  assert.deepEqual(prefixProblems(list(), ['data/alpha/', 'data/sources/beta/', 'data/gamma/']), ['R2 prefix not in the list: data/gamma/']);
  assert.deepEqual(prefixProblems(list(), ['data/alpha/']), ['listed R2 prefix has gone: data/sources/beta/']);
});

test('the public ledger has only rows with a public entry, no drive paths, and keeps citation counts', () => {
  const ledger = toPublicLedger(list(), { sources: [{ id: 'alpha', extracted: { counts: { provenanceCitations: 7 } } }] });
  assert.deepEqual(ledger.sources.map((s) => s.id), ['alpha']);
  const [alpha] = ledger.sources;
  assert.deepEqual(alpha.mirrored.where, ['local', 'r2']);
  assert.equal(alpha.extracted.counts.provenanceCitations, 7);
  assert.equal(alpha.rightsNote, 'A note');
  assert.ok(!JSON.stringify(ledger).includes('Z:/'));
});

test('the page forbids requests, and no text in the list can end its script', () => {
  const html = renderPage(list(), secondCopies(list(), () => true));
  assert.match(html, /default-src 'none'/);
  assert.ok(!html.includes('Invented </script>'));
});

test('no list, no answer', () => assert.equal(readMaster('/nowhere/at/all'), null));

test('a row on drive H fits the list, and a missing file on H is reported', () => {
  const master = list();
  master.sources[1].locations.push(at('H', 'H:/shelf/beta', 'copy'));
  assert.deepEqual(masterErrors(master), []);
  const disk = { list: () => [], exists: (p) => p !== 'H:/shelf/beta' };
  assert.deepEqual(driveProblems(master, disk).gone, ['H:/shelf/beta']);
  const ledger = toPublicLedger({ ...master, sources: [{ ...master.sources[0], locations: [at('H', 'H:/shelf/alpha')] }] }, { sources: [] });
  assert.deepEqual(ledger.sources[0].mirrored.where, ['local']);
});

test('a drive letter that is not the path\'s is reported', () => {
  const master = list();
  master.sources[1].locations.push(at('C', 'H:/shelf/beta'));
  assert.match(masterErrors(master).join(), /beta: H:\/shelf\/beta is listed as on drive C/);
});

test('one broken row is named and set aside, and the rest is still checked', () => {
  const master = list();
  master.sources.push(row('gamma', { locations: [at('Q', 'Z:/shelf/gamma')] }), row('alpha'));
  master.folders.push({ path: 'Z:/odd', class: 'perhaps', note: '' });
  const errors = masterErrors(master).join('\n');
  assert.match(errors, /^gamma: locations\[0\]\.store: "Q" is not one of/m);
  assert.match(errors, /^Z:\/odd: class: "perhaps"/m);
  assert.match(errors, /^alpha: listed twice/m, 'a fault in another row is still found');
  const { sound, broken, paths } = soundPart(master);
  assert.deepEqual(broken, [{ id: 'gamma', public: false }]);
  assert.equal(sound.sources.length, 3);
  const disk = { list: () => ['shelf', 'new'].map((name) => ({ name, dir: true })), exists: (p) => p === 'Z:/' };
  const { unlisted, gone } = driveProblems(sound, disk, paths);
  assert.deepEqual(unlisted, ['Z:/new'], 'an unlisted folder is still reported');
  assert.ok(gone.includes('Z:/shelf/alpha') && gone.includes('Z:/shelf/gamma'), 'and so is a missing one, a broken row\'s too');
});

test('a list with no rows, or a row that is not one, is reported without stopping', () => {
  assert.match(masterErrors({ ...list(), sources: undefined }).join(), /sources/);
  assert.match(masterErrors({ ...list(), sources: [null, row('alpha')] }).join(), /an unnamed entry/);
});

const nothing = () => false;
const ROOT = 'H:/second-copies';
const of = (locations, master = {}, exists = nothing) => secondCopy(row('x', { locations }), master, exists);

test('two files on one disk are one copy; a copy on another disk is a second one, with its date', () => {
  assert.equal(of([at('C', 'C:/a'), at('C', 'C:/b', 'copy')]).status, 'no');
  assert.deepEqual(of([at('C', 'C:/a'), at('H', 'H:/a', 'copy', { verified: '2026-12-23' })]), { status: 'yes', lastMatched: '2026-12-23', single: [] });
  assert.deepEqual(of([at('C', 'C:/a'), at('internet-archive', 'item', 'copy')]), { status: 'yes', lastMatched: null, single: [] }, 'a copy never checked has no date');
  assert.equal(of([]).status, 'not-held');
  assert.equal(of([at('E', 'E:/x', 'derived'), at('d1', 'records', 'part')]).status, 'not-held');
});

test('two originals do not cover each other, and a copy of some covers only those', () => {
  assert.equal(of([at('C', 'C:/a'), at('D', 'D:/b')]).status, 'no');
  assert.deepEqual(of([at('C', 'C:/a'), at('D', 'D:/b'), at('H', 'H:/a', 'copy', { copyOf: ['C:/a'] })]).single, ['D:/b']);
  const wrong = list();
  wrong.sources[1].locations.push(at('H', 'H:/a', 'copy', { copyOf: ['C:/other'] }));
  assert.match(masterErrors(wrong).join(), /beta: H:\/a is a copy of C:\/other, which the row does not list/);
});

test('a snapshot of the drive counts, with its date, for what was in it then', () => {
  const master = { snapshots: [{ of: 'D:/', at: 'H:/D-backup', date: '2026-12-20' }] };
  const exists = (p) => p === 'H:/D-backup/old/a';
  assert.deepEqual(of([at('D', 'D:/old/a')], master, exists), { status: 'yes', lastMatched: '2026-12-20', single: [] });
  assert.equal(of([at('D', 'D:/new')], master, exists).status, 'no');
  assert.equal(of([at('D', 'D:/old/a'), at('H', 'H:/a', 'copy', { verified: '2026-12-23' })], master, exists).lastMatched, '2026-12-23');
});

test('a source that cannot be had again and has one copy is flagged; one that can is not', () => {
  const master = list();
  master.sources = [row('lost', { replaceable: 'no', locations: [at('C', 'C:/a')] }), row('safe', { replaceable: 'no', locations: [at('C', 'C:/a'), at('E', 'E:/a', 'copy')] }), row('again', { locations: [at('C', 'C:/b')] })];
  assert.deepEqual(atRisk(master, nothing).map((r) => r.split(' ')[0]), ['lost']);
});

test('what a second copy takes: the single places on disks, never the off-limits ones', () => {
  const master = { ...list(), folders: [{ path: 'E:/keep-out', class: 'off-limits', note: '' }] };
  const source = row('x', { locations: [at('C', 'C:/one/data'), at('E', 'E:/two/data'), at('C', 'C:/one/data/part', 'part'), at('E', 'E:/keep-out/y'), at('E', 'E:/RESTRICTED - no/z'), at('r2', 'data/x/'), at('H', 'H:/work/x')] });
  const plan = copyPlan(source, master, nothing, ROOT);
  assert.deepEqual(plan.jobs.map((j) => j.to), [`${ROOT}/x/data`, `${ROOT}/x/E__two__data`]);
  assert.deepEqual(plan.refused, ['E:/keep-out/y', 'E:/RESTRICTED - no/z']);
  const shared = ['C:/', 'C:/Users/me', 'C:/Users/me/Downloads/', 'C:/Users/me/OneDrive/Desktop'];
  assert.deepEqual(copyPlan(row('y', { locations: shared.map((p) => at('C', p)) }), master, nothing, ROOT).refused, ['C:/'], 'the widest one holds the rest');
  for (const p of shared) assert.deepEqual(copyPlan(row('y', { locations: [at('C', p)] }), master, nothing, ROOT).refused, [p]);
  assert.equal(copyPlan(row('y', { locations: [at('C', 'C:/Users/me/Downloads/one.pdf')] }), master, nothing, ROOT).jobs.length, 1);
  assert.deepEqual(plan.elsewhere, ['data/x/', 'H:/work/x']);
  const withR2 = copyPlan(source, master, nothing, ROOT, { r2: true });
  assert.deepEqual([withR2.jobs.find((j) => j.store === 'r2')?.to, withR2.elsewhere], [`${ROOT}/x/x`, ['H:/work/x']]);
  const shares = { ...master, sources: [source, row('z', { locations: [at('r2', 'data/x/', 'part')] })] };
  assert.ok(copyPlan(source, shares, nothing, ROOT, { r2: true }).refused.includes('data/x/'), 'a prefix two rows name is neither one\'s own');
});

test('a finished copy is recorded on its row once, and says what it covers', () => {
  const source = row('x', { locations: [at('C', 'C:/a'), at('E', 'E:/b')] });
  const done = { at: `${ROOT}/x`, files: 3, bytes: 30, date: '2026-12-23' };
  const first = withCopy(source, { ...done, from: ['C:/a'] });
  assert.deepEqual(first.locations[2].copyOf, ['C:/a']);
  const both = withCopy(first, { ...done, from: ['E:/b'] });
  assert.equal(both.locations.length, 3);
  assert.equal(both.locations[2].copyOf, undefined, 'the whole row now');
  assert.deepEqual(copyPlan(both, list(), nothing, ROOT).jobs, [], 'nothing lacks a copy');
  assert.deepEqual(copyPlan(both, list(), nothing, ROOT, { again: true }).jobs.map((j) => j.to), [`${ROOT}/x/a`, `${ROOT}/x/b`], 'asked for again, to take what is new');
  assert.deepEqual(secondCopy(both, {}, nothing), { status: 'yes', lastMatched: '2026-12-23', single: [] });
});
