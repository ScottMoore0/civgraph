# Checks

> **Status: current, 7 November 2026.** Area 4 of the site restructure (checks and CI), with the
> refactor groundwork's tests (REFACTOR-PLAN.md, kept with the design documents outside the repository).
> Every check, test and verify script is in exactly one tier below.

## The four tiers

| Tier | Command | Reaches the network? | Runs |
|---|---|---|---|
| 1. Fast local | `npm run check:fast` | no | after a change, by you; `npm run rebuild` runs it (or the app subset) for what changed |
| 2. Full local | `npm run check:full`, and `npm run check:clean` | see note | before you hand a branch over |
| 3. CI | `.github/workflows/ci.yml` (`npm run check:ci`, `npm run test:browser:maps`) | no | every push to main and every pull request |
| 4. Opt-in remote | `npm run verify`, `npm run verify:public` | yes, bounded | by hand, after a publish; never in CI; the one default run is `verify:map-mirror`, first in a data `npm run rebuild` (read-only, skips without credentials) |

**1. Fast local.** `check:fast` (`scripts/check/run.mjs`) runs every step of `npm run check`
in parallel and prints only the failures. It is offline: nothing in it reads a remote
database, R2 or the deployed site. Many steps read build output (the app build, the
catalogue import, `tmp/records`), so run `npm run rebuild` first, which builds what the
changed files need and then runs the checks.
In a linked worktree (`.git` is a file) a step whose generated artefact is absent is
reported as `skip ... needs <artefact>` instead of failing (`config/worktrees.json`
`checkNeeds`); a worktree made by `npm run worktree:new` has those artefacts, so nothing is
skipped there. In the main checkout every step runs, as before.
`check:stream` (`scripts/check/stream.mjs`, 6 Dec 2026) is a stream's pre-landing check in this
tier: only the checks the branch's touched files need, the person-id re-stamp as a dry run against
the published ids, and `test:unit`, in a few minutes; a data-only stream runs it instead of
`npm run rebuild`, and the lander rebuilds once (`docs/streams.md`).

