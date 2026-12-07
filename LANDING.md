# LANDING: w48-site

Branch `w48-site`, cut from main 7d4a6e7b61. Report: `D:\civgraph-intake\wave48-2026-12-07\reports\w48-site.md`.

## What lands
1. Raster map layers over-zoom their deepest tiles (`packages/map/src/renderer/layer-kinds/raster.mjs`); the two six-inch editions' `maxNativeZoom` is 15. No R2 change.
2. Elections faults: the 1918 results map, the 1918 party and contest names, hyphens in the tables, and no share of the electorate where a paper carried several votes.
3. "Sitting members who lost or did not stand" on general election pages (`/_api/elections?view=outgoing`, also in v1). The Northern Ireland Assembly elections of 2003 to 2022 have it too, from the `replacements` of the election-context registry (the official membership before each dissolution).
4. "Gender of those elected" on general election pages where every person elected has a sourced gender (`/_api/elections?view=elected-gender`, also in v1; totals only). 84 elections on 7 Dec 2026, worked out at request time.
5. Four NI Assembly members linked to their candidacies in `official-person-ids.json`, each with its citation. No person id changes; `person_registry.json` gains their ids.

## At landing
- `npm run rebuild -- --landing`. The party registry and the election manifest feed the records: 57 candidacies of 14 Dec 1918 move from party `nationalist-party` to `irish-parliamentary` (the printed label stays).
- The page and the API must go out together: the new section reads `view=outgoing`.
- The Elections app's extracts are rebuilt by the same command (the party of those 57 rows).

## Architecture rules
- Rules touched: R1 (no new served package file: the served registry slice gains a section; the departures are in `sitting-members.*`, read by the API alone), R4 and R5 (`lib/api.js` `electionOutgoing`; named queries `outgoing*`; contract variant `outgoing` with its fields listed), R6 (which bodies, and the dated departures, are in the election-context registry with a schema), R8 (stale check after the read), R9 (`cg-*` parts and tokens; layout-only CSS), R10 (34 strings), R11, R12.
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): none needed
- R10 text keyed: yes
- R12 logic pure and tested: yes (`packages/core/src/outgoing-members.mjs`, `lib/outgoing.js`)
- Prototype deferrals (R14): none
