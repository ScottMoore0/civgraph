#!/usr/bin/env node
/**
 * One index that answers "where is this corpus, and how do I fetch it".
 *
 * THE PROBLEM
 *
 * Civgraph's raw material is spread across three stores with no single map of them:
 *
 *   - R2 (data.civgraph.net)   -- fast, costs money, listable only via the API endpoints
 *   - Internet Archive         -- free and permanent, 151 items, but you must know the id
 *   - local disk only          -- not published anywhere, invisible to everyone
 *
 * Anyone wanting a file had to know which store it was in before they could look. The R2
 * side is listable at /_api/data-index, the IA side is partly covered by
 * raw-source-ia-mirrors.json (252 sources, per-FILE detail), and the local-only side was
 * recorded nowhere at all. This is the CORPUS-level map across all three.
 *
 * DELIBERATELY CORPUS-LEVEL, NOT FILE-LEVEL. Per-file resolution already exists and should
 * not be duplicated: /_api/data-index for R2, raw-source-ia-mirrors.json for mirrored raw
 * sources, and the IA item pages for everything else. Restating 1.9 million object keys here
 * would be a second copy to keep true. Each entry says which of those to ask.
 *
 * RIGHTS come from the R2 publication allowlist where the corpus is on R2, because that file
 * is already the reviewed record of what may be published and why. Nothing is asserted here
 * that is not asserted there.
 *
 * Sizes are stamped with measuredAt and will drift. They are for judging whether a download
 * is minutes or hours, not for accounting.
 *
 *   node scripts/build/corpus-index.mjs
 *   node scripts/build/corpus-index.mjs --check     # fails if stale; used by the gate
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { SITE } from '@civgraph/config/node';

const ALLOWLIST = 'data/database/r2-publication-allowlist.json';
const IA_MIRRORS = 'data/database/raw-source-ia-mirrors.json';
const OUT = 'data/database/corpus-index.json';
// Corpora whose rights do not allow them to be named publicly (owner, 9 Nov 2026) are defined in a
// gitignored file and indexed only in the gitignored private index, never in OUT (which dist/ ships).
const PRIVATE_CORPORA = 'data/database/corpus-index.private-corpora.json';
const PRIVATE_OUT = 'data/database/corpus-index.private.json';
const CHECK = process.argv.includes('--check');

const MEASURED_AT = '2026-08-31';
const R2_BASE = `${SITE.dataOrigin}/`;
const IA_DETAILS = 'https://archive.org/details/';
const IA_DOWNLOAD = 'https://archive.org/download/';

/**
 * The editorial layer: what corpora exist and where they live. Held here rather than in a
 * separate data file because every field is a judgement someone should read in review --
 * which store a corpus belongs in, and who may see it.
 *
 * access: 'public'       -- listed by /_api/data-index, fetchable by anyone
 *         'contributors' -- NOT in the publication allowlist; enumerable only via the
 *                           Access-gated /_api/contributions/r2-index. Note that objects
 *                           remain fetchable by exact key: not listing is not access control.
 *         'none'         -- held locally, published nowhere
 */
