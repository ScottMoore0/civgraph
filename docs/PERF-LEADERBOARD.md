# Civgraph Performance Hillclimbing Leaderboard

> **Status: current, 2027-01-02.** Generated from `config/perf-leaderboard.json` by `npm run perf:bench -- --record`.
> Every metric is grounded in real measurements from this repository and continuously checked for regressions via `npm run perf:check`.

Last updated: `2027-01-02T02:57:44.709Z` | Tracked metrics: **28** across **6** arenas | Active regressions: **0** | Active queue: **4** | Climbed/Guarded: **24**

## 1. Active Regression Alerts

> [!TIP]
> **0 active regressions.** Every guarded metric is at or better than its ratcheted `best` within tolerance.

## 2. Top-Ranked Hillclimbing Queue

Sorted deterministically by `priorityScore = round((impact * frequency) / (effort * risk), 2)`. Attack #1, re-measure with `npm run perf:bench -- --record`, ratchet `best`, and advance.

| Rank | ID | Arena | Metric | Baseline | Current | Best | Target | I/F/E/R | Score | Concrete Next Action |
| ---: | :--- | :--- | :--- | ---: | ---: | ---: | ---: | :---: | ---: | :--- |
| 1 | `records-ingest-votes` | A1 Build & Records Pipeline | wall-time | 65.8s | 65.8s | 65.8s | 20.0s | 8/8/2/2 | **16.00** | Apply Stage 1 bulk SQLite PRAGMAs, deferred index creation, and streaming batch inserts (w104) |
| 2 | `records-stable-order` | A1 Build & Records Pipeline | wall-time | 93.0s | 93.0s | 93.0s | 15.0s | 9/8/3/2 | **12.00** | Replace JS row-copy rewrite with Stage 2 Rust records stable-order binary (w105) |
| 3 | `records-ingest-graph` | A1 Build & Records Pipeline | wall-time | 49.0s | 49.0s | 49.0s | 15.0s | 8/8/3/2 | **10.67** | Stream graph NDJSON directly into bulk SQLite transactions without intermediate file fan-out |
| 4 | `records-transform-graph` | A1 Build & Records Pipeline | wall-time | 192.1s | 192.1s | 192.1s | 25.0s | 10/8/4/2 | **10.00** | Stream JSONL output in Stage 1 (w104) and port graph assembly to Stage 2 Rust graph-build (w105) |

## 3. Regression Watchlist (Climbed & Guarded Metrics)

Every previously optimised metric and budgeted Stage 1 (`w104`) / Stage 2 (`w105`) target is continuously guarded against rot. Any drift past `best * (1 + tolerance)` promotes the item to **Active Regression Alerts** and fails `npm run perf:check`.

### Climbed & Saturated Metrics

