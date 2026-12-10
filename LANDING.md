# w52-phelim-nuts: Phelim Birch's NUTS maps (owner, 9 Dec 2026)

## What this adds
Nine new maps in the NUTS Regions row (`census-nuts-2-regions`), named as Phelim named his files,
credited to Phelim Birch (`provider` and `sourceCredits`), CC BY 4.0, no description (he wrote
none per map; his row text is the row's):

| id | name | file |
|---|---|---|
| nuts-1-1981-1992 | NUTS 1981-92 Level 1 | data/maps/census-areas/NUTS1_Ireland_1981-1992.fgb |
| nuts-2-1981-1992 | NUTS 1981-92 Level 2 | NUTS2_Ireland_1981-1992.fgb |
| nuts-3-1981-1992 | NUTS 1981-92 Level 3 | NUTS3_Ireland_1981-1992.fgb |
| nuts-1-1995 | NUTS 1995 Level 1 | NUTS1_Ireland_1995.fgb |
| nuts-2-1995 | NUTS 1995 Level 2 | NUTS2_Ireland_1995.fgb |
| nuts-3-1995 | NUTS 1995 Level 3 | NUTS3_Ireland_1995.fgb |
| nuts-1-1999 | NUTS 1999 Level 1 | NUTS1_Ireland_1999.fgb |
| nuts-1-2003-2021 | NUTS 2003-21 Level 1 | NUTS1_Ireland_2003-2021.fgb |
| nuts-1-2024-2027 | NUTS 2024-27 Level 1 | NUTS1_Ireland_2024-2027.fgb |

The FlatGeobufs are Phelim's files byte for byte (Drive pull D:/civgraph-intake/phelim-drive-2026-12-09/Maps (Phelim)/NUTS/).

Not added: his NUTS 1999 Level 2 and 3 and NUTS 2024-27 Level 2 and 3. Their areas and codes are
the same geometry as the live nuts-2/3-2003-2013 and nuts-2/3-2016-2021 (checked area by area), so
adding them would list the same map twice. Say if the owner wants them anyway.
NUTS 2003-21 Level 1 is outside "1981-99 and 2024-27" but is one of the 13 files; it is added. Drop it if not wanted.

Also: `packages/maps-pipeline/src/boundary-levels.mjs` gives `nuts-1-*` the level "country", so the
NUTS 1 layers get label points like NUTS 2/3 (province). Catalogue `signedOff` has the nine ids
(owner 9 Dec, relayed by the coordinator). Render metadata adds only the nine layers and rows.

## NEEDS AN R2 UPLOAD BEFORE IT LANDS (not done here)
27 files, 66,312,308 bytes, all new keys (checked: all 27 absent on R2, local hashes ok):
9 FlatGeobufs (data/maps/census-areas/), 9 PMTiles (data/maps/test/pmtiles/generated/<layer>.pmtiles),
9 label points (data/maps/labels/<layer>.labels.geojson).
Staged at D:/civgraph-intake/wave52-2026-12-09/r2/w52-phelim-nuts/, keys and SHA-256 in
D:/civgraph-intake/wave52-2026-12-09/r2/w52-phelim-nuts-files.tsv.

## Order
1. Upload (from C:/Users/scomo/boundaries-website, Git Bash):
   ```
   set -a; source .env.local; set +a
   node D:/civgraph-intake/wave49-2026-12-08/w49-larne/r2-new-files.mjs put D:/civgraph-intake/wave52-2026-12-09/r2/w52-phelim-nuts D:/civgraph-intake/wave52-2026-12-09/r2/w52-phelim-nuts-files.tsv
   ```
   It reads every file back; all 27 must say "R2 hash ok".
2. Merge this branch.
3. Stamp the CDN check on main (the cdn-manifest check fails for these nine until then):
   ```
   node scripts/publish/verify-pmtiles-cdn.mjs --ids nuts-1-2024-2027-vector,nuts-1-2003-2021-vector,nuts-1-1999-vector,nuts-1-1995-vector,nuts-2-1995-vector,nuts-3-1995-vector,nuts-1-1981-1992-vector,nuts-2-1981-1992-vector,nuts-3-1981-1992-vector
   node scripts/publish/switch-pmtiles-to-cdn.mjs --ids nuts-1-2024-2027-vector,nuts-1-2003-2021-vector,nuts-1-1999-vector,nuts-1-1995-vector,nuts-2-1995-vector,nuts-3-1995-vector,nuts-1-1981-1992-vector,nuts-2-1981-1992-vector,nuts-3-1981-1992-vector
   node scripts/check/rules/cdn-manifest.mjs
   ```
4. `npm run rebuild -- --landing` (code changed: boundary-levels.mjs).

## Checks
- `npm run check:stream`: OK (unit 2807 pass; check:architecture, check:dir-names, check:boundaries, check:database-schemas).
- `node scripts/check/rules/catalogue.mjs`, `npm run test:catalogue` (55 pass), `check:vector-promote-id`, `check:polygon-labels`, tile budgets: pass.
- `scripts/check/rules/cdn-manifest.mjs`: fails only for the nine layers (no byte-range verification until uploaded); step 3 above.
- tests/unit/credits.test.mjs: the NUTS row's short credit is now "TÉ, OSNI, CSO, Birch". site-stats.json and the index/about figures: 724 public maps.
- `npm run test:browser:maps`: 56 passed, 1 failed: election-layout.spec.cjs:192 (a person's Election history Date menu; the candidate-history table never fills). Not a map test; this worktree has no records build (tmp/records), which that page reads. Not compared against main. The new layers cannot be looked at in a browser until their files are on R2.

## Architecture rules
- Rules touched: R6 (maps are data in maps.json/catalogue, no code per map); R12 (new maps tested in tests/unit/nuts-layers.test.mjs); R13 (ids only added).
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (the four duplicate files were not added)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page code)
- R8 cleanup beyond listeners (maps, workers, timers): not applicable
- R10 text keyed: not applicable (map names are data, Phelim's own)
- R12 logic pure and tested: yes (one boundary-level rule; the layers' codes are tested)
- New sources recorded in the holdings list: none (Phelim's Drive pull is recorded in the w52-phelim report; sources.json not edited by streams)
- Prototype deferrals (R14): none