const CORPORA = [
  // ---- on R2, public ----
  { id: 'cso-pxstat', title: 'CSO PxStat statistical cubes', provider: 'CSO', jurisdiction: 'IE',
    store: 'r2', access: 'public', r2Prefix: 'data/cso-pxstat/',
    // The copy of 29 April 2026 (12,528 cubes, 25,060 files, 7.9 GB, measured 31 Aug) and the
    // fetch of 9 December 2026 (4,203 keys, 0.78 GB, w52-roi-fetch), new keys only.
    measured: { measuredAt: '2026-12-10', files: 29263, gigabytes: 8.7 },
    note: 'All 13,313 matrices in the PxStat collection of 9 Dec 2026, as JSON-stat plus release metadata: '
      + '12,528 copied on 29 Apr 2026 at data/cso-pxstat/<first 3 characters>/<code>.json; the 785 new since then '
      + 'at data/cso-pxstat/2026-12-09/; the 9 Dec 2026 edition of 1,315 revised cubes at '
      + 'data/cso-pxstat/revisions/2026-12-09/, their April copies kept as the earlier edition.' },
  { id: 'datagovie', title: 'data.gov.ie mirror (Open Data Portal Ireland)', provider: 'data.gov.ie', jurisdiction: 'IE',
    // 'both', and the newer note: the Internet Archive upload finished on 2026-09-03 and
    // the committed index was updated by hand to say so, while this table was not. The
    // merge below preserves hand-added fields but cannot correct a field the generator
    // itself emits, so a stale entry here reopened the same four-line diff every rebuild.
    store: 'both', access: 'public', r2Prefix: 'data/datagovie/',
    measured: { files: 30241, gigabytes: 144.54, packages: 20700, measuredAt: '2026-09-03' },
    // The items that exist on the Internet Archive. ccby-005, -007, -008, -011, -012 and -014 to
    // -017 were listed here by hand but do not exist (link review, 24 Nov 2026), so the generator
    // now emits the list itself.
    iaIdentifiers: ['civgraph-datagovie-ccby-004', 'civgraph-datagovie-ccby-006', 'civgraph-datagovie-ccby-013',
      'civgraph-datagovie-ccbysa-001', 'civgraph-datagovie-cc0-001'],
    note: 'Licence is per package; see data/database/datagovie-licence-summary.json before reusing '
      + 'files from a given package. IA is the permanent home: every file with a recognised open '
      + 'licence that IA will accept is there, one item per licence class '
      + '(civgraph-datagovie-<ccby|ccbysa|cc0>-NNN), each carrying the matching licenceurl. '
      + 'R2 data/datagovie/ is the full mirror including material IA excludes. '
      + 'R2 data/sources/datagovie-pending-ia/ was a temporary holding copy taken while IA was '
      + 'saturated and is now fully superseded by the IA items. Per-file provenance: '
      + 'data/datagovie/_provenance.json on R2.' },
  { id: 'maps', title: 'Boundary geometry and map layers', provider: 'various', jurisdiction: 'IE/NI',
    store: 'r2', access: 'public', r2Prefix: 'data/maps/',
    note: 'Runtime store for the map viewer. Must stay on R2: the site fetches it directly.' },
  { id: 'pointclouds', title: 'Point clouds as 3D Tiles', provider: 'OpenDataNI', jurisdiction: 'NI',
    store: 'r2', access: 'public', r2Prefix: 'data/pointclouds/',
    measured: { files: 393355, gigabytes: 32.95 },
    note: 'Runtime store: deck.gl Tile3DLayer fetches these directly, so they cannot move to IA.' },
  { id: 'books', title: 'NI Hansard, Acts and boundary reports', provider: 'Parliament of Northern Ireland', jurisdiction: 'NI',
    store: 'both', access: 'public', r2Prefix: 'data/books/',
    iaIdentifiers: ['civgraph-ni-hansard-1921-1945', 'civgraph-ni-acts-sro-1921-1932'] },
  // The 9 Dec 2026 R2 listing (gap audit C) plus the files fetched on 9-10 Dec 2026, which went
  // under new keys: data/nisra-files/2026-12-09/ (326 files, 0.18 GB) and, for the portal,
  // 2026-12-09/new/ (200 tables) and revisions/2026-12-09/ (216 updated tables, 0.42 GB together).
  { id: 'nisra-files', title: 'NISRA source mirror', provider: 'NISRA', jurisdiction: 'NI',
    store: 'both', access: 'public', r2Prefix: 'data/nisra-files/',
    measured: { files: 33919, gigabytes: 7.70, measuredAt: '2026-12-10' },
    iaIdentifiers: ['civgraph-nisra-statistics-csv-tables'],
    note: 'Originals and cleaned tables of the July 2026 mirror, plus 326 files fetched on 9-10 Dec 2026 '
      + 'under data/nisra-files/2026-12-09/<NISRA path>, listed in data/catalogues/nisra-files-2026-12-09.csv.' },
  { id: 'nisra-portal', title: 'NISRA portal tables, cleaned', provider: 'NISRA', jurisdiction: 'NI',
    store: 'r2', access: 'public', r2Prefix: 'data/nisra-portal/',
    measured: { files: 1531, gigabytes: 0.47, measuredAt: '2026-12-10' },
    note: '1,115 cleaned tables of 16 Jul 2026 (cleaned/), plus, as PxStat CSV, 200 tables new on 9 Dec 2026 '
      + '(2026-12-09/new/) and 216 updated since July (revisions/2026-12-09/; the cleaned copies are kept). '
      + 'Listed in data/catalogues/nisra-portal-2026-12-09.csv. FCDEA, FCLGD and FCWARD in cleaned/ give Area farmed, '
      + 'Crops and Grass ten times too large for 2012-2019; corrected copies are in cleaned/2026-12-15/ '
      + '(data/catalogues/nisra-portal-corrections.json).' },
  { id: 'nisra-census-2026-12-09', title: 'NISRA census files fetched 9-10 Dec 2026', provider: 'NISRA', jurisdiction: 'NI',
    store: 'r2', access: 'public', r2Prefix: 'data/census/ni-2026-12-09/',
    measured: { files: 310, gigabytes: 0.15, measuredAt: '2026-12-10' },
    note: '285 commissioned tables of 2011 and 2021, 9 ad hoc tables, the settlements-and-wards bulk download '
      + 're-issued in August 2026, the veterans tables, the Grid Square product and 10 methodology files and bulletins, '
      + 'at their NISRA paths. Listed in data/catalogues/nisra-files-2026-12-09.csv (group census).' },
  { id: 'deprivation', title: 'NI Multiple Deprivation Measure originals', provider: 'NISRA', jurisdiction: 'NI',
    store: 'r2', access: 'public', r2Prefix: 'data/deprivation/',
    measured: { files: 6, gigabytes: 0.007 } },
  { id: 'thumbnails', title: 'Rendered feature thumbnails', provider: 'Civgraph', jurisdiction: 'IE/NI',
    store: 'r2', access: 'public', r2Prefix: 'data/thumbnails/',
    measured: { files: 47521, gigabytes: 0.204 },
    note: 'Derived renders. Rights follow the source maps.' },
  { id: 'oireachtas-fulltext', title: 'Oireachtas debates, full text', provider: 'Oireachtas', jurisdiction: 'IE',
    store: 'r2', access: 'public', r2Prefix: 'data/sources/oireachtas-fulltext/' },


  // ---- Internet Archive ----
  { id: 'opendatani', title: 'Open Data NI mirror', provider: 'OpenDataNI', jurisdiction: 'NI',
    store: 'internet-archive', access: 'public',
    licence: 'OGL v3.0',
    iaIdentifiers: ['civgraph-opendatani-data-001', 'civgraph-opendatani-data-004', 'civgraph-opendatani-data-005',
      'civgraph-opendatani-data-006', 'civgraph-opendatani-data-007', 'civgraph-opendatani-data-008',
      'civgraph-opendatani-data-009', 'civgraph-opendatani-data-010', 'civgraph-opendatani-data-011'],
    measured: { localFiles: 5331, localGigabytes: 221.51, iaFiles: 2093, iaGigabytes: 38.94 },
    coverage: 'PARTIAL',
    note: 'Held on IA rather than R2 by decision, 2026-08-31, for durability and to keep 221.5 GB '
      + 'off paid storage. Coverage is thin and should not be read as done: counted from the IA '
      + 'metadata API on 2026-08-31, the nine items hold 2,093 files / 38.94 GB against 5,331 '
      + 'local files / 221.51 GB -- 39 per cent of files but only 17.6 per cent by volume, so the '
      + 'large files are disproportionately the missing ones. Identifiers -002 and -003 return no '
      + 'files and are effectively absent. Completing this mirror is outstanding work.' },
  { id: 'cso-historical-reports', title: 'CSO historical census and statistical reports', provider: 'CSO', jurisdiction: 'IE',
    store: 'internet-archive', access: 'public', licence: 'CC BY 4.0',
    iaIdentifiers: ['civgraph-cso-historical-reports'],
    measured: { localFiles: 5743, localGigabytes: 4.74 },
    note: '2,172 reports, PDF 1841-1991 plus SAPS 2016/2022.' },
  { id: 'raw-sources', title: 'Raw source files for Browse records', provider: 'various', jurisdiction: 'IE/NI',
    store: 'internet-archive', access: 'public',
    iaIdentifiers: ['civgraph-data-gov-ie-raw-sources', 'civgraph-open-data-ni-raw-sources'],
    note: 'Per-FILE resolution for these lives in data/database/raw-source-ia-mirrors.json, '
      + 'including names, formats, sizes and checksums.' },
  { id: 'scanned-maps', title: 'Scanned historic maps', provider: 'OSNI / Tailte Éireann / CSO / NISRA', jurisdiction: 'IE/NI',
    store: 'internet-archive', access: 'public',
    iaIdentifiers: ['civgraph-osni-maps', 'civgraph-tailte-eireann-maps', 'civgraph-cso-maps',
      'civgraph-nisra-maps', 'civgraph-osi-maps', 'civgraph-osni-boundary-data'],
    note: 'Plus ~120 per-sheet items for the 1974/1984/1992 LGD boundary map series, referenced '
      + 'individually from the map records rather than listed here.' },

  // ---- held locally, published nowhere ----
  { id: 'nisra-wayback', title: 'NISRA pages recovered from the Wayback Machine', provider: 'NISRA', jurisdiction: 'NI',
    store: 'local-only', access: 'none', licence: 'OGL v3.0',
    measured: { localFiles: 24889, localGigabytes: 14.16 },
    note: 'Candidate for IA. OGL, not runtime-fetched.' },
  { id: 'proni', title: 'PRONI eCatalogue material', provider: 'PRONI', jurisdiction: 'NI',
    store: 'local-only', access: 'none',
    measured: { localFiles: 5119, localGigabytes: 9.9 },
    note: 'The /proni app serves search from D1; these are the underlying files.' },
  { id: 'oireachtas-opendata', title: 'Oireachtas open data, structured', provider: 'Oireachtas', jurisdiction: 'IE',
    store: 'local-only', access: 'none',
    measured: { localFiles: 5290, localGigabytes: 5.04 },
    note: 'The full-text side is already on R2; this is the structured counterpart.' },
  { id: 'tellus', title: 'Tellus airborne geophysics', provider: 'GSNI', jurisdiction: 'NI',
    store: 'local-only', access: 'none', licence: 'OGL v3.0',
    measured: { localFiles: 27435, localGigabytes: 4.94 },
    note: 'Derived rasters are already published under data/maps/; these are the source grids.' },
  { id: 'niassembly-xml', title: 'NI Assembly XML dumps', provider: 'NI Assembly', jurisdiction: 'NI',
    store: 'local-only', access: 'none',
    measured: { localFiles: 2, localGigabytes: 4.47 } },
];

