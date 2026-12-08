# LANDING: w49-larne

Branch `w49-larne`, from main a1bc2bf51a, with `w48-larne-others` (082abe858e) merged in. Land this branch only.
Report: `D:/civgraph-intake/wave49-2026-12-08/reports/w49-larne.md`.
Approval: the owner, 8 Dec 2026, uploads included; Phelim Birch said yes to the DED maps on 8 Dec.

## What lands
- The 14 union, district and county files of `w48-larne-others` (its LANDING.md: `git show 082abe858e:LANDING.md`). **Uploaded.**
- The approved Larne line on 13 more maps, drawn from three files. **Uploaded, with tiles and one label file.**
  - `ded-1921-05-03` and the five `ded-1922-*`
  - `county-ed-1911`; `county-ed-1921-05-03` and the five `county-ed-1922-*`
- No line is drawn anew: `ni_larne_harbour_districts.py` does these three files with the 14. The quay goes to Kilwaughter DED.
- Counts in `map-feature-counts.json`: `deds-ni-1926` and `ded-1925-06-24` 701, `ded-1930-04-01` 699. `ded-1921-05-03` stays at 648 (see the report).
- The timeline pair `ded-1922-11-13__ded-1924-04-01` is rebuilt.

## R2: nothing left to upload
All 21 keys were absent before and match their SHA-256 after. The 14 are listed in `git show 082abe858e:LANDING.md`; the other seven:

| R2 key | Bytes | SHA-256 |
|---|---|---|
| `data/maps/electoral-divisions/NI_DEDs_1921_v2.fgb` | 40,933,776 | c274f3e4ca88570c71a6a683cb99623da6585621d757e4391b38740a6a59ebb2 |
| `data/maps/electoral-divisions/County_Electoral_Divisions_1911_v2.fgb` | 83,454,288 | f492869d05cfc2a05fc37522b63eb56f81148d7cf754058915bb3ff64ad13264 |
| `data/maps/electoral-divisions/NI_County_Electoral_Divisions_1921-05-03_v2.fgb` | 22,568,488 | bc64d0482a334f635f4b10c896798c453612ef716c552e70c9d5d5b0fd7192e0 |
| `data/maps/labels/ded-1921-05-03-vector-2026-12-08.labels.geojson` | 104,366 | 9845f3d7da702cfab3cfee7edcac8c572e88ebe61c2769e5f4fe7dea798d0140 |
| `data/maps/test/pmtiles/generated/county-ed-1911-vector-2026-12-08.pmtiles` | 14,712,418 | aad019934805a9caca825437b47a51c91fddd208e49e3a897198572f26181b98 |
| `data/maps/test/pmtiles/generated/county-ed-1921-05-03-vector-2026-12-08.pmtiles` | 2,665,652 | 8d00454e5166e5612614baf9ac57e2a8e872816e09039e7e486711e3c1ff59e3 |
| `data/maps/test/pmtiles/generated/ded-1921-05-03-vector-2026-12-08.pmtiles` | 5,454,455 | d4c2ab2bf1005a67fbc8f149de38d00b603c6d9fd0f844605a5b95a0c38e6722 |

## At landing: copy the files to the main checkout

```bash
W=/c/Users/scomo/civgraph-w49-larne
cp $W/data/maps/electoral-divisions/{NI_DEDs_1921,County_Electoral_Divisions_1911,NI_County_Electoral_Divisions_1921-05-03}_v2.fgb data/maps/electoral-divisions/
cp $W/data/maps/local-government/{Poor_Law_Union*,Rural_Urban_Districts_19*,Administrative_Counties_1899}_v2.fgb data/maps/local-government/
cp $W/data/maps/health/Dispensary_Districts_NI_*_v2.fgb data/maps/health/
cp $W/data/maps/labels/ded-1921-05-03-vector-2026-12-08.labels.geojson data/maps/labels/
cp $W/render/source-cache/vector-intake/{ded-1921-05-03,county-ed-1911,county-ed-1921-05-03}.fgb render/source-cache/vector-intake/
mkdir -p /d/civgraph-intake/wave49-2026-12-08/w49-larne/superseded-local-tiles
mv render/pmtiles/generated/{ded-1921-05-03-vector,county-ed-1911-vector-test,county-ed-1921-05-03-vector-test}.pmtiles /d/civgraph-intake/wave49-2026-12-08/w49-larne/superseded-local-tiles/
cp $W/render/pmtiles/generated/*-2026-12-08.pmtiles render/pmtiles/generated/
```

- The tiles go last: `check:tile-freshness` wants them newer than their sources. The old local tiles are moved out because two checks failed over such leftovers when wave 48 landed.
- Then `npm run rebuild -- --landing`. The catalogue still shows the old counts until it runs.

## Checks
- `check:stream` OK (2,710 unit tests). `check:fast` OK (87 steps). `test:catalogue` 104 pass.
- `intake parity tailte-osi --step larne-harbour-districts`: 20 outputs identical.
- Previewed at Larne with the new tiles: `ded-1922-11-13`, `county-ed-1911`.
- Not run: the full rebuild, the records build, `test:browser:maps`.

## Architecture rules
- Rules touched: R1 (the existing script and plugin step of the `tailte-osi` unit), R13 (new file names only; the old files stay)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page code)
- R8 cleanup beyond listeners (maps, workers, timers): none needed
- R10 text keyed: no interface text (the change notes are map data)
- R12 logic pure and tested: the script checks its own output; no unit test, as its inputs are not in the repository
- Prototype deferrals (R14): none
- New sources recorded in the holdings list: none (the OSNI sheet and the 1911 census volume are already held)
