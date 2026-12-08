# LANDING: w51-stats, part 1 (the joined statistics)

Branch `w51-stats`. It holds `w50-stats-ui`, `-ni`, `-roi`, `-island`, `-beyond` and `-history`, and main e970838b3b. Part 2 (the cards) follows in later commits; this commit can land alone.

## What lands
- 1,684 statistics (87 of them on the site before; 2 Pobal ones stay hidden). Northern Ireland 2021 figures for wards are marked as estimates. No CSV changed.
- One sign-off row for the 1,597 new statistics (owner, 8 Dec 2026). A statistic added to or taken from its topics voids the row. `npm run catalogue:check -- --signoffs` lists what it covers. The check did not ask for `roi-lea-cso-2022`, which is hidden, so it has no row.
- Site figures: statistics are counted apart. **The map figure goes from 800 to 715**, because the 85 public statistics were counted in it. About has a new Statistics row (1,682).
- Browse: a statistic has its map page only. `/browse/sources/table-<id>` answers 301 with it. The two hidden Pobal statistics have no map page, so they keep their source pages.

## Order
1. The R2 uploads of the streams (CSVs; tiles and labels of `roi-lea-cso-2022`), before publishing.
2. Merge, then `npm run build:data-entries`, `npm run i18n:build`, `npm run catalogue:build`, the Browse and records builds, the sitemaps, and the site figures (`catalogued sources` falls by 85). `catalogue.json` here has main's elections and people with the new series and maps; it is only a stand-in for the build's.

## Architecture rules
- Rules touched: R6, R10, R12, R13 (ids only added; old addresses redirect)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): not applicable
- R10 text keyed: yes (one About line, Irish not yet written)
- R12 logic pure and tested: yes (`catalogue-signoffs`, `site-map-figure`, `entity-pages`)
- New sources recorded in the holdings list: none used
- Prototype deferrals (R14): none
