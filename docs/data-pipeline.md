# Data Pipeline Inputs

> Some scripts named below were archived in November 2026 (docs/ARCHIVE.md, "Archived scripts"); they are in the archive copies and in git history, not in `scripts/`.

> **Status: current reference.** Describes where review inputs come from and
> which corpora are deliberately git-ignored. Enforced in part by
> `npm run check:source-paths` and `npm run check:intake-delivery`.

This document lists review inputs that were formerly read from ignored `tasks/` files and are now reproducible from tracked sanitized inputs. Raw review exports and source mirrors remain local/private; public generators must read from `data/review-inputs/` unless a script is deliberately regenerating those sanitized inputs. Two large upstream corpora (`content-blocker-review-2026-06-24.csv`, `already-on-site-source-review-2026-06-24.csv`) are **git-ignored** — kept locally for regeneration but never committed, since they are only producer inputs and their derived outputs are tracked.

## The Holdings List And Second Copies

Every source is a row in the private holdings list (`scripts/lib/holdings.mjs`; never committed or
uploaded). `npm run holdings:check` says what is unlisted, gone, unchecked or held once only; a
broken row is named and set aside, and the rest is still checked.

- **Second copies are worked out, not typed** (`scripts/lib/second-copies.mjs`): a copy counts when it
  is on another disk, or when a snapshot of the drive has it. Give a copy its `verified` date, the day
  its checksums last matched, and `copyOf` when it holds only some of the row's places. Leave
  `secondCopy` out of a new row.
- **To make one:** `npm run holdings:copy` lists what lacks a copy and writes nothing. Add
  `-- --ids <id> --yes --record` to copy, prove and record a source, and `-- --ids <id> --verify
  --record` to check it again. It only adds files.
- **The list is changed only by a program**, through `updateMaster` (`scripts/lib/holdings-write.mjs`):
  it takes a lock, keeps the old list, and refuses a change that leaves a new error.

### From A Lead To The Site

Every command below says what it would do and writes only with `--yes`.

| Step | Command | What it needs |
|---|---|---|
| A lead is obtained | `npm run holdings:lead -- <lead id> <source id>...` (`--from <file>` for many) | a row that holds something |
| Downloaded: `raw` | `npm run holdings:move -- <id> raw --proof "<words>" --from <address> --licence "<as read>" --manifest <file list>` | the file list with checksums, on this machine |
| Safe: `stored` | `npm run holdings:move -- <id> stored --proof "<words>"` | a second copy on another disk, or it can be downloaded again |
| Taken out: `extracted` | `... <id> extracted --extracted part --proof "<words>"` | rows that name the source and the page |
| Tested: `checked` | `... <id> checked --sample 100 --errors 1 --how "<words>" --proof "<words>"` | an error rate from a sample |
| On the site: `live` | `npm run holdings:live -- --commit <commit> --batch <batch-dir>` (or `--ids`) | a finished publish: the commit is on `origin/main` |

- **The stages are one table** (`packages/intake/src/source-stages.mjs`). A move the table does not
  list, or whose proof is missing, is refused. A move back needs only its reason. Each move adds a
  line to the row's `history`: stage, date, who and proof.
- **After each publish**, once `publish.sh` has finished, run `holdings:live` with the pushed commit
  and the batches that went in. It moves only sources that are `checked`, and names the others with
  the reason.
- **Names elsewhere** are in the row's `aka`: its leads, its ids in the ingest plug-ins and in intake
  batches. One name may stand for several rows (`census` is the reports of every year), but never
  for another row's own id.
- **A lead's own `held` is a guess by web address**, not a record that it was obtained.
  `npm run holdings:lead -- --held` lists those still to judge. The leads file is the list's `leadsFile`.

## Source Holdings To Back Up

- Private address-layer quarantine archive: contains the raw D-drive review CSV exports and the withheld sensitive row. Keep this archive backed up, but do not commit it.
- D-drive source mirror corpus: contains provider downloads, extracted source packages, and review workbooks used to create the raw review CSVs.
- Peatland Geoportal metadata audit: ArcGIS/Peatland Geoportal item metadata only; no geometry payloads are committed.

Do not commit raw local paths, address-granular fields, property-reference data, or the sensitive source row 555.

## Artifacts

| Tracked artifact | Producer | Raw/source input | Consumer |
|---|---|---|---|
| `data/review-inputs/already-on-site-enrichment-review-2026-06-24.csv` | `scripts/sanitize-review-inputs.mjs`, or `scripts/build-already-on-site-enrichment-review.mjs` from the tracked sanitized D-drive already-on-site review CSV | Raw already-on-site review export in the private address-layer quarantine archive; row 555 is withheld | `scripts/build-already-on-site-enrichment-records.mjs` |
| `data/review-inputs/already-on-site-source-review-2026-06-24.csv` _(local only — git-ignored)_ | `scripts/sanitize-review-inputs.mjs` | Raw already-on-site source-review export in the private address-layer quarantine archive; row 555 is withheld | `scripts/build-already-on-site-enrichment-review.mjs` |
| `data/review-inputs/content-blocker-review-2026-06-24.csv` _(local only — git-ignored)_ | `scripts/sanitize-review-inputs.mjs` | Raw content-blocker review export in the private address-layer quarantine archive; row 555 is withheld | `scripts/build-medium-priority-publication-prep.mjs`, `scripts/build-raw-source-document-records.mjs` |
| `data/review-inputs/medium-priority-publication-prep-2026-06-25/row-staging-records.json` | `scripts/build-medium-priority-publication-prep.mjs` | `data/review-inputs/d-drive-content-blocker-review-2026-06-24.csv` | `scripts/build-medium-priority-publication-sources.mjs` |
| `data/review-inputs/peatland-geoportal-duplicate-review-2026-06-25.csv` | `scripts/sanitize-review-inputs.mjs` from the local Peatland metadata audit CSV | Peatland Geoportal/ArcGIS item metadata audit; no feature geometry | `scripts/ingest/geoportal/build-peatland-geoportal-sources.mjs` |
| `data/review-inputs/remaining-decision-packs-2026-06-27/already-on-site-review-rankings.json` | `scripts/sanitize-review-inputs.mjs` | Remaining decision-pack review output | `scripts/review-already-on-site-remaining.mjs` |
| `data/review-inputs/remaining-decision-packs-2026-06-27/licence-risk-review.json` | `scripts/sanitize-review-inputs.mjs` | Remaining decision-pack licence review output | `scripts/review-already-on-site-remaining.mjs` |
| `data/review-inputs/already-on-site-remaining-full-review-2026-06-27/reviewed-rows.json` | `scripts/review-already-on-site-remaining.mjs` | Already-on-site enrichment sidecar plus tracked decision-pack inputs | Approval extraction for `USER_APPROVED_REVIEW_ONLY_ROWS` and `STATUTORY_BOUNDARY_FAMILY_ROWS` |

## Regeneration

From a clean clone, use the tracked inputs directly:

```powershell
node scripts/build-already-on-site-enrichment-records.mjs
node scripts/ingest/geoportal/build-peatland-geoportal-sources.mjs
node scripts/build-medium-priority-publication-sources.mjs
node scripts/build-raw-source-document-records.mjs
node scripts/build/build-browse-indexes.mjs
```

To rebuild tracked sanitized inputs from private raw exports, first restore the raw review exports from the private archive to a local path outside Git, then run `scripts/sanitize-review-inputs.mjs` for the relevant artifact. The sanitizer redacts local paths and rejects address/source-sensitive terms before writing tracked inputs.
