// The re-stamp's gate on published person ids (scripts/ingest/persons/published_person_ids.py, run by
// audit_person_ids.py at the end of the persons step). On 5 Dec 2026 w41-missing-rounds' new 1920 rows took
// the curated ids 43948 (Samuel Stevenson) and 52824 (Robert Mitchell) by name. Both had published pages:
// the 1996 Forum candidates of those names, stamped from the Forum file's own person ids and never registry
// persons. The persons step still printed PERSON IDS OK. The gate fails that, and lets the legitimate moves
// through: merges with their redirects, a label fill declared in label-blanked-identity-keys.csv, a rename,
// and the drop ids a re-stamp takes back.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const REPO = new URL('../..', import.meta.url);

/** Run published_person_ids.failures on these inputs and return its lines (null when python is missing). */
function gate(t, { before, after, published, drops = {}, publishedAs = {}, mergedInto = {}, curated = {} }) {
  const python = process.env.CIVGRAPH_PYTHON || 'python';
  const code = [
    'import json, sys',
    "sys.path.insert(0, 'scripts/ingest/persons')",
    'import published_person_ids as m',
    'a = json.loads(sys.argv[1])',
    "drops = {int(k): [tuple(x) for x in v] for k, v in a['drops'].items()}",
    "print(json.dumps(m.failures(a['before'], a['after'], a['published'], drops, a['publishedAs'], a['mergedInto'], a['curated'])))",
  ].join('\n');
  const res = spawnSync(python, ['-c', code, JSON.stringify({ before, after, published, drops, publishedAs, mergedInto, curated })], { encoding: 'utf8', cwd: REPO });
  if (res.error) {
    t.skip(`no python (${res.error.message})`);
    return null;
  }
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

const person = (personId, displayName, extra = {}) => ({
  personId, displayName, keyedBy: 'name', matchKeys: [displayName.toLowerCase()], sourceIds: [], sourcePersonIds: [],
  officialPersonIds: [], candidacies: 1, firstYear: 1920, lastYear: 1920, bodies: ['local-government'], ...extra,
});

test('a published id the registry never held, taken by name for another man, fails, naming the id and both identities', (t) => {
  // 43948: the 1996 Forum Samuel Stevenson, a page from the Forum file's own person id.
  const before = { entities: [person(9619, 'Robert James Mitchell', { keyedBy: 'id', sourceIds: ['9619'], firstYear: 1961, lastYear: 1993 })] };
  const after = { entities: [...before.entities, person(43948, 'Samuel Stevenson', { candidacies: 2 })] };
  const lines = gate(t, {
    before, after, published: ['9619', '43948'],
    publishedAs: { 43948: ['name-samuel-stevenson', 'samuel-stevenson'] },
    curated: { 43948: { canonicalName: 'Samuel Stevenson', history: [{ date: '1996-05-30', body: 'forum' }] } },
  });
  if (lines === null) return;
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^person 43948: revived: not a person of the registry: its page came from a source's own person id \("Samuel Stevenson", forum 1996\), published at name-samuel-stevenson, samuel-stevenson; the re-stamp gives it to "Samuel Stevenson" \(1920-1920; local-government; keyed by name; 2 candidacies\)$/);
});

test('a published id merged away at the last build and revived fails; one never published passes', (t) => {
  const before = { entities: [person(9619, 'Robert James Mitchell', { keyedBy: 'id', sourceIds: ['9619'], mergedFrom: [52824] })] };
  const after = { entities: [person(9619, 'Robert James Mitchell', { keyedBy: 'id', sourceIds: ['9619'] }), person(52824, 'Robert Mitchell'), person(173100, 'John Smith')] };
  const lines = gate(t, { before, after, published: ['9619', '52824'] });
  if (lines === null) return;
  assert.deepEqual(lines.map((l) => l.split(':').slice(0, 2).join(':')), ['person 52824: revived']);
  assert.match(lines[0], /merged into 9619 at the last build \(a redirect\)/);
  // The same through the confirmed-merges log alone.
  const viaLog = gate(t, { before: { entities: [] }, after: { entities: [person(52824, 'Robert Mitchell')] }, published: ['52824'], mergedInto: { 52824: '9619' } });
  assert.match(viaLog[0], /^person 52824: revived: merged into 9619/);
});

test('a published id carried to a group with no identity evidence in common fails', (t) => {
  const before = { entities: [person(110001, 'Mary Kelly', { keyedBy: 'src', sourcePersonIds: ['ei:12'], firstYear: 1985, lastYear: 1999 })] };
  const after = { entities: [person(110001, 'Thomas Walsh', { keyedBy: 'id', sourceIds: ['T1'] })] };
  const lines = gate(t, { before, after, published: ['110001'] });
  if (lines === null) return;
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^person 110001: re-attached: published as "Mary Kelly" \(1985-1999; local-government; keyed by src; 1 candidacies\), now "Thomas Walsh" .*no match key, candidate id, source or official person id in common$/);
});