| ID | Arena | Status | Baseline | Current | Best | Ceiling (Tol) | Target | vs Baseline | Next Step |
| :--- | :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `map-entry-js-bytes` | A3 Browser & Frontend Lightness | `saturated` | 699 B | 699 B | 699 B | 769 B (10%) | 2.0 KB | 0% | Guard thin dynamic-import bootstrap (<2 KB); fail immediately on accidental eager static imports |
| `check-vector-promote-id` | A2 Check & CI Velocity | `climbed` | 44.2s | 2.40s | 2.40s | 2.88s (20%) | 1.00s | +94.57% | Land Stage 1 w104 batched metadata read (44.2s -> 0.70s) |
| `repo-tracked-size-and-worktrees` | A6 Local Disk, Worktrees & Host Hygiene | `climbed` | 28 worktrees | 25 worktrees | 25 worktrees | 31.25 worktrees (25%) | 6 worktrees | +10.71% | Land/retire stale wave worktrees via npm run worktree:remove, run git gc, and prune old artefact snapshots |
| `check-acceptance` | A2 Check & CI Velocity | `climbed` | 86.8s | 10.2s | 10.2s | 11.7s (15%) | 5.00s | +88.25% | Land Stage 1 w104 single-pass AST/scanner optimisation (86.8s -> 6.2s), then trim below 5s |
| `check-public-record-places` | A2 Check & CI Velocity | `climbed` | 64.6s | 3.50s | 3.50s | 4.02s (15%) | 1.00s | +94.58% | Land Stage 1 w104 fast regex scan (4.8s) and Stage 2 w105 Rust parallel scanner (<1s) |
| `lint-strict` | A2 Check & CI Velocity | `climbed` | 36.7s | 6.00s | 6.00s | 6.90s (15%) | 3.00s | +83.65% | Land Stage 1 w104 oxlint fast path (0.44s) with cached ESLint fallback (2.63s) |
| `edge-d1-query-plans` | A4 Cloudflare Edge & D1/R2 Efficiency | `saturated` | 4 queries | 0 queries | 0 queries | 0 queries (0%) | 0 queries | +100% | Replace WHERE LOWER() with indexed normalised columns/COLLATE NOCASE and eliminate leading-wildcard LIKE scans |
| `critical-css-bytes` | A3 Browser & Frontend Lightness | `saturated` | 36.9 KB | 12.1 KB | 12.1 KB | 12.7 KB (5%) | 20.0 KB | +67.25% | Prune below-the-fold selectors from critical CSS extraction to slash initial HTML bytes <20 KB |
| `map-entry-css-bytes` | A3 Browser & Frontend Lightness | `saturated` | 160.0 KB | 87.1 KB | 87.1 KB | 89.7 KB (3%) | 130.0 KB | +45.56% | Split rarely opened modal/editor styles into lazy CSS chunks toward <130 KB |
| `shared-main-css-bytes` | A3 Browser & Frontend Lightness | `saturated` | 232.0 KB | 161.6 KB | 161.6 KB | 166.5 KB (3%) | 180.0 KB | +30.35% | Continue retiring legacy non-cg-* selectors and duplicate media blocks toward <180 KB |
| `map-startup-metadata-index` | A3 Browser & Frontend Lightness | `saturated` | 4.47 MB | 1.30 MB | 1.30 MB | 1.34 MB (3%) | 1.91 MB | +70.97% | Move keywords, labelStyle, generatedFrom, notes, popupProperties, and descriptions into lazy per-layer detail shards to cut parse size >55% |
| `check-source-cache-and-tiles` | A2 Check & CI Velocity | `saturated` | 46.7s | 8.00s | 8.00s | 9.20s (15%) | 8.00s | +82.87% | Cache mtime+size keyed SHA-256 digests and parallelise hashing across workers |
| `check-types-total` | A2 Check & CI Velocity | `saturated` | 90.7s | 18.2s | 18.2s | 20.9s (15%) | 25.0s | +79.93% | Enable incremental tsbuildinfo caching for tsconfig.pipeline*.json and tsconfig.ui.json |
| `check-sitemap` | A2 Check & CI Velocity | `climbed` | 73.4s | 20.6s | 20.6s | 23.7s (15%) | 10.0s | +71.93% | Stream sitemap diffing and move fingerprint hashing into Stage 2 Rust CLI (w105) |
| `edge-i18n-payload-bytes` | A4 Cloudflare Edge & D1/R2 Efficiency | `saturated` | 420.3 KB | 96.9 KB | 96.9 KB | 101.7 KB (5%) | 214.8 KB | +76.95% | Split en.json (378 KB) into compact shell core + lazy per-app translation bundles |
| `check-graph` | A2 Check & CI Velocity | `saturated` | 62.3s | 5.70s | 5.70s | 6.56s (15%) | 10.0s | +90.85% | Replace sequential per-file JSON.parse loop with Stage 2 Rust streaming graph validator |
| `elections-css-bytes` | A3 Browser & Frontend Lightness | `saturated` | 89.3 KB | 48.6 KB | 48.6 KB | 50.1 KB (3%) | 70.0 KB | +45.54% | Consolidate repeated table and filter-bar classes onto shared cg-* tokens toward <70 KB |
| `build-site-wall` | A1 Build & Records Pipeline | `climbed` | 6.59s | 3.99s | 3.99s | 4.99s (25%) | 3.50s | +39.45% | Run independent page-templates, shell-assets, i18n, and esbuild steps concurrently in one Node runner |
| `records-validate` | A1 Build & Records Pipeline | `climbed` | 26.8s | 26.8s | 26.8s | 29.4s (10%) | 5.00s | +0.15% | Port referential integrity and row-count checks to Stage 2 Rust records validate (w105) |
| `records-transform-elections` | A1 Build & Records Pipeline | `climbed` | 98.4s | 98.4s | 98.4s | 108.2s (10%) | 25.0s | +0.02% | Shard election families across worker threads with single-pass JSON serialisation |
| `edge-dist-file-count` | A4 Cloudflare Edge & D1/R2 Efficiency | `saturated` | 6,181 files | 4,954 files | 4,954 files | 5,201.7 files (5%) | 5,000 files | +19.85% | Offload long-tail map thumbnails from Pages assets/ to R2 CDN to keep deploys fast and lean |
| `gis-pmtiles-metadata-footprint` | A5 GIS, Tiles & Spatial Assets | `saturated` | 10.17 MB | 5.18 MB | 5.18 MB | 5.44 MB (5%) | 5.72 MB | +49.08% | Deduplicate default layer style/paint blocks and prune legacy fields from maps-test.json |
| `gis-feature-thumbnails-bytes` | A5 GIS, Tiles & Spatial Assets | `saturated` | 15.18 MB | 5.81 MB | 5.81 MB | 6.10 MB (5%) | 8.58 MB | +61.74% | Re-encode heavy PNG thumbnails to WebP/AVIF and compact rendered-assets.json manifest keys |
| `map-largest-lazy-chunk` | A3 Browser & Frontend Lightness | `climbed` | 1.01 MB | 950.9 KB | 950.9 KB | 979.5 KB (3%) | 830.1 KB | +7.95% | Audit MapLibre GL bundle tree-shaking and split optional 3D/deck.gl helpers cleanly from core vector renderer |

