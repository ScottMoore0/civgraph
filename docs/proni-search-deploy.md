# PRONI catalogue search — Cloudflare D1 deploy runbook

> Some scripts named below were archived in November 2026 (docs/ARCHIVE.md, "Archived scripts"); they are in the archive copies and in git history, not in `scripts/`.

> **Status: current runbook.** The PRONI D1 database and `PRONI_DB` binding are
> live; the binding is recorded in `wrangler.toml` and `docs/cloudflare-inventory.md`.
> Use this when redeploying or rebuilding the search index, not as pending work.

The PRONI search box (`/browse/#/proni`) calls the Pages Function
`functions/_api/proni/search.js` (code in `packages/api/src/handlers/proni/`), which queries a Cloudflare **D1** database
(SQLite + FTS5) bound as **`PRONI_DB`**. The code ships with the site; the D1
database is provisioned once in the Cloudflare account.

Requires the **Workers Paid plan** ($5/mo) for the import only — free tier caps
D1 at 100k row-writes/day, and the import is ~1.5M rows. Search itself is
read-only and runs within free-tier read limits, so the plan can be dropped
after import if the data is static (see "Downgrading" below).

## Build the artifacts (from the combined detail set)

```bash
# 1. Build the local SQLite (external-content FTS5) from the combined JSONL
python scripts/records/proni/build-proni-d1.py \
  --src D:/PRONI/eCatalogue/detail-combined-with-containers-20260701.jsonl \
  --sqlite D:/PRONI/eCatalogue/proni.sqlite \
  --sql D:/PRONI/eCatalogue/proni-d1.sql.gz

# 2. Emit small, retry-safe D1 import parts from that SQLite
python scripts/records/proni/build-proni-d1-parts.py \
  --sqlite D:/PRONI/eCatalogue/proni.sqlite \
  --outdir D:/PRONI/eCatalogue/d1-parts
# -> 000-schema.sql (table + FTS + AFTER INSERT trigger) + numbered insert parts
```

Why parts, not one file: D1 rejects a single SQL statement over ~100 KB
(`SQLITE_TOOBIG`) and a single `d1 execute --file` of the whole 190 MB dump
exceeds the server execution window. The parts use ≤100 rows per statement,
~60k rows per file, `INSERT OR IGNORE` (retry-safe), and a trigger that builds
the FTS index incrementally (no heavy one-shot rebuild). `wrangler d1 import`
does **not** exist — the load path is `wrangler d1 execute --file`.

## Create + import

```bash
npx wrangler d1 create proni-catalogue          # note the database_id

# Run every part in order, retrying transient "fetch failed" blips:
for f in $(ls D:/PRONI/eCatalogue/d1-parts/*.sql | sort); do
  for attempt in 1 2 3 4 5; do
    npx wrangler d1 execute proni-catalogue --remote --yes --file="$f" && break
  done
done

# Verify
npx wrangler d1 execute proni-catalogue --remote --command "SELECT count(*) FROM proni;"
npx wrangler d1 execute proni-catalogue --remote --command \
  "SELECT ref,title FROM proni WHERE ref='BG/1';"
npx wrangler d1 execute proni-catalogue --remote --command \
  "SELECT p.ref,p.title FROM proni_fts f JOIN proni p ON p.rowid=f.rowid WHERE proni_fts MATCH 'antrim minute*' ORDER BY bm25(proni_fts) LIMIT 3;"
```

## Record the load

Once the verify queries pass, record the load: the sitemap dates the PRONI pages by the
catalogue's latest load (scripts/build/build-sitemap.mjs), not by the build day.

```bash
node scripts/records/proni/record-load.mjs --what "full re-import of the <month> crawl" --rows <count from the verify query>
node scripts/build/build-sitemap.mjs   # re-dates site/sitemaps/proni.xml and data/database/sitemap-lastmod.tsv
```

Commit data/proni/catalogue-loads.json with the sitemaps. `--date YYYY-MM-DD` records a load
that finished on an earlier day; a date at or before the latest recorded load is refused. The
first entry (4 July 2026) was set on 4 December 2026 from the load logs, since no date had been
recorded before.

## Migration 0002: record years on `proni` (w53-proni-speed)

Prepared 13 Dec 2026; **run only on the owner's yes**. Files:
`scripts/records/proni/migrations/0002-proni-years/` (`01-years.sql` … `08-years.sql`,
`09-indexes.sql`, `verify.sql`). It copies each record's Extracted Dates years
(`ext.ext_start_year`, `ext.ext_end_year`) into `proni.start_year`/`end_year` (the
columns exist on the live table from the first load, unindexed, and differ from `ext` on
4,678 rows), then builds the two year indexes. Every statement is idempotent: a part can be
run again after a failure, and a second run writes nothing.

