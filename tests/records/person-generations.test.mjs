// No person record mixes two generations (owner decision of 29 Nov 2026): a "Jnr" and a "Snr" (or "II" and "III"),
// or a suffixed name and a plain one in the same seat, unless the record is kept with a note
// (data/elections/persons/generation-mixes-kept.csv: each one listed for the owner, with its proposed split, in
// the suffix audit). Read from the stamped election bundles of the records build; skipped when there are none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { recordPaths } from '@civgraph/config/node';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { generationMixes } from '@civgraph/core/name-suffixes.mjs';

const DIR = recordPaths().ELECTION_BUNDLE_DIR;
const built = existsSync(DIR);
const KEPT = path.join(REPO_ROOT, 'data', 'elections', 'persons', 'generation-mixes-kept.csv');

/** @returns {import('@civgraph/core/name-suffixes.mjs').GenerationRow[]} */
function stampedRows() {
  /** @type {import('@civgraph/core/name-suffixes.mjs').GenerationRow[]} */
  const rows = [];
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.json'))) {
    const doc = JSON.parse(readFileSync(path.join(DIR, file), 'utf8'));
    if (doc.contestType === 'referendum') continue;
    const body = String(doc.key || '').split('__')[0].replace(/-aldermen$/, '');
    const year = Number(String(doc.date || '').slice(0, 4));
    for (const result of doc.results || []) {
      for (const c of result.candidates || []) {
        if (c.personId == null) continue;
        rows.push({ personId: Number(c.personId), suffix: String(c.nameParts?.suffix || ''), place: `${body} / ${String(result.constituency || '').toLowerCase()}`,
          year, name: String(c.name || ''), nameAsPrinted: c.nameAsPrinted, key: doc.key });
      }
    }
  }
  return rows;
}

/** @returns {Map<string, string>} person id -> note */
function kept() {
  const out = new Map();
  if (!existsSync(KEPT)) return out;
  const [, ...lines] = readFileSync(KEPT, 'utf8').split(/\r?\n/).filter(Boolean);
  for (const line of lines) {
    const at = line.indexOf(',');
    out.set(line.slice(0, at), line.slice(at + 1));
  }
  return out;
}

test('no person record mixes two generations unless kept with a note', { skip: !built && 'no records build' }, () => {
  const notes = kept();
  const mixes = generationMixes(stampedRows());
  const unlisted = mixes.filter((m) => !notes.has(String(m.personId)))
    .map((m) => `${m.personId}: ${m.why}: ${m.rows.map((r) => `${r.year} ${r.place} "${r.nameAsPrinted || r.name}"`).join('; ')}`);
  assert.deepEqual(unlisted, [], 'a person record mixes two generations: split it, or list it in generation-mixes-kept.csv with a note');
  const live = new Set(mixes.map((m) => String(m.personId)));
  const stale = [...notes.keys()].filter((id) => !live.has(id));
  assert.deepEqual(stale, [], 'generation-mixes-kept.csv lists a record that no longer mixes two generations: take it off');
  for (const [id, note] of notes) assert.ok(note.trim().length > 10, `${id}: a kept record needs its note`);
});
