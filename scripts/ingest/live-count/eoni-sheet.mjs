#!/usr/bin/env node
/**
 * Election night (owner decision O-D, 29 Nov 2026: built, not public): the counts of an EONI
 * result sheet (the count software's form AE 113, one XLSX per constituency, as EONI published
 * them for the 2022 Assembly) as count events for the live store (packages/core/src/live-count.mjs).
 *
 * The sheet holds one or more blocks; each has a row of stage labels ("Stage 1", "Stage 2", ...)
 * above a header row ("Elected | No | Candidate | Description | 1st Preference | | Total | ..."),
 * then a row per candidate: status, number, "SURNAME, Forename", description, first preferences,
 * and per stage its transfer and total. A later block repeats the candidates with later stages.
 * A stage whose totals are all 0 has not been counted yet. The constituency, electorate, seats,
 * valid poll and quota are in labelled cells at the top.
 *
 *   node scripts/ingest/live-count/eoni-sheet.mjs --file <sheet.xlsx> [--json]
 *       print the parsed sheet (or, with --election and --contest, the events)
 *   node scripts/ingest/live-count/eoni-sheet.mjs --url <sheet url> --election <key> --contest <slug>
 *       [--post <origin>] [--every <seconds>] [--names <setup.json>]
 *       fetch the sheet (one request, no identifying headers; with --every, again at that
 *       interval, never under 60 s), and post the stages not yet in the live document to
 *       <origin>/_api/contributions/live-count (a local server with the dev identity; on the
 *       night the operator signs in through the entry form instead and pastes the --json output)
 *
 * Tested against the held 2022 sheets: live-count-eoni.test.mjs (a sheet built in the
 * test in the same layout).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import XLSX from 'xlsx';
import { crawlHeaders } from '@civgraph/config/node';

/**
 * @typedef {{ name: string, description: string, status: string }} SheetCandidate
 * @typedef {{ n: number, totals: Array<number | null>, nonTransferable: number | null }} SheetStage
 * @typedef {{ constituency: string | null, electorate: number | null, seats: number | null, valid: number | null, quota: number | null,
 *   candidates: SheetCandidate[], stages: SheetStage[] }} ParsedSheet
 */

const num = (/** @type {unknown} */ v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const text = (/** @type {unknown} */ v) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());

/**
 * @overload
 * @param {unknown[][]} rows @param {RegExp} label @param {'number'} kind
 * @returns {number | null}
 */
/**
 * @overload
 * @param {unknown[][]} rows @param {RegExp} label @param {'text'} kind
 * @returns {string | null}
 */
/**
 * The value after a labelled cell: the first number to its right on the same row (or the first
 * text, for a name).
 * @param {unknown[][]} rows @param {RegExp} label @param {'number' | 'text'} kind
 * @returns {number | string | null}
 */
function labelled(rows, label, kind) {
  for (const row of rows) {
    const at = row.findIndex((v) => label.test(text(v)));
    if (at < 0) continue;
    for (const v of row.slice(at + 1)) {
      if (kind === 'number' && num(v) !== null) return num(v);
      if (kind === 'text' && text(v)) return text(v);
    }
  }
  return null;
}

/** "SURNAME, Forename" as "Forename Surname" (the order other sources print). @param {string} name */
export function displayName(name) {
  const m = /^([^,]+),\s*(.+)$/.exec(text(name));
  if (!m) return text(name);
  const surname = /** @type {string} */ (m[1]).toLowerCase().replace(/(^|[\s'-])(mc|mac|o')?([a-zà-ÿ])/g, (_, sep, pre, ch) => `${sep}${pre ? pre[0].toUpperCase() + pre.slice(1) : ''}${ch.toUpperCase()}`);
  return `${m[2]} ${surname}`;
}

/** A name folded for matching (accents, case, punctuation). @param {string} name */
export const foldName = (name) => text(displayName(name)).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]+/g, '').split(' ').filter(Boolean).sort().join(' ');

/** Words of a name, folded. @param {string} v */
const words = (v) => text(v).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z' -]+/g, '').split(/[\s-]+/).map((w) => w.replace(/'/g, '')).filter(Boolean);

/**
 * Whether a sheet's "SURNAME, Forenames" is a set-up's candidate: the same name folded, or the
 * surname's words and the first forename all among the candidate's words (a sheet gives every
 * forename; a set-up may give one, or a suffix such as "Jr").
 * @param {string} sheetName @param {string} name
 */
export function sameCandidate(sheetName, name) {
  if (foldName(sheetName) === foldName(name)) return true;
  const m = /^([^,]+),\s*(.+)$/.exec(text(sheetName));
  if (!m) return false;
  const have = new Set(words(name));
  const surname = words(/** @type {string} */ (m[1]));
  const first = words(/** @type {string} */ (m[2]))[0];
  return !!first && have.has(first) && surname.every((w) => have.has(w));
}

/**
 * The sheet's figures from its rows (XLSX sheet_to_json with header: 1).
 * @param {unknown[][]} rows
 * @returns {ParsedSheet}
 */
