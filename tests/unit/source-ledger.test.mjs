import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  LEDGER, LEDGER_MD, PRIVATE_CITATION_HOSTS, coveringEntry, forbiddenIn, privateIdMatch, renderMarkdown, tallyProvenance, validateLedger,
} from '../../scripts/check/rules/source-ledger.mjs';
import { notRun, privateWord } from '../../scripts/lib/private-words.mjs';

const entry = (over = {}) => ({
  id: 'example-open-source', name: 'Example', category: 'elections', publisher: 'Example body',
  url: 'https://example.org', rights: 'OGL-3.0', access: 'open',
  mirrored: { status: 'partial', where: ['r2'], approxSize: '1 GB', asOf: '2026-11-09' },
  extracted: { status: 'partial', what: 'x', counts: { records: 3 }, targets: ['data/x.json'] },
  remaining: 'r', nextStep: 'n', lastChecked: '2026-11-09', match: { hosts: ['example.org'] },
  ...over,
});
const ledgerOf = (...sources) => ({ schemaVersion: 1, asOf: '2026-11-09', policy: 'p', sources });

test('the committed ledger validates and its docs table is current', () => {
  const ledger = JSON.parse(readFileSync(LEDGER, 'utf8'));
  assert.deepEqual(validateLedger(ledger), []);
  const md = readFileSync(LEDGER_MD, 'utf8').replace(/\r\n/g, '\n').trimEnd();
  assert.equal(md, renderMarkdown(ledger).trimEnd());
});

test('a well-formed open entry passes', () => {
  assert.deepEqual(validateLedger(ledgerOf(entry())), []);
});

test('bad enums and non-open rights fail', () => {
  const errors = validateLedger(ledgerOf(entry({ category: 'misc', rights: 'facts-only', access: 'anything',
    mirrored: { status: 'maybe', where: ['usb'], approxSize: null, asOf: null } })));
  for (const want of ['category', 'rights', 'access', 'mirrored.status', 'mirrored.where']) {
    assert.ok(errors.some((e) => e.includes(want)), `expected an error about ${want}: ${errors.join('; ')}`);
  }
});

test('an id that holds a private source\'s name is found by the words given', () => {
  const words = [privateWord('planted-source'), privateWord('zorblat')];
  assert.equal(privateIdMatch('the-planted-source-1989', words), 'planted-source');
  assert.equal(privateIdMatch('zorblats', words), 'zorblat');
  assert.equal(privateIdMatch('planted-open-source', words), null);
});

test('privately tracked source ids fail', { skip: notRun() }, () => {
  assert.equal(privateIdMatch('irish-newspaper-archives'), 'irish-newspaper');
  assert.equal(privateIdMatch('irelandelection-results'), 'irelandelection');
  // used with credit since the owner's decision of 29 Nov 2026, so no longer private
  assert.equal(privateIdMatch('ark-northern-ireland-elections'), null);
  assert.equal(privateIdMatch('electionsireland-org'), null);
  assert.equal(privateIdMatch('nisra-files'), null);
  assert.equal(privateIdMatch('market-data'), null);
  const errors = validateLedger(ledgerOf(entry({ id: 'how-ireland-voted-1989' })));
  assert.ok(errors.some((e) => e.includes('privately tracked')));
});

test('a used-with-credit entry needs the dated decision', () => {
  const without = validateLedger(ledgerOf(entry({ rights: 'used-with-credit' })));
  assert.ok(without.some((e) => e.includes('needs permission')), without.join('; '));
  const withIt = validateLedger(ledgerOf(entry({ rights: 'used-with-credit',
    permission: { decided: '2026-11-29', by: 'owner', terms: 'used with credit' } })));
  assert.deepEqual(withIt, []);
});

test('local paths and private-material words fail', () => {
  assert.ok(forbiddenIn('held at D:\\data\\x').length);
  assert.ok(forbiddenIn('C:/Users/someone/file').length);
  assert.ok(forbiddenIn('the plantedword file', [privateWord('plantedword', { whole: true })]).length);
  assert.deepEqual(forbiddenIn('see https://data.civgraph.net/data/downloads/'), []);
  const errors = validateLedger(ledgerOf(entry({ remaining: 'copy in E:\\Archive' })));
  assert.ok(errors.some((e) => e.includes('drive-letter')));
});

test('provenance tally counts covered citations and ignores private hosts and printed works', () => {
  const ledger = ledgerOf(entry());
  const provenance = { contests: [{ sources: [
    { url: 'https://www.example.org/a', host: 'www.example.org' },
    { url: 'https://irelandelection.com/x', host: 'irelandelection.com' },
    { url: null, title: 'A printed book', publisher: 'Someone' },
    { url: 'https://uncovered.example.net/x', host: 'uncovered.example.net' },
  ] }] };
  assert.equal(coveringEntry(ledger, provenance.contests[0].sources[0]), 'example-open-source');
  const { perEntry, uncovered } = tallyProvenance(ledger, provenance);
  assert.equal(perEntry.get('example-open-source'), 1);
  assert.deepEqual([...uncovered], [['uncovered.example.net', 1]]);
});

test('a linked-only archive (owner, 5 Dec 2026) is dated, has no match, and is neither mirrored nor extracted from', () => {
  const linked = (over = {}) => entry({ id: 'example-archive', category: 'archives', rights: 'linked-only',
    mirrored: { status: 'none', where: [], approxSize: null, asOf: null },
    extracted: { status: 'reference-only', what: 'links only', counts: { links: 2 }, targets: [] },
    match: undefined, permission: { decided: '2026-12-05', by: 'owner', terms: 'links only' }, ...over });
  assert.deepEqual(validateLedger(ledgerOf(linked())), []);
  const errorsOf = (/** @type {object} */ over) => validateLedger(ledgerOf(linked(over))).join('; ');
  assert.match(errorsOf({ permission: undefined }), /needs permission/);
  assert.match(errorsOf({ match: { hosts: ['example.org'] } }), /no match \(links are not citations\)/);
  assert.match(errorsOf({ mirrored: { status: 'partial', where: ['local'], approxSize: null, asOf: null } }), /mirrored "none"/);
  assert.match(errorsOf({ extracted: { status: 'partial', what: 'x', counts: {}, targets: [] } }), /extracted "reference-only"/);
});

test('Irish Election Literature is listed as an archive Civgraph links to, and its links stay uncounted as citations', () => {
  const ledger = JSON.parse(readFileSync(LEDGER, 'utf8'));
  const iel = ledger.sources.find((/** @type {{ id: string }} */ s) => s.id === 'irish-election-literature');
  assert.ok(iel, 'the ledger lists it');
  assert.equal(iel.rights, 'linked-only');
  assert.equal(iel.category, 'archives');
  assert.equal(iel.match, undefined);
  assert.equal(iel.permission.decided, '2026-12-05');
  for (const host of ['irishelectionliterature.com', 'irishelectionliterature.wordpress.com']) assert.ok(PRIVATE_CITATION_HOSTS.includes(host), host);
  const provenance = { contests: [{ sources: [{ url: 'https://irishelectionliterature.com/2020/01/01/x/', host: 'irishelectionliterature.com' }] }] };
  assert.equal(coveringEntry(ledger, provenance.contests[0].sources[0]), null);
  const { perEntry, uncovered } = tallyProvenance(ledger, provenance);
  assert.equal(perEntry.size, 0);
  assert.equal(uncovered.size, 0);
});
