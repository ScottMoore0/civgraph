## Workflow Orchestration

### 1. Plan Mode Default
- Enter plan mode for ANY non-trivial task (3+ steps or architectural decisions)
- If something goes sideways, STOP and re-plan immediately - don't keep pushing
- Use plan mode for verification steps, not just building
- Write detailed specs upfront to reduce ambiguity

### 2. Subagent Strategy
- Use subagents liberally to keep main context window clean
- Offload research, exploration, and parallel analysis to subagents
- For complex problems, throw more compute at it via subagents
- One tack per subagent for focused execution

### 3. Self-Improvement Loop
- After ANY correction from the user: update `docs/tasks/lessons.md` with the pattern
- Write rules for yourself that prevent the same mistake
- Ruthlessly iterate on these lessons until mistake rate drops
- Review lessons at session start for relevant project

### 4. Verification Before Done
- Never mark a task complete without proving it works
- Diff behavior between main and your changes when relevant
- Ask yourself: "Would a staff engineer approve this?"
- Run tests, check logs, demonstrate correctness

### 5. Demand Elegance (Balanced)
- For non-trivial changes: pause and ask "is there a more elegant way?"
- If a fix feels hacky: "Knowing everything I know now, implement the elegant solution"
- Skip this for simple, obvious fixes - don't over-engineer
- Challenge your own work before presenting it

### 6. Autonomous Bug Fixing
- When given a bug report: just fix it. Don't ask for hand-holding
- Point at logs, errors, failing tests - then resolve them
- Zero context switching required from the user
- Go fix failing CI tests without being told how

## Task Management

1. **Plan First**: Write plan to `docs/tasks/todo.md` with checkable items
2. **Verify Plan**: Check in before starting implementation
3. **Track Progress**: Mark items complete as you go
4. **Explain Changes**: High-level summary at each step
5. **Document Results**: Add review section to `docs/tasks/todo.md`
6. **Capture Lessons**: Update `docs/tasks/lessons.md` after corrections

## Core Principles

- **Simplicity First**: Make every change as simple as possible. Impact minimal code.
- **No Laziness**: Find root causes. No temporary fixes. Senior developer standards.
- **Minimal Impact**: Changes should only touch what's necessary. Avoid introducing bugs.
- **Clean Worktree Always**: The worktree must be continuously kept clean throughout every turn and must not be allowed to remain dirty; rather than deleting files, move any files that need to be removed into an archival folder outside the repository so they can be recovered later if needed.

## Recurring Issue Prevention
- You must identify recurring defects (same/similar bug appearing multiple times).
- You must log each recurring issue in `docs/tasks/todo.md` with:
  - symptom
  - root cause
  - permanent prevention action
  - verification evidence
- After each recurrence, add or tighten at least one guardrail:
  - automated check/render/lint rule, or
  - central utility abstraction that removes duplicated fragile logic.
- Do not close recurring issues until the preventative guardrail is implemented and verified.

# AGENTS Instructions

## Track Tasks in docs/tasks/todo.md
You must track any and all tasks you have to do in `docs/tasks/todo.md`, including:
- The title of each task
- What each task consists of
- Whether it is completed yet
- If completed, what you did in order to complete it

## Central index of sources (crucial, apply always)
- Keeping the central index accurate, fully detailed and up to date is crucial and essential. The full rule is in `CLAUDE.md`, under the same heading; read it before touching any source.
- Write every source in it, item by item, in the same step it is found, obtained, read, used or ruled out.
- Search it, and its item lists, before downloading or asking for anything: `node C:/Users/scomo/boundaries-website/.claude/holdings/find.mjs <words, item number or part of a path>`. If it ends with code 3 a list could not be read: that is not "not held".
- Every held item says how far it has been read, or "not read"; `npm run holdings:check` flags one that does not.
- No job is finished until its sources are in the index and checked. It is private: never commit, upload or publish it.

## Architecture rules (apply always)

- Before writing or moving code, read `docs/ARCHITECTURE-RULES.md` (15 rules, each naming the check that holds it); `npm run check:architecture` runs the mechanical ones.
- Don't work around a rule: amend the charter first, with the owner. An exception is `// arch-ok R<n>: reason`; `config/architecture-baseline.json` only shrinks.
- Every LANDING.md has an "Architecture rules" section (the R15 checklist at the end of the charter).

## Parallel worktrees (apply always)

Parallel streams each work in their own worktree; the main checkout is the coordinator's.
Settings: `config/worktrees.json`.

- **Make one:** `npm run worktree:new -- <name>` (from the main checkout) makes
  `civgraph-<name>` beside it on a new branch `<name>` from main. It has its own
  node_modules (junctions to main's entries, with the `@civgraph` links pointing at the
  worktree's own `packages/`, since code imports the packages by name), main's generated
  record folders joined to a shared read-only snapshot (never to main's own), the small build outputs copied, its own scratch folder (`tmp/scratch`) and a
  write guard. Don't copy main's `tmp/records`. A worktree made before 18 Nov 2026 joined
  node_modules to main's whole and would run main's packages: `npm run worktree:links -- <name>`
  (or `--all`) converts it, and `land` does so before the gates.
- **Writes:** a build run through `npm run` that writes into a joined folder turns it into a
  local copy first. A builder run directly with `node` should `source tmp/worktree/env.sh`
  first, or `npm run worktree:own -- <folder>` the folders it writes.
- **Checks:** `check:fast` and `test:unit` pass in such a worktree as in the main checkout; in
  a worktree without the artefacts, the steps that need them say `skip ... needs <artefact>`.
- **Never** `git worktree remove` by hand: `npm run worktree:remove -- <name>` removes every
  junction first (`git worktree remove --force` follows a junction and deletes what it points
  at). An agent does not remove its own worktree; the lander does.
- **Landing** (the coordinator): `npm run land -- <branch>...` rebases, regenerates, re-stamps,
  gates and fast-forwards main, one branch at a time, and removes each worktree. It never
  pushes, and it refuses to run while a publish runs. After the merges the lander rebuilds main
  once (`npm run rebuild -- --landing`) and clears the finished worktrees' build output
  (`npm run worktree:clear-outputs`; `land` runs it after its queue).
- **Streams don't rebuild data-only changes** (`docs/streams.md`): they run
  `npm run check:stream`, the fast check of the touched files (the person-id re-stamp as a dry
  run against the published ids included), and the lander rebuilds. A stream that changes code
  still rebuilds what the code affects.
