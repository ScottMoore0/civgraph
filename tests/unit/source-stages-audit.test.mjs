import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_AUDIT_ERROR_RATE,
  MIN_AUDIT_SAMPLE,
  auditGateError,
  checkSourceMove,
} from '@civgraph/intake/source-stages.mjs';

const baseFacts = {
  rights: 'public',
  replaceable: 'yes',
  secondCopy: 'yes',
  extracted: 'all',
  download: { manifest: 'manifest.tsv' },
};

test('checked audit gate requires sample >= 100 (or full population < 100) and error rate < 0.5%', () => {
  assert.equal(MIN_AUDIT_SAMPLE, 100);
  assert.equal(MAX_AUDIT_ERROR_RATE, 0.005);

  // Sample >= 100 with 0 errors passes
  assert.equal(checkSourceMove('extracted', 'checked', { ...baseFacts, quality: { sample: 100, errors: 0 } }, { by: 'session', proof: 'audited' }).ok, true);

  // 1 error in 201 = 0.4975% < 0.5% passes
  assert.equal(checkSourceMove('extracted', 'checked', { ...baseFacts, quality: { sample: 201, errors: 1 } }, { by: 'session', proof: 'audited' }).ok, true);

  // 1 error in 200 = 0.50% (NOT strictly < 0.5%) fails!
  const exactHalfPct = checkSourceMove('extracted', 'checked', { ...baseFacts, quality: { sample: 200, errors: 1 } }, { by: 'session', proof: 'audited' });
  assert.equal(exactHalfPct.ok, false);
  assert.match(exactHalfPct.reason, /<0\.5% audit gate/);

  // Sample < 100 without full population marker fails!
  const smallSample = checkSourceMove('extracted', 'checked', { ...baseFacts, quality: { sample: 40, errors: 0 } }, { by: 'session', proof: 'audited' });
  assert.equal(smallSample.ok, false);
  assert.match(smallSample.reason, /below the minimum 100/);

  // Full population < 100 with 0 errors passes (both population and fullPopulation forms)
  assert.equal(checkSourceMove('extracted', 'checked', { ...baseFacts, quality: { sample: 40, errors: 0, population: 40 } }, { by: 'session', proof: 'all 40 rows checked' }).ok, true);
  assert.equal(checkSourceMove('extracted', 'checked', { ...baseFacts, quality: { sample: 40, errors: 0, fullPopulation: true } }, { by: 'session', proof: 'full pop' }).ok, true);

  // Full population < 100 with >= 0.5% error rate still fails
  const fullPopWithError = checkSourceMove('extracted', 'checked', { ...baseFacts, quality: { sample: 40, errors: 1, population: 40 } }, { by: 'session', proof: 'all 40' });
  assert.equal(fullPopWithError.ok, false);
  assert.match(fullPopWithError.reason, /<0\.5% audit gate/);
});

test('owner-approved overrideReason waives the <0.5% audit gate, while session override is rejected', () => {
  const highErr = { sample: 50, errors: 2 };

  // Session cannot waive the gate even with overrideReason
  const sessionWaive = checkSourceMove('extracted', 'checked', { ...baseFacts, quality: { ...highErr, overrideReason: 'source typo' } }, { by: 'session', proof: 'audited' });
  assert.equal(sessionWaive.ok, false);

  // Owner with explicit overrideReason can waive
  const ownerMoveWaive = checkSourceMove('extracted', 'checked', { ...baseFacts, quality: highErr }, { by: 'owner', proof: 'reviewed', overrideReason: '2 source-printed typos accepted by owner' });
  assert.equal(ownerMoveWaive.ok, true);

  // Quality record carrying overrideBy: 'owner' + overrideReason also passes auditGateError
  assert.equal(auditGateError({ ...highErr, overrideBy: 'owner', overrideReason: 'waived by owner' }), null);
});
