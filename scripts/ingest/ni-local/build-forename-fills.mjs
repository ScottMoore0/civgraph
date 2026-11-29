#!/usr/bin/env node
// The pre-1973 Northern Ireland council candidates' forename fills (layer 2 of the cleaned names,
// owner approval of 28 Nov 2026): for each initial-only or surname-only candidacy, the forename the
// same person's other candidacies of the same council and ward write out, under the rules of
// decideForenameFill (packages/core/src/printed-names.mjs), with the contests that supplied it.
//
// Reads the contest files of every council the councils registry flags pre1973Council, the
// cleaning table (data/elections/ni-local/name-abbreviations.json), the reviewed decisions on held
// cases (data/elections/ni-local/name-review-decisions.json: a forename the evidence settles, or the
// printed form kept, each with its citations) and the person ids the last re-stamp wrote on the
// election bundles (the records build). Writes
//   data/elections/ni-local/forename-fills.json   the fills the manifest build applies
//   data/elections/ni-local/name-review.csv       what is held for review, and why
// Neither the names as printed nor the names the person ids are keyed on change.
//
//   node scripts/ingest/ni-local/build-forename-fills.mjs [--check]
//   --check  write nothing; exit 1 if either file would change
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordPaths } from '@civgraph/config/node';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { manifestCouncilSets } from '@civgraph/registries/councils.mjs';
import { candidateDisplayName } from '@civgraph/core/election-domain.mjs';
import { cleanPrintedName, decideForenameFill, forenameMissing, reviewedFillDecision, surnameKey } from '@civgraph/core/printed-names.mjs';
import { csvField } from '@civgraph/core/csv.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SOURCE = 'data/elections-source/data/elections';
const TABLE_FILE = 'data/elections/ni-local/name-abbreviations.json';
const FILLS_FILE = 'data/elections/ni-local/forename-fills.json';
const REVIEW_FILE = 'data/elections/ni-local/name-review.csv';
const DECISIONS_FILE = 'data/elections/ni-local/name-review-decisions.json';
const check = process.argv.includes('--check');

/** @param {string} rel */
const readJson = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));
const table = readJson(TABLE_FILE);
/** @type {Record<string, Record<string, import('@civgraph/core/printed-names.mjs').ReviewDecision>>} */
const decisions = existsSync(path.join(ROOT, DECISIONS_FILE)) ? readJson(DECISIONS_FILE).decisions || {} : {};
/** @type {Set<string>} */
const decisionsUsed = new Set();
/**
 * The reviewed decision on a candidacy, if there is one.
 * @param {string} sourceFile
 * @param {string} name
 */
const decisionFor = (sourceFile, name) => {
  const d = decisions[sourceFile]?.[name];
  if (d) decisionsUsed.add(`${sourceFile}\u0000${name}`);
  return d;
};
const pre1973 = [...manifestCouncilSets(loadRegistry('councils')).pre1973].sort();

/** @param {string} body */
const councilOf = (body) => body.replace(/-aldermen$/, '');
/** @param {unknown} s */
const wardKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Person ids from the stamped bundles: sourceFile + candidate name -> personId.
/** @type {Map<string, number | null>} */
const stamps = new Map();
const bundleDir = recordPaths().ELECTION_BUNDLE_DIR;
const wanted = new Set(pre1973);
for (const file of readdirSync(bundleDir)) {
  const body = file.split('__')[0] || '';
  if (!file.endsWith('.json') || !wanted.has(body)) continue;
  const bundle = JSON.parse(readFileSync(path.join(bundleDir, file), 'utf8'));
  for (const result of bundle.results || []) {
    for (const c of result.candidates || []) {
      const k = `${result.sourceFile}\u0000${c.name}`;
      stamps.set(k, stamps.has(k) && stamps.get(k) !== (c.personId ?? null) ? null : (c.personId ?? null));
    }
  }
}

