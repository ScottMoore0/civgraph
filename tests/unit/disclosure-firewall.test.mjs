import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  FIREWALL_CLASSES,
  buildLeakGuards,
  canCitePublicly,
  canMirrorPublicly,
  canPublishInLedger,
  classifyFirewall,
  isNonDisclosable,
  scanFilesForDisclosureLeaks,
} from '@civgraph/intake/disclosure-firewall.mjs';

const hashWord = (text, whole = false) => {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const joined = words.join(' ');
  return {
    sha256: createHash('sha256').update(joined).digest('hex'),
    words: words.length,
    length: joined.length,
    ...(whole ? { whole } : {}),
  };
};

test('4-class disclosure firewall classifies Class A/B/C/D and enforces permissions', () => {
  assert.equal(Object.keys(FIREWALL_CLASSES).length, 4);

  const classA = { id: 'cso-census', disclosure: 'named', rights: { class: 'public' } };
  const classB = { id: 'walker-book', disclosure: 'cite-only', rights: { class: 'facts-only' } };
  const classC = { id: 'restricted-archive', disclosure: 'never', rights: { class: 'never-public' } };
  const classD = { id: 'personal-notes', rights: { class: 'personal' } };

  assert.equal(classifyFirewall(classA), 'class-a-public-mirror');
  assert.equal(classifyFirewall(classB), 'class-b-citable-only');
  assert.equal(classifyFirewall(classC), 'class-c-private-reference');
  assert.equal(classifyFirewall(classD), 'class-d-personal-excluded');

  assert.equal(canMirrorPublicly(classA), true);
  assert.equal(canPublishInLedger(classA), true);

  assert.equal(canMirrorPublicly(classB), false);
  assert.equal(canCitePublicly(classB), true);
  assert.equal(canPublishInLedger(classB), false);
  assert.equal(isNonDisclosable(classB), false);

  assert.equal(canCitePublicly(classC), false);
  assert.equal(isNonDisclosable(classC), true);
  assert.equal(isNonDisclosable(classD), true);
});

test('leak scanner detects structural leaks, Class C/D ids, and hashed private words without echoing raw secrets', () => {
  const secretToken = 'xylophone-confidential-99';
  const guards = buildLeakGuards({
    holdingsMaster: {
      sources: [
        { id: 'public-open-source', disclosure: 'named', rights: { class: 'public' } },
        { id: 'secret-vault-2026', disclosure: 'never', rights: { class: 'never-public' } },
      ],
    },
    privateWordsLists: {
      ledgerText: [hashWord(secretToken, true)],
    },
  });

  const clean = scanFilesForDisclosureLeaks([
    { path: 'data/ok.json', text: '{"source":"public-open-source","note":"normal public text"}' },
  ], guards);
  assert.equal(clean.ok, true);
  assert.equal(clean.findings.length, 0);

  const leaky = scanFilesForDisclosureLeaks([
    { path: 'site/leak-id.html', text: '<p>See secret-vault-2026 for details</p>' },
    { path: 'docs/leak-word.md', text: `Draft mentions ${secretToken} in prose.` },
    { path: 'data/leak-cookie.json', text: '{"cookies":[{"name":"sid","httpOnly":true}]}' },
  ], guards);
  assert.equal(leaky.ok, false);
  assert.equal(leaky.findings.length, 3);
  assert.equal(leaky.findings[0]?.kind, 'never-disclose-id');
  assert.equal(leaky.findings[1]?.kind, 'private-word');
  assert.equal(leaky.findings[2]?.kind, 'pattern');
  // Never echo raw secret token in findings
  assert.doesNotMatch(JSON.stringify(leaky.findings), new RegExp(secretToken));
  assert.doesNotMatch(JSON.stringify(leaky.findings), /secret-vault-2026/);
});

test('CI mode (no local holdings or private-words) still enforces built-in structural guards cleanly', () => {
  const ciGuards = buildLeakGuards({ holdingsMaster: null, privateWordsLists: null });
  assert.equal(ciGuards.hasPrivateHoldings, false);
  assert.equal(ciGuards.hasPrivateWords, false);
  assert.ok(ciGuards.patterns.length >= 4);

  const clean = scanFilesForDisclosureLeaks([{ path: 'site/index.html', text: '<h1>Civgraph</h1>' }], ciGuards);
  assert.equal(clean.ok, true);

  const dumpLeak = scanFilesForDisclosureLeaks([
    { path: 'data/accidental.json', text: '{"staleAfterDays":30,"sources":[{"rights":{"class":"never-public"}}]}' },
  ], ciGuards);
  assert.equal(dumpLeak.ok, false);
  assert.equal(dumpLeak.findings[0]?.rule, 'local-holdings-dump');
});
