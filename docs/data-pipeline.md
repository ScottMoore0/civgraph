# Data Pipeline Inputs

> Some scripts named below were archived in November 2026 (docs/ARCHIVE.md, "Archived scripts"); they are in the archive copies and in git history, not in `scripts/`.

> **Status: current reference.** Describes where review inputs come from and
> which corpora are deliberately git-ignored. Enforced in part by
> `npm run check:source-paths` and `npm run check:intake-delivery`.

This document lists review inputs that were formerly read from ignored `tasks/` files and are now reproducible from tracked sanitized inputs. Raw review exports and source mirrors remain local/private; public generators must read from `data/review-inputs/` unless a script is deliberately regenerating those sanitized inputs. Two large upstream corpora (`content-blocker-review-2026-06-24.csv`, `already-on-site-source-review-2026-06-24.csv`) are **git-ignored** — kept locally for regeneration but never committed, since they are only producer inputs and their derived outputs are tracked.

## The Holdings List And Second Copies

Every source is a row in the private holdings list (`scripts/lib/holdings.mjs`; never committed or
uploaded). `npm run holdings:check` says what is unlisted, gone, unchecked or held once only, and which
source credits on the site lead to no row; a broken row is named and set aside, and the rest is still checked.

- **Second copies are worked out, not typed** (`scripts/lib/second-copies.mjs`): a copy counts when it
  is on another disk, or when a snapshot of the drive has it. Give a copy its `verified` date, the day
  its checksums last matched, and `copyOf` when it holds only some of the row's places. Leave
  `secondCopy` out of a new row.
- **To make one:** `npm run holdings:copy` lists what lacks a copy and writes nothing. Add
  `-- --ids <id> --yes --record` to copy, prove and record a source, and `-- --ids <id> --verify
  --record` to check it again. It only adds files.
- **The list is changed only by a program**, through `updateMaster` (`scripts/lib/holdings-write.mjs`):
  it takes a lock, keeps the old list, and refuses a change that leaves a new error.
- **What is only on R2** is copied too with `--r2`: read in pieces, proved by its ETag, and gone on
  with after a stop (`scripts/lib/r2-second-copy.mjs`). A prefix that several rows name, such as
  `data/maps/`, is refused.
- **Has a source changed?** `npm run holdings:watch` asks each source whose row has a `watch` and
  whose week, month, quarter or year is up one small question, and writes the answer in `watch.seen`; it
  downloads nothing. `-- --list` shows what it knows without a request. It reads robots.txt first,
  gives no name, and marks a source by-hand at a refusal, a sign-in, a bot check or a robots.txt
  that bars it (`packages/intake/src/source-watch.mjs`). Set `watch.seen.held` to the date or
  version we hold when a new copy is fetched: a later answer than that is a new version.
  A source that can have no new version (a book, a past census, a page we only cite) has its id
  under the list's `settled`, by reason, so that a row with neither a watch nor a place there is one
  nobody has decided on: give a new row one or the other. The usual period is a week.

### From a lead to the site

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

### Where each source is used

`npm run holdings:used` works out where on the site each source is used, from what was last
published (the main checkout's records build and data files; `--site` for another). Nobody types the
answer. A row's `match` says how the source is recognised:

| Field | Tried on |
|---|---|
| `citations` | the citations of contests, and those of people, offices and party totals |
| `maps` | the source fields of each map readers can open |
| `statistics` | each statistic, and the Census Explorer's two files |
| `records` | Browse's list of sources: being listed there is not being used |
| `counts` | nothing: it names a count made in `scripts/lib/source-use-site.mjs` |
| `none` | nothing: it says why there is nothing to look for |

Rules are regular expressions, tested without case. A rule finds a source that is named; it cannot
tell that a figure came from one that is not. Read the example it gives before trusting a new rule.

It writes `used.json` beside the private list and nothing in the repository:

```text
{ schemaVersion, asOf, recordsBuild, totals: { used, listed, nowhere, 'nothing-to-find', 'no-rule' },
  sources: [{ id, state, found: { citations?, contests?, facts?, maps?, statistics?, records?, counts?: [{ n, what }] },
              examples: ['<place>: <id>'], why?, differs?, words }],
  unused: { month: 'YYYY-MM', picks: [{ id, use, size, needs }] } }
```

`differs` is set where the row's `stage.live` says something else. `words` is `found` in a sentence.

It also picks **five unused sources a month** to look at: held, free to use and blocked by nobody
outside, those offered longest ago first. Their suggested uses are written by hand in
`unused.json`, beside the list and as private; `skip` there keeps one off the five.

### The central index

`npm run holdings:index` ties every source credit on the site to one row of the list, and each row to
what rests on it: the citations of contests, corrections, offices and people, each part of a map's
credits, the statistics, and Browse's source records (`scripts/lib/source-credits.mjs` reads them,
`scripts/lib/source-index.mjs` ties them). It takes seconds and writes `index.json` beside the list.

- **To look something up:** `-- --source <id>`, `-- --contest <key>` (or a whole election),
  `-- --map <id>`, `-- --on <key>` for a statistic, person, office or record.
- **It uses the rows' `match` rules.** Where several fit: a source we hold before one only cited;
  then the rule that fits fewest credits of that kind; then the id. The rows passed over are listed
  under `overlaps`. A map's provider that no rule fits goes where most of that map's other credits go.
- **A source we cite and do not hold has a row too**, marked `citedOnly`: one for each site, paper,
  book or publisher, never one for each address. A page read in an archive belongs to its own site.
  Take `citedOnly` off when a copy is had.