export function parseResultSheet(rows) {
  /** @type {Map<string, SheetCandidate>} */
  const candidates = new Map();
  /** @type {Map<number, Map<string, number | null>>} */
  const totals = new Map();
  /** @type {Map<number, number | null>} */
  const nonTransferable = new Map();
  rows.forEach((row, h) => {
    const nameCol = row.findIndex((v) => text(v) === 'Candidate');
    if (nameCol < 0 || !row.some((v) => /^1st Preference/i.test(text(v)))) return;
    const firstCol = row.findIndex((v) => /^1st Preference/i.test(text(v)));
    // The stage labels: the nearest row above with "Stage <n>" cells.
    let labels = /** @type {unknown[]} */ ([]);
    for (let i = h - 1; i >= Math.max(0, h - 8); i -= 1) {
      if ((rows[i] || []).some((v) => /^Stage \d+$/.test(text(v)))) { labels = /** @type {unknown[]} */ (rows[i]); break; }
    }
    /** @type {Array<{ n: number, col: number }>} */
    const stages = [{ n: 1, col: firstCol }];
    labels.forEach((v, col) => {
      const m = /^Stage (\d+)$/.exec(text(v));
      if (m && Number(m[1]) > 1) stages.push({ n: Number(m[1]), col: col + 1 });
    });
    for (let i = h + 1; i < rows.length; i += 1) {
      const r = rows[i] || [];
      const name = text(r[nameCol]);
      if (/^Non.?transferable/i.test(text(r[nameCol + 1])) || /^Non.?transferable/i.test(name)) {
        for (const s of stages) if (s.n > 1) nonTransferable.set(s.n, num(r[s.col]));
        continue;
      }
      if (!name || name === '0' || /^Totals?$/i.test(name)) {
        if (/^Totals?$/i.test(text(r[nameCol + 1]))) break;
        if (!name || name === '0') { if (i > h + 1) break; continue; }
      }
      const cand = candidates.get(name) || { name, description: text(r[nameCol + 1]), status: text(r[0]) };
      cand.status = text(r[0]) || cand.status;
      candidates.set(name, cand);
      for (const s of stages) {
        if (!totals.has(s.n)) totals.set(s.n, new Map());
        /** @type {Map<string, number | null>} */ (totals.get(s.n)).set(name, num(r[s.col]));
      }
    }
  });
  const names = [...candidates.keys()];
  const stages = [...totals.keys()].sort((a, b) => a - b)
    .map((n) => ({ n, totals: names.map((k) => totals.get(n)?.get(k) ?? null), nonTransferable: n > 1 ? nonTransferable.get(n) ?? null : null }))
    // A stage not yet counted reads 0 for everyone.
    .filter((s) => s.totals.some((v) => (v || 0) > 0));
  return {
    constituency: labelled(rows, /^Constituency of/i, 'text'),
    electorate: labelled(rows, /^Eligible Elector/i, 'number'),
    seats: labelled(rows, /^Number to be Elected/i, 'number'),
    valid: labelled(rows, /^Total Valid Votes/i, 'number'),
    quota: labelled(rows, /^Electoral Quota/i, 'number'),
    candidates: names.map((k) => /** @type {SheetCandidate} */ (candidates.get(k))),
    stages,
  };
}

/**
 * The sheet's stages as count events for one contest of the live document, its candidates matched
 * by name (the set-up's order). A candidate is elected at the first stage their total reaches the
 * quota; excluded at the stage after which their total is 0. With `final` (the sheet is the
 * declared result), the seats still unfilled at the last stage go to the candidates the sheet marks
 * elected, then to the highest totals still in the count (the last seats filled without the quota).
 * @param {ParsedSheet} sheet
 * @param {{ slug: string, candidates: Array<{ name: string }> }} contest
 * @param {{ source?: string | null, final?: boolean }} [opts]  final: the sheet is the declared result
 * @returns {Array<import('@civgraph/core/live-count.mjs').LiveEvent & { op: 'count' }>}
 */
