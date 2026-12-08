// The holdings list's code (scripts/lib/holdings.mjs), on an invented list: the real one is private
// and is not in the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driveProblems, masterErrors, prefixProblems, r2Folders, readMaster, staleRows, toPublicLedger } from '../../scripts/lib/holdings.mjs';
import { renderPage } from '../../scripts/build/holdings-page.mjs';

const at = (store, path, role = 'original') => ({ store, path, files: 2, bytes: 10, measured: '2026-12-01', role });
const row = (id, more = {}) => ({
  id, name: `Invented ${id}`, category: 'elections', publisher: 'Nobody', url: null,
  rights: { class: 'public', terms: 'Invented', licence: 'OGL-3.0', decisions: [] },
  locations: [], hosting: 'private', secondCopy: 'no', replaceable: 'yes',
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
    row('alpha', { locations: [at('D', 'Z:/shelf/alpha'), at('r2', 'data/alpha/'), at('d1', 'x', 'derived')], public: { ...words, match: { hosts: ['a.example'] }, rightsNote: 'A note' } }),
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
  const html = renderPage(list());
  assert.match(html, /default-src 'none'/);
  assert.ok(!html.includes('Invented </script>'));
});

test('no list, no answer', () => assert.equal(readMaster('/nowhere/at/all'), null));