if (!existsSync(ALLOWLIST)) {
  console.error(`FAIL: ${ALLOWLIST} is missing; it is the source of the rights text.`);
  process.exit(1);
}
const allowlist = JSON.parse(readFileSync(ALLOWLIST, 'utf8'));
/** @type {Map<string, string>} */
const rightsByPrefix = new Map((allowlist.prefixes || []).map((/** @type {{ prefix: string, rights: string }} */ p) => [p.prefix, p.rights]));
const iaMirrors = existsSync(IA_MIRRORS) ? JSON.parse(readFileSync(IA_MIRRORS, 'utf8')) : null;

const privateCorpora = existsSync(PRIVATE_CORPORA) ? JSON.parse(readFileSync(PRIVATE_CORPORA, 'utf8')) : [];
const privateIds = new Set(privateCorpora.map((/** @type {{ id: string }} */ c) => c.id));
/**
 * @typedef {{ id: string, title: string, provider: string, jurisdiction: string, store: string, access: string,
 *   coverage?: unknown, r2?: { prefix: string, baseUrl: string, allowlisted: boolean, listVia: string },
 *   internetArchive?: { identifier: string, details: string, download: string, bulk: string }[],
 *   rights?: string, measured?: { measuredAt: string, localGigabytes?: number }, note?: string }} CorpusEntry
 */