Deploy order does not matter. The code asks D1 once per isolate whether both indexes exist
(`yearsOnProni`, rechecked every 10 minutes while they do not): until `09-indexes.sql` has
run it keeps reading the years from `ext`, as now.

```bash
# 0. a restore point (note the bookmark it prints)
npx wrangler d1 time-travel info proni-catalogue

# 1. the years, by rowid range (8 files, 78 statements of 20,000 rows)
for f in scripts/records/proni/migrations/0002-proni-years/0[1-8]-years.sql; do
  npx wrangler d1 execute proni-catalogue --remote --file "$f" || break
done

# 2. check: every count must be 0
npx wrangler d1 execute proni-catalogue --remote --file scripts/records/proni/migrations/0002-proni-years/verify.sql

# 3. the indexes, last
npx wrangler d1 execute proni-catalogue --remote --file scripts/records/proni/migrations/0002-proni-years/09-indexes.sql

# 4. check again: 0 mismatches, and both indexes listed
npx wrangler d1 execute proni-catalogue --remote --file scripts/records/proni/migrations/0002-proni-years/verify.sql
```

Cost, measured on a local copy of the 4 July 2026 load (local D1, miniflare): the years
parts wrote 4,678 rows and read about 4.6 million, the longest statement 50 ms; the indexes
wrote 3,076,356 rows and read 6.2 million, the longest statement 1.7 s; the database grew by
about 94 MB (two indexes of 41 MB). On the paid plan that is about 3.1 million row writes.

Undo: `DROP INDEX IF EXISTS proni_years_asc; DROP INDEX IF EXISTS proni_years_desc;` (the
code goes back to `ext` within 10 minutes; a search that meets a dropped index retries
without the walk at once). The year values themselves are harmless to leave. A full
rollback is `npx wrangler d1 time-travel restore proni-catalogue --bookmark=<step 0>`.

**After any reload of `ext`** (build-proni-ext-d1.py): drop the two indexes first, load,
run parts 01–09 again, then verify. While the indexes exist the search trusts
`proni.start_year`/`end_year`. A full re-import of `proni` (000-schema.sql) creates the year
columns empty and no year indexes, so the search reads `ext` until 0002 is run on it.

## Bind the database to the Pages project (dashboard)

The `civgraph` Pages project uses git-integration deploys (no `wrangler.toml`),
so bindings are set in the dashboard, not in config:

**Workers & Pages → civgraph → Settings → Bindings → Add → D1 database**
- Variable name: `PRONI_DB`  (must match `context.env.PRONI_DB`)
- D1 database: `proni-catalogue`
- Add it to **both Production and Preview**.

Search goes live once (a) this binding exists and (b) the Function is deployed
(on the next git deploy / PR merge).

## Downgrading after import (optional, keeps search live)

Once imported and verified, the DB (~0.4 GB) sits well within the Free tier's
5 GB storage and 5M reads/day, and search never writes — so you can drop back to
Workers Free and search keeps working. Re-importing new data later needs the
paid plan again (writes). After downgrading, re-run the two verify queries above
to confirm the DB still answers.

## Local end-to-end test (optional)

```bash
npx wrangler d1 execute proni-catalogue --local --file=D:/PRONI/eCatalogue/d1-parts/000-schema.sql
for f in $(ls D:/PRONI/eCatalogue/d1-parts/0[0-9][0-9].sql | sort); do
  npx wrangler d1 execute proni-catalogue --local --file="$f"; done
npx wrangler pages dev . --d1 PRONI_DB=proni-catalogue
```

## Browse hierarchy + descriptions

The browse UI (`/browse/#/proni`) is also served from D1, via
`functions/_api/proni/node.js` — `GET /_api/proni/node` returns the top-level
fonds (landing) and `?ref=<ref>` returns a node's metadata, children
(`WHERE parent = ref`), and breadcrumb ancestors. No static shard files are
shipped, so it scales to the whole tree.

This needs the display columns `description`, `access`, `digital_record` in the
base table. `scripts/records/proni/build-proni-d1.py` includes them in a fresh build. To add
them to an existing (search-only) DB without downtime:

```bash
# 1. add the columns (instant, non-destructive; search stays up)
npx wrangler d1 execute proni-catalogue --remote --command \
  "ALTER TABLE proni ADD COLUMN description TEXT; ALTER TABLE proni ADD COLUMN access TEXT; ALTER TABLE proni ADD COLUMN digital_record TEXT;"

# 2. upsert the values (updates existing rows; ~85 KB cap keeps statements < 100 KB)
python scripts/records/proni/build-proni-d1-parts.py --sqlite proni.sqlite --outdir d1-upsert --upsert
for f in $(ls d1-upsert/*.sql | sort); do npx wrangler d1 execute proni-catalogue --remote --yes --file="$f"; done

# 3. restore the ~128 descriptions over 85 KB in full via chunked concatenation
python scripts/build-proni-d1-bigdesc.py --sqlite proni.sqlite --out d1-bigdesc.sql
npx wrangler d1 execute proni-catalogue --remote --yes --file=d1-bigdesc.sql
```