- **A credit that leads nowhere is a fault.** `holdings:check` flags it: add a rule or a row. If it
  names no source at all, give it a reason in `index-unresolved.json`, which also keeps the most
  there may be. That number only falls: the command lowers it, and raising it is a decision.

A rule says that a credit names a source. It does not prove that the figure is in it.

### May we say we hold it?

A row's `disclosure` is separate from its rights: `named` (we may say we hold it), `cite-only` (we may
cite it, but nothing says we hold it) or `never` (not mentioned). Without one, private and personal
material counts as `never` and the rest is undecided, for the owner. A row that is `never` or
`cite-only` has no public ledger entry; the check says so, and the ledger refuses it. `index.json`
lists under `disclosed` where the site names such a source, and whether it says we have it.

### The owner's page

`npm run holdings:page` makes `holdings.html` beside the list, and its copy in the `copyTo` folder,
and writes nothing else. `npm run holdings:build` makes it too. The page opens from disk, holds its
own data and is as private as the list. At the top are six short lists: what waits for the owner,
what is stuck, what is at risk, the open disagreements, new versions, and the month's unused
sources. Below is every source, with its thread.

- **It is made whatever else is wrong.** A broken row is left out and named on the page. A file
  that is not there, or cannot be read, leaves its list saying so.
- **Everything is worked out before the page is written** (`scripts/lib/holdings-desk.mjs` for the
  lists, `scripts/lib/source-thread.mjs` for each source); `scripts/build/holdings-page.mjs` only draws.
- **What waits for the owner** is best marked: `blockedBy` with `who: owner`, or a disagreement in
  the state `owner`. A next step with the word "owner" is listed apart, because it has no date.
- **Stuck** needs a date: `blockedBy`, or a last move in `history` 30 or more days old. A row with a
  next step and no dated move is counted apart.

## The Disagreement Log

Where two sources give different figures, a correction says what we changed; the private log says what
each source printed, what was chosen, why, and by whom. It is `disagreements.json` beside the holdings
list (never committed or uploaded; copied to the list's `copyTo` folder at each change). Its shape is
`config/disagreements.schema.json`, its code `scripts/lib/disagreements.mjs`.

- **The rule** (`packages/intake/src/disagreement-rule.mjs`): an entry is settled when two sources that
  do not depend on each other give the figure chosen, and it says why they are independent; or by the
  owner's decision, with his words and the date. Otherwise it is open, or `owner` while it waits for him.
- **A figure, page or reason nobody has read is left empty**, never worked out from which figure won.
  What Civgraph held before is kept apart (`heldBefore`), because the imported file names no source.
- **Commands:** `npm run disagreements` counts them; `-- list`, `show`, `add`, `settle` and `move` do the
  rest and write only with `--yes`. `npm run disagreements:load` enters the corrections that name a
  second source and never changes an entry that is there. `npm run check:disagreements` checks the shape,
  the rule and every pointer.
- **Nothing in it reaches the site.** A reader's note is a draft until the owner approves it.

## Which Source Each Figure Came From

Each contest's provenance record can carry `figures`, which says which of its `sources` gave each figure,
counted from 1: `{ "all": 1, "electorate": 2 }`. The rules are `packages/core/src/figure-sources.mjs`; how
new work says it is in [intake.md](intake.md), "Say which source each figure came from".

For older contests the provenance build works it out (`scripts/lib/figure-claims.mjs`), and only from what
the record itself says: a file with one source whose note says what was read; a count file or an overlay
read from a named book; a correction with one source, or one of several quoted beside the figure. An
address kept at import proves nothing, and a figure a correction changed without saying from which source
goes back to unsaid. `node scripts/build/build-election-provenance.mjs --figure-proof` counts what is
proved and why the rest is not. No page shows it.

## Source Holdings To Back Up

- Private quarantine archive: contains the raw review CSV exports and the withheld sensitive row. Keep this archive backed up, but do not commit it.
- Source mirror corpus (kept outside the repository): contains provider downloads, extracted source packages, and review workbooks used to create the raw review CSVs.
- Peatland Geoportal metadata audit: ArcGIS/Peatland Geoportal item metadata only; no geometry payloads are committed.

Do not commit raw local paths, private fields, or the sensitive source row 555.

## Artifacts

| Tracked artifact | Producer | Raw/source input | Consumer |
|---|---|---|---|
| `data/review-inputs/already-on-site-enrichment-review-2026-06-24.csv` | `scripts/sanitize-review-inputs.mjs`, or `scripts/build-already-on-site-enrichment-review.mjs` from the tracked sanitized already-on-site review CSV | Raw already-on-site review export in the private quarantine archive; row 555 is withheld | `scripts/build-already-on-site-enrichment-records.mjs` |
| `data/review-inputs/already-on-site-source-review-2026-06-24.csv` _(local only — git-ignored)_ | `scripts/sanitize-review-inputs.mjs` | Raw already-on-site source-review export in the private quarantine archive; row 555 is withheld | `scripts/build-already-on-site-enrichment-review.mjs` |
| `data/review-inputs/content-blocker-review-2026-06-24.csv` _(local only — git-ignored)_ | `scripts/sanitize-review-inputs.mjs` | Raw content-blocker review export in the private quarantine archive; row 555 is withheld | `scripts/build-medium-priority-publication-prep.mjs`, `scripts/build-raw-source-document-records.mjs` |
| `data/review-inputs/medium-priority-publication-prep-2026-06-25/row-staging-records.json` | `scripts/build-medium-priority-publication-prep.mjs` | `data/review-inputs/content-blocker-review-2026-06-24.csv` | `scripts/build-medium-priority-publication-sources.mjs` |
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