test('merges, a declared label fill, a rename, new rows, registered persons and drop ids taken back pass', (t) => {
  const before = {
    entities: [
      person(100125, 'Andrew Wilson', { keyedBy: 'src', sourcePersonIds: ['ei:9'], mergedFrom: [173059] }),
      person(104503, 'John Maginnis', { keyedBy: 'id', sourceIds: ['JM1959'] }),
      person(105598, 'John Maginnis', { keyedBy: 'id', sourceIds: ['JM1964'] }),
      // a label fill: the declared identity key (label-blanked-identity-keys.csv) is the person's candidate id
      person(140001, 'W. Porter', { keyedBy: 'id', sourceIds: ['ot0:newcastle:porter'] }),
      person(15000, 'Sean Tubridy', { keyedBy: 'id', sourceIds: ['15000'] }),
      person(900081, 'A Registered Man', { keyedBy: 'registered' }),
    ],
  };
  const after = {
    entities: [
      // the drop 173059 taken back by the same group (person_id_issued.reclaim_drop)
      person(100125, 'Andrew Wilson', { keyedBy: 'src', sourcePersonIds: ['ei:9'], mergedFrom: [173059] }),
      person(173059, 'Andrew Wilson', { sourceIds: ['AW2001'] }),
      // an approved merge: 105598 is merged into 104503 and redirects (no person after); the kept one gains keys
      person(104503, 'John Maginnis', { keyedBy: 'id', sourceIds: ['JM1959', 'JM1964'], mergedFrom: [105598] }),
      // the label fill adds rows under the declared key
      person(140001, 'W. Porter', { keyedBy: 'id', sourceIds: ['ot0:newcastle:porter'], candidacies: 3 }),
      // a rename (display-names.csv) keeps the candidate id
      person(15000, 'Seán Tubridy', { keyedBy: 'id', sourceIds: ['15000'], matchKeys: ['sean tubridy'] }),
      // a registered person and a new person are outside the gate
      person(900081, 'Another Name', { keyedBy: 'registered' }),
      person(173200, 'New Man'),
    ],
  };
  const lines = gate(t, {
    before, after, published: ['100125', '104503', '105598', '140001', '15000', '900081', '173059'],
    drops: { 100125: [[173059, '2001-2011']] },
  });
  if (lines === null) return;
  assert.deepEqual(lines, []);
});

test('the persons step runs the gate: the registry build snapshots the registry and merge log, the audit fails on a line', () => {
  const read = (p) => readFileSync(new URL(p, REPO), 'utf8');
  const build = read('scripts/ingest/persons/build_person_registry_v2.py');
  assert.match(build, /shutil\.copyfile\(REG, os\.path\.join\(snap, 'person_registry\.before\.json'\)\)/);
  assert.match(build, /shutil\.copyfile\(merges_log, os\.path\.join\(snap, 'person_id_merges\.before\.csv'\)\)/);
  const audit = read('scripts/ingest/persons/audit_person_ids.py');
  assert.match(audit, /published_person_ids\.check_files\(REPO\)/);
  assert.match(audit, /sys\.exit\(1\)/);
});

