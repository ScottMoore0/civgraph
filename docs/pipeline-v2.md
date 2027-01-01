# Civgraph Pipeline v2: Discovery, Governance, Quality Gates & Publishing

> **Status: current, 1 January 2027.** Describes the multi-channel discovery engine, gap-driven wave scheduler, 4-class source disclosure firewall, internal 4-tier authority hierarchy, domain invariant gates, `<0.5%` audit gate, Wayback citation archiver, and decoupled fast-UI vs full-data publish workflow.

## 1. End-to-End Flow

```text
Multi-Channel Discovery (leads.jsonl)
  -> Gap-Driven Wave Scheduler (ranked batches)
  -> 4-Class Disclosure Firewall + Internal 4-Tier Authority Triage
  -> Acquisition & Extraction (ingest plugins)
  -> Domain Invariant Validators + <0.5% Measured Sample Audit Gate (checked)
  -> Owner-Approved Publish (fast code-only UI path OR full-data D1/R2 path)
  -> Weekly holdings:watch & Wayback Citation Archiving
```

## 2. Multi-Channel Discovery & Deduplicated `leads.jsonl`

- **Module:** `packages/intake/src/discovery.mjs`
- **CLI:** `scripts/intake/discover-sources.mjs` (dry-run by default; pass `--live` for polite network queries and `--out <file.jsonl>` to write merged output)
- **Channels:**
  - `ckan` — CKAN open-data portals (`opendatani.gov.uk`, `data.gov.ie`)
  - `pxstat-nisra` — CSO PxStat & NISRA Data Portal JSON-stat catalogues
  - `legislation-gazettes` — `legislation.gov.uk`, `irishstatutebook.ie`, Belfast & London Gazette feeds
  - `digital-archives` — Internet Archive Advanced Search, HathiTrust/EPPI, OpenAlex open-access DOIs
  - `parliaments` — Oireachtas API, NI Assembly Open Data, UK Parliament API
  - `bibliography` — Recursive back-of-book bibliography/citation extractor from local JSON, Markdown, or text files
- **Politeness:** All live requests use `createPoliteFetcher()` with `neverAsked()` checks, `/robots.txt` caching and `crawl-delay` compliance, `>= 2000 ms` delay, `crawlHeaders()`, and immediate stop on HTTP 403/429 or bot challenge (`CrawlRefused`).
- **Scoring & Deduplication:** Pure deterministic scoring:
  $$\text{score} = \text{gapCoverage} \times \text{rightsOpennessWeight} \times \text{machineReadabilityWeight}$$
  `mergeLeads(existing, incoming)` deduplicates by `id`, `kind:key`, DOI, ISBN, normalized URL, and site domain while preserving existing `held`/`promoted` status and legacy `leads.jsonl` fields.

## 3. Gap-Driven Wave Scheduling

- **Module:** `packages/intake/src/gap-scheduler.mjs`
- **CLI:** `scripts/intake/schedule-waves.mjs` (strictly read-only on `gaps.json`, `sources.json`, and `leads.jsonl`; writes only when `--out <file>` is given)
- **Ranking formula:**
  $$\text{priority} = \frac{\text{gapsClosed} \times \text{readerValue}}{\text{effortEstimate}}$$
- Automatically excludes `live`, `rejected`, and Class C/D non-disclosable sources from public wave plans.

## 4. 4-Class Source Disclosure Firewall & Automated Leak Guard

- **Module:** `packages/intake/src/disclosure-firewall.mjs`
- **CI Gate:** `npm run check:private-disclosure` (`scripts/check/rules/private-disclosure.mjs`)

| Class | Mirror | Public Extract | Public Citation | `source-ledger.json` | Repo Mention |
|---|---|---|---|---|---|
| `class-a-public-mirror` | Yes | Yes | Yes | Yes | Yes |
| `class-b-citable-only` | No | Yes (facts) | Yes | No | Yes |
| `class-c-private-reference` | No | No | No | No | **Never** |
| `class-d-personal-excluded` | No | No | No | No | **Never** |

