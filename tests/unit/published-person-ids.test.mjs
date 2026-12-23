// The re-stamp's gate on published person ids (scripts/ingest/persons/published_person_ids.py, run by
// audit_person_ids.py at the end of the persons step). On 5 Dec 2026 w41-missing-rounds' new 1920 rows took
// the curated ids 43948 (Samuel Stevenson) and 52824 (Robert Mitchell) by name. Both had published pages:
// the 1996 Forum candidates of those names, stamped from the Forum file's own person ids and never registry
// persons. The persons step still printed PERSON IDS OK. The gate fails that, and lets the legitimate moves
// through: merges with their redirects, a label fill declared in label-blanked-identity-keys.csv, a rename,
// and the drop ids a re-stamp takes back.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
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

/** Run published_person_ids.passed_on on two registries (null when python is missing). */
function passedOn(t, before, after, published) {
  const code = [
    'import json, sys',
    "sys.path.insert(0, 'scripts/ingest/persons')",
    'import published_person_ids as m',
    'a = json.loads(sys.argv[1])',
    "print(json.dumps(m.passed_on({'entities': a['before']}, {'entities': a['after']}, a['published'], 'as published')))",
  ].join('\n');
  const res = spawnSync(process.env.CIVGRAPH_PYTHON || 'python', ['-c', code, JSON.stringify({ before, after, published })], { encoding: 'utf8', cwd: REPO });
  if (res.error) {
    t.skip(`no python (${res.error.message})`);
    return null;
  }
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

test('Reilly: a published id that passes to another man of the same name fails, naming both and who has its ids', (t) => {
  // 106529: the Sinn Fein candidate for Erne West in 1985; the Cavan councillor of 1955 and 1960 took his id.
  const candidate = (/** @type {number} */ id) => person(id, 'Patrick Reilly', { keyedBy: 'id', sourceIds: ['T1320088750'], firstYear: 1985, lastYear: 1985 });
  const councillor = (/** @type {number} */ id) => person(id, 'Patrick Reilly', { keyedBy: 'id', sourceIds: ['Patrick Reilly||Ballyjamesduff 1955-1960'], bodies: ['ireland-local'], firstYear: 1955, lastYear: 1960 });
  const live = [candidate(106529)];
  const wrong = [councillor(106529), candidate(179980)];
  const lines = passedOn(t, live, wrong, ['106529']);
  if (lines === null) return;
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^person 106529: passed to another person: as published "Patrick Reilly" \(1985-1985; .*now "Patrick Reilly" \(1955-1960; ireland-local; .*its own ids are with 179980 "Patrick Reilly" \(1985-1985/);
  // The name alone satisfies the older check, and so does a "before" in which the two were joined: hence the published registry.
  assert.deepEqual(gate(t, { before: { entities: live }, after: { entities: wrong }, published: ['106529'] }), []);
  const joined = [person(106529, 'Patrick Reilly', { keyedBy: 'id', sourceIds: ['Patrick Reilly||Ballyjamesduff 1955-1960', 'T1320088750'] })];
  assert.deepEqual(passedOn(t, joined, wrong, ['106529']), []);
  // Put right: the candidate keeps the id, the councillor has the new one.
  assert.deepEqual(passedOn(t, live, [candidate(106529), councillor(179980)], ['106529']), []);
  assert.deepEqual(passedOn(t, live, wrong, []), [], 'an id never published is not checked');
});

test('a published id passes nothing on when a split leaves it a key, a source renumbers, or only a name knew it', (t) => {
  const two = person(1001, 'John Smith', { sourcePersonIds: ['ei:1', 'ei:2'] });
  const split = passedOn(t, [two], [person(1001, 'John Smith', { sourcePersonIds: ['ei:1'] }), person(1002, 'John Smith', { sourcePersonIds: ['ei:2'] })], ['1001']);
  if (split === null) return;
  assert.deepEqual(split, []);
  assert.deepEqual(passedOn(t, [person(1001, 'John Smith', { sourceIds: ['T1'] })], [person(1001, 'John Smith', { sourceIds: ['T9'] })], ['1001']), []);
  assert.deepEqual(passedOn(t, [person(1001, 'John Smith')], [person(1001, 'John Smith', { sourceIds: ['T1'] })], ['1001']), []);
  assert.equal(passedOn(t, [person(1001, 'John Smith', { sourcePersonIds: ['ei:1'] })], [person(1001, 'John Smith'), person(1002, 'Jack Smith', { sourcePersonIds: ['ei:1'] })], ['1001'])?.length, 1);
});

test('the persons step compares with the registry before the re-stamp and with the published one, and says when it cannot', () => {
  const src = readFileSync(new URL('scripts/ingest/persons/published_person_ids.py', REPO), 'utf8');
  const body = src.slice(src.indexOf('def check_files('));
  assert.match(body, /passed_on\(before, after, ids, 'before the re-stamp'\)/);
  assert.match(body, /passed_on\(live, after, ids, /);
  assert.match(body, /not compared with the published registry/);
  assert.match(src, /PUBLISHED_REFS = \('origin\/main', 'main'\)/);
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
  assert.match(build, /published_person_ids\.snapshot_before\(os\.path\.join\(REPO, 'tmp', 'persons'\), REG,\s+os\.path\.join\(OUT, 'person_id_merges\.csv'\)\)/);
  const gateSrc = read('scripts/ingest/persons/published_person_ids.py');
  assert.match(gateSrc, /shutil\.copyfile\(registry, before\)/);
  assert.match(gateSrc, /shutil\.copyfile\(merges_log, log_before\)/);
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

// A published person a re-stamp retires (6 Dec 2026). In wave 43's first pass the new "Joseph Lynn|" rows
// grouped with published 146434's 1946 row, the registry build joined the group to 108284 (Moyle 1973) and
// kept that id, and 146434 vanished with no merge-log row; the persons step said OK and only records:check,
// a full records build later, caught it. And George Proctor's 140907 was merged into 140906 by the merge
// pass (SAME-SEAT-SEQUENCE, after a label fill gave both rows one party): name, seat and party alone.
function retired(t, { before, after, published, confirmed = [], log = [], paged = [] }) {
  const python = process.env.CIVGRAPH_PYTHON || 'python';
  const code = [
    'import json, sys',
    "sys.path.insert(0, 'scripts/ingest/persons')",
    'import published_person_ids as m',
    'a = json.loads(sys.argv[1])',
    "print(json.dumps(m.retired(a['before'], a['after'], a['published'], a['confirmed'], a['log'], a['paged'])))",
  ].join('\n');
  const res = spawnSync(python, ['-c', code, JSON.stringify({ before, after, published, confirmed, log, paged })], { encoding: 'utf8', cwd: REPO });
  if (res.error) {
    t.skip(`no python (${res.error.message})`);
    return null;
  }
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

const council = (personId, displayName, keys, extra = {}) => person(personId, displayName, {
  keyedBy: 'id', sourceIds: keys, matchKeys: [displayName.toLowerCase()], ...extra,
});
const logRow = (cls, keep, drop) => ({ class: cls, keep: String(keep), drop: String(drop) });
const confirmedRow = (keep, drop) => ({ keep: String(keep), drop: String(drop) });

test('Lynn: a published person whose rows join another person with no merge-log row fails, naming where its candidacies went', (t) => {
  const before = { entities: [
    council(146434, 'Joseph Lynn', ['Joseph Lynn|'], { firstYear: 1946, lastYear: 1946, bodies: ['ballycastle-rural-district-council'] }),
    council(108284, 'Joseph Lynn', ['T471585160'], { firstYear: 1973, lastYear: 1973, bodies: ['moyle-district-council'] }),
  ] };
  const after = { entities: [
    council(108284, 'Joseph Lynn', ['T471585160', 'Joseph Lynn|'], { firstYear: 1946, lastYear: 1973, candidacies: 4,
      bodies: ['ballycastle-rural-district-council', 'moyle-district-council'] }),
  ] };
  const lines = retired(t, { before, after, published: ['146434', '108284'] });
  if (lines === null) return;
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^person 146434: retired with no redirect: published as "Joseph Lynn" \(1946-1946; ballycastle-rural-district-council; keyed by id; 1 candidacies\); its candidacies went to 108284 "Joseph Lynn" \(1946-1973; /);
  // In a survivor's mergedFrom with no merge-log row is still no redirect: the loader reads only the merge files.
  after.entities[0].mergedFrom = [146434];
  const viaMergedFrom = retired(t, { before, after, published: ['146434'] });
  assert.equal(viaMergedFrom.length, 1);
  assert.match(viaMergedFrom[0], /^person 146434: retired with no redirect: .*it is in the mergedFrom of 108284 with no merge-log row, so the loader does not redirect it/);
  // A merge-log row whose keep leads to no person is no redirect either.
  const nowhere = retired(t, { before, after: { entities: [] }, published: ['146434'], log: [logRow('SAME-SEAT-SEQUENCE', 555, 146434)] });
  assert.match(nowhere[0], /^person 146434: retired with no redirect: .*its rows lead to 555, no person; no person holds its identity evidence now$/);
});

test('Proctor: a published person the merge pass merges on no confirmed pair fails; one step of a chain is enough', (t) => {
  const before = { entities: [
    council(140906, 'George Proctor', ['George Proctor|'], { firstYear: 1946, lastYear: 1946, bodies: ['banbridge-urban-district-council'] }),
    council(140907, 'George Proctor', ['George Proctor|NI Labour'], { firstYear: 1949, lastYear: 1949, bodies: ['banbridge-urban-district-council'] }),
  ] };
  const after = { entities: [
    council(140906, 'George Proctor', ['George Proctor|', 'George Proctor|NI Labour'], { firstYear: 1946, lastYear: 1949, candidacies: 2,
      bodies: ['banbridge-urban-district-council'], mergedFrom: [140907] }),
  ] };
  const log = [logRow('SAME-SEAT-SEQUENCE', 140906, 140907)];
  const lines = retired(t, { before, after, published: ['140906', '140907'], log });
  if (lines === null) return;
  assert.deepEqual(lines, [
    'person 140907: merged without a confirmed merge: published as "George Proctor" (1949-1949; banbridge-urban-district-council; keyed by id; 1 candidacies), '
    + 'now redirects to 140906 "George Proctor" (1946-1949; banbridge-urban-district-council; keyed by id; 2 candidacies); '
    + '140907 into 140906 (person_id_merges.csv class SAME-SEAT-SEQUENCE) is no pair of person_id_confirmed_merges.csv and no approved crosswalk step',
  ]);
  // The same merge recorded as a confirmed pair passes.
  assert.deepEqual(retired(t, { before, after, published: ['140907'], log, confirmed: [confirmedRow(140906, 140907)] }), []);
  // A confirmed merge into a person this re-stamp merged on by name alone still fails, on that step.
  const chainBefore = { entities: [...before.entities, council(150000, 'G. Proctor', ['G. Proctor|'])] };
  const chainAfter = { entities: [council(140906, 'George Proctor', ['George Proctor|', 'George Proctor|NI Labour', 'G. Proctor|'], { mergedFrom: [140907, 150000] })] };
  const chain = retired(t, { before: chainBefore, after: chainAfter, published: ['140907'],
    confirmed: [confirmedRow(150000, 140907)], log: [logRow('CONFIRMED-REDIRECT', 150000, 140907), logRow('STRAY-INTO-CURATED', 140906, 150000)] });
  assert.equal(chain.length, 1);
  assert.match(chain[0], /^person 140907: merged without a confirmed merge: .*; 150000 into 140906 \(person_id_merges\.csv class STRAY-INTO-CURATED\) is no pair of person_id_confirmed_merges\.csv and no approved crosswalk step$/);
});

test('a confirmed merge, an untouched person, a new id, an unpublished merge and merges published before pass', (t) => {
  const before = { entities: [
    council(139684, 'W. P. M. Dunn', ['W. P. M. Dunn|'], { firstYear: 1952, lastYear: 1964 }),
    council(148462, 'W. P. N. Dunn', ['W. P. N. Dunn|UUP'], { firstYear: 1961, lastYear: 1961 }),
    council(104753, 'Leslie Stewart', ['Leslie Stewart|UUP'], { mergedFrom: [149473] }),
    council(160001, 'Hugh Small', ['Hugh Small|']),
    council(160002, 'Hugh Small', ['Hugh Small|UUP']),
  ] };
  const after = { entities: [
    // Dunn: 148462 merged into 139684 on a confirmed pair (owner-answered, 6 Dec 2026)
    council(139684, 'W. P. M. Dunn', ['W. P. M. Dunn|', 'W. P. N. Dunn|UUP'], { firstYear: 1952, lastYear: 1964, mergedFrom: [148462] }),
    // untouched, with a redirect published before this re-stamp
    council(104753, 'Leslie Stewart', ['Leslie Stewart|UUP'], { mergedFrom: [149473] }),
    // never published: merged by the merge pass, outside this gate
    council(160001, 'Hugh Small', ['Hugh Small|', 'Hugh Small|UUP'], { mergedFrom: [160002] }),
    // a new id
    council(173354, 'Andrew Price McConaghy', ['Andrew Price McConaghy|']),
  ] };
  const lines = retired(t, {
    before, after, published: ['139684', '148462', '104753', '149473', '129074'],
    confirmed: [confirmedRow(139684, 148462), confirmedRow(104753, 149473)],
    log: [logRow('CONFIRMED-REDIRECT', 139684, 148462), logRow('CONFIRMED-REDIRECT', 104753, 149473),
      logRow('SAME-SEAT-SEQUENCE', 160001, 160002), logRow('IE-EI-CROSSWALK', 100303, 129074)],
  });
  if (lines === null) return;
  assert.deepEqual(lines, []);
});

// The electionsireland id crosswalk (merge-log class IE-EI-CROSSWALK, the pairs of ie-ei-crosswalk.csv) is an
// approved route, as a class: owner decision of 6 Dec 2026, "Do 1-5", item 3. It covers the 935 published ids
// that redirected through a crosswalk step on 6 Dec 2026 and crosswalk merges of published persons after it.
// person_id_confirmed_merges.csv stays for merges evidenced one by one; every other merge-log class still fails.
test('crosswalk: a published person merged through IE-EI-CROSSWALK steps, alone or with confirmed pairs, passes', (t) => {
  const before = { entities: [
    council(112149, 'Joe Hannigan', ['ie:1001']),
    council(103366, 'Joe Hannigan', ['ei:2002']),
    council(150100, 'Joseph Hannigan', ['ie:1003']),
  ] };
  const after = { entities: [
    council(103366, 'Joe Hannigan', ['ei:2002', 'ie:1001', 'ie:1003'], { candidacies: 3, mergedFrom: [112149, 150100] }),
  ] };
  // One crosswalk step.
  const only = retired(t, { before, after, published: ['112149', '103366'], log: [logRow('IE-EI-CROSSWALK', 103366, 112149)] });
  if (only === null) return;
  assert.deepEqual(only, []);
  // A chain of crosswalk steps.
  assert.deepEqual(retired(t, { before, after, published: ['112149', '150100'],
    log: [logRow('IE-EI-CROSSWALK', 150100, 112149), logRow('IE-EI-CROSSWALK', 103366, 150100)] }), []);
  // A crosswalk step then a confirmed pair, and a confirmed pair then a crosswalk step.
  assert.deepEqual(retired(t, { before, after, published: ['112149'],
    confirmed: [confirmedRow(103366, 150100)],
    log: [logRow('IE-EI-CROSSWALK', 150100, 112149), logRow('CONFIRMED-REDIRECT', 103366, 150100)] }), []);
  assert.deepEqual(retired(t, { before, after, published: ['112149'],
    confirmed: [confirmedRow(150100, 112149)],
    log: [logRow('CONFIRMED-REDIRECT', 150100, 112149), logRow('IE-EI-CROSSWALK', 103366, 150100)] }), []);
});

test('crosswalk: a path with a crosswalk step and a step of any other class fails, on that step', (t) => {
  const before = { entities: [
    council(112149, 'Joe Hannigan', ['ie:1001']),
    council(103366, 'Joe Hannigan', ['ei:2002']),
    council(150100, 'Joseph Hannigan', ['ie:1003']),
  ] };
  const after = { entities: [
    council(103366, 'Joe Hannigan', ['ei:2002', 'ie:1001', 'ie:1003'], { candidacies: 3, mergedFrom: [112149, 150100] }),
  ] };
  for (const cls of ['SAME-SEAT-SEQUENCE', 'STRAY-INTO-CURATED', 'FORUM-DUPLICATE', 'LGR-2014', 'ie-ei-crosswalk', '']) {
    const crosswalkFirst = retired(t, { before, after, published: ['112149'],
      log: [logRow('IE-EI-CROSSWALK', 150100, 112149), logRow(cls, 103366, 150100)] });
    if (crosswalkFirst === null) return;
    const shown = cls || 'no class';
    assert.equal(crosswalkFirst.length, 1, cls);
    assert.ok(crosswalkFirst[0].startsWith('person 112149: merged without a confirmed merge: '), crosswalkFirst[0]);
    assert.ok(crosswalkFirst[0].endsWith(`; 150100 into 103366 (person_id_merges.csv class ${shown}) is no pair of person_id_confirmed_merges.csv and no approved crosswalk step`), crosswalkFirst[0]);
    const crosswalkLast = retired(t, { before, after, published: ['112149'],
      log: [logRow(cls, 150100, 112149), logRow('IE-EI-CROSSWALK', 103366, 150100)] });
    assert.equal(crosswalkLast.length, 1, cls);
    assert.ok(crosswalkLast[0].startsWith('person 112149: merged without a confirmed merge: '), crosswalkLast[0]);
    assert.ok(crosswalkLast[0].endsWith(`; 112149 into 150100 (person_id_merges.csv class ${shown}) is no pair of person_id_confirmed_merges.csv and no approved crosswalk step`), crosswalkLast[0]);
  }
  // A crosswalk step that leads to no person is still a retirement with no redirect.
  const nowhere = retired(t, { before, after: { entities: [] }, published: ['112149'], log: [logRow('IE-EI-CROSSWALK', 555, 112149)] });
  assert.equal(nowhere.length, 1);
  assert.match(nowhere[0], /^person 112149: retired with no redirect: .*its rows lead to 555, no person; no person holds its identity evidence now$/);
});

test('the approved merge-log classes are the crosswalk alone, citing the owner decision', () => {
  const src = readFileSync(new URL('scripts/ingest/persons/published_person_ids.py', REPO), 'utf8');
  assert.match(src, /^APPROVED_LOG_CLASSES = frozenset\(\{'IE-EI-CROSSWALK'\}\)$/m);
  assert.match(src, /owner decision of 6 Dec 2026,\s*#?\s*"Do 1-5", item 3/);
});

test('the snapshot a failed gate leaves is kept for the next re-stamp, and replaced once the gate passes', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'civgraph-persons-gate-'));
  try {
    const reg = path.join(dir, 'person_registry.json');
    const log = path.join(dir, 'person_id_merges.csv');
    const snap = path.join(dir, 'tmp', 'persons');
    const python = process.env.CIVGRAPH_PYTHON || 'python';
    const run = (/** @type {string} */ call) => {
      const res = spawnSync(python, ['-c', [
        'import json, sys', "sys.path.insert(0, 'scripts/ingest/persons')", 'import published_person_ids as m',
        `print(json.dumps(${call}))`].join('\n'), dir, reg, log, snap], { encoding: 'utf8', cwd: REPO });
      return res;
    };
    writeFileSync(reg, '{"entities": [1]}');
    writeFileSync(log, 'class,keep,drop\n');
    const first = run('m.snapshot_before(sys.argv[4], sys.argv[2], sys.argv[3])');
    if (first.error) {
      t.skip(`no python (${first.error.message})`);
      return;
    }
    assert.equal(first.status, 0, first.stderr);
    assert.equal(JSON.parse(first.stdout), null);
    assert.equal(readFileSync(path.join(snap, 'person_registry.before.json'), 'utf8'), '{"entities": [1]}');
    assert.ok(existsSync(path.join(snap, 'gate-pending')));
    // The re-stamp ran and its gate failed: the next re-stamp keeps the first snapshot.
    writeFileSync(reg, '{"entities": [2]}');
    const second = run('m.snapshot_before(sys.argv[4], sys.argv[2], sys.argv[3])');
    assert.match(JSON.parse(second.stdout), /^persons gate: keeping tmp\/persons\/person_registry\.before\.json/);
    assert.equal(readFileSync(path.join(snap, 'person_registry.before.json'), 'utf8'), '{"entities": [1]}');
    // The gate passes (audit_person_ids.py): the next re-stamp snapshots the registry as it stands.
    assert.equal(run('m.gate_passed(sys.argv[1])').status, 0);
    assert.ok(!existsSync(path.join(snap, 'gate-pending')));
    assert.equal(JSON.parse(run('m.snapshot_before(sys.argv[4], sys.argv[2], sys.argv[3])').stdout), null);
    assert.equal(readFileSync(path.join(snap, 'person_registry.before.json'), 'utf8'), '{"entities": [2]}');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the persons step checks retired published persons and stops on their messages', () => {
  const src = readFileSync(new URL('scripts/ingest/persons/published_person_ids.py', REPO), 'utf8');
  assert.match(src, /fails \+= retired\(before, after, ids, _rows\(os\.path\.join\(pers, 'person_id_confirmed_merges\.csv'\)\),\s+_rows\(os\.path\.join\(pers, 'person_id_merges\.csv'\)\), person_id_issued\.forum_person_ids\(repo\)\)/);
  const audit = readFileSync(new URL('scripts/ingest/persons/audit_person_ids.py', REPO), 'utf8');
  assert.match(audit, /PUBLISHED PERSON RETIRED WITH NO REDIRECT/);
  assert.match(audit, /PUBLISHED PERSON MERGED WITHOUT A CONFIRMED MERGE/);
  assert.match(audit, /published_person_ids\.gate_passed\(REPO\)/);
});

// Jack Beattie, 99944 (w58-records, owner approval of 17 Dec 2026): the UUP's Strangford candidate of the 1996
// Forum election also held the Belfast Central candidacy of 1953, which is Jack Beattie MP's (102198). With that
// row declared his, the registry holds no 99944, but the Forum row still carries the number and its page stays:
// an id a Forum list carries is not retired.
test('Beattie: a published id the registry no longer holds but a Forum list still carries is not retired', (t) => {
  const before = { entities: [
    council(99944, 'Jack Beattie', ['5466601'], { firstYear: 1953, lastYear: 1953, bodies: ['parliament-of-northern-ireland'] }),
    council(102198, 'John Beattie', ['8705090'], { firstYear: 1924, lastYear: 1955, bodies: ['parliament-of-northern-ireland'] }),
  ] };
  const after = { entities: [
    council(102198, 'John Beattie', ['8705090', '5466601'], { firstYear: 1924, lastYear: 1955, candidacies: 15, bodies: ['parliament-of-northern-ireland'] }),
  ] };
  const lines = retired(t, { before, after, published: ['99944', '102198'] });
  if (lines === null) return;
  assert.equal(lines.length, 1, 'with no Forum row the id is retired');
  assert.deepEqual(retired(t, { before, after, published: ['99944', '102198'], paged: [99944] }), []);
  const src = readFileSync(new URL('scripts/ingest/persons/published_person_ids.py', REPO), 'utf8');
  assert.match(src, /person_id_issued\.forum_person_ids\(repo\)\)/);
});

test('forum_person_ids reads the ids the Forum lists carry once the fixes are applied', (t) => {
  const python = process.env.CIVGRAPH_PYTHON || 'python';
  const code = [
    'import json, sys',
    "sys.path.insert(0, 'scripts/ingest/persons')",
    'import person_id_issued as m',
    's = m.forum_person_ids(".")',
    'print(json.dumps([99944 in s, 87988 in s, 179001 in s, 61773 in s, 112880 in s]))',
  ].join('\n');
  const res = spawnSync(python, ['-c', code], { encoding: 'utf8', cwd: REPO });
  if (res.error) {
    t.skip(`no python (${res.error.message})`);
    return;
  }
  assert.equal(res.status, 0, res.stderr);
  // 99944 stays the Strangford candidate's; the fixes give William Clements 179001 in place of 87988 (the Earl of
  // Leitrim) and John White the UDP's 112880 in place of 61773 (the Donegal TD).
  assert.deepEqual(JSON.parse(res.stdout), [true, false, true, false, true]);
});
