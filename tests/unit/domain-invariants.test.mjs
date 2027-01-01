import assert from 'node:assert/strict';
import test from 'node:test';
import {
  validateBoundaryInvariants,
  validateDomainInvariants,
  validateElectionInvariants,
  validatePersonInvariants,
  validateStatisticsInvariants,
} from '@civgraph/intake/domain-invariants.mjs';

test('elections invariants: valid poll sum, STV stage conservation, elected=seats, and figureSources completeness', () => {
  const clean = validateElectionInvariants({
    seats: 2,
    validPoll: 1000,
    source: { title: 'Official Returning Officer Sheet' },
    figureSources: { all: 1 },
    candidates: [
      { name: 'Alice', firstPrefs: 450, elected: true },
      { name: 'Bob', firstPrefs: 350, elected: true },
      { name: 'Carol', firstPrefs: 200, elected: false },
    ],
    stages: [
      { stage: 1, candidateTotals: { Alice: 450, Bob: 350, Carol: 200 }, nonTransferable: 0 },
      { stage: 2, candidateTotals: { Alice: 334, Bob: 420, Carol: 230 }, nonTransferable: 16 },
    ],
  });
  assert.equal(clean.ok, true, JSON.stringify(clean.errors));

  const broken = validateElectionInvariants({
    seats: 2,
    validPoll: 1000,
    source: { title: 'Official Sheet' },
    // missing figureSources!
    candidates: [
      { name: 'Alice', firstPrefs: 400, elected: true },
      { name: 'Bob', firstPrefs: 300, elected: false }, // only 1 elected for 2 seats, and sum 700 != 1000
    ],
    stages: [
      { stage: 1, candidateTotals: { Alice: 400, Bob: 300 }, nonTransferable: 0 },
      { stage: 2, candidateTotals: { Alice: 500, Bob: 400 }, nonTransferable: 50 }, // 950 != 1000
    ],
  });
  assert.equal(broken.ok, false);
  const rules = new Set(broken.errors.map((e) => e.rule));
  assert.ok(rules.has('election.elected-count'));
  assert.ok(rules.has('election.valid-poll-sum'));
  assert.ok(rules.has('election.stv-stage-conservation'));
  assert.ok(rules.has('election.figure-sources'));
});

test('statistics invariants: component sums, geography join >= 95% (or documented blanks), unit & denominator consistency', () => {
  const clean = validateStatisticsInvariants({
    columns: [
      { name: 'male', unit: 'persons' },
      { name: 'female', unit: 'persons' },
      { name: 'total', unit: 'persons' },
      { name: 'pct_male', unit: '%', denominator: 'total' },
    ],
    rows: [
      { male: 120, female: 130, total: 250, pct_male: 48 },
      { male: 50, female: 50, total: 100, pct_male: 50 },
    ],
    sumRules: [{ totalColumn: 'total', componentColumns: ['male', 'female'] }],
    geographyJoin: { totalRows: 100, matchedRows: 93, documentedBlanks: 4 }, // 97% >= 95%
  });
  assert.equal(clean.ok, true, JSON.stringify(clean.errors));

  const broken = validateStatisticsInvariants({
    columns: [
      { name: 'male', unit: 'persons' },
      { name: 'female', unit: 'households' }, // unit mismatch
      { name: 'total', unit: 'persons' },
      { name: 'pct_male', unit: '%' }, // missing denominator
    ],
    rows: [{ male: 120, female: 130, total: 300, pct_male: 140 }], // sum 250 != 300, pct > 100
    sumRules: [{ totalColumn: 'total', componentColumns: ['male', 'female'] }],
    geographyJoin: { totalRows: 100, matchedRows: 80, documentedBlanks: 2 }, // 82% < 95%
  });
  assert.equal(broken.ok, false);
  const rules = new Set(broken.errors.map((e) => e.rule));
  assert.ok(rules.has('statistics.denominator-required'));
  assert.ok(rules.has('statistics.percentage-range'));
  assert.ok(rules.has('statistics.unit-consistency'));
  assert.ok(rules.has('statistics.component-sum'));
  assert.ok(rules.has('statistics.geography-join-rate'));
});