- `check:private-disclosure` scans every tracked text file under `site/`, `data/`, and `docs/` against built-in structural guards plus (when present locally) `disclosure: "never"` source IDs from `.claude/holdings/sources.json` and SHA-256 tokens from `.claude/holdings/private-words.json`. It passes cleanly both locally and in CI where `.claude/holdings/` is absent.

## 5. Internal-Only 4-Tier Source Authority Hierarchy

- **Module:** `packages/intake/src/source-authority.mjs` (**STRICTLY INTERNAL ONLY** — never exported to public pages, API responses, or `data/database/source-ledger.json`).
- **Tiers:**
  1. `tier1-official` — Official statutory, returning-officer, statistical, mapping, parliamentary, and gazette authorities
  2. `tier2-contemporary-print` — Contemporary newspapers, almanacs, yearbooks, and primary print
  3. `tier3-secondary-reference` — Curated scholarly & secondary reference compilations
  4. `tier4-indicative-lead` — Indicative discovery leads only (Wikipedia, unsourced spreadsheets, crowd wikis)
- `resolveAuthorityTieBreak(claims)` proposes the highest-authority primary source as default while preserving every dissenting claim and discrepancy transparently.
- `assertNotIndicativeOnly(sources)` mechanically rejects any Tier 4 indicative-only source from entering a public intake batch.

## 6. Domain Invariants & `<0.5%` Measured Sample Audit Gate

- **Domain Invariants (`packages/intake/src/domain-invariants.mjs`):**
  - **Elections:** valid poll = sum of first preferences; STV stage vote conservation (including non-transferables); elected count = fillable seats; `figureSources` completeness.
  - **Statistics:** component columns sum to printed totals within tolerance; geography join rate >= 95% (counting explicit documented blanks); unit and denominator consistency.
  - **Boundaries:** 0 invalid geometries; 0 unintended polygon overlaps; computed vs official total area within tolerance; explicit tracing disclosure for traced/approximate layers.
  - **People & Offices:** chronological plausibility (`born < standing`, `died >= election`, office tenure within lifespan, `>105 yrs` warning); no raw residential addresses unless explicitly permitted.
- **Audit Gate (`packages/intake/src/source-stages.mjs`):** Moving any source to `checked` requires `sample >= 100` (or full-population audit when `population < 100`) AND measured error rate `errors / sample < 0.005` (`< 0.5%`), unless an explicit owner-approved `overrideReason` is recorded.

## 7. Weekly Upkeep (`holdings:watch`) & Wayback Citation Archiver

- **Weekly Watch:** `npm run holdings:watch` (`scripts/build/holdings-watch.mjs` + `packages/intake/src/source-watch.mjs`) checks open-data sources due for review without downloading files, respecting `robots.txt` and `NEVER_ASKED`.
- **Wayback Citation Archiver:** `scripts/intake/archive-citations-wayback.mjs` (dry-run by default; `--live` checks Wayback availability politely at `>= 3000 ms` intervals; `--save` queues missing URLs via Save Page Now; `--out <manifest.json>` records archive URLs without mutating git).

## 8. Decoupled Fast-UI vs Full-Data Publish Workflow

Publishing (`scripts/publish/publish.sh`, owner-approved only) uses `scripts/publish/publish-path.mjs` to route each release conservatively:

- **Fast-UI (`code-only` path):** Selected automatically when every file changed since the last D1 load is UI/code-only (templates, styles, Functions, docs, tests). Uses `npm run build:pages` / `npm run build:site` and pushes directly without rebuilding `tmp/records`, loading D1, running `records:verify:safe`, or re-uploading Elections R2 extracts.
- **Full-Data (`full` path):** Triggered whenever any file feeding the records database, D1, or R2 changed (or `--rebuild` / `--downloads` is passed). Runs `records:build`, lists candidacy changes, applies the delta load to D1 (`records:deploy`), verifies live D1 via bounded `records:verify:safe`, refreshes changed R2 extracts, pushes, and records the new D1 commit base.