// A published id that redirected keeps redirecting (5 Dec 2026). The second re-stamp after
// w41-offices-merges and w41-ni-merges deleted the merge-log rows of 66 confirmed merges and the
// survivors' mergedFrom; the ids kept their identities, so the gate above said OK.
function lost(t, { before, after, published, logBefore = [], logAfter = [], apart = [] }) {
  const python = process.env.CIVGRAPH_PYTHON || 'python';
  const code = [
    'import json, sys',
    "sys.path.insert(0, 'scripts/ingest/persons')",
    'import published_person_ids as m',
    'a = json.loads(sys.argv[1])',
    "rules = [(frozenset(x), frozenset(y)) for x, y in a['apart']]",
    "print(json.dumps(m.lost_redirects(a['before'], a['after'], a['published'], a['logBefore'], a['logAfter'], rules)))",
  ].join('\n');
  const res = spawnSync(python, ['-c', code, JSON.stringify({ before, after, published, logBefore, logAfter, apart })], { encoding: 'utf8', cwd: REPO });
  if (res.error) {
    t.skip(`no python (${res.error.message})`);
    return null;
  }
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

const row = (keep, drop) => ({ class: 'SAME-SEAT-SEQUENCE', keep: String(keep), drop: String(drop) });
// Leslie Stewart: 149473 (Victoria 1959) merged into 104753 by w41-ni-merges and published as a redirect.
const keeper = (extra = {}) => person(104753, 'Leslie Stewart', { keyedBy: 'id', sourceIds: ['Leslie Stewart|UUP', 'Leslie Stewart|'], ...extra });

test('a published redirect whose merge-log row and mergedFrom a re-stamp drops fails, naming both', (t) => {
  const lines = lost(t, {
    before: { entities: [keeper({ mergedFrom: [149473] })] },
    after: { entities: [keeper()] },
    published: ['104753', '149473'],
    logBefore: [row(104753, 149473)],
    logAfter: [],
  });
  if (lines === null) return;
  assert.deepEqual(lines, [
    'person 149473: redirect lost: its merge-log row (into 104753) is gone from person_id_merges.csv',
    'person 149473: redirect lost: no longer in the mergedFrom of 104753 or of any person',
  ]);
});

test('a published redirect revived as a person of its own fails unless person_id_kept_apart.csv holds the split', (t) => {
  const before = { entities: [keeper({ mergedFrom: [149473] })] };
  const after = { entities: [person(104753, 'Leslie Stewart', { keyedBy: 'id', sourceIds: ['Leslie Stewart|UUP'] }),
    person(149473, 'Leslie Stewart', { keyedBy: 'id', sourceIds: ['Leslie Stewart|'] })] };
  const args = { before, after, published: ['149473'], logBefore: [row(104753, 149473)], logAfter: [] };
  const lines = lost(t, args);
  if (lines === null) return;
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^person 149473: redirect lost: merged into 104753 before the re-stamp, now a person of its own, "Leslie Stewart"/);
  assert.deepEqual(lost(t, { ...args, apart: [[['Leslie Stewart|UUP'], ['Leslie Stewart|']]] }), []);
});

test('redirects a re-stamp keeps, moves to a later survivor or never had pass; unpublished ids are not checked', (t) => {
  const before = { entities: [keeper({ mergedFrom: [149473] }), person(100702, 'Joan Burton', { keyedBy: 'src', sourcePersonIds: ['ei:3781'] })] };
  // Kept as it was.
  assert.deepEqual(lost(t, { before, after: before, published: ['149473', '129739'], logBefore: [row(104753, 149473), row(100702, 129739)], logAfter: [row(104753, 149473), row(100702, 129739)] }), []);
  // The survivor merged on into another person: the row and mergedFrom follow it, and the id still leads to a person.
  const after = { entities: [person(100702, 'Joan Burton', { keyedBy: 'src', sourcePersonIds: ['ei:3781'] }),
    person(9000, 'Leslie Stewart', { mergedFrom: [104753, 149473] })] };
  assert.deepEqual(lost(t, { before, after, published: ['149473', '104753'], logBefore: [row(104753, 149473)], logAfter: [row(9000, 104753), row(9000, 149473)] }), []);
  // An id never published, or published as a person and merged now, is outside this check.
  assert.deepEqual(lost(t, { before, after: { entities: [keeper()] }, published: ['104753'], logBefore: [row(104753, 149473)], logAfter: [] }), []);
  // A log row whose keep leads nowhere fails.
  const nowhere = lost(t, { before, after: { entities: [person(100702, 'Joan Burton')] }, published: ['129739'], logBefore: [row(100702, 129739)], logAfter: [row(555, 129739)] });
  assert.deepEqual(nowhere, ['person 129739: redirect lost: its merge-log row and mergedFrom lead to no person']);
});

test('the persons step checks lost redirects against the merge log before and after the re-stamp', () => {
  const src = readFileSync(new URL('scripts/ingest/persons/published_person_ids.py', REPO), 'utf8');
  assert.match(src, /fails \+= lost_redirects\(before, after, ids, _rows\(os\.path\.join\(snap, 'person_id_merges\.before\.csv'\)\),\s+_rows\(os\.path\.join\(pers, 'person_id_merges\.csv'\)\), kept_apart\.load\(\)\)/);
  const audit = readFileSync(new URL('scripts/ingest/persons/audit_person_ids.py', REPO), 'utf8');
  assert.match(audit, /PUBLISHED PERSON ID REDIRECTS LOST/);
});
