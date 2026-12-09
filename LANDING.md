# LANDING: w52-roi-links

Branch `w52-roi-links`, based on main 2da787bde4. Report: `D:/civgraph-intake/wave52-2026-12-09/reports/w52-roi-fetch.md` (part 3).

## What lands
- 99 data.gov.ie packages that Civgraph links to were renamed on the portal, so the old links gave 404 (gap audit A, 9 Dec 2026). Each link now uses the package's new name.
  - `data/database/maps.json`: 188 links (99 names).
  - `data/database/medium-priority-publication-sources.json`: 776 links (97 names). These are the same dataset pages, shown on Browse source records; not named in the brief, fixed so the site has no copy of the dead link.
  - `data/catalogue/descriptions.json`: 2 links (`locations6` -> `locations`, wetlands survey rows). Only the `url` changed; Phelim's text and the link label are untouched.
  - `data/catalogue/catalogue.json`: regenerated with `npm run catalogue:build`; the only change is the same 2 links (checked byte for byte).
- Each replacement carries the same resource files as the old package (from the audit's catalogue read); where several packages share the files (Roscommon CDP 2022-2028 layers, Fingal layers) the one with the old title was taken. All 99 new pages answered 200 on 9 Dec 2026, 3 s apart. The plan is `D:/civgraph-intake/wave52-2026-12-09/reports/w52-roi-fetch/links-plan.tsv`; the HTTP results `links-check.tsv`.
- Not changed: `covid-19-hse-daily-booster-vaccination-figures` and `covid-19-hse-daily-vaccination-figures` (no current package carries their files; 2 links each in maps.json, 8 each in the medium-priority file). Our copies are on R2 under `data/datagovie/Tailte Éireann/`.
- Not changed: copies of the old links in `data/review-inputs/` and `docs/tasks/` (frozen review records, not shown on the site).

## Merge
1. Merge into main. Conflicts are possible only if another branch edits the same rows of maps.json or the medium-priority file.
2. Usual landing rebuild (`npm run rebuild`): browse details, source shards and the graph pick the new URLs. Graph source entity ids made from these URLs change (they are hashed from the URL); they are not in the published-graph-ids ledger (contest, election and person ids only).

## Tests run here
- `npm run check:stream`: OK (data only; 2,801 unit tests pass; check:architecture, check:dir-names, check:database-schemas pass).
- `npm run catalogue:check`: OK.

## Architecture rules
- Rules touched: none (data values only: URLs in three data files and the generated catalogue)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no code change)
- R8 cleanup beyond listeners (maps, workers, timers): yes (no code change)
- R10 text keyed: yes (no UI text change)
- R12 logic pure and tested: yes (no code change)
- New sources recorded in the holdings list: none used
- Prototype deferrals (R14): none
