# LANDING: w48-larne-1926

Branch `w48-larne-1926`, cut from main 473df64a39. Report: `D:\civgraph-intake\wave48-2026-12-07\reports\w48-larne-1926.md`.
Owner approval, 7 Dec 2026: use the 1930 map's Larne shoreline on the 1926 DED map, and upload a new map file.

## What lands
- `deds-ni-1926` draws Central (Larne), Curran and Kilwaughter with the shapes of `NI_DEDs_1930.fgb`. The other 698 shapes, every field and every row number (`civ_fid`) are unchanged; `scripts/ingest/tailte-osi/ni_deds_1926_larne.py` refuses any other difference.
- The map's change note and references say what changed, with the sheet and the census.
- Search boxes of Curran and Kilwaughter, so their two feature thumbnails have new ids.
- `hist_census_crosswalk.py` reads the new file from its next run. Its held outputs (outside the repository) were not rerun.
- No line drawn by us. The proposal for Central and the quay is only in the intake folder.

## Before publishing: copy and upload
Every key is new (each answered 404 on 7 Dec); nothing live is overwritten. From the main checkout, after the merge:

```bash
W=/c/Users/scomo/civgraph-w48-larne-1926
cp $W/data/maps/electoral-divisions/NorthernIrelandDEDs1926_v2.fgb data/maps/electoral-divisions/
cp $W/render/source-cache/vector-intake/deds-ni-1926.fgb render/source-cache/vector-intake/
cp $W/render/pmtiles/generated/deds-ni-1926-vector.pmtiles render/pmtiles/generated/

node scripts/publish/r2-upload-files.mjs data/maps/electoral-divisions/NorthernIrelandDEDs1926_v2.fgb=data/maps/electoral-divisions/NorthernIrelandDEDs1926_v2.fgb
node scripts/publish/r2-upload-tree.mjs $W/tmp/ft-upload/deds-ni-1926 data/thumbnails/features/deds-ni-1926
node scripts/publish/layers.mjs --ids deds-ni-1926-vector --no-build
```

| R2 key | Bytes | SHA-256 |
|---|---|---|
| `data/maps/electoral-divisions/NorthernIrelandDEDs1926_v2.fgb` | 43,054,680 | 8628a43779f406e6a491ea644962a6936de350fd078e36f83d0401d2b428f7f1 |
| `data/maps/test/pmtiles/generated/deds-ni-1926-vector.pmtiles` | 5,596,947 | 0c34a6cf3d19a52268b5ace97d5564c01fac9a23cfdf37e9edbb876dcfb69457 |
| `data/thumbnails/features/deds-ni-1926/feature-deds-ni-1926-83b96751.png` (Curran) | | |
| `data/thumbnails/features/deds-ni-1926/feature-deds-ni-1926-6d81dca7.png` (Kilwaughter) | | |

- `maps-test.json` already names the new CDN address, so **the map has no tiles until the upload is done**. `layers.mjs` verifies the upload and writes `byteRangeVerifiedAt`; until then `check:map-tiles` fails on that one field. Commit the metadata it writes.
- Then `npm run rebuild -- --landing`.

## Checks
- `check:stream` OK (2,656 unit tests). `check:fast`: 85 of 86 pass; `check:map-tiles` fails only on `byteRangeVerifiedAt`, as above. `test:catalogue` 104 pass.
- `test:browser:maps`: 53 pass, 1 fails: a person's Election history table in `election-layout.spec.cjs` stayed empty. This worktree has no records database. Run it again after the landing rebuild.
- `intake parity tailte-osi --step larne-1926`: 2 outputs identical.

## Architecture rules
- Rules touched: R1 (one new script in the existing `tailte-osi` unit, a step of its plugin), R13 (new file names only; the old files stay)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (the script imports the Newcastle merge's helpers)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page code)
- R8 cleanup beyond listeners (maps, workers, timers): none needed
- R10 text keyed: no interface text (the change note is map data)
- R12 logic pure and tested: the script checks its own output; no unit test, as its inputs are not in the repository
- Prototype deferrals (R14): none
- New sources recorded in the holdings list: none (the sheets are `proni-viewer-tiles`, already listed)
