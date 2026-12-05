// New person ids start above every id ever issued (scripts/ingest/persons/person_id_issued.py).
// On 11 Nov 2026 the lifespans re-stamp gave 12 new people ids from 149598, the number after the
// highest live id, but 149598 and six more of those numbers were drop ids of earlier merges, served
// by D1's person_aliases as 301 redirects (149598 -> Roy Beggs, 68301). A new person must never
// take an address that used to mean someone else.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const REPO = new URL('../..', import.meta.url);

function runPython(t, code) {
  const python = process.env.CIVGRAPH_PYTHON || 'python';
  const res = spawnSync(python, ['-c', code], { encoding: 'utf8', cwd: REPO });
  if (res.error) {
    t.skip(`no python (${res.error.message})`);
    return null;
  }
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}

function highWater(t, registry, logs) {
  const dir = mkdtempSync(join(tmpdir(), 'person-id-issued-'));
  try {
    const regPath = join(dir, 'registry.json');
    writeFileSync(regPath, JSON.stringify(registry));
    const logPaths = Object.entries(logs).map(([name, text]) => {
      const p = join(dir, name);
      writeFileSync(p, text);
      return p;
    });
    logPaths.push(join(dir, 'missing.csv'));
    const code = [
      'import json, runpy',
      "m = runpy.run_path('scripts/ingest/persons/person_id_issued.py')",
      `reg = json.load(open(${JSON.stringify(regPath)}, encoding='utf-8'))`,
      `print(json.dumps(m['issued_high_water'](reg, ${JSON.stringify(logPaths)})))`,
    ].join('\n');
    return runPython(t, code);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the high-water mark counts live ids, mergedFrom, both merge logs and the recorded mark', (t) => {
  const entities = [
    { personId: 100, keyedBy: 'id' },
    { personId: 149597, keyedBy: 'src', mergedFrom: [149620] },
    { personId: 900081, keyedBy: 'registered' },
  ];
  // Live ids only.
  assert.equal(highWater(t, { entities: entities.slice(0, 1) }, {}), 100);
  // A survivor's mergedFrom counts.
  assert.equal(highWater(t, { entities }, {}), 149620);
  // A drop id in the merge log counts (the Roy Beggs case: 149598 was a redirect, 149714 the highest).
  const log = 'class,keep,drop,name\nWIKIPEDIA-BIOGRAPHY,68301,149598,Roy Beggs\nFORUM-DUPLICATE,149604,149714,Natural Law list\n';
  assert.equal(highWater(t, { entities }, { 'person_id_merges.csv': log }), 149714);
  // So does a keep id, and the confirmed-merges log.
  const confirmed = 'keep,drop,name\n149800,59262,X\n';
  assert.equal(highWater(t, { entities }, { 'person_id_merges.csv': log, 'person_id_confirmed_merges.csv': confirmed }), 149800);
  // The recorded mark outlives the merge log rows it came from.
  assert.equal(highWater(t, { idHighWater: 149900, entities }, {}), 149900);
  // Registered non-candidates (900001+) are a block of their own and never raise the mark.
  assert.equal(highWater(t, { entities: [{ personId: 900081, keyedBy: 'registered' }] }, {}), 0);
  assert.equal(highWater(t, { entities: [{ personId: 5, keyedBy: 'id', mergedFrom: [900005] }] }, { 'l.csv': 'keep,drop\n900001,900002\n,\n' }), 5);
  // Nothing at all.
  assert.equal(highWater(t, null, {}), 0);
});