/** @type {CorpusEntry[]} */
const allEntries = [...CORPORA, ...privateCorpora].map((corpus) => {
  /** @type {CorpusEntry} */
  const entry = {
    id: corpus.id,
    title: corpus.title,
    provider: corpus.provider,
    jurisdiction: corpus.jurisdiction,
    store: corpus.store,
    access: corpus.access,
  };
  if (corpus.coverage) entry.coverage = corpus.coverage;

  // A corpus under an allowlisted prefix (data/census/ni-2026-12-09/ under data/census/) is covered
  // by that entry: the nearest enclosing prefix gives its rights.
  const allowedBy = corpus.r2Prefix
    ? [...rightsByPrefix.keys()].filter((p) => corpus.r2Prefix.startsWith(p)).sort((a, b) => b.length - a.length)[0]
    : undefined;
  if (corpus.r2Prefix) {
    entry.r2 = {
      prefix: corpus.r2Prefix,
      baseUrl: R2_BASE + corpus.r2Prefix,
      allowlisted: Boolean(allowedBy),
      listVia: corpus.access === 'public'
        ? `${SITE.origin}/_api/data-index?prefix=${encodeURIComponent(corpus.r2Prefix)}`
        : `${SITE.origin}/_api/contributions/r2-index?prefix=${encodeURIComponent(corpus.r2Prefix)}`,
    };
  }
  if (corpus.iaIdentifiers?.length) {
    entry.internetArchive = corpus.iaIdentifiers.map((/** @type {string} */ identifier) => ({
      identifier,
      details: IA_DETAILS + identifier,
      download: IA_DOWNLOAD + identifier,
      // `ia` CLI equivalent, because bulk retrieval by hand from a details page is miserable.
      bulk: `ia download ${identifier}`,
    }));
  }
  const rights = corpus.licence || (allowedBy ? rightsByPrefix.get(allowedBy) : undefined);
  if (rights) entry.rights = rights;
  // A corpus may carry its own measuredAt. datagovie was re-measured on 2026-09-03 when the
  // Internet Archive upload finished, after the sweep that produced MEASURED_AT, and stamping
  // the sweep date over it would misdate a figure that is newer than the sweep.
  if (corpus.measured) {
    entry.measured = { measuredAt: MEASURED_AT, ...corpus.measured };
  }
  if (corpus.note) entry.note = corpus.note;
  return entry;
});
const entries = allEntries.filter((e) => !privateIds.has(e.id));

