# Streams and landing: who builds what

> **Status: current, 6 December 2026 (owner-approved, wave 44 "Do these now", items 1, 2 and 5).**
> The procedure for parallel streams and the lander. The worktree tools are in `AGENTS.md`
> ("Parallel worktrees") and `config/worktrees.json`; the rebuild in `scripts/README.md`.

Until 6 Dec 2026 every stream ran the full `npm run rebuild` (16 to 28 minutes) and the lander
rebuilt again after merging. Now the lander builds once.

## In a stream

1. **Data-only change** (data files and docs, no code; `DATA_ONLY` in
   `scripts/build/rebuild-changed.mjs`; the registries and `data/i18n/` count as code, since they
   generate committed code): do not rebuild. Run

   ```bash
   npm run check:stream
   ```

   (`scripts/check/stream.mjs`, a few minutes). It checks only what the touched files need,
   against where the branch meets main: every touched JSON parses; `check:architecture`,
   `check:dir-names`, and for election source `check:candidate-name-party`, for `data/database/`
   `check:database-schemas`; for election data, the lander's regeneration predicted and then
   undone: the person-id re-stamp as a dry run (its own gates, then which published person ids
   would change, against the last publish's database), the seat-sum gate, the contest
   arithmetic of the touched elections (a warning), the grouped NI years and
   `build-forename-fills.mjs --check`; then `test:unit` on that tree. The tree is put back
   exactly as it was, so the stream commits only its own source changes, not the regenerated
   person files or grouped years. `npm run rebuild` in a stream with a data-only change says
   "data-only change: run check:stream; the lander rebuilds" and stops.
   If a run is stopped half-way: `npm run check:stream -- --restore`.
2. **Code change**: rebuild what the code affects, as before (`npm run rebuild`; `--plan` to see
   it), and run `npm run check:stream` for the data it touches. A stream rebuild skips
   `records:check`'s reversed-order copy of the database (about 3.4 GB and minutes) and says so.
3. In LANDING.md, list every live person-id change the persons dry run reports (a published id
   redirected, a candidacy moved to another person) with its approval.

## Landing

1. Merge (or `npm run land -- <branch>...`) every branch of the wave.
2. Rebuild main once, after all the merges: `npm run rebuild -- --landing`. `--landing` builds
   data-only changes in a worktree too, and runs `records:check`'s reversed-order copy (the
   pre-publish rebuild in the main checkout runs it as well; only a stream rebuild skips it).
3. Clear the finished worktrees' build output: `npm run worktree:clear-outputs` (`--dry-run`
   first to see the gigabytes). `npm run land` runs it after its queue. It deletes what is inside
   `tmp/records` and the other folders in `config/worktrees.json` `clearOutputs`, in every
   worktree whose branch is merged into main and has commits of its own, and never follows or
   deletes a junction or link (the snapshot junctions, node_modules). It skips a worktree whose
   outputs changed in the last hour. Worktrees themselves stay; `npm run worktree:remove` removes
   one.
