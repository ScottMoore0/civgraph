# `tests/` — unit, data and browser tests

> **Status: current, 5 December 2026.**

Most folders hold `node --test` files (`*.test.mjs`); `browser/` and `i18n/` hold Playwright
specs (`*.spec.cjs`) driving a real browser against a locally served build.

| Folder | What | Run with |
|---|---|---|
| `unit/`, `functions/` | pure modules, build steps, Pages Functions, contracts, ratchets | `npm run test:unit` |
| `records/` | the records build | `npm run records:check` |
| `intake/` | intake plugins and validators | `npm run test:intake` |
| `catalogue/`, `elections/`, `facts/` | the catalogue, election data and facts | `npm run test:catalogue`, `test:elections-unit`, `test:facts` |
| `browser/` | Playwright specs | `npm run test:browser` (or a `test:browser:*` subset) |
| `i18n/` | translated pages | `npm run test:i18n` |
| `fixtures/` | data the tests read | |

## Running the browser specs

```bash
npx playwright test --config config/playwright.config.cjs   # everything
npx playwright test --config config/playwright.config.cjs tests/browser/app.spec.cjs
```

The suite serves the site with `scripts/dev/test-server.py`, **not**
`python -m http.server`. That matters: the stdlib server has a listen backlog of
5, and under the suite's parallel load it refused connections, producing
`ECONNREFUSED` failures that looked like application bugs. The replacement sets
`request_queue_size = 128`. It also serves the election documents and the Browse
and graph trees from the records build (`tmp/records`), as the compatibility
Functions serve them from D1, so build with `npm run rebuild` first. Which specs run
where (locally, in CI, against production) is in [CHECKS.md](../CHECKS.md).

## What is covered

Catalogue loading and history, election panes and API parity, accessibility
(`accessible-names`, `contrast-audit`, `catalogue-load-a11y`), mobile layout,
the header brand across six phone widths, and specific past regressions such as
`eds-1931-1936.spec.cjs`.

## Writing one

Prefer waiting on a condition over waiting on a duration. A flake in the
wheel-zoom test was originally "fixed" by polling, when the real cause was drag
inertia still consuming the wheel event; the correct fix was to wait for the map
to stop moving. A test that sleeps is usually hiding the fact that nobody knows
what it is waiting for.

## Not deployed

`tests/` is in `.cfignore` and removed by `scripts/build/clean-for-pages.sh`.