const counts = entries.reduce((acc, entry) => {
  acc[entry.store] = (acc[entry.store] || 0) + 1;
  return acc;
}, /** @type {Record<string, number>} */ ({}));

const index = {
  schemaVersion: 1,
  description: 'Corpus-level map of where Civgraph\'s raw material lives and how to fetch it. '
    + 'Per-file resolution is deliberately not duplicated here: use the listVia endpoint for R2, '
    + 'raw-source-ia-mirrors.json for mirrored raw sources, or the Internet Archive item page.',
  measuredAt: MEASURED_AT,
  stores: {
    r2: { base: R2_BASE, note: 'Public prefixes are listable at /_api/data-index. Everything in the bucket, including unallowlisted prefixes, is listable by contributors at /_api/contributions/r2-index.' },
    internetArchive: { base: IA_DETAILS, note: 'Free, permanent, no authentication. `ia download <identifier>` retrieves a whole item.' },
    localOnly: { note: 'Held on the maintainer\'s disk and published nowhere. Listed so the gap is visible rather than forgotten.' },
  },
  counts,
  perFileIndexes: iaMirrors
    ? [{ file: IA_MIRRORS, covers: `${iaMirrors.summary?.totalSources ?? '?'} sources, ${iaMirrors.summary?.files ?? '?'} files`, note: 'names, formats, sizes and checksums' }]
    : [],
  corpora: entries,
};

