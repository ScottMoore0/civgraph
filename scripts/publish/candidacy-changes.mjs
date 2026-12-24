#!/usr/bin/env node
// @ts-check
/**
 * Everyone whose record gains or loses a candidacy at this publish, compared with the live site
 * (owner, 23 Dec 2026: "24 two matching rules before the fourth publish: I approve"). publish.sh runs
 * it after the records build and before the load, on the dry run and on the real one, so the list is
 * read before anything goes out: a one-off comparison of this kind is what found the two Patrick
 * Reillys, a Cavan councillor of the 1950s joined to a Fermanagh candidate of 1985.
 *
 * The live side is the database the last publish loaded (.claude/publish/work/last-loaded.sqlite,
 * read-only); the new side is the records build in place. A candidacy is one person's row in one
 * contest. What changed is one of:
 *   joined   a published person merged whole into another (the old address redirects)
 *   moved    a candidacy that was one published person's and is now another's: read every one
 *   gained   a candidacy the live site does not have, added to a published person's record
 *   lost     a candidacy the live site has and the new build does not
 *   new      a candidacy the live site does not have, of a person it does not have either
 * A contest renamed or a name corrected on the same person's row is no change.
 *
 *   node scripts/publish/candidacy-changes.mjs [--live FILE] [--db FILE] [--out FILE.csv]
 *
 * Exit 0 with the list (or a SKIPPED line when there is no copy of the live records), 1 on an error.
 * The list never decides anything: a person reads it.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { recordPaths } from '@civgraph/config/node';
import { LAST_LOADED } from '@civgraph/loader/publish-inputs.mjs';
import { openSqliteHandle } from '@civgraph/storage/node';

/** @typedef {{ person: string, election: string, contest: string, name: string, party: string }} Candidacy */
/** @typedef {'joined' | 'moved' | 'gained' | 'lost' | 'new'} ChangeKind */
/** @typedef {{ kind: ChangeKind, person: string, personName: string, other: string, otherName: string, election: string, contest: string, name: string, party: string }} Change  other: who held it before (joined, moved) */
/** @typedef {{ candidacies: Candidacy[], names: Map<string, string>, merges: Map<string, string> }} Side */

export const KINDS = Object.freeze(/** @type {ChangeKind[]} */ (['moved', 'joined', 'lost', 'gained', 'new']));
const COLUMNS = /** @type {const} */ (['kind', 'person', 'personName', 'other', 'otherName', 'election', 'contest', 'name', 'party']);

/** @param {string} text */
const plain = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** @template K, V @param {Map<K, V[]>} map @param {K} key @param {V} value */
function push(map, key, value) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** @param {Candidacy[]} rows @param {(c: Candidacy) => string} key */
function group(rows, key) {
  /** @type {Map<string, Candidacy[]>} */
  const out = new Map();
  for (const c of rows) push(out, key(c), c);
  return out;
}

/** @param {Candidacy} c */
const contestOf = (c) => `${c.election}|${c.contest}`;

/**
 * What one person's record holds in `ours` and not in `theirs`: matched on the contest (whatever the
 * name now reads), then on the name within an election where the contest itself was renamed (each
 * side's contest is unknown to the other). Anything else in the same election is a change: one of two
 * men of a name put in the other's place has the same name and election too.
 * @param {Candidacy[]} ours
 * @param {Candidacy[]} theirs
 * @param {Set<string>} ourContests    every contest of the side `ours` is from
 * @param {Set<string>} theirContests
 */
