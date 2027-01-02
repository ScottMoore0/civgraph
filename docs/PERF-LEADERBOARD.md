# Civgraph Performance Hillclimbing Leaderboard

> **Status: current, 2027-01-02.** Generated from `config/perf-leaderboard.json` by `npm run perf:bench -- --record`.
> Every metric is grounded in real measurements from this repository and continuously checked for regressions via `npm run perf:check`.

Last updated: `2027-01-02T01:29:39.187Z` | Tracked metrics: **28** across **6** arenas | Active regressions: **0** | Active queue: **25** | Climbed/Guarded: **3**

## 1. Active Regression Alerts

> [!TIP]
> **0 active regressions.** Every guarded metric is at or better than its ratcheted `best` within tolerance.

## 2. Top-Ranked Hillclimbing Queue

Sorted deterministically by `priorityScore = round((impact * frequency) / (effort * risk), 2)`. Attack #1, re-measure with `npm run perf:bench -- --record`, ratchet `best`, and advance.

| Rank | ID | Arena | Metric | Baseline | Current | Best | Target | I/F/E/R | Score | Concrete Next Action |
| ---: | :--- | :--- | :--- | ---: | ---: | ---: | ---: | :---: | ---: | :--- |
| 1 | `check-vector-promote-id` | A2 Check & CI Velocity | wall-time | 44.2s | 44.2s | 44.2s | 1.00s | 7/10/1/1 | **70.00** | Land Stage 1 w104 batched metadata read (44.2s -> 0.70s) |
| 2 | `repo-tracked-size-and-worktrees` | A6 Local Disk, Worktrees & Host Hygiene | worktrees | 28 worktrees | 28 worktrees | 28 worktrees | 6 worktrees | 7/8/1/1 | **56.00** | Land/retire stale wave worktrees via npm run worktree:remove, run git gc, and prune old artefact snapshots |
| 3 | `check-acceptance` | A2 Check & CI Velocity | wall-time | 86.8s | 86.8s | 86.8s | 5.00s | 9/10/2/1 | **45.00** | Land Stage 1 w104 single-pass AST/scanner optimisation (86.8s -> 6.2s), then trim below 5s |
| 4 | `check-public-record-places` | A2 Check & CI Velocity | wall-time | 64.6s | 64.6s | 64.6s | 1.00s | 8/10/2/1 | **40.00** | Land Stage 1 w104 fast regex scan (4.8s) and Stage 2 w105 Rust parallel scanner (<1s) |
| 5 | `lint-strict` | A2 Check & CI Velocity | wall-time | 36.7s | 36.7s | 36.7s | 3.00s | 9/10/2/2 | **22.50** | Land Stage 1 w104 oxlint fast path (0.44s) with cached ESLint fallback (2.63s) |
| 6 | `edge-d1-query-plans` | A4 Cloudflare Edge & D1/R2 Efficiency | scan-risk queries | 4 queries | 4 queries | 4 queries | 0 queries | 9/9/2/2 | **20.25** | Replace WHERE LOWER() with indexed normalised columns/COLLATE NOCASE and eliminate leading-wildcard LIKE scans |
| 7 | `critical-css-bytes` | A3 Browser & Frontend Lightness | bytes | 36.9 KB | 36.9 KB | 36.9 KB | 20.0 KB | 8/10/2/2 | **20.00** | Prune below-the-fold selectors from critical CSS extraction to slash initial HTML bytes <20 KB |
| 8 | `map-startup-metadata-index` | A3 Browser & Frontend Lightness | bytes | 4.47 MB | 4.47 MB | 4.47 MB | 1.91 MB | 10/10/3/2 | **16.67** | Move keywords, labelStyle, generatedFrom, notes, popupProperties, and descriptions into lazy per-layer detail shards to cut parse size >55% |
| 9 | `records-ingest-votes` | A1 Build & Records Pipeline | wall-time | 65.8s | 65.8s | 65.8s | 20.0s | 8/8/2/2 | **16.00** | Apply Stage 1 bulk SQLite PRAGMAs, deferred index creation, and streaming batch inserts (w104) |
| 10 | `check-source-cache-and-tiles` | A2 Check & CI Velocity | wall-time | 46.7s | 46.7s | 46.7s | 8.00s | 7/9/2/2 | **15.75** | Cache mtime+size keyed SHA-256 digests and parallelise hashing across workers |
| 11 | `check-types-total` | A2 Check & CI Velocity | wall-time | 90.7s | 90.7s | 90.7s | 25.0s | 9/10/3/2 | **15.00** | Enable incremental tsbuildinfo caching for tsconfig.pipeline*.json and tsconfig.ui.json |
| 12 | `check-sitemap` | A2 Check & CI Velocity | wall-time | 73.4s | 73.4s | 73.4s | 10.0s | 8/10/3/2 | **13.33** | Stream sitemap diffing and move fingerprint hashing into Stage 2 Rust CLI (w105) |
| 13 | `edge-i18n-payload-bytes` | A4 Cloudflare Edge & D1/R2 Efficiency | bytes | 420.3 KB | 420.3 KB | 420.3 KB | 214.8 KB | 8/10/3/2 | **13.33** | Split en.json (378 KB) into compact shell core + lazy per-app translation bundles |
| 14 | `records-stable-order` | A1 Build & Records Pipeline | wall-time | 93.0s | 93.0s | 93.0s | 15.0s | 9/8/3/2 | **12.00** | Replace JS row-copy rewrite with Stage 2 Rust records stable-order binary (w105) |
| 15 | `check-graph` | A2 Check & CI Velocity | wall-time | 62.3s | 62.3s | 62.3s | 10.0s | 8/9/3/2 | **12.00** | Replace sequential per-file JSON.parse loop with Stage 2 Rust streaming graph validator |
| 16 | `elections-css-bytes` | A3 Browser & Frontend Lightness | bytes | 89.3 KB | 89.3 KB | 89.3 KB | 70.0 KB | 6/8/2/2 | **12.00** | Consolidate repeated table and filter-bar classes onto shared cg-* tokens toward <70 KB |
| 17 | `records-ingest-graph` | A1 Build & Records Pipeline | wall-time | 49.0s | 49.0s | 49.0s | 15.0s | 8/8/3/2 | **10.67** | Stream graph NDJSON directly into bulk SQLite transactions without intermediate file fan-out |
| 18 | `records-transform-graph` | A1 Build & Records Pipeline | wall-time | 192.1s | 192.1s | 192.1s | 25.0s | 10/8/4/2 | **10.00** | Stream JSONL output in Stage 1 (w104) and port graph assembly to Stage 2 Rust graph-build (w105) |
| 19 | `build-site-wall` | A1 Build & Records Pipeline | wall-time | 6.59s | 6.59s | 6.59s | 3.50s | 6/10/3/2 | **10.00** | Run independent page-templates, shell-assets, i18n, and esbuild steps concurrently in one Node runner |
| 20 | `records-validate` | A1 Build & Records Pipeline | wall-time | 26.8s | 26.8s | 26.8s | 5.00s | 7/8/3/2 | **9.33** | Port referential integrity and row-count checks to Stage 2 Rust records validate (w105) |
| 21 | `records-transform-elections` | A1 Build & Records Pipeline | wall-time | 98.4s | 98.4s | 98.4s | 25.0s | 9/8/4/2 | **9.00** | Shard election families across worker threads with single-pass JSON serialisation |
| 22 | `edge-dist-file-count` | A4 Cloudflare Edge & D1/R2 Efficiency | files | 6,181 files | 6,181 files | 6,181 files | 5,000 files | 7/7/3/2 | **8.17** | Offload long-tail map thumbnails from Pages assets/ to R2 CDN to keep deploys fast and lean |
| 23 | `gis-pmtiles-metadata-footprint` | A5 GIS, Tiles & Spatial Assets | bytes | 10.17 MB | 10.17 MB | 10.17 MB | 5.72 MB | 7/7/3/2 | **8.17** | Deduplicate default layer style/paint blocks and prune legacy fields from maps-test.json |
| 24 | `gis-feature-thumbnails-bytes` | A5 GIS, Tiles & Spatial Assets | bytes | 15.18 MB | 15.18 MB | 15.18 MB | 8.58 MB | 6/6/3/2 | **6.00** | Re-encode heavy PNG thumbnails to WebP/AVIF and compact rendered-assets.json manifest keys |
| 25 | `map-largest-lazy-chunk` | A3 Browser & Frontend Lightness | bytes | 1.01 MB | 1.01 MB | 1.01 MB | 830.1 KB | 7/9/4/3 | **5.25** | Audit MapLibre GL bundle tree-shaking and split optional 3D/deck.gl helpers cleanly from core vector renderer |

