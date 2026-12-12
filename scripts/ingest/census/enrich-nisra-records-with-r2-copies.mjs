#!/usr/bin/env node
/**
 * Give the NISRA publication records a link to Civgraph's own copy of each file they list that was
 * fetched on 9-10 Dec 2026 (data/catalogues/nisra-files-2026-12-09.csv: NISRA's address and the R2
 * copy). The copy goes beside NISRA's link, as the Internet Archive copies do on the Open Data NI
 * records (reenrich-opendatani-with-ia.mjs), so a file stays reachable if NISRA moves or drops it.
 *
 * Only links whose NISRA address is in the list gain a copy; nothing is removed or reordered. In-place
 * update of the sharded gate; the record count does not change. Idempotent.
 *
 * Usage: node scripts/ingest/census/enrich-nisra-records-with-r2-copies.mjs [data/catalogues/nisra-files-2026-12-09.csv]
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readApprovedPublicationGate, writeApprovedPublicationSources } from '../../lib/approved-publication-index.mjs';
import { MIRROR } from '@civgraph/intake/item-status.mjs';

const LIST = 'data/catalogues/nisra-files-2026-12-09.csv';
const NISRA_ID = 'approved-publication:nisra-pub-';

/** @typedef {{ label?: string, url?: string, type?: string, source?: string, status?: string }} Download */
/** @typedef {{ id?: string, downloads?: Download[] }} GateRecord */

/**
 * One address for both spellings of a NISRA link: percent-encoded or not, any letter case.
 * @param {string} url
 * @returns {string}
 */
export function sameFile(url) {
  try {
    const u = new URL(url);
    return `${u.host}${decodeURIComponent(u.pathname)}`.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * {NISRA address: R2 copy} from the list's `source` and `mirror` columns.
 * @param {string} csv
 * @returns {Map<string, string>}
 */
export function copiesFrom(csv) {
  const [header = '', ...lines] = csv.trim().split(/\r?\n/);
  const columns = splitCsv(header);
  const source = columns.indexOf('source');
  const mirror = columns.indexOf('mirror');
  if (source < 0 || mirror < 0) throw new Error('the list needs source and mirror columns');
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const line of lines) {
    const cells = splitCsv(line);
    out.set(sameFile(cells[source] || ''), cells[mirror] || '');
  }
  return out;
}

/**
 * The cells of one CSV line (double-quoted cells may hold commas and doubled quotes).
 * @param {string} line
 * @returns {string[]}
 */
function splitCsv(line) {
  /** @type {string[]} */
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { cells.push(cell); cell = ''; } else cell += c;
  }
  cells.push(cell);
  return cells;
}

/**
 * Add, in place, a copy link after the NISRA records' links whose file Civgraph holds.
 * @param {GateRecord[]} sources
 * @param {Map<string, string>} copies
 * @returns {{ records: number, linked: number }}
 */
export function addCopies(sources, copies) {
  let records = 0;
  let linked = 0;
  for (const s of sources) {
    if (!String(s.id || '').startsWith(NISRA_ID) || !Array.isArray(s.downloads)) continue;
    const have = new Set(s.downloads.map((d) => d.url));
    /** @type {Download[]} */
    const extra = [];
    for (const d of s.downloads) {
      const copy = copies.get(sameFile(d.url || ''));
      if (!copy || have.has(copy)) continue;
      have.add(copy);
      extra.push({ label: `${d.label} (Civgraph copy)`, url: copy, ...(d.type ? { type: d.type } : {}), source: 'Civgraph', status: MIRROR.mirrored });
    }
    if (extra.length) { s.downloads.push(...extra); records += 1; linked += extra.length; }
  }
  return { records, linked };
}

function main() {
  const copies = copiesFrom(readFileSync(process.argv[2] || LIST, 'utf8'));
  const { manifest: gate, sources } = readApprovedPublicationGate();
  const { records, linked } = addCopies(/** @type {GateRecord[]} */ (sources), copies);
  const { sources: _s, items: _i, ...meta } = gate;
  const res = writeApprovedPublicationSources(meta, sources);
  console.log(`Added ${linked} links to Civgraph's copies across ${records} NISRA records (${copies.size} files listed); gate ${res.total} across ${res.shardCount} shards.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