export function sheetEvents(sheet, contest, { source = null, final = false } = {}) {
  const at = contest.candidates.map((c) => {
    const exact = sheet.candidates.findIndex((s) => foldName(s.name) === foldName(c.name));
    return exact >= 0 ? exact : sheet.candidates.findIndex((s) => sameCandidate(s.name, c.name));
  });
  const missing = contest.candidates.filter((_, i) => at[i] === -1).map((c) => c.name);
  if (missing.length) throw new Error(`${contest.slug}: not on the sheet: ${missing.join(', ')}`);
  const done = new Set();
  const excludedSoFar = new Set();
  return sheet.stages.map((s, j) => {
    const totals = at.map((i) => s.totals[i] ?? null);
    const next = sheet.stages[j + 1];
    const status = (/** @type {number} */ i) => sheet.candidates[/** @type {number} */ (at[i])]?.status || '';
    const elected = contest.candidates.flatMap((_, i) => (!done.has(i) && sheet.quota !== null && (totals[i] ?? 0) >= sheet.quota && status(i) !== 'Excluded' ? [i] : []));
    for (const i of elected) done.add(i);
    if (final && !next) {
      const seats = Number(sheet.seats) || 0;
      const filled = [...done].filter((i) => status(i) !== 'Excluded' && !excludedSoFar.has(i)).length;
      const rest = contest.candidates.map((_, i) => i).filter((i) => !done.has(i) && (totals[i] ?? 0) > 0)
        .sort((x, y) => Number(/^Elected$/i.test(status(y))) - Number(/^Elected$/i.test(status(x))) || (totals[y] ?? 0) - (totals[x] ?? 0))
        .slice(0, Math.max(0, seats - filled));
      for (const i of rest) { elected.push(i); done.add(i); }
    }
    const excluded = next ? contest.candidates.flatMap((_, i) => (!done.has(i) && (totals[i] ?? 0) > 0 && !((next.totals[/** @type {number} */ (at[i])] ?? 0) > 0) ? [i] : [])) : [];
    for (const i of excluded) { done.add(i); excludedSoFar.add(i); }
    // arch-ok R6: elected and excluded are a count's own field names (core live-count.mjs LiveCount), not status values
    return { op: /** @type {const} */ ('count'), contest: contest.slug, n: s.n, totals, nonTransferable: s.nonTransferable, elected, excluded, source };
  });
}

/** A sheet's rows from its bytes. @param {ArrayBuffer | Buffer} bytes */
export function sheetRows(bytes) {
  const wb = XLSX.read(bytes, { type: 'buffer' });
  const ws = wb.Sheets[/** @type {string} */ (wb.SheetNames[0])];
  return /** @type {unknown[][]} */ (XLSX.utils.sheet_to_json(/** @type {import('xlsx').WorkSheet} */ (ws), { header: 1, raw: true, defval: null }));
}

/** @param {string[]} argv */
function args(argv) {
  /** @type {Record<string, string | true>} */
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = /** @type {string} */ (argv[i]);
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { out[a.slice(2)] = next; i += 1; } else out[a.slice(2)] = true;
  }
  return out;
}

async function main() {
  const a = args(process.argv.slice(2));
  const { readFileSync } = await import('node:fs');
  const read = async () => {
    if (typeof a['file'] === 'string') return sheetRows(readFileSync(a['file']));
    if (typeof a['url'] !== 'string') throw new Error('--file or --url');
    const res = await fetch(a['url'], { headers: crawlHeaders({}, { url: a['url'] }) });
    if (!res.ok) throw new Error(`${a['url']}: HTTP ${res.status}`);
    return sheetRows(Buffer.from(await res.arrayBuffer()));
  };
  const election = typeof a['election'] === 'string' ? a['election'] : null;
  const slug = typeof a['contest'] === 'string' ? a['contest'] : null;
  const origin = typeof a['post'] === 'string' ? a['post'].replace(/\/+$/, '') : null;
  const every = typeof a['every'] === 'string' ? Math.max(60, Number(a['every']) || 60) : 0;
  const source = typeof a['url'] === 'string' ? a['url'] : null;
  for (;;) {
    const sheet = parseResultSheet(await read());
    if (!election || !slug) {
      console.log(JSON.stringify(sheet, null, a['json'] ? 1 : 0));
      return;
    }
    /** @type {import('@civgraph/core/live-count.mjs').LiveElection | null} */
    let doc = null;
    if (origin) {
      const res = await fetch(`${origin}/_api/elections-preview/live?e=${encodeURIComponent(election)}`);
      if (res.ok) doc = /** @type {{ election: import('@civgraph/core/live-count.mjs').LiveElection }} */ (await res.json()).election;
    } else if (typeof a['names'] === 'string') {
      const setup = JSON.parse(readFileSync(a['names'], 'utf8'));
      doc = /** @type {any} */ ({ version: 0, contests: Object.fromEntries((setup.election?.contests || setup.contests || []).map((/** @type {{ slug: string }} */ c) => [c.slug, { ...c, counts: [] }])) });
    }
    const contest = doc?.contests[slug];
    if (!contest) throw new Error(`contest ${slug} is not set up for ${election} (give --post <origin> or --names <setup.json>)`);
    const have = contest.counts.at(-1)?.n || 0;
    const events = sheetEvents(sheet, contest, { source, final: !!a['final'] }).filter((e) => e.n > have);
    if (!origin) {
      console.log(JSON.stringify({ events }, null, 1));
      return;
    }
    if (events.length) {
      const res = await fetch(`${origin}/_api/contributions/live-count`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ election, version: doc?.version ?? 0, events }),
      });
      console.log(`${slug}: ${events.length} count(s) from stage ${events[0]?.n}: HTTP ${res.status} ${await res.text()}`);
    } else console.log(`${slug}: nothing new (at count ${have})`);
    if (!every) return;
    await new Promise((resolve) => { setTimeout(resolve, every * 1000); });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(String(err?.message || err)); process.exitCode = 1; });
}