function extra(ours, theirs, ourContests, theirContests) {
  const left = [...theirs];
  const take = (/** @type {Candidacy[]} */ rows, /** @type {(c: Candidacy, o: Candidacy) => boolean} */ same) => rows.filter((c) => {
    const at = left.findIndex((o) => same(c, o));
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  const over = take(ours, (c, o) => contestOf(c) === contestOf(o));
  return take(over, (c, o) => c.election === o.election && plain(c.name) === plain(o.name)
    && !theirContests.has(contestOf(c)) && !ourContests.has(contestOf(o)));
}

/**
 * The candidacies that change hands, appear or go between the live site and the new build. Pure.
 * @param {Side} live
 * @param {Side} next
 * @returns {Change[]}
 */
export function candidacyChanges(live, next) {
  const before = group(live.candidacies, (c) => c.person);
  const after = group(next.candidacies, (c) => c.person);
  /** @type {Candidacy[]} */
  const gained = [];
  /** @type {Candidacy[]} */
  const lost = [];
  const liveContests = new Set(live.candidacies.map(contestOf));
  const nextContests = new Set(next.candidacies.map(contestOf));
  for (const person of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(person) || [];
    const is = after.get(person) || [];
    gained.push(...extra(is, was, nextContests, liveContests));
    lost.push(...extra(was, is, liveContests, nextContests));
  }
  // Who held a gained candidacy before: the person who lost the same row (contest and name; else the
  // one row lost in that contest, where the name was corrected as well).
  const byRow = group(lost, (c) => `${contestOf(c)}|${plain(c.name)}`);
  const byContest = group(lost, contestOf);
  /** @type {Set<Candidacy>} */
  const matched = new Set();
  const free = (/** @type {Candidacy[] | undefined} */ list) => (list || []).filter((c) => !matched.has(c));
  /** @type {Change[]} */
  const out = [];
  /** @param {ChangeKind} kind @param {Candidacy} c @param {string} person @param {string} other */
  const add = (kind, c, person, other) => out.push({
    kind, person, personName: next.names.get(person) || live.names.get(person) || c.name,
    other, otherName: other ? live.names.get(other) || '' : '',
    election: c.election, contest: c.contest, name: c.name, party: c.party,
  });
  /** @type {Candidacy[]} */
  const unmatched = [];
  for (const c of gained) {
    const from = free(byRow.get(`${contestOf(c)}|${plain(c.name)}`))[0];
    if (!from) { unmatched.push(c); continue; }
    matched.add(from);
    add(next.merges.get(from.person) === c.person ? 'joined' : 'moved', c, c.person, from.person);
  }
  for (const c of unmatched) {
    const rest = free(byContest.get(contestOf(c)));
    const from = rest.length === 1 ? rest[0] : undefined;
    if (from) {
      matched.add(from);
      add(next.merges.get(from.person) === c.person ? 'joined' : 'moved', c, c.person, from.person);
    } else add(before.has(c.person) ? 'gained' : 'new', c, c.person, '');
  }
  for (const c of lost) if (!matched.has(c)) add('lost', c, c.person, '');
  const order = (/** @type {Change} */ x) => [String(KINDS.indexOf(x.kind)), x.person.padStart(9, '0'), x.election, x.contest, x.name].join('\u0000');
  return out.map((x) => /** @type {const} */ ([order(x), x])).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([, x]) => x);
}

/** @param {string} file @returns {Side} */
export function readSide(file) {
  const db = openSqliteHandle(file, { readOnly: true });
  try {
    const text = (/** @type {unknown} */ v) => (v === null || v === undefined ? '' : String(v));
    const candidacies = db.prepare(`SELECT k.person_id AS person, k.election_key AS election, t.name AS contest, k.name AS name, k.party_label AS party
      FROM candidacies k JOIN contests t ON t.election_key = k.election_key AND t.seq = k.contest_seq
      WHERE k.person_id IS NOT NULL ORDER BY k.election_key, k.contest_seq, k.ord`).all()
      .map((r) => ({ person: text(r['person']), election: text(r['election']), contest: text(r['contest']), name: text(r['name']), party: text(r['party']) }));
    const names = new Map(db.prepare('SELECT person_id, display_name AS name FROM persons').all().map((r) => /** @type {[string, string]} */ ([text(r['person_id']), text(r['name'])])));
    const merges = new Map(db.prepare('SELECT drop_id, keep_id FROM person_merges').all().map((r) => /** @type {[string, string]} */ ([text(r['drop_id']), text(r['keep_id'])])));
    return { candidacies, names, merges };
  } finally {
    db.close();
  }
}

/** @param {Change[]} changes */
export function toCsv(changes) {
  const cell = (/** @type {string} */ v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return `${[COLUMNS.join(','), ...changes.map((c) => COLUMNS.map((k) => cell(c[k])).join(','))].join('\n')}\n`;
}

/** The lines the publish shows: the counts, then every moved and joined candidacy up to `limit`. @param {Change[]} changes @param {number} [limit] */
export function report(changes, limit = 60) {
  const people = (/** @type {ChangeKind} */ kind) => new Set(changes.filter((c) => c.kind === kind).map((c) => c.person)).size;
  const count = (/** @type {ChangeKind} */ kind) => changes.filter((c) => c.kind === kind).length;
  const lines = [`candidacy-changes: ${KINDS.map((k) => `${k} ${count(k)}${count(k) ? ` (${people(k)} people)` : ''}`).join(', ')}`];
  const shown = changes.filter((c) => c.kind !== 'new');
  for (const c of shown.slice(0, limit)) {
    const where = `${c.contest}, ${c.election}`;
    const from = c.other ? ` from ${c.other} ${c.otherName}` : '';
    lines.push(`  ${c.kind.padEnd(6)} ${c.person} ${c.personName}: ${where}${c.party ? ` (${c.party})` : ''}${from}`);
  }
  if (shown.length > limit) lines.push(`  ... and ${shown.length - limit} more, in the list`);
  return lines;
}

/** @param {string[]} argv @param {string} name */
const option = (argv, name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] || '' : ''; };

/** @param {string[]} argv @param {(line: string) => void} [say] */
export function main(argv, say = console.log) {
  const live = option(argv, '--live') || LAST_LOADED;
  const db = option(argv, '--db') || recordPaths(process.env).RECORDS_DB;
  const out = option(argv, '--out');
  if (!existsSync(live)) { say(`candidacy-changes: SKIPPED: no copy of the live records at ${live}`); return 0; }
  if (!existsSync(db)) { say(`candidacy-changes: FAIL: no records build at ${db}`); return 1; }
  const changes = candidacyChanges(readSide(live), readSide(db));
  for (const line of report(changes)) say(line);
  if (out) {
    mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    writeFileSync(out, toCsv(changes));
    say(`  the whole list: ${out}`);
  }
  return 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) process.exitCode = main(process.argv.slice(2));
