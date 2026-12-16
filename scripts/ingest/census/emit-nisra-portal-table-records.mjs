#!/usr/bin/env node
/**
 * One approved-publication record for each NISRA data portal table that was new on 9 Dec 2026.
 *
 * The portal's 200 new tables (data/catalogues/nisra-portal-2026-12-09.csv, status new) are on R2 as
 * NISRA gave them (data/nisra-portal/2026-12-09/new/<CODE>.csv) but had no record, so Browse and search
 * could not reach them one by one. Each record is in the shape of the CSO PxStat cube records
 * (cso-emit-pxstat-gap-records.mjs): an approved-table-source linking the portal page, NISRA's PxStat
 * CSV and the Civgraph copy of 9 Dec 2026, with its size. The title is NISRA's; the description is
 * built from the table's code, area level and periods.
 *
 * RIGHTS: no new decision. The portal tables are Crown copyright under the Open Government Licence
 * v3.0 (www.nisra.gov.uk/crown-copyright), as for the 3,060 NISRA publication records already in
 * the gate (standing approval 3: re-use of an approved source).
 *
 *   node scripts/ingest/census/emit-nisra-portal-table-records.mjs --out nisra-portal-table-records.json
 *
 * Then merge into the gate under its own counts bucket:
 *
 *   node scripts/ingest/census/merge-census-pilot.mjs nisra-portal-table-records.json nisraPortal20261209 \
 *        cat1-nisra-portal-2026-12-09
 *
 * A later batch names its date and reads that day's re-take list (nisra-portal-retake-<date>.csv, whose
 * new tables have their R2 copy, size and periods): --batch 2026-12-16 gave the two tables NISRA added
 * on 10 Dec 2026, merged under nisraPortal20261216 cat1-nisra-portal-2026-12-16.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '@civgraph/loader/ingest-registries.mjs';

const args = process.argv.slice(2);
/** @param {string} name @param {string} [fallback] */
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};

const OUT = /** @type {string} */ (argOf('--out', 'nisra-portal-table-records.json'));
const FIRST = '2026-12-09';
const DATE = /** @type {string} */ (argOf('--batch', FIRST));
const LIST = /** @type {string} */ (argOf('--list', `data/catalogues/nisra-portal-${DATE === FIRST ? '' : 'retake-'}${DATE}.csv`));
const SHARD_DIR = 'data/database/approved-publication-sources-shards';
const LICENCE = 'OGL v3.0';
const ATTRIBUTION = 'Contains public sector information licensed under the Open Government Licence v3.0.';
const PXSTAT = 'https://ws-data.nisra.gov.uk/public/api.restful/PxStat.Data.Cube_API.ReadDataset/';

/**
 * The fields of nisra-portal-2026-12-09.csv this reads.
 * @typedef {{ code: string, title: string, updated: string, status: string, geography: string,
 *   first_period: string, last_period: string, bytes: string, mirror: string, source: string }} PortalRow
 */

/** @param {unknown} value */
const slugify = (value) => String(value)
  .normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);

/**
 * The periods a table covers, as its first and last period.
 * @param {Pick<PortalRow, 'first_period' | 'last_period'>} row
 */
const span = (row) => (row.first_period === row.last_period ? row.first_period : `${row.first_period} to ${row.last_period}`);

/**
 * The gate record for one new portal table.
 * @param {Omit<PortalRow, 'updated'>} row
 * @param {string} [date] the day the Civgraph copy was taken
 */
export function recordFor(row, date = FIRST) {
  const taken = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const code = row.code.toUpperCase();
  const title = row.title.trim() || code;
  const slug = `nisra-portal-${code}-${slugify(title)}`.toLowerCase();
  const year = (title.match(/\b(1[89]\d{2}|20\d{2})\b/) || [])[1];
  /** @type {{ [field: string]: unknown, date?: string, dateSource?: string }} */
  const record = {
    id: `approved-publication:${slug}`,
    slug: `approved-publication-${slug}`,
    type: 'approved-table-source',
    title,
    subtitle: 'NISRA / statistical-table / Browse/Tables plus Sources',
    category: 'Approved tables',
    provider: ['NISRA'],
    // The area level only where the table has an area dimension (codes all GSS area codes).
    description: `NISRA data portal table (matrix ${code})${row.geography ? ` by ${row.geography}` : ''}, ${span(row)}. `
      + `Published as a Books/Tables/Sources source-table record under the Open Government Licence v3.0. ${ATTRIBUTION}`,
    keywords: ['statistical-table', 'NISRA', 'OGL-v3.0', 'publish', 'approved-publication', code],
    proposedBrowsePath: 'Browse/Tables plus Sources',
    publicationStatus: 'approved-staged',
    license: LICENCE,
    licence: LICENCE,
    attribution: ATTRIBUTION,
    references: [
      { label: `NISRA data portal table ${code}`, url: `https://data.nisra.gov.uk/table/${code}`, note: LICENCE },
      { label: `PxStat CSV (${code})`, url: `${PXSTAT}${code}/CSV/1.0/en`, note: LICENCE },
      { label: `Civgraph copy of ${taken} (PxStat CSV)`, url: row.mirror, note: LICENCE },
    ],
    downloads: [
      { label: `Civgraph copy of ${taken}`, url: row.mirror, type: 'CSV', bytes: Number(row.bytes) },
      { label: 'NISRA (current edition)', url: `${PXSTAT}${code}/CSV/1.0/en`, type: 'CSV' },
    ],
    approval: {
      stagingId: `nisra-portal-${code.toLowerCase()}`,
      recommendedAction: 'publish',
      batchId: `cat1-nisra-portal-${date}`,
      reviewState: 'approval-ready',
      sourceResolutionStatus: 'resolved-nisra-pxstat',
      sourceResolutionConfidence: 'high',
      defaultAction: 'publish-as-books-tables-sources-entry-after-approval',
      defaultConfidence: 'high',
    },
  };
  if (year) {
    record.date = year;
    record.dateSource = 'title';
  }
  return record;
}

function main() {
  // The tables the gate already covers, read from its shards so this cannot drift from them.
  const covered = new Set();
  for (const file of readdirSync(SHARD_DIR)) {
    for (const record of JSON.parse(readFileSync(`${SHARD_DIR}/${file}`, 'utf8')).items || []) {
      if (!(record.provider || []).includes('NISRA')) continue;
      for (const match of JSON.stringify(record).matchAll(/data\.nisra\.gov\.uk\/table\/([A-Za-z0-9]+)|nisra\.gov\.uk\/public\/api\.restful\/PxStat\.Data\.Cube_API\.ReadDataset\/([A-Za-z0-9]+)\//g)) {
        covered.add(/** @type {string} one of the two groups matched */ (match[1] || match[2]).toUpperCase());
      }
    }
  }
  const rows = /** @type {PortalRow[]} */ (/** @type {unknown} */ (parseCsv(readFileSync(LIST, 'utf8'))));
  const fresh = rows.filter((row) => row.status === 'new');
  const records = fresh.filter((row) => !covered.has(row.code.toUpperCase())).map((row) => recordFor(row, DATE));
  writeFileSync(OUT, `${JSON.stringify({ sources: records }, null, 2)}\n`);
  console.log(`Wrote ${records.length} record(s) to ${OUT}: ${fresh.length} new tables, ${fresh.length - records.length} already in the gate.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