## 3. Regression Watchlist (Climbed & Guarded Metrics)

Every previously optimised metric and budgeted Stage 1 (`w104`) / Stage 2 (`w105`) target is continuously guarded against rot. Any drift past `best * (1 + tolerance)` promotes the item to **Active Regression Alerts** and fails `npm run perf:check`.

### Climbed & Saturated Metrics

| ID | Arena | Status | Baseline | Current | Best | Ceiling (Tol) | Target | vs Baseline | Next Step |
| :--- | :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `map-entry-js-bytes` | A3 Browser & Frontend Lightness | `saturated` | 699 B | 699 B | 699 B | 769 B (10%) | 2.0 KB | 0% | Guard thin dynamic-import bootstrap (<2 KB); fail immediately on accidental eager static imports |
| `map-entry-css-bytes` | A3 Browser & Frontend Lightness | `climbed` | 160.0 KB | 155.4 KB | 155.4 KB | 160.0 KB (3%) | 130.0 KB | +2.88% | Split rarely opened modal/editor styles into lazy CSS chunks toward <130 KB |
| `shared-main-css-bytes` | A3 Browser & Frontend Lightness | `climbed` | 232.0 KB | 215.6 KB | 215.6 KB | 222.1 KB (3%) | 180.0 KB | +7.07% | Continue retiring legacy non-cg-* selectors and duplicate media blocks toward <180 KB |

