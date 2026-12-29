# Public downloads: refreshing them after a records build

> **Status: proposal, 2026-12-29.** Not part of `scripts/publish/publish.sh`. Whether it becomes a
> standing step, and which uploads need no question, is the owner's decision (last section).

The site changes at each publish; the files people download change only when someone makes them
again. This is the order of work that keeps the two the same.

## What there is

| Files | Made by | Time | Uploaded by | When |
|---|---|---|---|---|
| Election files (one set an election, bulk lists, `index.json`) | `scripts/build/elections-app/open-data.mjs` | 15 seconds | `scripts/publish/downloads-refresh.mjs --upload` | every publish that changes records |
| Elections ZIP, people, registers of interests | `scripts/build/downloads/bundles.mjs` (branch `w82-downloads-page`) | not timed | `r2-upload-bundles.mjs` (the same branch) | with the election files, under a new name |
| Records database and graph | `npm run records:downloads` | the longest of these | `r2-upload-downloads.mjs` | weekly, and after a correction |
| Statistics and map ZIPs | `bundles.mjs` | not timed | `r2-upload-bundles.mjs` | only when their contents change |
| Downloads page | `scripts/build/downloads/files.mjs`, then `page.mjs` (the same branch) | not timed | the next publish | after the files it names are up |

## The order

1. The records build is in place (`npm run records:build`).
2. **Rehearse**: `node scripts/publish/downloads-refresh.mjs`. It makes the election files, runs the
   tests below, compares them with what is published and prints the plan. It uploads nothing.
3. Upload, with the owner's approval: `--upload <plan id>`. New files go first, then the ones that
   replace a file, then `index.json`, so no list ever names a file that is not there. A failed file
   stops the run before the list. Every file is compared again afterwards.
4. The combined files, under a new name each time, then the Downloads page that names them.
5. An hour or more later (the lists are kept that long by browsers), the deletions in
   `tmp/downloads-refresh/to-be-deleted.csv`, each file copied to another drive and compared first.

## What stops it

| Test | Where |
|---|---|
| Every file is as `index.json` says (bytes, SHA-256), under its set's licence, with no private-looking value | `open-data.mjs --check` |
| Every election, by key and slug, and every one the published index names, is answered by the API over the new files | rehearsal |
| The files are the ones rehearsed, and what is published has not changed since | `--upload` |
| A search of every file for private notes, and of each ZIP for a file under another licence | by hand today; no script yet |

## When the owner is asked first

The rehearsal says so, with the reason, and `--upload` refuses without his answer (`--yes`):

- a kind of file not published before;
- a contest whose licence changes, or no copy of the last published lists to tell by;
- more than 50 files to delete;
- a file more than 5% smaller than the one it replaces.

The limits are `LIMITS` in `scripts/lib/downloads-refresh.mjs`.

## To be decided by the owner

1. Whether a refresh with none of those reasons may go up without a question, after each publish.
2. Whether routine deletions (50 files or fewer, named by no list) may follow without a question.
3. How many records snapshots stay online. Every one stays today (his decision of 13 November 2026);
   keeping the newest two would change that decision.