**2. Full local.**
- `check:full` is tier 1, then `records:check` (the records database tests in
  `tests/records/`), `test:browser:maps` (the map app at `/maps/`, and the retired apps' service workers), `test:browser:engines` (the main tasks
  in Chromium, Firefox and WebKit, which is Safari's engine, at computer and phone width; once: `npx playwright install firefox
  webkit`; it reads the maps' published layers, so it is not in CI), `test:catalogue` and
  `test:i18n`. The last two suites serve the tree through `tools/dev-site/server.mjs`, which
  answers the map APIs (`/_api/layers`, `/_api/catalogue`) from the working tree and the
  records API (`/_api/parties`, `/_api/persons`, `/_api/elections` and the other routes that
  read only the records database) from `tmp/records` through `packages/loader/src/local-api.mjs`,
  and proxies the rest of `/_api/` and `/_r/` to the live site, so they read production's
  public API (GET only) for those. That ends when they move to `wrangler pages dev` with the
  local database (DESIGN.md step C3b).
- `tests/records/published-person-addresses.test.mjs` (in `records:check`, 12 Nov 2026): every
  person name key and person id the site has published (the ledger
  `data/elections/persons/published-person-addresses.json`) still answers, with the person it was
  published for or the one that person was merged into. The ledger only grows: `npm run
  persons:addresses` adds what a records build publishes (run it after each records build and
  commit the file); `-- --check` also fails while the build publishes keys or ids it lacks.
- `tests/records/published-graph-ids.test.mjs` (in `records:check`, 12 Nov 2026): every contest,
  election and person id the semantic graph has published (the ledger
  `data/elections/published-graph-ids.json`, `scripts/lib/graph-id-ledger.mjs`) is still in the
  graph or answers through an `alias:<id>` key of `graph_browse_keys` (the graph build's
  `indexes/entity-aliases.json`: a renamed contest through the retired election slugs, a merged
  or renamed person through the person-id merges), and `/_api/graph?entity=<retired id>`
  answers with the entity it became. `npm run graph:ids` adds what a records build publishes
  (after each records build with the graph; commit the file); `-- --check` also fails while the
  build publishes ids it lacks.
- `check:screen-results` (`scripts/check/screen-results.mjs`, 26 Dec 2026; run in `records:check` by
  `screen-results.test.mjs`, so in CI and in the rebuild before each publish): what the
  result screens show, against the records. Every contest of every election (23,029) goes through the
  site's own code in Node (the map's results panel, the Elections app's contest page, Browse's contest
  panel: `scripts/check/screen/screens.mjs`, no copies), and each screen's area, candidates, votes,
  winners, counts, seats, polls, turnout, quota, party totals, changes since last time and sources are
  compared with the contest's own rows in `tmp/records`. About three minutes on four workers, 350 MB
  each. `-- --only <election keys>` runs some; the whole list, with the address a reader would use, is
  in `tmp/screen-results.json`. `config/screen-results-known.json` holds the differences left, by
  election: it only falls (`-- --write-known` after a fix).
- `check:github-run` (`scripts/check/github-run.mjs`, 26 Dec 2026): did GitHub's last test run on main
  pass, and if not, which jobs failed and for how many pushes? Run it when a working session starts.
  `publish.sh` runs it first, dry or real, as a warning that stops nothing. It reads GitHub's public API
  without signing in (exit 0 passed, 1 failed, 2 not known). Network; never part of a gate.
- `check:pages` (`scripts/check/pages.mjs`, 26 Dec 2026): every address of the sitemaps, and every
  address of ours that those pages link to, answered by the site's own page Functions over
  `tmp/records` in Node. It reports pages that fail, dead links, codes or "undefined" shown as text,
  headings with nothing under them and repeated ids, in `tmp/pages-report.json`. Run it after a
  records build and before a publish (`-- --types browse-persons` or `-- --every 20` for a part). It
  runs no page scripts: the browser tests do that.
- `test:browser:shell` (`tests/browser/site-shell.spec.cjs`) holds every page type to the
  shared shell (`packages/ui/src/templates/shell.js`) at 375 px and 1280 px, in light and dark:
  48 cases, each saving a screenshot to `test-results/site-shell/`. Run it after changing
  the shell, the token set (`packages/ui/assets/`, served at `/assets/ui/`) or a page's head, header or footer.
- `test:browser:visual` (the browser spec `visual-regression.spec.cjs`, also in `test:browser`) compares
  every `/design-system/` specimen, the token table and the first screen of home, about, apps,
  PRONI Search and 404 with committed baselines (in the `-snapshots/` folder beside the spec,
  per platform: win32 made locally, linux made by CI's `visual` job), at 375 px and 1280 px, in light
  and dark, with animations off and the web fonts loaded. Any colour change over 0.05% of a shot fails
  it. A platform with no baseline skips. After an intended visual change, review the diffs and re-run
  with `--update-snapshots` (win32), and remake the linux set by running CI by hand with
  `visual_baselines` (see job `visual` below).
- `check:clean` (`scripts/check/clean.mjs`) exports exactly what a commit would contain into
  a temporary directory, gives it a `node_modules` of links to this one's (the `@civgraph` links pointing
  at the export's own `packages/`), runs the CI builds and the tier 1 checks
  there, and removes those links before deleting the export. A check that needs a
  gitignored file fails here as it would in CI. It needs about 11 GB of free space for the
  records build.

**3. CI.** One workflow, `.github/workflows/ci.yml`, with no path filters: a validator
whose inputs fell outside a filter never ran (the `docs/**` gap, closed 2026-09-20).
- Job `check`: free disk (the records build writes about 10.8 GB; a runner guarantees
  14 GB), `npm ci`, then `npm run check:ci`, which is `check:clean`'s build-and-check run in
  place. The builds are `npm run build`, `records:build` and `records:check` (`BUILD_STEPS` in
  `scripts/check/clean.mjs`); since data phase 3 the records build also loads the maps,
  layers and catalogue, so there is no separate catalogue import. Then the browser specs of
  the map app (`test:browser:maps`), in the same job because they read the records build's
  election documents: `scripts/dev/test-server.py` serves those URLs from `tmp/records`, as
  the compatibility Functions serve them from D1, and the maps API URLs the app reads
  (`/_api/layers?view=index`, `/_api/catalogue?view=pane`, ...) from the tracked files
  their rows are loaded from. It answers the records API (the party and person pages read
  `/_api/parties` and `/_api/persons`) by running those Functions against the build's
  database in a Node process (`packages/loader/src/local-api.mjs`, tested in `records:check`);
  no other Function runs. `config/playwright.config.cjs` still turns the app's elections API off
  for the local origin, so the app loads the election documents by their bundle URLs;
  `records:check` tests the API. The
  config never reuses a server already on its port (one from another worktree would serve
  that tree); set `PW_REUSE_SERVER=1` to reuse your own. Outside CI every suite refuses to start when
  the map app's bundle (`site/app/build`) does not match its sources: run
  `node scripts/build/app-bundle.mjs` (`scripts/check/browser/fresh-bundle.mjs`).
- Job `pages-build`: the Pages build exactly as Cloudflare runs it (`npm run build:site`:
  `npm run build`, then `scripts/build/site.mjs`, which writes `dist/` from its allow-list
  and fails above 18,500 files or on a file over 25 MiB), and the 20,000-file hard limit
  counted in `dist/`.
- Job `visual`: the pixel gate (`npm run test:browser:visual`) in the container
  `mcr.microsoft.com/playwright:v<version>-noble`, the version being the lockfile's
  `@playwright/test` (`check:ci-workflow` holds them equal), so the Chromium and fonts that drew the
  linux baselines are the ones that compare; no records build (the gate's pages and specimens do not
  follow the data). While no `*-linux.png` baseline is committed, or when the workflow is run by hand
  with `visual_baselines`, it makes them instead (`--update-snapshots=all`) and uploads them as the
  artifact `visual-baselines-linux`: review them, then commit them into
  `tests/browser/visual-regression.spec.cjs-snapshots/`. A failed comparison uploads `test-results/`
  (`visual-diffs`). When a Playwright upgrade changes Chromium, remake the set the same way.
- No secrets, no remote D1 or R2, no request to the deployed site, no schedule.
  `npm run check:ci-workflow` (`scripts/check/rules/ci-workflow.mjs`, in tier 1) fails if any
  of that changes.
- Do not push a branch to test CI: a pushed branch is a public Pages preview. Use
  `npm run check:clean`.

**4. Opt-in remote.** Run these by hand after a publish.
- `verify` needs wrangler signed in. It runs `verify:proxies`, `verify:map-tokens`,
  `verify:deploy`, `verify:source-cache`, `verify:records`, `check:r2-parity` and `verify:map-mirror`. `verify:records` is bounded: a few bounded statements per wrangler call (at most 8), 50 keys
  sampled per table, no table scanned. Since data phase 3 it covers the maps, layers and
  catalogue tables too, which is what `verify:catalogue-d1` did for the old catalogue database.
- `verify:map-mirror` (`scripts/publish/verify-map-mirror.mjs`, the comparison in
  `scripts/publish/map-mirror-parity.mjs`, tested by `tests/unit/map-mirror-parity.test.mjs`) compares
  the local map mirror, `data/maps/`, with R2: size, then the MD5 against the S3 ETag (a multipart
  ETag is recomputed at 8 MiB parts, then every whole-MiB part size from 5 to 128 MiB). It only
  lists the bucket (one delimited listing per folder) and caches hashes in
  `tmp/map-mirror/digests.json`, so a run takes seconds. A stale file the builds read (geometry the
  catalogue or the layer metadata names) fails it; stale images, downloads, chunk parts and
  unreferenced local files are listed only. Without credentials, the network or a local mirror it
  prints SKIPPED and exits 0 (`--strict`: 2). `npm run rebuild` runs it first in a data rebuild, so a
  stale mirror stops the builders that read it (the timeline changes of 21 Nov 2026 were built from
  twelve stale files). `--root <checkout>` reads another checkout's mirror (a worktree has none).
- `verify:public` needs no credentials. It runs the CDN byte-range check
  (`verify:test:pmtiles-cdn`), `verify:tiles-match-downloads`, `verify:proxies`, `verify:deploy`
  and `verify:browser` (production-parity specs with `--retries 2`, `scripts/publish/verify-browser.mjs`).
- `verify:tiles-match-downloads` (`scripts/publish/verify-tiles-match-downloads.mjs`, the comparison in
  `packages/maps-pipeline/src/tile-download-match.mjs`) reads each tiled layer's PMTiles header and
  metadata and its FlatGeobuf download's header, a few kilobytes each, and fails when the feature
  count or the extent disagree, unless the layer is listed with a reason in
  `config/tile-download-mismatches.json`. It also fails on a listed layer that now matches, so the
  list only shrinks. It came from the noise maps of 23 Dec 2026, which drew one airport contour from
  a file that was not their download.
- The tile build itself (`packages/maps-pipeline/src/tiles/pmtiles.mjs`) stops such a file, with no
  network. It refuses a source that is not the map's download byte for byte
  (`data/database/download-checksums.json`: after uploading a new download, run
  `node scripts/publish/download-checksums.mjs --write`), unless
  `config/tile-source-differences.json` names that exact file and says why it differs. It also
  refuses an archive that does not cover the area recorded for the map. Either way the layer keeps
  the archive it had. `node packages/maps-pipeline/src/tiles/pmtiles.mjs --report-only --force
  --no-metadata` lists what would be refused and builds nothing.
- The publish script (`scripts/publish/publish.sh`) runs its own bounded records verify.
- `records:verify:safe -- --remote` (`packages/loader/src/safe-verify.mjs`) checks the live D1
  without hurting live traffic. It runs the cheap checks first: the dataset rows and a schema
  hash. Then it checksums primary-key ranges of at most 10,000 rows under a LIMIT, one at a time,
  2 s apart, inside a rows_read budget (default 400,000). It stops on the first 7429 and can be
  resumed with `--resume`. By default it reads small tables whole, the edge ranges, the ranges
  the last delta touched and 20 random ranges; `--full` walks every range. `--plan` estimates
  the cost without reading D1. The publish wrapper's `--check` runs it.
- Since 14 Nov 2026 the publish runs `records:verify:safe -- --remote --db
  .claude/publish/work/last-loaded.sqlite` itself after every D1 load, in the background while the
  extracts are refreshed and the push goes out, and reports it in its summary. A failure is printed
  loudly and the run exits 3; nothing is rolled back. A code-only publish loads nothing and runs no
  verify (`scripts/README.md`, "Before and during a publish").

## What guards what (tier 1, the `npm run check` chain)

| Area | Checks |
|---|---|
| Publication rights and sources | `check:approved-publication`, `check:raw-source-documents`, `check:medium-priority-publication` (each of the 2,346 listed sources, in its file and as Browse shows it, has the owner's sentence exactly, or links the maps Civgraph has of it, or has neither and says why; how many of each; no working text, chip or keyword in any field a reader meets; its category one of the site's headings; no sentence on a source whose address a map cites: `scripts/lib/listed-sources.mjs`), `check:peatland-geoportal`, `check:external-sources`, `check:election-source-enrichments`, `check:ni-register-interests`, `check:book-files`, `check:r2-allowlist`, `check:public-prefixes`, `check:public-record-places` (no tracked data file and no built Browse or election record names a local drive, a drive audit or a local folder: `scripts/lib/local-places.mjs`), `check:source-ledger` (`data/database/source-ledger.json`, published with the site: shape and enums, open rights only, no privately tracked source ids, no local paths or private-material words, `docs/source-ledger.md` regenerated by `--write`; warns on often-cited provenance hosts with no entry), `check:private-disclosure` (`scripts/check/rules/private-disclosure.mjs` over `@civgraph/intake/disclosure-firewall.mjs`: verifies zero leakage of Class C/D non-disclosable sources, `private-words.json` hashes, or private holdings dumps into tracked `site/`, `data/`, and `docs/`; passes cleanly both locally and in CI when `.claude/holdings/` is absent), `check:disagreements` (the private log of figures two sources give differently, beside the holdings list and also on the owner's machine only: its shape, that nothing is marked settled which the rule does not settle, and that every source and correction it names exists), `check:holdings` (the private holdings list the public ledger is generated from, which exists on the owner's machine only and passes anywhere else: warns of a source folder no row names, a listed place that has gone, a row not checked for its set time, a source credit on the site that leads to no row and has no reason, more of those than before (`scripts/lib/source-index.mjs`, `tests/unit/source-index.test.mjs`), and a ledger that is not the one the list gives; `npm run holdings:check` is the same, reads the credits afresh and exits 1, `npm run holdings:r2` compares the R2 prefixes, `npm run holdings:build` writes the ledger and the list's page, `npm run holdings:page` the page alone (`tests/unit/holdings-desk.test.mjs`: its lists, and that it allows no request); `scripts/lib/holdings.mjs`, `tests/unit/holdings.test.mjs`; the stages, their proofs and the joins to leads: `tests/unit/holdings-thread.test.mjs`, `tests/unit/holdings-move.test.mjs`), and `npm run intake -- plugins --check`, `validate` and `run`, which refuse a source id the list does not know and only note it where there is no list (`packages/intake/src/source-names.mjs`) |
| Source and provider file schemas (REG-6) | `check:database-schemas` (`packages/registries/src/check-database.mjs`: `data/database/providers.json`, `external-sources.json`, `raw-source-documents.json`, `reference-works.json` and `approved-publication-sources.json` with its shards against `packages/registries/schemas/database/*.schema.json`, plus the rules a schema cannot state: unique ids, a provider's parent and jurisdiction, raw sources' status chips, the index's shard counts; `tests/unit/registries-database.test.mjs` runs the same in `test:unit`) |
| Pages deploy limits and routing | `check:pages-assets` (`scripts/build/site.mjs --check`: what `dist/` would hold, 18,500 files, 25 MiB each; `tests/unit/site-build.test.mjs` holds the allow-list to what the pages name), `check:routes-manifest`, `check:method-guards`, `check:asset-refs`, `check:root`, `check:test2` (`/test2/` is a 301 and `test2/sw.js` the kill switch), `check:map-tiles` (the layer metadata, tile budgets and CDN manifest) |
| Election records | `check:provenance` (provenance budget and freshness), `check:figure-sources` (every new contest says which source each figure came from; the contests from before the rule that do not are counted by body in `config/figure-sources-baseline.json`, and a count may only fall), `check:election-texts` (`scripts/build/build-election-texts.mjs --check`: the Northern Ireland elections' results texts in `data/catalogue/election-results-texts.json` are what the records give now, every party in them has a name in `data/registries/election-text.json`, no hold in `data/catalogue/election-text-holds.json` is out of date, and each Context text in `data/catalogue/election-contexts.json` is by one of the authors it lists and for an election with a results text or one of the nine European elections), `check:candidate-name-party`, `check:ni-council-quality` (report only, never fails: leads for re-reading the 1921-67 NI council contests against the page image, namely omitted defeated candidates, elected vs seats (a shortfall the contest records as countInfo `Seats_Unfilled`, seats left to co-option or vacant, is no finding), printed majority and poll arithmetic, register vote corrections the arithmetic rejects, OCR-shaped and variant names, citation gaps, rounds with more divisions than the council had, forenames printed as initials where a neighbouring round writes them out (`--persons`: only pairs the records build holds as two people), CC/RD rounds off their county's polling day and polled contests cited only from issues before the poll; `--csv-dir DIR` writes one CSV per council, `--ocr-roots FILE` adds the checks against locally cached page text, `--ranked-csv FILE` writes one row per flagged contest with reason codes, the odds of a real defect (from the Nov 2026 fixers' hit rates) and the people it touches, `--reviewed A.csv,B.csv` sinks contests earlier fixers passed, `--strict` exits 1), `check:graph`, `check:browse-contract`, `test:elections-unit`, `test:browse-pages`, `check:wikidata-persons` (`scripts/check/rules/wikidata-persons.mjs`: the Wikidata crosswalk `data/elections/persons/wikidata-persons.json` has a valid shape, one item per person, agrees with the registry's `wikidata:` ids, and names only person ids in `person_registry.json`; fails when an item the previous committed crosswalk named (link or merge lead) is named nowhere now and is not listed with its reason in `wikidata-persons-removals.json`; after a merge, re-key it with `node scripts/ingest/persons/rekey-wikidata-persons.mjs --write`, which follows `mergedFrom` and the confirmed-merge, merge-log and IE-EI crosswalk redirects, turns settled merge leads into links and writes conflicts to the removals file for the owner; `tests/unit/wikidata-persons.test.mjs`). Not in the chain (it needs the records database, so it skips without one): `check:person-lifespans` (`scripts/check/rules/person-activity-after-death.mjs`, run after `records:build`: fails on a candidacy, division vote or office dated after a person's recorded death or a candidacy or vote before their 18th birthday; lists votes before a person was first returned to that parliament and offices ending after death for review; `--report FILE.csv`; reviewed exceptions in `data/elections/persons/lifespan-exceptions.json`; `tests/unit/person-lifespans.test.mjs`); `check:contest-arithmetic` (`scripts/check/rules/contest-arithmetic.mjs`, run after `records:build`, or with `--from-bundles` after the manifest build alone; report mode: lists every contest whose figures do not add up — FPTP sums, winners and printed majorities, STV quotas, first preferences, stage-by-stage transfers, conservation, surpluses and exclusions, turnout, electorate, referendum yes + no, unopposed returns — by body and rule, with missing data and notes apart; `--fail` exits 1 on a failure not allowlisted; source-inconsistent contests in `data/elections/corrections/contest-arithmetic-allowlist.json`; `--csv`/`--json` reports; `tests/unit/contest-arithmetic.test.mjs`); `check:election-seat-sums` (`scripts/check/rules/election-seat-sums.mjs`, run after the manifest build or `records:build`, skips without election bundles: for every election the party table's seats = the candidacies marked elected = the contests' seats, no party listed twice, a party id on every candidacy; contests short of named winners only as `config/election-seat-shortfalls.json` lists them, a baseline that only shrinks (`--write-baseline`); the same gate over the records build in `tests/records/election-seat-sums.test.mjs`, pure logic `packages/core/src/election-seat-sums.mjs`, `tests/unit/election-seat-sums.test.mjs`) |
| Maps catalogue (the tracked sources data phase 3 loads into D1; phase 4 replaces most) | `check:c1-coverage`, `check:catalogue-render-parity`, `check:catalogue-display-fields`, `check:render-time-series`, `check:test-index-parity`, `check:public-map-count`, `check:browse-hidden`, `check:catalogue-file-urls`, `check:provider-names`, `check:shared-file-attribution`, `check:map-credits` (`scripts/check/rules/map-credits.mjs`: every map the site shows names a provider and at least one source, counted as its Details and Browse pages list them; the maps that do not yet are `data/database/map-credit-pending.json`, which only shrinks), `check:composite-relations`, `check:polygon-labels`, `check:map-label-data` (`scripts/check/rules/map-label-data.mjs`: feature-index centres and election seat-circle anchors are lon/lat on the island of Ireland, and the names in the feature indexes, anchors, spatial index, places list and the label/name category samples of `render/metadata/maps-test.json` carry no U+FFFD and are NFC; `--sources` also reads the local source FlatGeobufs, where damaged text passes only while `data/database/label-text-repairs.json` repairs it; `tests/unit/map-label-data.test.mjs`), `check:vector-promote-id`, `check:chunked-bounds`, `check:tile-freshness`, `check:tile-content`, `check:tile-extents` (`scripts/check/rules/tile-extents.mjs`: every map's tiles cover the area recorded for the map, from `data/database/tile-extents.json`, which the tile build adds to and `--record` completes; `tests/unit/tile-extents.test.mjs`), `check:source-cache` (`scripts/publish/verify-source-cache-parity.mjs --recorded`: every working copy on this machine that a map is drawn from is the map's download, by the checksums in `data/database/download-checksums.json`, or the one file `config/tile-source-differences.json` accepts and says why; its `stale` list, of copies known to be out of date, only shrinks; `verify:source-cache` asks R2 itself; `tests/unit/source-cache-parity.test.mjs`), `check:data-entries` (`scripts/build/data-entries.mjs --check`: `data/database/data-entries.json` is what the part files in `data/database/data-entries/` join into; their shape is in `check:database-schemas`; `tests/unit/data-entries.test.mjs`), `check:join-keys` (`scripts/check/rules/join-keys.mjs`: a key that joins a statistic's table to its map is one row of the table and one area of the map; the boundary files and the tables not in git are tested by `npm run build:join-keys`, which records what it found in `data/database/statistic-join-keys.json`, and new tiles or a new table must be tested before the check passes; the tables only the CDN holds are its `unread` list, which only shrinks; `tests/unit/join-keys.test.mjs`), `check:map-references` (`scripts/check/rules/map-references.mjs`: every layer's `references` in `data/database/maps.json`, `render/metadata/maps-test.json` and `data/database/data-entries.json` is a list of `{label, url?, note?}` with no other keys, no empty labels or notes, http(s) addresses without spaces, no exact duplicates, the address's host first in a label ("data.gov.ie — Planning Register"), downloads as "X — GeoJSON download", and no retired `sourceNotes`; `--write` normalises; `tests/unit/map-references.test.mjs`) |
| Map-layer intake | `check:intake-delivery`, `check:source-paths`, `check:composite-composition`, `test:intake-validators`, `test:intake`, `check:types:intake` (checkJs over the typed intake modules, scripts/intake/tsconfig.json) |
| Committed generated files | `check:site-figures`, `check:status`, `check:licence-page` (the per-source list in the Licence section of `site/pages/about.html`, from the source ledger), `check:source-texts` (the two Ulster Year Book pages, from `data/texts/`), `check:downloads` (`site/pages/downloads.html`), `check:table-pages` (the pages of tables from one book or report, from `data/tables/`), `check:sitemap`, `check:corpus-index`, `check:notices`, `check:og-preview`, `check:site-partials`, `check:i18n`, `check:viewer-parity`, `check:browse-cache`, `check:app-shell-cache`, `check:page-templates` (each page built from its `.template.html` differs from it only in stamps: `scripts/build/page-templates.mjs --check`) |
| Package boundaries (PKG-0/1) | `check:boundaries` (`scripts/check/boundaries.mjs` over `config/boundaries.json`: every literal import, re-export and `import()` of the tracked .js/.mjs/.cjs files, resolved to a unit (packages/core, config, schema, storage, api, ui, map, loader, intake, maps-pipeline, registries, functions/, scripts/lib, the served pages site/ and site/apps/, the map-app sources src/, scripts/, tests/) and refused when the importing unit may not import that unit or `node:*`; REFACTOR-PLAN.md 2.2's table with recorded departures (core and api may read the generated registry slices; api may import ui, for the PRONI record page's server render, since rf9-ui; map's exception for src/ ended with rf9-mapapp). Served pages (`site/`, `site/apps/`) import only `site/` files; only the served shims (`site/assets/ui/`, re-exports of what `packages/served.json` serves there) import packages. The baseline of known violations (empty since rf9-ui moved the PRONI record renderer into packages/ui) may only shrink: an entry that no longer occurs fails too). In the editor, eslint's `civgraph/boundaries` rule (`scripts/check/eslint-boundaries.mjs`, on in `eslint.config.mjs` since 20 Nov 2026) gives the same verdicts where an import is written, read through `boundaries.mjs`, not copied; `tests/unit/eslint-boundaries.test.mjs` holds it |
| Refactor acceptance (rf-final) | `test:acceptance` (`scripts/check/acceptance.mjs` over `config/acceptance.json`: the owner's five acceptance tests A1-A5 and the plan's items, each with its evidence (test files, npm checks, assertions such as an empty engine-rule baseline) and, for an open criterion, its gaps with a measure and the value recorded; fails when evidence fails or a measure moves either way from its record, so a closed gap is written down and a met criterion never goes back; `--browser` adds the Playwright evidence, `--measures` only measures; the full run is not in `check`, since its evidence already runs there, but `check:acceptance` (the `--measures` run) is, since 15 Dec 2026 (w55-rf-t1), with the ratchets a met criterion lists: code files outside every type project, ESLint warnings, `--raw-<hex>` uses outside `tokens.css`, API addresses outside an app's API module, imports between apps, sentence parts built in code, and C6 over every line; `tests/unit/acceptance-suite.test.mjs` holds the file and the ratchet) |
| Architecture rules (`docs/ARCHITECTURE-RULES.md`) | `check:architecture` (`scripts/check/architecture.mjs` over `config/architecture.json`: one runner for the charter's mechanical checks, C1 boundaries cover the tree, C2 every script in a unit, C3 marked copies of package functions, C4 no literal holding two values of one registry vocabulary, C5 no origin, User-Agent or records path outside config, C6 the state-machine lint on new or changed lines, C7 listeners on long-lived targets pass `{ signal }`, C8 colour literals only in tokens, C9 a v1 contract for every API answer a page reads, C10 no hard-coded locale, C11 an `any` ratchet, C12 machine modules tested, C13 the charter and its pointers. One baseline, `config/architecture-baseline.json`, a count per check per file that may only shrink (`tests/unit/architecture-baseline.test.mjs` compares it with main); one escape hatch, `arch-ok R<n>: reason`, counted and listed. REPORT-ONLY until `enforceFrom` (19 Nov 2026): it prints and exits 0; from then it fails on findings beyond the baseline, stale baseline entries and malformed markers. `tests/unit/architecture.test.mjs` runs each check on fixtures) |
| Site and docs hygiene | `check:site-nav`, `check:doc-status`, `check:doc-paths`, `check:dir-names`, `check:local-paths`, `check:ci-workflow`, `lint`, `lint:oxlint` (fast Rust-based `no-unused-vars` and `no-undef` pre-pass over `config/oxlint.json`, run ahead of ESLint in `lint:strict`), `lint:functions-strict`, `check:types:functions` (the Pages Functions type-check by JSDoc and `checkJs`, `functions/tsconfig.check.json`: strict null checks, no implicit-any yet; runtime types in `functions/_lib/runtime.d.mts`) |
| Browser UI types (Browse, the apps, `packages/ui/assets`) | `check:types:ui` (`config/tsconfig.ui.json`: JSDoc types and `checkJs`, nothing emitted; `tests/unit/ui-types.test.mjs` holds every UI script to the allowlist, which only grows, and forbids `@ts-ignore`/`@ts-nocheck`); `test:unit`: `tests/unit/ui-state-machines.test.mjs` (the Browse and PRONI Search state machines refuse every move their tables do not list; `/assets/ui/state/machine.js` is served from `packages/core/src/state-machine.mjs` itself, and the package path only re-exports it), `tests/unit/ui-module-tokens.test.mjs` (each page's import map versions every module its entry script imports at the file's hash); tier 2: `tests/browser/ui-state-machines.spec.cjs` drives those machines on the pages, and `test:browser:shell` also renders `/design-system/` at both widths and themes with axe |
| Browser UI strictness and the site theme (r2-ui) | `check:types:ui` runs `config/tsconfig.ui.json` under full `strict` (with noUncheckedIndexedAccess and noPropertyAccessFromIndexSignature); `config/tsconfig.ui-strict.json`, the same files with `strict`, removed on 4 Dec 2026 (refactor R3), and `tests/unit/ui-types.test.mjs` holds every file it named in tsconfig.ui.json and keeps the flags from loosening; `test:unit`: `tests/unit/ui-theme.test.mjs` runs the head theme bootstrap and `assets/site/site-chrome.js` against the theme table in `packages/ui/assets/state/theme.js` for every stored value and system setting, and fails when site-chrome.js's copy of the table drifts; `tests/unit/ui-state-machines.test.mjs` walks the Words tooltip and PRONI copy toggles; tier 2: `tests/browser/words-explorer.spec.cjs` (tooltip by pointer and across a redraw) and `tests/browser/ui-state-machines.spec.cjs` (PRONI copy confirmation) |
| Code units | `test:unit`, `test:settle-outcome`, `test:scoped-writes`, `check:contributions`, `check:facts`, `test:facts` |
| Types (REFACTOR-PLAN.md item 2, JSDoc + `checkJs`) | `check:types:records` (`scripts/lib/typecheck.mjs tsconfig.records.json`: `scripts/lib/` and `scripts/records/` type-check clean; errors in the files they import from other folders are listed as notes, not failures; `tests/unit/typecheck.test.mjs` keeps the allowlist from shrinking and forbids `@ts-nocheck` and `@ts-ignore` there); `check:types:pipeline` (the same runner over `config/tsconfig.pipeline.json`: `scripts/publish/`, `scripts/i18n/`, `scripts/maps/` and `scripts/dev/`, strictNullChecks and noImplicitAny on; `tests/unit/pipeline-typecheck.test.mjs` keeps noImplicitAny on and forbids suppressions there; then `config/tsconfig.pipeline-strict.json`, full strict plus noUnusedLocals and noUnusedParameters over `scripts/publish/`, `scripts/maps/`, `scripts/dev/`, any script at the top of `scripts/`, the Node scripts in `tools/` and `packages/maps-pipeline/src/thumbnails/`, and `config/tsconfig.tools-browser.json`, the same flags with the DOM types over the catalogue editor's `tools/catalogue-editor/editor.js`; the test also requires every script in those places to be in one of the two), the shared modules' Node check (`packages/core/src/*.mjs` and `packages/registries/src` under full `strict`, nodenext and the Node types) is part of `check:types:packages`: the Node twins `packages/core/tsconfig.project.node.json` and `packages/registries/tsconfig.project.browser-node.json` and the registries project (`check:types:shared` and `config/tsconfig.shared.json` removed on 4 Dec 2026, refactor R3; `tests/unit/shared-types.test.mjs` holds every file the retired config named there, with its flags, and forbids suppressions and `{any}`), `check:types:packages` (TS-4: `tsc -b config/tsconfig.packages.json`, incremental, over one composite project per package, `packages/<name>/tsconfig.project*.json`, each strict with references to the projects it imports; declarations go to `tmp/tsbuild/` only; `tests/unit/packages-typecheck.test.mjs` keeps every package in a project, the flags on, the include lists whole and the left-out files from growing, and forbids suppressions there; `tests/unit/map-typecheck.test.mjs` holds every file of the retired map check, `packages/map/tsconfig.check.json` (`check:types:mapapp` until 20 Nov 2026, stream w20-refactor2), in the map and core projects, with its flags) |
| Versioned API, config, storage, gallery (REFACTOR-PLAN.md) | `test:unit`: `tests/functions/api-v1.test.mjs` (every `/api/v1` route is its `/_api` handler and answers alike; every `/_api` route is in v1 or excluded with a reason), `tests/unit/config.test.mjs` (the config module equals `wrangler.toml`, `packages/loader/src/paths.mjs`, the shell and `_records.js`; every `env.X` a Function reads is known), `tests/unit/storage.test.mjs` (one contract over the D1 and SQLite stores), `tests/functions/design-system.test.mjs` (the gallery shows every component and is noindex), `tests/functions/api-v1-contracts.test.mjs` (every v1 variant's answer fits its JSON Schema in `packages/api/src/v1/contracts/v1.js`, over the records build when present and over stubs and fixtures otherwise; no incompatible change against `tests/functions/api-v1-contracts.baseline.json`; `/api/v1/openapi.json` covers every route), `tests/functions/state-machines.test.mjs` (the Functions' state machines: the contribution statuses, the records answer ladder, the rebuild gate's slots, the dataset phases and the modes; every move a table does not list is refused), `tests/unit/functions-routes.test.mjs` (every file under `functions/` is a route entry only: imports and re-exports from `@civgraph` packages, bindings to an imported handler or factory, a literal `ROUTE_PATTERNS`; no helper module but `_middleware.js`; the handler code lives in `packages/api`, refactor R2), `tests/functions/named-queries.test.mjs` (no Function calls the D1 engine API outside `packages/storage/`; every named query in `packages/api/src/queries/` prepares on its database; the SQLite-only features they use are listed) |
| Configuration preflight, the blob store and the Functions' beyond-strict types (rf9) | the beyond-strict flags `noUncheckedIndexedAccess` and `noPropertyAccessFromIndexSignature` are in `functions/tsconfig.check.json` itself (`check:types:functions`; the separate `check:types:functions-strict` and `functions/tsconfig.strict.json` removed on 4 Dec 2026, refactor R3, and `tests/unit/functions-types.test.mjs` holds its flags and include entries there), `config:check` (`packages/config/src/check.mjs`, also `node packages/config/src/node.mjs --check`; a step of `check`: config.js BINDINGS equal `wrangler.toml` per environment, no secret or dev-only variable in `wrangler.toml`, one compatibility date, the repository locations, unknown `CIVGRAPH_*` variables, `.env.local` ignored by git; `--for records`, `deploy`, `upload` or `publish` adds what that step needs; names only, never a value; `tests/unit/config-check.test.mjs`), `test:unit`: `tests/functions/blob-store.test.mjs` (one contract over the R2, KV, memory and file blob stores; the adapters call R2 and KV as the handlers did; no Function reads an R2 or KV binding outside `packages/storage/`) |
| API v1 schema files and records fixture | `test:unit`: `tests/functions/api-v1-contracts.test.mjs` also holds `packages/api/schemas/v1/` (one JSON Schema 2020-12 file per route plus `openapi.json`, written by `npm run api:v1-documents`, i.e. `node scripts/build/api-v1-documents.mjs`; `--check` exits 1 when stale) equal to the contracts, validates every answer against its route's committed file, and runs every records variant over `tests/records/fixtures/records-mini.jsonl` (a slice of a records build; `node tests/records/fixtures/build-records-mini.mjs` re-cuts it after a schema change) |

## Outside the tiers

These run only when someone names them. They are not part of any gate.
- **Map app browser scripts named for `/test2`.** `test:performance:test2`,
  `test:performance:test2:cold`, `check:performance:test2:cold` measure the live map app; they keep their old names
  until the script renames (renames.csv). `test:visual:test2` runs `map-page-layout.spec.cjs`, which is also in
  `test:browser:maps` (27 Dec 2026). `audit:test2:parity` compared the app with the Leaflet home page before the
  change of October 2026; that page is archived, so the audit has nothing left to compare and cannot pass.
- **Reports and curator tools.** `audit:test2:elections` (the blocking half is in
  `check:test2`), `catalogue:check`, `records:verify` (local),
  `monitor:test2:cdn` (network), `lint:strict`, `test:browser` (the whole Playwright
  directory) and `check:intake` (an alias of four tier 1 steps).
- **Private words (28 Dec 2026).** The list of words that may not appear in the repository is kept out of it, on the
  owner's computer (`scripts/lib/private-words.mjs`). `check:source-ledger` and four tests read it. Where there is no
  list, as on GitHub, those parts print `NOT RUN: ...`, `npm run check` repeats that in its verdict (a warning on
  GitHub) and the tests are skipped with it. On the owner's computer a missing list is a failure, and
  `npm run check:clean` hands the list to its export.
- **Working notes (27 Dec 2026).** `check:internal-notes` (`packages/loader/src/internal-notes-scan.mjs`) refuses a
  records database that holds a note for the owner, a job's name or a path on a computer
  (`packages/core/src/internal-notes.mjs`, which the loader applies to every text). `records:downloads` runs the same
  scan and writes nothing while one is found; `internal-notes.test.mjs` holds the rule.
- **Downloads (27 Dec 2026).** `check:downloads-live` asks for the size of every file the Downloads page links
  (network, public addresses only), after an upload or a publish.
- **Launch readiness (29 Nov 2026).** `audit:live` (`scripts/check/live-site.mjs`) reads the live
  site, one request at a time, for the live checks of `docs/launch-readiness.md`: pages, records,
  listing and noindex, error pages, API, headers and links. Network; never part of a gate.
- **Civgraph Elections (not public yet, 11 Nov 2026).** `build:elections-app` (the private pivot
  extracts) and `audit:elections-app` (docs/tasks/elections-app-data-audit.md) read the local
  records build; `test:browser:elections` (`tests/browser/elections-app.spec.cjs`) drives every
  view of the app and its 1.5 MB first-view budget. Its unit tests are in `test:unit`.
  Go-public preparation (11 Nov 2026): `check:elections-app-extracts` (the extracts are current
  against the local records build and publishable; skips without either, `--strict` fails
  instead, and the R2 upload script runs it so), `build:elections-app:vendor` and
  `check:elections-app-vendor` (the self-hosted DuckDB-WASM, MapLibre and PMTiles in `src/libs/`
  against `src/libs/elections-app-vendor.json`; `test:unit` holds the same), and
  `check:elections-go-public` (`docs/tasks/elections-go-public.patch` still applies; run it before
  the owner's go-public review, not in a tier, since other work moves its context).
- Real clicks on the map: `map-click-hit.spec.cjs` (in `test:browser:maps`: councils, parishes, small islands,
  points and lines, by mouse and by touch) and `election-panel-values.spec.cjs` (in `test:browser:elections`: a
  body and period each, an area whose name is ambiguous, the panel's votes against the records).
- **The owner's wording (22 Dec 2026, w62-1901-cork).** `check:owner-wording`
  (`scripts/check/rules/owner-wording.mjs`) fails while any text in `data/owner-wording.json` is a
  draft the owner has not approved, or has changed since he approved it; `--list` prints them.
  `scripts/publish/publish.sh` runs it before anything else and aborts on a refusal. Not in a tier:
  a branch carries drafts for him to see in place, and the tiers must still pass on it.
- **Performance hillclimbing leaderboard (2 Jan 2027, w106).** `perf:leaderboard`, `perf:bench` and
  `perf:check` (`scripts/bench/hillclimb.mjs` over `packages/core/src/perf-leaderboard.mjs` and
  `config/perf-leaderboard.json`, generating `docs/PERF-LEADERBOARD.md`) rank performance
  opportunities across all six arenas, record timestamped measurements to `tmp/bench/history.jsonl`,
  ratchet `best` values on improvement, and exit non-zero in `perf:check` when any guarded metric
  regresses past tolerance. Unit tests live in `tests/unit/perf-hillclimb.test.mjs` (in `test:unit`).

## Retired

Retired on 7 November 2026 with data phase 4 (the leftovers: data-architecture DESIGN.md phase 4):
- **`check:proni-roots`, `verify:proni-roots` and `build:proni-roots`, and their script
  build-proni-roots.mjs (deleted), with the committed `data/browse/proni-roots.json`.** The file
  answered 301 to `/_api/proni/node` since phase 3, which reads the PRONI database itself.
  `sitemaps/proni.xml` stays committed as it is (build-sitemap.mjs keeps a group whose source is
  absent).
- **The committed per-layer sidecars** `render/metadata/layer-details-test2/` and
  `duplicate-feature-ids/` (about 1,670 files). Production answers their URLs from D1 since
  phase 3; `npm run build` now writes them to `tmp/layer-metadata/` for the local test server.
- **The subtractive Pages output.** The output directory is `dist/` (wrangler.toml), built by
  `scripts/build/site.mjs` from an explicit allow-list; validate-pages-file-budget.mjs
  (which modelled the root output through `.cfignore`, a file the Git-integrated build never
  read) is deleted, `check:pages-assets` runs `site.mjs --check`, and `scripts/build/clean-for-pages.sh`
  only runs `site.mjs` until the dashboard's build command is `npm run build:site`.
- **Browse's data token** (`BROWSE_DATA_VERSION` in browse.js): `/data/browse/` and `/_api/`
  answer with an ETag of the dataset version.
- **The R2 reads of `/data/browse/` and `/data/graph/`.** Every old file kind is rebuilt from
  D1 (functions/data/browse, functions/data/graph; migration 0004 adds `graph_files`, the keys
  each old graph file held). **New:** tests/records/legacy-files.test.mjs (in `records:check`:
  a sample of every file kind deep-equal to the build's files; the 301s, 404s and HEAD) and
  scripts/records/legacy-files-crawl.mjs (the same comparison over HTTP, against
  `wrangler pages dev` or, after a publish, production).
- **The rebuild of `graph_files` on every build** (7 Nov 2026, owner). It is frozen as loaded at
  go-live: records:build carries it forward from the last-loaded snapshot, else the previous
  build (scripts/records/graph-files-freeze.mjs), and records the files whose keys have changed
  since in `tmp/records/graph-files-drift.json`, which the legacy-files test and crawl skip.
  **New:** tests/records/graph-files-freeze.test.mjs (a carried table gives a delta with no
  `graph_files` row) and `tests/records/legacy-burst.test.mjs` (the old file URLs under a burst:
  the long edge cache, the R2 copy before D1 for the heavy legacy kinds, the gate on concurrent
  rebuilds; cachedJson's `stable`, `edgeTtl`, `gate` and `r2Key` options).

Retired on 8 November 2026 with the old Browse and graph file URLs (owner: the 90-day window
ended early). /data/graph/* answers 410 Gone except the bulk dumps (statement-shards/, exports/);
the Browse kinds no page reads (elections-list, election-contest-parents, source-merges,
details/source-shards, votes/persons|parties|divisions) and unknown /data/browse paths answer 410;
migration 0005 drops `graph_files`.

- **tests/records/legacy-files.test.mjs, scripts/records/legacy-files-crawl.mjs,
  tests/records/graph-files-freeze.test.mjs and scripts/records/graph-files-freeze.mjs**:
  the files they compared or froze are gone. `tests/records/legacy-burst.test.mjs` keeps the
  gate and edge-cache cases and holds the 410s.
- **`npm run deploy:browse-indexes` and `npm run dev:records:load`** (with
  scripts/build/build-browse-index-d1-import.mjs): they loaded the browse_* tables of
  `civgraph-elections`, which nothing binds any more.

Retired on 7 November 2026 with data phase 3 (the maps, layers and catalogue load into the
records database; PHASE3.md):
- **`check:catalogue-sql`, `build:catalogue-d1`, `verify:catalogue-d1` and `deploy:catalogue`,
  and their scripts build-catalogue-d1-import.mjs, validate-catalogue-d1-parity.mjs and
  deploy-catalogue-d1.mjs (deleted).** The catalogue is a table of the records load: the
  records build replaces the import SQL, `records:deploy` the load and `verify:records` the
  parity check. The `civgraph-catalogue` database is unbound and kept for the rollback window.
- **New in the same change:** `tests/records/maps-delta.test.mjs` (in `records:check`: the
  first load inserts the new tables whole, one new map changes one row) and
  `tests/functions/maps.test.mjs` (in `test:unit`: every phase-3 route against the real
  sources, the byte-identical documents, the 301s and the layer-id aliases).

Retired on 7 November 2026 with the legacy `/render/` and `/test2/` apps (site restructure F5):
- **The apps.** `render/index.html`, `render/build/`, `render/src/app.js` and the modules only it
  used, and `test2/index.html` are deleted. Their pages answer 301 to `/maps/` (`_redirects`,
  with `/test/` and `/maps/test/`); `/render/metadata/*` keeps answering. `render/sw.js` and
  `test2/sw.js` are now one kill switch (also served at `/test/sw.js` by a 200 rule) that
  unregisters the old worker, clears its caches and moves its open pages to `/maps/`; the map
  app asks the browser to check those workers (`packages/map/src/app/retire-legacy-workers.mjs`).
- **Checks of the app.** `check:test` and `check:render-app` (validate-test-shell-parity.mjs,
  validate-test-security.mjs, validate-test-production-route.mjs, deleted), and `build:test`
  (build-test-app.mjs). validate-test-app.mjs keeps its layer-metadata checks, which guard the
  live app, and runs in `check:map-tiles`, which takes `check:test`'s place in `check`.
- **Browser scripts of the app.** `test:browser:test` (test-app.spec.js), `smoke:test:mobile`,
  `test:performance:test`, `test:visual:test` and scripts/test-static-server.mjs; also
  time-series-panel.spec.js (the `/render/` picker) and test2-redirect.spec.js (the client-side
  `/test2/` page, now a 301).
- **New:** `tests/unit/retired-service-worker.test.mjs` and
  `tests/unit/retire-legacy-workers.test.mjs` (in `test:unit`: the kill switch's pinned bytes,
  the addresses that serve it, the 301s matched as Pages matches them by
  `scripts/lib/pages-redirects.mjs`, and what it does in a fake worker scope), and
  `tests/browser/retired-service-worker.spec.cjs` (in `test:browser:maps`: Chromium installs each
  old worker and watches the kill switch retire it, for an open page and a returning visitor).

Retired on 7 November 2026 (checks and CI):
- **`check:elections-schema`, `build:elections-schema` and their script,
  validate-elections-schema.mjs (deleted).** They compared a gitignored schema dump with the
  live `civgraph-elections`, which no longer serves the site. The records schema is
  `packages/schema/migrations/`, and `verify:records` compares it with D1.
- **The browser specs elections-api-fallback.spec.js and elections-api-parity.spec.js
  (deleted).** The client has no static fallback any more (`app/src/election-manager.js`
  `loadBundle`), and both "paths" are now D1, so there is nothing left to compare.
- **The nightly `verify` job in `ci.yml`, and `verify:ci`.** CI no longer queries
  production; the same checks are in `verify:public`.
- **Duplicates.** `check:test:ci` and `check:test:ci-safe` (`check:test` plus the CDN probe,
  which is in `verify:public`), and `monitor:test:cdn` (the same script as
  `verify:test:pmtiles-cdn`).
- **Dead entries.** `test:browser:test2` (its spec file is gone) and `check:browse-index-sql`
  (no import SQL exists since the records loader).

Retired earlier: `check:elections-d1` and `deploy:elections-d1` (6 Nov), and
`data-readiness.yml`, `test-readiness.yml` and `pages-build.yml` (folded into `ci.yml`).

## Adding a check, and where data phase 3 plugs in

- **A rule about committed source files:** add a `check:<name>` script and append it to the
  `npm run check` chain in `package.json`. `check:fast`, `check:clean` and CI pick it up
  with no other change. Give it a negative control: break the input, see red, restore.
  Name it in this file too: `check:ci-workflow` fails while any check, test or verify script
  is missing from it.
- **A database constraint or assertion query:** add a test under `tests/records/`.
  `records:check` runs it in CI (through `BUILD_STEPS`) and in `check:full`. This is where
  the map, layer and catalogue constraints go. Data phase 3 loads the tracked sources as
  they are, so the "maps catalogue" row above still guards them; those checks go as phase 4
  (the per-map source split) removes each copy:
  - by construction: `check:catalogue-render-parity`, `check:catalogue-display-fields`,
    `check:render-time-series`, `check:test-index-parity`, `check:public-map-count`;
  - as constraints: `check:c1-coverage`, `check:provider-names`, `check:catalogue-file-urls`,
    `check:shared-file-attribution`, `check:composite-relations`, `check:polygon-labels`,
    `check:vector-promote-id`.
  Phase 3 already retired `check:catalogue-sql` (by construction) and `verify:catalogue-d1`
  (into `verify:records`).
- **A build the checks need:** add it to `BUILD_STEPS` in `scripts/check/clean.mjs` (CI and
  `check:clean` share it). If a change makes `tmp/records` much larger, re-measure against
  the runner: the check job's last step prints `df` and `du`.
- **A new `/_api` route:** decide whether it is public data. Add it to `ROUTES` in
  `packages/api/src/v1/v1.js` (and it answers at `/api/v1/` too), or to `EXCLUDED` there with the
  reason; `tests/functions/api-v1.test.mjs` fails until one is done, and a new v1 route needs a
  contract in `packages/api/src/v1/contracts/v1.js` (`tests/functions/api-v1-contracts.test.mjs`;
  additions go into the baseline with `API_CONTRACT_BASELINE=write`). A new binding or runtime
  variable goes into `packages/config/src/config.js` (`tests/unit/config.test.mjs`), and a new UI
  component stylesheet needs a specimen in the gallery (`functions/design-system/index.js`).
- **A check that needs the network:** it belongs in tier 4. Add it to `verify` (credentials)
  or `verify:public` (none), never to `check`.