/** @type {import('@civgraph/core/printed-names.mjs').FillRow[]} */
const rows = [];
/** @type {Map<import('@civgraph/core/printed-names.mjs').FillRow, string>} */
const party = new Map();
for (const body of pre1973) {
  const dir = path.join(ROOT, SOURCE, body);
  if (!existsSync(dir)) continue;
  for (const date of readdirSync(dir).sort()) {
    if (!/^\d{4}/.test(date) || !statSync(path.join(dir, date)).isDirectory()) continue;
    for (const f of readdirSync(path.join(dir, date)).sort()) {
      if (!f.endsWith('.json') || f.startsWith('_')) continue;
      const sourceFile = `${SOURCE}/${body}/${date}/${f}`;
      const contest = JSON.parse(readFileSync(path.join(dir, date, f), 'utf8'));
      const ward = wardKey(contest.Constituency?.countInfo?.Constituency_Name || f.replace(/\.json$/, ''));
      /** @type {Set<string>} */
      const seen = new Set();
      for (const r of contest.Constituency?.countGroup || []) {
        const name = candidateDisplayName(r);
        if (!name || name === 'Non-transferable' || seen.has(name)) continue;
        seen.add(name);
        const row = {
          sourceFile, name, council: councilOf(body), ward, round: date, year: Number(date.slice(0, 4)),
          personId: stamps.get(`${sourceFile}\u0000${name}`) ?? null,
          cleaned: cleanPrintedName(name, table),
        };
        rows.push(row);
        party.set(row, String(r.Party_Name || ''));
      }
    }
  }
}

/** @type {Map<string, typeof rows>} */
const bySurname = new Map();
for (const r of rows) {
  const k = surnameKey(r.cleaned.parts.last);
  if (!k) continue;
  const list = bySurname.get(k) || [];
  list.push(r);
  bySurname.set(k, list);
}

/** @type {Record<string, Record<string, { first?: string, middle?: string, initialIs?: string, rule: string, personId: number | null, evidence: import('@civgraph/core/printed-names.mjs').FillEvidence[] }>>} */
const fills = {};
/** @type {string[][]} */
const review = [];
const counts = { candidacies: rows.length, unstamped: 0, forenameMissing: 0, filled: 0, reviewedFilled: 0, reviewedKept: 0, review: 0, women: 0, held: 0, heldResolved: 0 };
/** @type {string[]} reviewed decisions that no longer fit their candidacy */
const invalid = [];
const by = /** @type {Record<string, number>} */ ({});
/** @param {import('@civgraph/core/printed-names.mjs').FillEvidence[]} ev */
const evidenceText = (ev) => ev.map((e) => `${e.name} (${e.year}, ${e.sourceFile.slice(SOURCE.length + 1)})`).join('; ');

for (const r of rows) {
  if (r.personId === null) counts.unstamped += 1;
  if (!forenameMissing(r.cleaned)) continue;
  counts.forenameMissing += 1;
  const decision = decideForenameFill(r, bySurname.get(surnameKey(r.cleaned.parts.last)) || []);
  by[decision.reason] = (by[decision.reason] || 0) + 1;
  const heldHere = r.cleaned.held.find((h) => h.token === r.cleaned.parts.first);
  if (heldHere) counts.held += 1;
  const line = (/** @type {string} */ kind, /** @type {string} */ detail) => review.push([
    kind, decision.reason, String(r.year), r.council, r.ward, r.name, r.cleaned.display, r.personId === null ? '' : String(r.personId),
    party.get(r) || '', detail, r.sourceFile.slice(SOURCE.length + 1),
  ]);
  const reviewed = decision.kind === 'fill' ? undefined : decisionFor(r.sourceFile, r.name);
  const settled = reviewed ? reviewedFillDecision(r.cleaned, reviewed) : undefined;
  if (settled?.reason === 'invalid-decision') invalid.push(`${r.sourceFile} ${r.name}`);
  if (decision.kind === 'fill' && decision.first) {
    (fills[r.sourceFile] ||= {})[r.name] = { first: decision.first, rule: decision.reason, personId: r.personId, evidence: decision.evidence };
    counts.filled += 1;
    if (heldHere) counts.heldResolved += 1;
  } else if (settled?.kind === 'fill' && settled.first) {
    // A held case the review settled: the forename its citations give.
    (fills[r.sourceFile] ||= {})[r.name] = settled.initialIs
      ? { first: settled.first, initialIs: settled.initialIs, rule: settled.reason, personId: r.personId, evidence: settled.evidence }
      : { first: settled.first, rule: settled.reason, personId: r.personId, evidence: settled.evidence };
    counts.reviewedFilled += 1;
    if (heldHere) counts.heldResolved += 1;
  } else if (settled?.kind === 'none') {
    // The review kept the printed form (a woman's title, or nothing more to be found).
    counts.reviewedKept += 1;
    if (decision.kind === 'female') counts.women += 1;
  } else if (decision.kind === 'female') {
    counts.women += 1;
    // The person's other candidacies under a man's forename: perhaps a husband or father on the same record.
    const others = rows.filter((o) => o !== r && o.personId !== null && o.personId === r.personId && !o.cleaned.female);
    line('woman-title', others.length ? `record also holds: ${[...new Set(others.map((o) => o.name))].join('; ')}` : '');
  } else if (heldHere) {
    line('held-abbreviation', `${heldHere.token} could be ${heldHere.options.join(' or ')}${decision.evidence.length ? `; ${evidenceText(decision.evidence)}` : ''}`);
  } else if (decision.kind === 'review') {
    counts.review += 1;
    line('forename-review', evidenceText(decision.evidence));
  }
}
// Held abbreviations on a forename after the first ("William Ch. Seyers") are listed too.
for (const r of rows) {
  for (const h of r.cleaned.held) {
    if (h.token === r.cleaned.parts.first) continue;
    counts.held += 1;
    const reviewed = decisionFor(r.sourceFile, r.name);
    const settled = reviewed ? reviewedFillDecision(r.cleaned, reviewed) : undefined;
    if (settled?.kind === 'none') { counts.reviewedKept += 1; continue; }
    if (settled?.kind === 'fill' && settled.middle) {
      // A held middle abbreviation the review wrote out ("William Ch. Seyers": Charles).
      (fills[r.sourceFile] ||= {})[r.name] = { middle: settled.middle, rule: settled.reason, personId: r.personId, evidence: settled.evidence };
      counts.reviewedFilled += 1;
      continue;
    }
    if (reviewed) invalid.push(`${r.sourceFile} ${r.name}`);
    review.push(['held-abbreviation', 'middle-name', String(r.year), r.council, r.ward, r.name, r.cleaned.display, r.personId === null ? '' : String(r.personId), party.get(r) || '', `${h.token} could be ${h.options.join(' or ')}`, r.sourceFile.slice(SOURCE.length + 1)]);
  }
}
review.sort((a, b) => (a[0] || '').localeCompare(b[0] || '') || (a[3] || '').localeCompare(b[3] || '') || (a[2] || '').localeCompare(b[2] || '') || (a[5] || '').localeCompare(b[5] || ''));