/**
 * Keep what this generator does not produce.
 *
 * The table above is this script's own knowledge: ids, stores, prefixes, measured sizes.
 * The committed file also carries things measured or written elsewhere and added by hand --
 * Internet Archive identifiers and download hints for 14 items, the per-file datagovie
 * provenance index, licence-class breakdowns, truncated-zip counts. Rebuilding used to drop
 * 124 lines of that, because the generator emits an object and an object replaces a file.
 *
 * So a rebuild MERGES: every field this script computes wins, and every field it knows
 * nothing about is carried across untouched. The alternative was what actually happened --
 * the gate called the file stale, rebuilding it destroyed the richer half, and the only
 * safe move was to leave a failing check in place and tell people to ignore it.
 */
/**
 * @param {unknown} generated
 * @param {unknown} existing
 * @returns {unknown}
 */
function preserveUnknown(generated, existing) {
  if (!existing || typeof existing !== 'object' || Array.isArray(existing)) return generated;
  if (!generated || typeof generated !== 'object' || Array.isArray(generated)) return generated;
  /** @type {Record<string, unknown>} */
  const merged = { ...generated };
  for (const [key, value] of Object.entries(existing)) {
    merged[key] = (key in merged) ? preserveUnknown(merged[key], value) : value;
  }
  return merged;
}

/** @param {{ corpora?: { id: string }[], perFileIndexes?: { file: string }[] }} generated */
function mergeWithExisting(generated) {
  if (!existsSync(OUT)) return generated;
  let previous;
  try { previous = JSON.parse(readFileSync(OUT, 'utf8')); } catch { return generated; }
  const byId = new Map((previous.corpora || []).map((/** @type {{ id: string }} */ c) => [c.id, c]));
  const corpora = (generated.corpora || []).map((c) => preserveUnknown(c, byId.get(c.id)));
  // perFileIndexes is a list of hand-recorded pointers and the generator knows only one of
  // them, so union by file rather than replace.
  const known = new Set((generated.perFileIndexes || []).map((p) => p.file));
  const perFileIndexes = [
    ...(generated.perFileIndexes || []),
    ...(previous.perFileIndexes || []).filter((/** @type {{ file: string }} */ p) => !known.has(p.file)),
  ];
  return preserveUnknown({ ...generated, corpora, perFileIndexes }, previous);
}

const body = `${JSON.stringify(mergeWithExisting(index), null, 2)}\n`;

if (CHECK) {
  const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
  if (current !== body) {
    console.error(`FAIL: ${OUT} is stale. Rebuild: node scripts/build/corpus-index.mjs`);
    process.exit(1);
  }
  console.log(`PASS: ${OUT} matches (${entries.length} corpora).`);
  process.exit(0);
}

writeFileSync(OUT, body);
if (privateCorpora.length) {
  writeFileSync(PRIVATE_OUT, `${JSON.stringify({ ...index, corpora: allEntries, note: 'PRIVATE: gitignored; includes corpora that must not be named publicly.' }, null, 2)}
`);
  console.log(`Wrote ${PRIVATE_OUT}: ${allEntries.length} corpora (private, gitignored).`);
}
console.log(`Wrote ${OUT}: ${entries.length} corpora.`);
for (const [store, n] of Object.entries(counts)) console.log(`  ${String(n).padStart(2)}  ${store}`);
const gap = entries.filter((e) => e.store === 'local-only');
const gapGb = gap.reduce((sum, e) => sum + (e.measured?.localGigabytes || 0), 0);
console.log(`  ${gap.length} corpora (${gapGb.toFixed(1)} GB) are published nowhere.`);
