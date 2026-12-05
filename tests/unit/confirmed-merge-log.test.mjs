// Every id a confirmed merge retired is in the merge log and its survivor's mergedFrom (w42-merge-log,
// owner approval 5 Dec 2026, item 22). 4,185 such ids had neither, lost by re-stamps before
// w41-restamp-merges; they still answered through person_id_confirmed_merges.csv. The merge pass now
// writes them back at every re-stamp (confirmed_merge_log.restore), where they already answered, and the
// persons step fails when one is missing (published_person_ids.check_files).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { differences } from '../../scripts/ingest/persons/verify-person-redirects.mjs';

const REPO = new URL('../../', import.meta.url);
const at = (file) => new URL(`data/elections/persons/${file}`, REPO);

function py(t, fn, args) {
  const code = [
    'import json, sys',
    "sys.path.insert(0, 'scripts/ingest/persons')",
    'import confirmed_merge_log as m',
    'a = json.loads(sys.argv[1])',
    "ents = {int(k): v for k, v in a['ents'].items()}",
    `out = m.${fn}(ents, a['confirmed'], a['log'], a.get('other', []))`,
    "print(json.dumps({'out': out, 'ents': {str(k): v.get('mergedFrom') for k, v in ents.items()}}))",
  ].join('\n');
  const res = spawnSync(process.env.CIVGRAPH_PYTHON || 'python', ['-c', code, JSON.stringify(args)], { encoding: 'utf8', cwd: REPO });
  if (res.error) {
    t.skip(`no python (${res.error.message})`);
    return null;
  }
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}

const ents = {
  10: { personId: 10, displayName: 'Keeper' },
  20: { personId: 20, displayName: 'Other', mergedFrom: [21] },
  30: { personId: 30, displayName: 'Live drop' },
};
const confirmed = [
  { keep: '10', drop: '11', name: 'A', keep_years: '1990-2000', drop_years: '2005-2005', article: 'A (politician)', evidence_keep: 'k', evidence_drop: 'd' },
  { keep: '10', drop: '11', name: 'A', keep_years: '', drop_years: '' },
  { keep: '11', drop: '12', name: 'A' }, // a chain: 12 -> 11 -> 10
  { keep: '20', drop: '21', name: 'B' }, // already in a mergedFrom
  { keep: '10', drop: '30', name: 'C' }, // a live person: left alone
  { keep: '99', drop: '40', name: 'D' }, // leads to no person
  { keep: '10', drop: '13', name: 'E' }, // already logged
  { keep: '20', drop: '14', name: 'F' }, // restorable on its own (CML-02)
];
const log = [{ class: 'SAME-SEAT-SEQUENCE', keep: '10', drop: '13' }];

test('CML-01 restore: each lost confirmed drop gets a row and its survivor mergedFrom, where it already answers', (t) => {
  const got = py(t, 'restore', { ents, confirmed: confirmed.slice(0, 7), log });
  if (!got) return;
  const [rows, left] = got.out;
  assert.deepEqual(rows.map((r) => [r.class, r.keep, r.drop, r.keep_years, r.drop_years]), [
    ['CONFIRMED-REDIRECT', 10, 11, '', ''],
    ['CONFIRMED-REDIRECT', 10, 12, '', ''],
  ]);
  assert.match(rows[0].evidence, /^person_id_confirmed_merges\.csv \(10 \+ 11, years 1990-2000 \/ 2005-2005\); A \(politician\): k \/ d$/);
  assert.deepEqual(left, [[40, 'its confirmed row leads to no person']]);
  assert.deepEqual(got.ents['10'], [11, 12]);
  assert.deepEqual(got.ents['20'], [21]);
});