### Stage 1 (`w104`) & Stage 2 (`w105`) Ratchet Targets

| ID | Stage | Status | Baseline | Current | Best | Ceiling (Tol) | Target |
| :--- | :--- | :---: | ---: | ---: | ---: | ---: | ---: |
| `records-ingest-votes` | Stage 1 w104 | `queued` | 65.8s | 65.8s | 65.8s | 72.4s (10%) | 20.0s |
| `records-stable-order` | Stage 2 w105 | `queued` | 93.0s | 93.0s | 93.0s | 102.3s (10%) | 15.0s |
| `records-ingest-graph` | Stage 1 w104 | `queued` | 49.0s | 49.0s | 49.0s | 53.9s (10%) | 15.0s |
| `records-transform-graph` | Stage 1 w104 + Stage 2 w105 | `queued` | 192.1s | 192.1s | 192.1s | 211.3s (10%) | 25.0s |
| `check-vector-promote-id` | Stage 1 w104 | `climbed` | 44.2s | 2.40s | 2.40s | 2.88s (20%) | 1.00s |
| `check-acceptance` | Stage 1 w104 | `climbed` | 86.8s | 10.2s | 10.2s | 11.7s (15%) | 5.00s |
| `check-public-record-places` | Stage 1 w104 + Stage 2 w105 | `climbed` | 64.6s | 3.50s | 3.50s | 4.02s (15%) | 1.00s |
| `lint-strict` | Stage 1 w104 | `climbed` | 36.7s | 6.00s | 6.00s | 6.90s (15%) | 3.00s |
| `check-sitemap` | Stage 2 w105 | `climbed` | 73.4s | 20.6s | 20.6s | 23.7s (15%) | 10.0s |
| `check-graph` | Stage 2 w105 | `saturated` | 62.3s | 5.70s | 5.70s | 6.56s (15%) | 10.0s |
| `records-validate` | Stage 2 w105 | `climbed` | 26.8s | 26.8s | 26.8s | 29.4s (10%) | 5.00s |

## 4. 6-Arena Summary & Methodology

| # | Arena | Focus | Total | Alerts | Queued | Climbed/Saturated | Top Item |
| :---: | :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| A1 | Build & Records Pipeline | CPU, RAM, SQLite ingest, transforms, and temp disk during records & site builds | 7 | 0 | 4 | 3 | `records-ingest-votes` (16.00) |
| A2 | Check & CI Velocity | check:fast wall-time, strict linting, typechecking, and static scanners | 8 | 0 | 0 | 8 | `check-vector-promote-id` (70.00) |
| A3 | Browser & Frontend Lightness | Cold load bytes, startup JSON parse cost, CSS/JS budgets, and paint speed | 7 | 0 | 0 | 7 | `map-entry-js-bytes` (90.00) |
| A4 | Cloudflare Edge & D1/R2 Efficiency | D1 query plan safety, Pages file budgets, and runtime i18n payload size | 3 | 0 | 0 | 3 | `edge-d1-query-plans` (20.25) |
| A5 | GIS, Tiles & Spatial Assets | PMTiles metadata JSON footprint and map/feature thumbnail asset efficiency | 2 | 0 | 0 | 2 | `gis-pmtiles-metadata-footprint` (8.17) |
| A6 | Local Disk, Worktrees & Host Hygiene | Active worktree proliferation, git object pack/loose churn, and snapshot disk use | 1 | 0 | 0 | 1 | `repo-tracked-size-and-worktrees` (56.00) |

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