test('boundaries invariants: 0 invalid geometries, 0 unintended overlaps, acreage tolerance, and tracing disclosure', () => {
  const sq = (x0, y0, x1, y1) => ({
    type: 'Polygon',
    coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]],
  });

  const clean = validateBoundaryInvariants({
    features: [
      { id: 'ward-a', geometry: sq(0, 0, 1, 1) },
      { id: 'ward-b', geometry: sq(1, 0, 2, 1) }, // adjacent, non-overlapping
    ],
    computedTotalArea: 10050,
    officialTotalArea: 10000,
    areaTolerancePct: 1.0,
    traced: true,
    tracingDisclosure: 'Traced from OS 1920 1-inch sheet; approximate along coastal marsh.',
  });
  assert.equal(clean.ok, true, JSON.stringify(clean.errors));

  const bowtie = {
    type: 'Polygon',
    coordinates: [[[0, 0], [2, 2], [2, 0], [0, 2], [0, 0]]], // self-intersecting
  };
  const broken = validateBoundaryInvariants({
    features: [
      { id: 'self-x', geometry: bowtie },
      { id: 'ov-a', geometry: sq(0, 0, 2, 2) },
      { id: 'ov-b', geometry: sq(1, 1, 3, 3) }, // overlaps ov-a
    ],
    computedTotalArea: 11200,
    officialTotalArea: 10000, // 12% > 1%
    traced: true,
    // missing tracingDisclosure!
  });
  assert.equal(broken.ok, false);
  const rules = new Set(broken.errors.map((e) => e.rule));
  assert.ok(rules.has('boundaries.invalid-geometry'));
  assert.ok(rules.has('boundaries.unintended-overlap'));
  assert.ok(rules.has('boundaries.area-tolerance'));
  assert.ok(rules.has('boundaries.tracing-disclosure'));
});

test('people & offices invariants: chronological plausibility, >105 yrs flag, and raw residential address block', () => {
  const clean = validatePersonInvariants({
    id: 'p1',
    name: 'Jane Example',
    born: '1890-03-14',
    died: '1965-08-01',
    candidacies: [{ date: '1921-05-24', contest: 'Belfast South' }],
    offices: [{ office: 'MP', start: '1921-06-07', end: '1945-06-14' }],
    notes: 'Born in County Down; served on Belfast Corporation.',
  });
  assert.equal(clean.ok, true, JSON.stringify(clean.errors));
  assert.equal(clean.warnings.length, 0);

  const broken = validatePersonInvariants({
    id: 'p2',
    name: 'Impossible Person',
    born: '1850-01-01',
    died: '1960-01-01', // 110 yrs -> warning
    candidacies: [
      { date: '1860-05-01', contest: 'Early Poll' }, // underage
      { date: '1965-05-01', contest: 'After Death' }, // after death
    ],
    offices: [
      { office: 'Senator', start: '1962-01-01', end: '1961-01-01' }, // after death + reversed
    ],
    address: '42 Malone Road, Belfast BT9 5BQ',
  });
  assert.equal(broken.ok, false);
  const errRules = new Set(broken.errors.map((e) => e.rule));
  const warnRules = new Set(broken.warnings.map((w) => w.rule));
  assert.ok(errRules.has('people.standing-underage'));
  assert.ok(errRules.has('people.standing-after-death'));
  assert.ok(errRules.has('people.office-order'));
  assert.ok(errRules.has('people.office-after-death'));
  assert.ok(errRules.has('people.residential-address'));
  assert.ok(warnRules.has('people.lifespan-over-105'));

  // Explicit permission allows residential address when intentionally retained
  const allowedAddr = validateDomainInvariants('people', {
    id: 'p3',
    name: 'Historical Return',
    born: '1880',
    died: '1940',
    address: '10 High Street',
    allowResidentialAddress: true,
  });
  assert.equal(allowedAddr.ok, true);
});