### Stage 1 (`w104`) & Stage 2 (`w105`) Ratchet Targets

| ID | Stage | Status | Baseline | Current | Best | Ceiling (Tol) | Target |
| :--- | :--- | :---: | ---: | ---: | ---: | ---: | ---: |
| `check-vector-promote-id` | Stage 1 w104 | `queued` | 44.2s | 44.2s | 44.2s | 53.0s (20%) | 1.00s |
| `check-acceptance` | Stage 1 w104 | `queued` | 86.8s | 86.8s | 86.8s | 99.8s (15%) | 5.00s |
| `check-public-record-places` | Stage 1 w104 + Stage 2 w105 | `queued` | 64.6s | 64.6s | 64.6s | 74.3s (15%) | 1.00s |
| `lint-strict` | Stage 1 w104 | `queued` | 36.7s | 36.7s | 36.7s | 42.2s (15%) | 3.00s |
| `records-ingest-votes` | Stage 1 w104 | `queued` | 65.8s | 65.8s | 65.8s | 72.4s (10%) | 20.0s |
| `check-sitemap` | Stage 2 w105 | `queued` | 73.4s | 73.4s | 73.4s | 84.4s (15%) | 10.0s |
| `records-stable-order` | Stage 2 w105 | `queued` | 93.0s | 93.0s | 93.0s | 102.3s (10%) | 15.0s |
| `check-graph` | Stage 2 w105 | `queued` | 62.3s | 62.3s | 62.3s | 71.7s (15%) | 10.0s |
| `records-ingest-graph` | Stage 1 w104 | `queued` | 49.0s | 49.0s | 49.0s | 53.9s (10%) | 15.0s |
| `records-transform-graph` | Stage 1 w104 + Stage 2 w105 | `queued` | 192.1s | 192.1s | 192.1s | 211.3s (10%) | 25.0s |
| `records-validate` | Stage 2 w105 | `queued` | 26.8s | 26.8s | 26.8s | 29.5s (10%) | 5.00s |

## 4. 6-Arena Summary & Methodology

| # | Arena | Focus | Total | Alerts | Queued | Climbed/Saturated | Top Item |
| :---: | :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| A1 | Build & Records Pipeline | CPU, RAM, SQLite ingest, transforms, and temp disk during records & site builds | 7 | 0 | 7 | 0 | `records-ingest-votes` (16.00) |
| A2 | Check & CI Velocity | check:fast wall-time, strict linting, typechecking, and static scanners | 8 | 0 | 8 | 0 | `check-vector-promote-id` (70.00) |
| A3 | Browser & Frontend Lightness | Cold load bytes, startup JSON parse cost, CSS/JS budgets, and paint speed | 7 | 0 | 4 | 3 | `critical-css-bytes` (20.00) |
| A4 | Cloudflare Edge & D1/R2 Efficiency | D1 query plan safety, Pages file budgets, and runtime i18n payload size | 3 | 0 | 3 | 0 | `edge-d1-query-plans` (20.25) |
| A5 | GIS, Tiles & Spatial Assets | PMTiles metadata JSON footprint and map/feature thumbnail asset efficiency | 2 | 0 | 2 | 0 | `gis-pmtiles-metadata-footprint` (8.17) |
| A6 | Local Disk, Worktrees & Host Hygiene | Active worktree proliferation, git object pack/loose churn, and snapshot disk use | 1 | 0 | 1 | 0 | `repo-tracked-size-and-worktrees` (56.00) |

### Scoring & Ratchet Rules

- **Priority score:** `round((impact * frequency) / (effort * risk), 2)` with inputs in `(0, 10]`.
- **Regression boost:** any item whose measured value exceeds `best * (1 + regressionTolerancePct / 100)` (for `lower_is_better`) is marked `regression` and receives `+1000`, pinning it to #1.
- **Ratchet:** every genuine improvement updates `best = current`, marks `climbed` (or `saturated` once `current <= target`), and tightens the regression ceiling automatically.

### Commands

- `npm run perf:leaderboard` — print the live ranked leaderboard and regression summary to stdout.
- `npm run perf:bench` — run fast deterministic probes, log a snapshot to `tmp/bench/history.jsonl`, and report deltas/regressions.
- `npm run perf:bench -- --record` — run probes, update `config/perf-leaderboard.json`, and regenerate `docs/PERF-LEADERBOARD.md`.
- `npm run perf:bench -- --full` (or `--only <id,...>`) — also run opt-in timed build probes.
- `npm run perf:check` — fast non-mutating regression gate; exits non-zero if any guarded metric regresses.
