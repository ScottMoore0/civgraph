import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWavePlan, computePriority, estimateEffort, formatWavePlanMarkdown, normalizeGaps } from '@civgraph/intake/gap-scheduler.mjs';

test('computePriority applies (gapsClosed * readerValue) / effortEstimate deterministically', () => {
  assert.equal(computePriority({ gapsClosed: 100, readerValue: 3, effortEstimate: 2 }), 150);
  assert.equal(computePriority({ gapsClosed: 10, readerValue: 2.5, effortEstimate: 5 }), 5);
  assert.equal(computePriority({ gapsClosed: 0, readerValue: 3, effortEstimate: 1 }), 0);
  assert.equal(computePriority({ gapsClosed: 10, readerValue: 1, effortEstimate: 0.01 }), 100); // effort floor 0.1
});

test('normalizeGaps handles array, { gaps }, and { byKind } inputs', () => {
  assert.equal(normalizeGaps([{ id: 'g1', count: 5 }]).length, 1);
  assert.equal(normalizeGaps({ gaps: [{ id: 'g1' }, { id: 'g2' }] }).length, 2);
  const byKind = normalizeGaps({ byKind: { election: 12, census: 4 } });
  assert.equal(byKind.length, 2);
  assert.equal(byKind[0]?.count, 12);
});

test('buildWavePlan ranks by priority, excludes live/private/Class-C/D sources, and never mutates inputs', () => {
  const gaps = {
    gaps: [
      { id: 'gap-ni-1920', domain: 'election', count: 40, readerValue: 3.0, sourceIds: ['ni-1920-gazette'] },
      { id: 'gap-census-1911', domain: 'census', count: 10, readerValue: 2.5, leadIds: ['pxstat:cso:c1911'] },
    ],
  };
  const sources = [
    {
      id: 'ni-1920-gazette',
      name: 'NI 1920 Gazette Returns',
      category: 'elections',
      rights: { class: 'public' },
      disclosure: 'named',
      stage: { reached: 'stored', extracted: 'none' },
      aka: { leads: ['site:already-covered.example'] },
    },
    {
      id: 'already-live',
      name: 'Already Live Source',
      category: 'elections',
      rights: { class: 'public' },
      stage: { reached: 'live', extracted: 'all' },
    },
    {
      id: 'private-never-show',
      name: 'Class C Private Source',
      category: 'reference',
      rights: { class: 'never-public' },
      disclosure: 'never',
      stage: { reached: 'stored', extracted: 'none' },
    },
    {
      id: 'personal-off-limits',
      name: 'Class D Personal',
      category: 'reference',
      rights: { class: 'personal' },
      stage: { reached: 'raw', extracted: 'none' },
    },
  ];
  const leads = [
    {
      id: 'pxstat:cso:c1911',
      title: 'CSO 1911 Census Table',
      kind: 'table',
      stage: '1-identified',
      rights: 'open-public',
      machineReadability: 'structured-api',
      gapCount: 10,
      promoted: false,
    },
    {
      id: 'site:already-covered.example',
      title: 'Covered by held source aka.leads',
      kind: 'site',
      stage: '1-identified',
      gapCount: 999,
      promoted: false,
    },
    {
      id: 'book:hard-scan',
      title: 'Scanned Print Almanac',
      kind: 'book',
      stage: '1-identified',
      rights: 'facts-only',
      machineReadability: 'scanned-image',
      gapCount: 5,
      promoted: false,
    },
  ];

  const snapshot = JSON.stringify({ gaps, sources, leads });
  const plan = buildWavePlan({ gaps, sources, leads, maxWaves: 2, waveSize: 2, generatedAt: '2027-01-01' });

  // Input immutability
  assert.equal(JSON.stringify({ gaps, sources, leads }), snapshot);

  // Class C/D, live, and aka-covered leads excluded
  const ids = plan.ranked.map((r) => r.id);
  assert.ok(!ids.includes('already-live'));
  assert.ok(!ids.includes('private-never-show'));
  assert.ok(!ids.includes('personal-off-limits'));
  assert.ok(!ids.includes('site:already-covered.example'));

  assert.equal(plan.totalCandidates, 3);
  assert.equal(plan.ranked[0]?.id, 'ni-1920-gazette');
  assert.equal(plan.ranked[1]?.id, 'pxstat:cso:c1911');
  assert.equal(plan.ranked[2]?.id, 'book:hard-scan');
  assert.equal(plan.waves.length, 2);
  assert.equal(plan.waves[0]?.items.length, 2);
  assert.equal(plan.waves[1]?.items.length, 1);

  const md = formatWavePlanMarkdown(plan);
  assert.match(md, /## Wave 1/);
  assert.match(md, /ni-1920-gazette/);
  assert.doesNotMatch(md, /private-never-show/);
  assert.ok(estimateEffort({ machineReadability: 'structured-api', held: true, stage: 'extracted' }) < estimateEffort({ machineReadability: 'print-only', held: false }));
});