test('the registry build allocates from the high-water mark and records it', () => {
  const src = readFileSync(new URL('scripts/ingest/persons/build_person_registry_v2.py', REPO), 'utf8');
  assert.match(src, /next_id = max\(next_id, prev_max \+ 1, issued \+ 1\)/);
  assert.match(src, /person_id_issued\.issued_high_water\(old_reg, \[/);
  assert.match(src, /'idHighWater': next_id - 1,/);
});

// A re-stamp with no input change is a no-op (5 Dec 2026). The registry build starts with no merges,
// so it met the same merged-away groups at every rebuild and issued each a new number above the mark:
// the same sixteen drop ids were renumbered every time (idHighWater 172902 -> 173018 -> ... -> 173072).
// A group whose evidence points to a survivor that absorbed a drop at the last build, in the drop's
// years, now takes that drop id back.
function drops(t, registry, log, calls) {
  const dir = mkdtempSync(join(tmpdir(), 'person-id-drops-'));
  try {
    const regPath = join(dir, 'registry.json');
    writeFileSync(regPath, JSON.stringify(registry));
    const logPath = join(dir, 'person_id_merges.csv');
    if (log !== null) writeFileSync(logPath, log);
    const code = [
      'import json, runpy',
      "m = runpy.run_path('scripts/ingest/persons/person_id_issued.py')",
      `reg = json.load(open(${JSON.stringify(regPath)}, encoding='utf-8'))`,
      `d = m['last_drops'](reg, ${JSON.stringify(logPath)})`,
      `calls = json.loads(${JSON.stringify(JSON.stringify(calls))})`,
      "out = {'drops': {str(k): [list(x) for x in v] for k, v in d.items()},",
      "       'years': [m['group_years'](ys) for ys in ([1973], [2011, 2001, 2005], [], [None, 1997])],",
      "       'back': [m['reclaim_drop'](c['prior'], c['years'], d, set(c['claimed'])) for c in calls]}",
      'print(json.dumps(out))',
    ].join('\n');
    return runPython(t, code);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a group merged away at the last build takes its drop id back; nothing else does', (t) => {
  const registry = {
    idHighWater: 173072,
    entities: [
      { personId: 19685, keyedBy: 'id', mergedFrom: [173069] },
      { personId: 100125, keyedBy: 'src', mergedFrom: [173059, 173070] },
      { personId: 100303, keyedBy: 'src' },
      { personId: 900081, keyedBy: 'registered', mergedFrom: [900082] },
    ],
  };
  const log = [
    'class,keep,drop,name,keep_years,drop_years,evidence',
    'STRAY-INTO-CURATED,19685,173069,Brian Brown,1973-2011,1973-1973,',
    'LGR-2014,100125,173059,Andrew Wilson,2014-2023,2001-2011,',
    'LGR-2014,100125,173070,Andrew Wilson,2014-2023,2011-2011,',
    // An older build's row: its drop is in no survivor's mergedFrom, so it is never handed back.
    'IE-EI-CROSSWALK,100303,129074,John McGuinness,1982-2024,,ie:2 = ei:5481 (retired 2026-11-12)',
    // A row whose keep is not the survivor holding the drop is not trusted either.
    'LGR-2014,100303,173070,Andrew Wilson,2014-2023,2011-2011,',
  ].join('\n') + '\n';
  const calls = [
    { prior: [19685], years: '1973-1973', claimed: [] },             // the stray, again: 173069
    { prior: [100125], years: '2011-2011', claimed: [] },            // the later Andrew Wilson half: 173070
    { prior: [100125], years: '2001-2011', claimed: [] },            // the earlier: 173059
    { prior: [100125], years: '2001-2011', claimed: [173059] },      // already handed out: none
    { prior: [19685], years: '1974-1974', claimed: [] },             // other years: a new id, as before
    { prior: [100303], years: '1982-2024', claimed: [] },            // a survivor with no drop of its own
    { prior: [], years: '1973-1973', claimed: [] },                   // evidence pointing nowhere
  ];
  const out = drops(t, registry, log, calls);
  if (out === null) return;
  assert.deepEqual(out.drops, { 19685: [[173069, '1973-1973']], 100125: [[173059, '2001-2011'], [173070, '2011-2011']] });
  assert.deepEqual(out.years, ['1973-1973', '2001-2011', 'None-None', '1997-1997']);
  assert.deepEqual(out.back, [173069, 173070, 173059, null, null, null, null]);
  // No merge log: nothing to take back.
  const none = drops(t, registry, null, [{ prior: [19685], years: '1973-1973', claimed: [] }]);
  assert.deepEqual(none.drops, {});
  assert.deepEqual(none.back, [null]);
});

test('the registry build takes a drop id back before it issues a new one', () => {
  const src = readFileSync(new URL('scripts/ingest/persons/build_person_registry_v2.py', REPO), 'utf8');
  assert.match(src, /drops = person_id_issued\.last_drops\(old_reg, os\.path\.join\(OUT, 'person_id_merges\.csv'\)\)/);
  const at = (re) => src.search(re);
  assert.ok(at(/person_id_issued\.reclaim_drop\(/) > 0);
  assert.ok(at(/person_id_issued\.reclaim_drop\(/) < at(/pid, disp = next_id, names\[0\]/), 'a drop is tried before a new id');
  assert.match(src, /if back in prev:/, 'a live id is never handed out as a drop');
});

// person_id_confirmed_merges.csv is left out of the first check: its keep and drop columns are
// the ids when each pair was confirmed, and merge_person_ids.py re-finds the pair by keep_keys and
// drop_keys, so a few of its drop ids (47167, 25276, ...) are live people today.
test('the committed registry: no live person holds an id the merge log gave away, and the mark covers every id', (t) => {
  const pers = new URL('data/elections/persons/', REPO);
  const reg = JSON.parse(readFileSync(new URL('person_registry.json', pers), 'utf8'));
  const drops = new Set();
  for (const file of ['person_id_merges.csv']) {
    const lines = readFileSync(new URL(file, pers), 'utf8').split(/\r?\n/).filter(Boolean);
    const head = lines[0].split(',');
    const di = head.indexOf('drop');
    for (const line of lines.slice(1)) drops.add(line.split(',')[di]);
  }
  const live = reg.entities.filter((e) => e.keyedBy !== 'registered');
  const reused = live.filter((e) => drops.has(String(e.personId))).map((e) => e.personId);
  assert.deepEqual(reused, [], 'live person ids that are also merged-away ids');
  const hw = highWater(t, reg, {});
  if (hw === null) return;
  assert.ok(typeof reg.idHighWater === 'number', 'the registry records idHighWater');
  assert.equal(reg.idHighWater, hw, 'idHighWater is the highest id the registry knows');
});

// A confirmed merge survives the next re-stamp (5 Dec 2026). A merge on a confirmed pair
// (person_id_confirmed_merges.csv) leaves the survivor holding both halves' source ids, so the next
// registry build joined the half straight back into it by a prior join: no merge, so no mergedFrom
// and no merge-log row. The second re-stamp after w41-offices-merges and w41-ni-merges deleted 66 log
// rows and their survivors' mergedFrom. Now the half is held back from the join and takes its drop id
// back, and the merge pass merges it again. held_back_drops picks the groups.
function heldBack(t, cases) {
  const code = [
    'import json, runpy',
    "m = runpy.run_path('scripts/ingest/persons/person_id_issued.py')",
    `cases = json.loads(${JSON.stringify(JSON.stringify(cases))})`,
    'out = []',
    'for c in cases:',
    '    claimed = set(c.get("claimed", []))',
    '    keep_years = {int(k): v for k, v in c["keepYears"].items()}',
    '    got = m["held_back_drops"]([(g, ys) for g, ys in c["groups"]], [tuple(d) for d in c["drops"]], keep_years, claimed)',
    '    out.append({"held": {g: d for g, d in sorted(got.items())}, "claimed": sorted(claimed)})',
    'print(json.dumps(out))',
  ].join('\n');
  return runPython(t, code);
}

test('held_back_drops: the halves a confirmed merge put into a survivor, each with its drop id', (t) => {
  const out = heldBack(t, [
    // Joan Burton: her 1991 Mulhuddart row lies inside her own 1989-2020, so it goes to the drop only
    // because the drop needs it to span 1991-1991; the lead keeps 100702.
    { groups: [['ei:3781', [1989, 1992, 2020]], ['ie:8944', [1991]]], drops: [[129739, '1991-1991']], keepYears: { 129739: '1989-2020' } },
    // James Mark: the 1923-1926 half is two groups (J. Mark| 1923, James Mark|UUP 1926); both are held.
    { groups: [['James Mark|', [1929, 1932, 1938]], ['James Mark|UUP', [1926]], ['J. Mark|', [1923]]], drops: [[141251, '1923-1926']], keepYears: { 141251: '1929-1938' } },
    // Walter A Elliott: the drop (1949-1958, four rows) is the larger group, the survivor one row of 1961.
    { groups: [['Walter A Elliott|UUP', [1949, 1952, 1955, 1958]], ['Walter A Elliott|', [1961]]], drops: [[134027, '1949-1958']], keepYears: { 134027: '1961-1961' } },
    // No set of groups spans the drop's years (the half has gained a row): not held, the gate reports it.
    { groups: [['a', [1961, 1962]], ['b', [1959, 1964]]], drops: [[149473, '1959-1959']], keepYears: { 149473: '1961-1962' } },
    // One group only, or a drop already held elsewhere: nothing held; a group is always left.
    { groups: [['a', [1991]]], drops: [[129739, '1991-1991']], keepYears: { 129739: '1989-2020' } },
    { groups: [['a', [1989, 2020]], ['b', [1991]]], drops: [[129739, '1991-1991']], keepYears: { 129739: '1989-2020' }, claimed: [129739] },
    // Two drops of one survivor (both Andrew Wilson halves), each to its own group.
    { groups: [['ei:9', [2014, 2019, 2023]], ['dc:1', [2001, 2005, 2011]], ['dc:2', [2011]]], drops: [[173059, '2001-2011'], [173070, '2011-2011']], keepYears: { 173059: '2014-2023', 173070: '2014-2023' } },
    // No years recorded for the drop: not held.
    { groups: [['a', [1990]], ['b', [1985]]], drops: [[5, '']], keepYears: {} },
  ]);
  if (out === null) return;
  assert.deepEqual(out.map((o) => o.held), [
    { 'ie:8944': 129739 },
    { 'J. Mark|': 141251, 'James Mark|UUP': 141251 },
    { 'Walter A Elliott|UUP': 134027 },
    {},
    {},
    {},
    { 'dc:1': 173059, 'dc:2': 173070 },
    {},
  ]);
  assert.deepEqual(out[0].claimed, [129739]);
  assert.deepEqual(out[5].claimed, [129739], 'claimed is left as it was');
});

test('keep_years_of_drops reads the survivor years the merge log recorded, first row of a drop', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'person-id-keep-years-'));
  try {
    const logPath = join(dir, 'person_id_merges.csv');
    writeFileSync(logPath, 'class,keep,drop,name,keep_years,drop_years,evidence\nX,100702,129739,Joan Burton,1989-2020,1991-1991,\nY,1,129739,Other,1-2,3-4,\nZ,5,abc,Bad,1-2,3-4,\n');
    const code = [
      'import json, runpy',
      "m = runpy.run_path('scripts/ingest/persons/person_id_issued.py')",
      `print(json.dumps([m['keep_years_of_drops'](${JSON.stringify(logPath)}), m['keep_years_of_drops'](${JSON.stringify(join(dir, 'missing.csv'))})]))`,
    ].join('\n');
    const out = runPython(t, code);
    if (out === null) return;
    assert.deepEqual(out, [{ 129739: '1989-2020' }, {}]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the registry build holds a merged-away half back from its survivor\'s prior join', () => {
  const src = readFileSync(new URL('scripts/ingest/persons/build_person_registry_v2.py', REPO), 'utf8');
  const at = (re) => src.search(re);
  assert.ok(at(/person_id_issued\.held_back_drops\(/) > 0, 'the prior-join loop asks held_back_drops');
  assert.ok(at(/person_id_issued\.held_back_drops\(/) < at(/lead = keys\[0\]\n\s+contests = \{r\['key'\] for r in merged\[lead\]\}/),
    'before it picks the lead and joins');
  assert.match(src, /keys = \[k for k in keys if k not in held\]/, 'a held group is not joined');
  assert.match(src, /if k in held_back:\s+# a half the last build merged away/, 'a held group claims no prior id by evidence');
  assert.match(src, /back = held_back\.get\(k\)/, 'a held group takes its drop id');
  assert.match(src, /seen_pid = \[\], 0, 0, set\(by_evidence\.values\(\)\) \| set\(held_back\.values\(\)\)|set\(by_evidence\.values\(\)\) \| set\(held_back\.values\(\)\)/);
});

// The invariant the second re-stamp broke: every drop a survivor's mergedFrom names has its merge-log
// row, with that survivor as keep, so it redirects (D1 person_merges, the Browse aliases).
test('the committed registry: every id in a survivor\'s mergedFrom has its merge-log row with that keep', () => {
  const pers = new URL('data/elections/persons/', REPO);
  const reg = JSON.parse(readFileSync(new URL('person_registry.json', pers), 'utf8'));
  const lines = readFileSync(new URL('person_id_merges.csv', pers), 'utf8').split(/\r?\n/).filter(Boolean);
  const head = lines[0].split(',');
  const ki = head.indexOf('keep');
  const di = head.indexOf('drop');
  const keepOf = new Map();
  for (const line of lines.slice(1)) {
    const cells = line.split(',');
    if (!keepOf.has(cells[di])) keepOf.set(cells[di], cells[ki]);
  }
  const missing = [];
  for (const e of reg.entities) {
    for (const d of e.mergedFrom || []) {
      if (keepOf.get(String(d)) !== String(e.personId)) missing.push(`${d} -> ${e.personId}`);
    }
  }
  assert.deepEqual(missing, []);
});
