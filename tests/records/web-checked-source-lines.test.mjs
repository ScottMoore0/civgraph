// Every difference named beside a source (data/elections/web-checked-sources.json) is still there in
// the contest the site shows. A correction that removes a difference must also take it out of that
// file: ARK's lines went on saying that Civgraph omits candidates it had since added.
// Skipped without a build.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { RECORDS_DB, REPO_ROOT } from '@civgraph/loader/paths.mjs';

const skip = !existsSync(RECORDS_DB) && 'no records build (npm run records:build)';
const FILES = 'data/elections-source/data/elections/';
const plain = (/** @type {any} */ s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
const num = (/** @type {any} */ s) => (s === null || s === undefined || s === '' ? null : Number(String(s).replace(/,/g, '')));
/** The words a line uses for a contest's heading figures. @type {Record<string, string>} */
const HEAD = { electorate: 'electorate', valid: 'valid', 'valid poll': 'valid', poll: 'total', 'total poll': 'total', 'votes polled': 'total', spoilt: 'spoilt', 'invalid votes': 'spoilt', quota: 'quota' };

test('every difference a source line names is still there', { skip }, () => {
  const db = new DatabaseSync(RECORDS_DB, { readOnly: true });
  try {
    /** @type {Map<string, any>} */
    const contests = new Map();
    for (const row of /** @type {any[]} */ (db.prepare("SELECT election_key, seq, source_file, electorate, quota, json_extract(meta, '$.totalPoll') AS total, coalesce(json_extract(meta, '$.validPoll'), json_extract(meta, '$.totalVotes')) AS valid, json_extract(meta, '$.spoiled') AS spoilt FROM contests WHERE source_file IS NOT NULL").all())) {
      contests.set(row.source_file.replace(FILES, ''), row);
    }
    const rowsOf = db.prepare('SELECT name, name_as_printed AS printed, first_prefs AS votes, elected FROM candidacies WHERE election_key = ? AND contest_seq = ?');
    const { records } = JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/elections/web-checked-sources.json'), 'utf8'));
    /** @type {string[]} */
    const stale = [];
    let judged = 0;
    for (const line of records) {
      const contest = line.disagreements?.length ? contests.get(line.file) : null;
      if (!contest) continue;
      const rows = /** @type {any[]} */ (rowsOf.all(contest.election_key, contest.seq));
      const named = (/** @type {string} */ who) => rows.filter((r) => plain(r.name) === plain(who) || plain(r.printed) === plain(who));
      for (const d of line.disagreements) {
        /** @type {{ now: any, said: any }[]} */
        const pairs = [];
        if (typeof d !== 'string') {
          const [who, ...more] = d.candidate ? named(d.candidate) : [];
          if (d.field === 'electorate' || d.field === 'quota') pairs.push({ now: num(contest[d.field]), said: num(d.civgraph) });
          if (who && !more.length && d.field === 'first-preference votes') pairs.push({ now: who.votes, said: num(d.civgraph) });
          if (who && !more.length && d.field === 'elected') pairs.push({ now: Boolean(who.elected), said: d.civgraph !== 'not elected' });
        } else {
          const added = /^ARK (?:also )?lists .+? \([^)]*\) ([\d,]+)/.exec(d);
          const figure = /^([a-z ]+): (?:ours ([\d,.]+)\D.*|.*, (?:here|Civgraph) ([\d,.]+))$/.exec(d);
          if (added) pairs.push({ now: rows.some((r) => r.votes === num(added[1])), said: false });
          const field = figure && HEAD[figure[1]];
          if (field && !/sum of the areas/.test(d)) pairs.push({ now: num(contest[field]), said: num((figure[2] ?? figure[3]).replace(/[.,]$/, '')) });
        }
        for (const { now, said } of pairs) {
          judged += 1;
          if (now !== said && !(now === null && said === 0)) stale.push(`${line.file}: ${typeof d === 'string' ? d : JSON.stringify(d)}; now ${now}`);
        }
      }
    }
    assert.ok(judged > 300, `${judged} differences judged`);
    assert.deepEqual(stale, []);
  } finally { db.close(); }
});
