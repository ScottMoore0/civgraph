# LANDING: w52-odni-fetch

Branch `w52-odni-fetch`, based on main 2da787bde4. Report: `D:/civgraph-intake/wave52-2026-12-09/reports/w52-odni-fetch.md`.

## What lands
- A fixed OpenDataNI downloader (owner, 9 Dec 2026, gap audit B item 1). The April 2026 mirror (`scripts/mirror_opendatani.py`, archived out of the repository on 6 Nov) named each file from the URL's last part only, so resources sharing one overwrote each other while its manifest said "ok": 221 files in 52 datasets were lost (162 Belfast Bikes months saved as one `BelfastBikes`, PxStat CSV and XLSX both as `en`, and others).
- `scripts/ingest/opendatani/resource-files.mjs` (pure): a resource's path is always `<dataset>/<resource id>/<file name>`, so two resources can never share a file; `planPaths()` refuses a list in which two rows would; `refusalOf()` tells a refusal (401, 403, 429, certificate error, bot-check page) from a missing file.
- `scripts/ingest/opendatani/fetch-resources.mjs` (CLI): fetches a TSV list (the gap audit's `B-odni-*.tsv` layout) one request at a time, at least 2 s apart, with `crawlHeaders()` (no User-Agent of ours); stops asking a host after it refuses; writes a `.sha256` sidecar per file and a manifest CSV (dataset, resource id, url, local path, bytes, sha256, licence, R2 key, status, ...); a rerun skips a file whose sidecar agrees.
- `scripts/ingest/opendatani/plugin.mjs`: a `fetch-resources` step (network), the OpenDataNI source, `resource-files.mjs` as a helper.
- `scripts/intake/tsconfig.json`: both new files join the strict intake type check.
- `tests/unit/opendatani-fetch-resources.test.mjs`: two resources whose URLs end in the same `data.csv` are fetched from a local server into two files with their own contents and sidecars; a 403 stops the host (the next row on it is not requested); a rerun holds without asking again; naming and refusal cases.

## Used already
The wave 52 re-fetch into `D:\opendatani-2026-12-09\` ran this code (the first list ran a copy differing only in JSDoc: the `FetchStatus` union and one cast, added for C6 and the type check).

## Merge
Plain merge; no build output changes. `npm run rebuild -- --plan` asks for nothing beyond the checks.

## Tests run here
- `node --test tests/unit/opendatani-fetch-resources.test.mjs tests/intake/ingest-plugins.test.mjs tests/intake/ingest-typecheck.test.mjs`: 10 pass.
- `npm run check:types:intake`: pass. `npm run check:architecture`: clean against the baseline. `npm run check:dir-names`: 388 (unchanged). `npm run check:stream`: OK.

## Architecture rules
- Rules touched: R1 (new files in the `scripts/ingest/opendatani` plugin folder, each named by the plugin), R6 (headers from `crawlHeaders()`, no User-Agent spelled out), R7 (the row outcome is a JSDoc union, `FetchStatus`), R11 (both files in the strict intake tsconfig, inputs and outputs typed), R12 (naming and refusal logic pure and tested)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (facts/polite-fetch.mjs retries 429 and reads text only, so it does not fit a binary fetch that must stop on 429; nothing copied from it)
- R3 real seams, no new dependencies: yes
- R4 one data door: n/a (no records read)
- R8 cleanup beyond listeners (maps, workers, timers): n/a (a CLI; each fetch carries a timeout signal)
- R10 text keyed: n/a (no interface text)
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: none added here (the downloads' facts are in the report for the coordinator)
- Prototype deferrals (R14): none