const sortedFills = Object.fromEntries(Object.keys(fills).sort().map((k) => [k, Object.fromEntries(Object.keys(fills[k] || {}).sort().map((n) => [n, (fills[k] || {})[n]]))]));
const fillsText = `${JSON.stringify({
  schemaVersion: 1,
  description: 'Forenames filled into the cleaned names of pre-1973 Northern Ireland council candidates who were printed with an initial or a surname only (owner approval of 28 Nov 2026, layer 2). Each fill names the forename, the rule (same-person-forename: the same person on the person registry, the same council and ward or division, within 15 years, one forename only, no rival of the surname there; packages/core/src/printed-names.mjs decideForenameFill), the person id and the contests whose candidacies wrote the forename out. The manifest build applies a fill to the cleaned name only; the name as printed and candidateName are unchanged. Written by scripts/ingest/ni-local/build-forename-fills.mjs; held cases are in name-review.csv. A fill whose rule begins reviewed- settles a held case from the reviewed decisions (name-review-decisions.json), where its citations are.',
  counts: { filled: counts.filled, reviewed: counts.reviewedFilled },
  fills: sortedFills,
}, null, 1)}\n`;
const reviewText = [['kind', 'reason', 'year', 'council', 'ward', 'name', 'cleaned', 'personId', 'party', 'detail', 'sourceFile'], ...review].map((row) => row.map(csvField).join(',')).join('\n') + '\n';

const stale = Object.entries(decisions).flatMap(([file, byName]) => Object.keys(byName).map((name) => `${file}\u0000${name}`))
  .filter((k) => !decisionsUsed.has(k)).map((k) => k.replace('\u0000', ' '));
console.log(JSON.stringify({ ...counts, reasons: by, reviewRows: review.length, decisionsStale: stale.length, decisionsInvalid: invalid.length }, null, 1));
if (stale.length || invalid.length) {
  // A decision for a candidacy no longer held, or one that no longer fits its name: the review is out of step.
  for (const k of [...stale.map((s) => `stale: ${s}`), ...invalid.map((s) => `invalid: ${s}`)]) console.error(k);
  process.exit(1);
}
const changed = [[FILLS_FILE, fillsText], [REVIEW_FILE, reviewText]].filter(([file, text]) => {
  const at = path.join(ROOT, /** @type {string} */ (file));
  return !existsSync(at) || readFileSync(at, 'utf8') !== text;
});
if (check) {
  if (changed.length) { console.error(`out of date: ${changed.map(([f]) => f).join(', ')}`); process.exit(1); }
} else {
  for (const [file, text] of changed) writeFileSync(path.join(ROOT, /** @type {string} */ (file)), /** @type {string} */ (text));
  console.log(changed.length ? `wrote ${changed.map(([f]) => f).join(', ')}` : 'unchanged');
}
