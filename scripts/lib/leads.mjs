// @ts-check
/**
 * The leads: sources that might be worth having, one JSON object a line in a private file the
 * holdings list names (`leadsFile`). When one is obtained, the lead says which rows it became
 * (`promoted`) and each row says which leads it came from (`aka.leads`), so that a website cited by
 * thousands of articles can be followed to what Civgraph holds of it (npm run holdings:lead).
 *
 * A lead's own `held` is not proof that it was obtained: it was filled in by web address, so every
 * site of a university names the one book it published. It says what to look at (toJudge); a person
 * or a session says what was obtained, and only of a row that holds something.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { holdsSomething } from './holdings.mjs';

/** @typedef {import('./holdings.mjs').Master} Master */
/** @typedef {{ id: string, stage: string, held: string[], promoted: false | string[] }} Lead */
/** @typedef {{ lead: string, sources: string[] }} Join */

/** The stage the leads file gives a lead that is held. */
const HELD = 'held';

/**
 * Write each join into the list: the lead's id into `aka.leads` of its rows.
 * @param {Master} master @param {readonly Join[]} joins
 * @returns {number} the names added
 */
export function nameLeads(master, joins) {
  const rows = new Map(master.sources.map((s) => [s.id, s]));
  let added = 0;
  for (const { lead, sources } of joins) {
    for (const id of sources) {
      const row = rows.get(id);
      if (!row) throw new Error(`${lead}: ${id} is not in the holdings list`);
      if (!holdsSomething(row)) throw new Error(`${lead}: nothing of ${id} is held, so the lead is not obtained`);
      if (lead === id || row.aka?.leads?.includes(lead)) continue;
      row.aka = { ...row.aka, leads: [...(row.aka?.leads ?? []), lead] };
      added += 1;
    }
  }
  return added;
}

/**
 * The leads file with each join written into its lead. Only the lines that change are written
 * again; a source already named is kept.
 * @param {string} text @param {readonly Join[]} joins
 * @returns {{ text: string, changed: number }}
 */
export function promoteLeads(text, joins) {
  /** @type {Map<string, Set<string>>} */
  const wanted = new Map();
  for (const { lead, sources } of joins) wanted.set(lead, new Set([...(wanted.get(lead) ?? []), ...sources]));
  const seen = new Set();
  let changed = 0;
  const lines = text.split('\n').map((line) => {
    if (!line.trim()) return line;
    const lead = /** @type {Lead} */ (JSON.parse(line));
    const sources = wanted.get(lead.id);
    if (!sources) return line;
    if (seen.has(lead.id)) throw new Error(`${lead.id}: in the leads file twice`);
    seen.add(lead.id);
    const promoted = [...new Set([...(lead.promoted || []), ...sources])].sort();
    const held = [...new Set([...lead.held, ...sources])];
    const next = JSON.stringify({ ...lead, held, stage: HELD, promoted });
    if (next === JSON.stringify(lead)) return line;
    changed += 1;
    return next;
  });
  const missing = [...wanted.keys()].filter((id) => !seen.has(id));
  if (missing.length) throw new Error(`not in the leads file: ${missing.join(', ')}`);
  return { text: lines.join('\n'), changed };
}

/**
 * The leads that may have been obtained and do not say so: marked held, or with a `held` row that
 * holds something. `sources` are those rows, none where the lead does not say.
 * @param {string} text @param {Master} master
 * @returns {Join[]}
 */
export function toJudge(text, master) {
  const rows = new Map(master.sources.map((s) => [s.id, s]));
  return text.split('\n').filter((line) => line.trim()).flatMap((line) => {
    const lead = /** @type {Lead} */ (JSON.parse(line));
    if (lead.promoted) return [];
    const sources = lead.held.filter((id) => { const row = rows.get(id); return row && holdsSomething(row); });
    return sources.length || lead.stage === HELD ? [{ lead: lead.id, sources }] : [];
  });
}

/**
 * Joins from a file: a line a lead, its id, a tab, and its source ids with commas between.
 * @param {string} text @returns {Join[]}
 */
export function parseJoins(text) {
  return text.split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('#')).map((line) => {
    const [lead = '', list = ''] = line.split('\t');
    const sources = list.split(',').map((s) => s.trim()).filter(Boolean);
    if (!lead || !sources.length) throw new Error(`not a lead, a tab and its source ids: ${line}`);
    return { lead, sources };
  });
}

/**
 * Change the leads file whole, with the old one kept in its `backup` folder.
 * @param {string} file @param {readonly Join[]} joins @param {string} today
 * @returns {number} the leads changed
 */
export function writeLeads(file, joins, today) {
  const { text, changed } = promoteLeads(readFileSync(file, 'utf8'), joins);
  if (!changed) return 0;
  const folder = path.join(path.dirname(file), 'backup');
  mkdirSync(folder, { recursive: true });
  const backup = path.join(folder, `${path.basename(file)}.bak-${today}-promoted`);
  if (!existsSync(backup)) copyFileSync(file, backup);
  writeFileSync(`${file}.next`, text);
  renameSync(`${file}.next`, file);
  return changed;
}
