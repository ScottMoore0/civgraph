import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUTHORITY_TIERS,
  INTERNAL_ONLY,
  assertNotIndicativeOnly,
  checkNotIndicativeOnly,
  classifySourceAuthority,
  compareAuthority,
  resolveAuthorityTieBreak,
} from '@civgraph/intake/source-authority.mjs';

test('authority hierarchy defines 4 ordered internal-only tiers', () => {
  assert.equal(INTERNAL_ONLY, true);
  assert.equal(Object.keys(AUTHORITY_TIERS).length, 4);
  assert.ok(compareAuthority('tier1-official', 'tier2-contemporary-print') < 0);
  assert.ok(compareAuthority('tier2-contemporary-print', 'tier3-secondary-reference') < 0);
  assert.ok(compareAuthority('tier3-secondary-reference', 'tier4-indicative-lead') < 0);
  assert.equal(AUTHORITY_TIERS['tier4-indicative-lead'].publicIntakeAllowed, false);
});

test('classifySourceAuthority maps official, contemporary print, secondary reference, and indicative leads', () => {
  assert.equal(classifySourceAuthority({ id: 'eoni-2023', publisher: 'Electoral Office for Northern Ireland', url: 'https://www.eoni.org.uk/results' }), 'tier1-official');
  assert.equal(classifySourceAuthority({ id: 'cso-census', category: 'census-statistics', rights: 'CC-BY-4.0' }), 'tier1-official');
  assert.equal(classifySourceAuthority({ id: 'irish-times-1922', category: 'newspapers', publisher: 'The Irish Times' }), 'tier2-contemporary-print');
  assert.equal(classifySourceAuthority({ id: 'walker-1978', category: 'reference', rights: 'facts-only' }), 'tier3-secondary-reference');
  assert.equal(classifySourceAuthority({ id: 'wiki-1922', url: 'https://en.wikipedia.org/wiki/1922_Irish_general_election' }), 'tier4-indicative-lead');
  assert.equal(classifySourceAuthority({ id: 'draft-sheet', title: 'Unsourced spreadsheet of councillors' }), 'tier4-indicative-lead');
});

test('resolveAuthorityTieBreak proposes higher-tier primary source while preserving all discrepancies transparently', () => {
  const res = resolveAuthorityTieBreak([
    { sourceId: 'eoni-official', value: 4512, tier: 'tier1-official', citation: 'Returning Officer return p. 4' },
    { sourceId: 'belfast-telegraph', value: 4510, tier: 'tier2-contemporary-print', citation: '25 May 1921' },
    { sourceId: 'wiki-lead', value: 4500, tier: 'tier4-indicative-lead' },
  ]);
  assert.equal(res.status, 'tier-tiebreak');
  assert.equal(res.proposedChoice, 4512);
  assert.equal(res.winningTier, 'tier1-official');
  assert.equal(res.discrepancies.length, 3);
  assert.equal(res.excludedIndicative.length, 1);

  // Same-tier conflict must require owner review / corroboration
  const conflict = resolveAuthorityTieBreak([
    { sourceId: 'gazette-return', value: 1200, tier: 'tier1-official' },
    { sourceId: 'parliamentary-paper', value: 1205, tier: 'tier1-official' },
  ]);
  assert.equal(conflict.status, 'same-tier-conflict');
  assert.equal(conflict.proposedChoice, null);
  assert.equal(conflict.needsOwnerReview, true);
  assert.equal(conflict.discrepancies.length, 2);

  // Indicative-only claims cannot settle a fact
  const indicativeOnly = resolveAuthorityTieBreak([
    { sourceId: 'enwiki', value: 999, url: 'https://en.wikipedia.org/wiki/Test' },
  ]);
  assert.equal(indicativeOnly.status, 'indicative-only');
  assert.equal(indicativeOnly.proposedChoice, null);
  assert.equal(indicativeOnly.needsOwnerReview, true);
});

test('assertNotIndicativeOnly mechanically rejects Tier 4 indicative leads from public intake batches', () => {
  assert.throws(
    () => assertNotIndicativeOnly([{ id: 'enwiki', url: 'https://en.wikipedia.org/wiki/Example' }]),
    /Indicative-only intake rejected/,
  );
  assert.throws(
    () => assertNotIndicativeOnly([{ id: 'unsourced-xls', title: 'Unsourced spreadsheet' }]),
    /tier4-indicative-lead/,
  );
  assert.throws(
    () => assertNotIndicativeOnly([]),
    /declares no sources/,
  );

  // Mixed batch where Wikipedia is mistakenly left as a primary citation is still rejected
  const check = checkNotIndicativeOnly([
    { id: 'cso-official', publisher: 'Central Statistics Office', url: 'https://www.cso.ie/data' },
    { id: 'enwiki-primary', url: 'https://en.wikipedia.org/wiki/Census' },
  ]);
  assert.equal(check.ok, false);

  // Passing batch with Tier 1–3 sources (and optional explicitly marked discovery-lead-only note)
  const ok = assertNotIndicativeOnly([
    { id: 'cso-official', publisher: 'Central Statistics Office', url: 'https://www.cso.ie/data' },
    { id: 'enwiki-lead', url: 'https://en.wikipedia.org/wiki/Census', role: 'discovery-lead-only' },
  ]);
  assert.equal(ok.ok, true);
});