D1 stores values up to 2 MB; the 100 KB limit is per SQL *statement*, which is
why oversized descriptions (max 527 KB) are loaded in `description || '<chunk>'`
pieces rather than one statement.

## Performance / caching

The data is a static snapshot between loads, so responses are kept at the edge:

- `packages/api/src/handlers/proni/{search,count,node}.js` store their 200 responses in the
  Cloudflare edge cache (`caches.default`), and search also in KV, keyed by the URL plus
  `CACHE_VERSION` (per handler; bump it when a handler's answer changes shape) plus
  `PRONI_DATASET` (handlers/proni/_read.js).
- Record pages (`/proni/<reference>`, handlers/proni/page.js) are kept at the edge too
  (w53-proni-speed, 13 Dec 2026): `s-maxage` 30 days for a record, 1 day for a not-found, keyed
  by `PAGE_VERSION`, `PRONI_DATASET` and a hash of the deploy's shell (so a deploy that changes
  `apps/proni-search/index.html` retires them), with a weak ETag of the same and a 304 for a
  matching `If-None-Match`. A page built from D1 runs one query (`PRONI.node`; eleven before).
- Every search, count and node response carries `X-Cache: edge | kv | d1` and a
  `Server-Timing` header (`d1;dur=…`, `total;dur=…`); record pages carry `X-Cache: edge | d1`.
  Edge hits are marked for the rate limiter (`markEdgeHit`).
- `/apps/proni-search/*.js` is served immutable (site/_headers): every request for those files
  carries `?v=<content hash>` (the page's import map, held by the ui-module-tokens test), and
  the shell is read from the deploy's own assets on every request rather than cached.
- The landing (top-level fonds) is served as a static CDN asset
  `data/browse/proni-roots.json` (regenerate with `scripts/ingest/proni/build-proni-roots.py`),
  with the node API as a fallback.

After any re-import, **record the load** (above) and set `PRONI_DATASET` in
`packages/api/src/handlers/proni/_read.js` to its date (a function test holds the constant to
the latest entry of `data/proni/catalogue-loads.json`), **regenerate `proni-roots.json`**, then
redeploy: every cached search, count, node and record page is keyed by the old dataset and is
never served again.

```bash
python scripts/ingest/proni/build-proni-roots.py --sqlite proni.sqlite --out data/browse/proni-roots.json
```

## Schema / query notes

- Base table `proni` with `UNIQUE(ref)`, a composite `(parent, ref)` index
  (`proni_parent` — required: browse child queries are `WHERE parent = ? ORDER BY
  ref`, and without it they full-scan 1.5M rows / ~6-7s per node), and an
  external-content FTS5 `proni_fts` (over `ref`, `title`, `dates`, `description`) kept in
  sync by an `AFTER INSERT` trigger. Display columns `access`, `digital_record` are not
  indexed. `start_year`/`end_year` (INTEGER) are the Extracted Dates years of the record,
  set by migration 0002 below, with the covering indexes `proni_years_asc` and
  `proni_years_desc` (start year, reference, end year).
- On an existing DB that predates the index:
  `CREATE INDEX proni_parent ON proni(parent, ref);` (one-time, ~seconds).
- `buildMatch` (Function): free text is tokenised on non-alphanumerics, ANDed; the last
  term is matched as a prefix (search as you type) only when its last word has 4 or more
  letters or digits (owner's decision, 13 Dec 2026, `PREFIX_MIN` in handlers/proni/_query.js):
  `leas` finds `lease`, but `ba`, `bel` and the `1` of `BG/1` match whole words only. A
  2-3 letter prefix read 60,000-180,000 index rows for every search and count ("bel" 178,019
  against 559 as a word).
- Relevance with no filters asks FTS5 for its best `offset + limit + 25` matches by `rank`
  (bm25 computed once, `PRONI.searchTop`); a tie in score across the page's end falls back to
  the full query. A date sort or a year range, once migration 0002 is in place, filters and
  sorts on `proni.start_year`/`end_year`; a date sort walks `proni_years_*` from the page's
  end of the order and keeps the rows that match (`PRONI.searchWalk`, at most 200 index
  entries per row of the page, 60,000 in all); a walk that does not fill the page falls back
  to the full query. The results are the same either way (proni-search.test.mjs
  compares every plan with the plain query, migrated and not).
- Exact-reference fast path: whitespace-free queries are also looked up as a
  literal reference via the unique index and returned first.
