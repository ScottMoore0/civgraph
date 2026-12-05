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