test('CML-02 restore leaves alone a drop the readers do not agree on', (t) => {
  const got = py(t, 'restore', { ents, confirmed: [confirmed[7]], log: [], other: [] });
  if (!got) return;
  assert.deepEqual(got.out[0].map((r) => [r.keep, r.drop]), [[20, 14]], 'a drop the readers agree on is restored');
  const split = py(t, 'restore', { ents: { ...ents, 50: { personId: 50 } }, confirmed: [{ keep: '15', drop: '16' }, { keep: '20', drop: '15' }], log: [{ keep: '50', drop: '15' }] });
  if (!split) return;
  // 16 -> 15: the confirmed file sends 15 to 20, the log (read first by the votes reader) to 50.
  assert.deepEqual(split.out[1].map((x) => x[0]), [16]);
  assert.match(split.out[1][0][1], /the readers disagree/);
});

test('CML-03 unlogged: the gate names a lost confirmed drop and a restored row whose mergedFrom is gone', (t) => {
  const got = py(t, 'unlogged', { ents, confirmed: confirmed.slice(0, 3), log: [{ class: 'CONFIRMED-REDIRECT', keep: '10', drop: '12' }] });
  if (!got) return;
  assert.deepEqual(got.out, [
    'person 11: confirmed merge unlogged: merged into 10 (person_id_confirmed_merges.csv) but in no merge-log row or mergedFrom',
    'person 12: confirmed merge unlogged: its CONFIRMED-REDIRECT row and its mergedFrom disagree',
  ]);
});

test('CML-04 the data: every confirmed drop that is no person is in the merge log (and a mergedFrom, but for a crosswalk row)', () => {
  const rows = (file) => {
    const [header, ...lines] = readFileSync(at(file), 'utf8').split(/\r?\n/).filter(Boolean);
    const cols = header.split(',');
    return lines.map((line) => { const v = line.split(','); return { cls: v[cols.indexOf('class')], keep: v[cols.indexOf('keep')], drop: v[cols.indexOf('drop')] }; });
  };
  const { entities } = JSON.parse(readFileSync(at('person_registry.json'), 'utf8'));
  const live = new Set(entities.map((e) => String(e.personId)));
  const absorbed = new Set(entities.flatMap((e) => (e.mergedFrom || []).map(String)));
  // A drop a crosswalk row logs (IE-EI-CROSSWALK, 132378 Thomas Brennan) is in the log only, as every
  // crosswalk redirect is (merge_person_ids.crosswalk_redirects); a restored row has its mergedFrom too.
  const logged = new Map(rows('person_id_merges.csv').map((r) => [r.drop, r.cls]));
  const lost = [...new Set(rows('person_id_confirmed_merges.csv').map((r) => r.drop))]
    .filter((d) => /^\d+$/.test(d) && !live.has(d) && !(logged.has(d) && (absorbed.has(d) || logged.get(d) === 'IE-EI-CROSSWALK')));
  assert.deepEqual(lost, []);
});

test('CML-05 the merge pass restores before it writes the registry, and the gate runs the check', () => {
  const merge = readFileSync(new URL('scripts/ingest/persons/merge_person_ids.py', REPO), 'utf8');
  const restore = merge.indexOf('confirmed_merge_log.restore(');
  assert.ok(restore > 0, 'merge_person_ids.py calls confirmed_merge_log.restore');
  assert.ok(restore < merge.indexOf('write_json_retrying(REG, reg)'), 'before the registry is written');
  assert.ok(restore < merge.indexOf('carried_rows(list(csv.DictReader(fh)), merges, ents)'), 'before the prior rows are carried');
  const gate = readFileSync(new URL('scripts/ingest/persons/published_person_ids.py', REPO), 'utf8');
  assert.match(gate, /fails \+= unlogged/);
  const audit = readFileSync(new URL('scripts/ingest/persons/audit_person_ids.py', REPO), 'utf8');
  assert.match(audit, /CONFIRMED MERGES MISSING FROM THE MERGE LOG/);
});

test('CML-06 verify-person-redirects: an answer that changes under any reader is a difference', () => {
  const a = { ids: ['1', '2'], readers: { loader: { 1: '5', 2: null }, votes: { 1: '5', 2: '6' } } };
  const b = { ids: ['1', '2', '3'], readers: { loader: { 1: '5', 2: null, 3: '7' }, votes: { 1: '8', 2: '6', 3: null } } };
  assert.deepEqual(differences(a, b), ['loader 3: null -> 7', 'votes 1: 5 -> 8']);
});
