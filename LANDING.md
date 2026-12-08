# LANDING: w49-maps-2

Branch `w49-maps-2`, from main 10a17506f5. Report: `D:/civgraph-intake/wave49-2026-12-08/reports/w49-maps-2.md`.
Approval: the owner, 8 Dec 2026 (items 53, 54, 55, 38 and the removal of `deds-ni-1926`). The uploads of 53 were approved; those of 55 and 38 were not.

## What lands
- **53**: the approved Larne line on the seven hidden Ulster DED files (1911-16, 1921) and, through them, the nine all-Ireland DED maps `eds-1911` to `eds-1921-03-21`. **Uploaded.** The timeline's change files are unchanged; only signatures move.
- **54**: `ded-1921-05-03` counts 631 in `map-feature-counts.json`.
- **55 and 38**: the scripts only. The maps still point at the files now live.
- **`deds-ni-1926` removed**: hidden, retired, replaced by `ded-1925-06-24`, which moves from `toBeAdded` to `members` in the NI DED row. Redirects: `LEGACY_LAYER_ID_PREFIXES`, `ENTITY_SLUG_ALIASES` (types maps and sources), the catalogue source's `hidden[].to`, one `_redirects` line. The local file `NorthernIrelandDEDs1926_v2.fgb` stays.

## Do not land yet: `w49-maps-2-after-upload`
One commit on top of this branch. It points `county-ed-1911` and `stormont-1929` at six files that are **not on R2**; published before the upload, both maps break. After the owner's yes:

```bash
U=D:/civgraph-intake/wave49-2026-12-08/w49-maps-2
node D:/civgraph-intake/wave49-2026-12-08/w49-larne/r2-new-files.mjs put $U/upload $U/upload.tsv
```

Then merge it, copy `$U/upload/data/maps/{electoral-divisions,parliamentary,labels}` into `data/maps/`, `$U/source-cache/*.fgb` into `render/source-cache/vector-intake/`, and last `$U/upload/data/maps/test/pmtiles/generated/*.pmtiles` into `render/pmtiles/generated/` (moving the old `county-ed-1911-vector-2026-12-08.pmtiles` and `stormont-1929-vector-test.pmtiles` out). Run `node scripts/publish/verify-pmtiles-cdn.mjs --ids county-ed-1911-vector,stormont-1929-vector`, `switch-pmtiles-to-cdn.mjs` with the same ids, `python scripts/build/timeline-changes.py --only stormont-1929`, and rebuild.

## R2: nothing left to upload for this branch
All 22 keys were absent before and match their SHA-256 after.

| R2 key | SHA-256 |
|---|---|
| `data/maps/electoral-divisions/Wards_DEDs_Ulster_1911_census_v3.csv` | 579300d80e50b258173f2df5ffa796afb20dcfae16780978689893484a814cf5 |
| `data/maps/electoral-divisions/Wards_DEDs_Ulster_1911_census_v3.fgb` | ddd8083271330adf022de2f91aa13b57dc2b26b17ecbc1db95cfb9679b1d1054 |
| `data/maps/electoral-divisions/Wards_DEDs_Ulster_1912_v3.fgb` | cfbab1735a157b9039105085c8b58ef541c62cc7f81bd85dec2150f2872439bb |
| `data/maps/electoral-divisions/Wards_DEDs_Ulster_1913_v3.fgb` | aea0a1fcff94dd50c0656024d14df0859020b0290fc0dae2e2fa8bec3a13c346 |
| `data/maps/electoral-divisions/Wards_DEDs_Ulster_1914_v3.fgb` | b616c626fc90cd43fb131956cd6a5e8789f4127a589a5d77fbdc636c1b38e74a |
| `data/maps/electoral-divisions/Wards_DEDs_Ulster_1915_v3.fgb` | 9dd531d453d67a236580d7a896d6b6649892f810d8ee1c7e8bde8d58cea7bfc2 |
| `data/maps/electoral-divisions/Wards_DEDs_Ulster_1916_v3.fgb` | 18d717ceff619e07ae0a0fea2d2dd979e70b1be86857008f33a5f1451925d42b |
| `data/maps/electoral-divisions/Wards_DEDs_Ulster_1921_v3.fgb` | 3ebda012ff8543eda284383815adf0a76aba46388f26e06cbd25001d6011966a |
| `data/maps/labels/eds-ulster-1911-vector-2026-12-08.labels.geojson` | 1c15f9232dd8b62e186514f8be5da0f9bbeabfcae2f4913f5165ffa4116f2a1b |
| `data/maps/labels/eds-ulster-1912-vector-2026-12-08.labels.geojson` | 750b632b6ec7d6b7a0080305bd29e0ac0964f03a4d06e9518955a4aab5b0cf2c |
| `data/maps/labels/eds-ulster-1913-vector-2026-12-08.labels.geojson` | 96e308a30e712540a9bac338bed8244505c14bb3507cb60757714f1667d27975 |
| `data/maps/labels/eds-ulster-1914-vector-2026-12-08.labels.geojson` | 863460c84c4b3e965e621762896571bea76f72144683859a1ff00c14e4967f8c |
| `data/maps/labels/eds-ulster-1915-vector-2026-12-08.labels.geojson` | eafec34d98859bc6e2e320c7ef7267aabbcda4f611bc093e77d879cfedb02ef5 |
| `data/maps/labels/eds-ulster-1916-vector-2026-12-08.labels.geojson` | 22f41bcba040bb1e5003c14900c28c2b838de61b9f6de3cf683a5fa2b6649bb7 |
| `data/maps/labels/eds-ulster-1921-nine-county-vector-2026-12-08.labels.geojson` | fd8e81cf6ed39aa353752db38d385979abaa9aeeb3f596b3bfed42d9d5776b47 |
| `data/maps/test/pmtiles/generated/eds-ulster-1911-vector-2026-12-08.pmtiles` | 0d216aee264cba0d95a9894eaa98a89c3283665e25d42c7555e5e1a0f04a55f1 |
| `data/maps/test/pmtiles/generated/eds-ulster-1912-vector-2026-12-08.pmtiles` | 01286f45451f4439129f63ef24949de4f1b5d8c2e42b80812b0fa72abcc86615 |
| `data/maps/test/pmtiles/generated/eds-ulster-1913-vector-2026-12-08.pmtiles` | 8747f90e17746144fc0b06d9a4956201899abc6391dcead29dc6816af2186232 |
| `data/maps/test/pmtiles/generated/eds-ulster-1914-vector-2026-12-08.pmtiles` | 7e0880bc882610a1ba7f0ac8fc4418b8d5b8621b25fbdedd0336e7a7aa0821ad |
| `data/maps/test/pmtiles/generated/eds-ulster-1915-vector-2026-12-08.pmtiles` | 4f7316f73bb73ca79bebd03b2da5678b3c4f949b2ea4bbf8a360f4a1a73bc7f9 |
| `data/maps/test/pmtiles/generated/eds-ulster-1916-vector-2026-12-08.pmtiles` | 3a0a1edadb4c2c0ebc4c88d6fb9586880e956c5ce3e13cc6d6608bc528e156c1 |
| `data/maps/test/pmtiles/generated/eds-ulster-1921-nine-county-vector-2026-12-08.pmtiles` | 2ac361b9a5ee77eb3cc7743f805da478c39877722d7bc346612fc48781c7ec81 |

## At landing: copy the files to the main checkout

```bash
W=/c/Users/scomo/civgraph-w49-maps-2
cp $W/data/maps/electoral-divisions/Wards_DEDs_Ulster_19*_v3.* data/maps/electoral-divisions/
cp $W/data/maps/labels/eds-ulster-*-2026-12-08.labels.geojson data/maps/labels/
cp $W/render/source-cache/vector-intake/eds-ulster-{1911,1912,1913,1914,1915,1916,1921-nine-county}.fgb render/source-cache/vector-intake/
A=/d/civgraph-intake/wave49-2026-12-08/w49-maps-2/superseded-local-tiles; mkdir -p $A
mv render/pmtiles/generated/eds-ulster-{1911,1912,1913,1914,1915,1916,1921-nine-county}-vector.pmtiles render/pmtiles/generated/deds-ni-1926-vector.pmtiles $A/
cp $W/render/pmtiles/generated/eds-ulster-*-2026-12-08.pmtiles render/pmtiles/generated/
```

- The tiles go last: `check:tile-freshness` wants them newer than their sources.
- Then `npm run rebuild -- --landing`: the records database, the sitemaps and the election anchors still have the old state (the 1926 map's two pages are in the sitemaps until then).

## Checks
- `check:stream` OK. `check:fast` OK (87 steps). `test:catalogue` 51 + 104 pass.
- `intake parity`: `larne-harbour-districts` 36 outputs identical, `county-eds-1911-ids` 2.
- Previewed: `eds-1921-03-21` at Larne; links to `deds-ni-1926` and `deds-ni-1926-vector-test` open `ded-1925-06-24`.
- Not run: the full rebuild, the records build, `test:browser:maps`.

## Architecture rules
- Rules touched: R1 (the `tailte-osi` unit), R13 (one map retired with the owner's yes, every address redirected; new file names only)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (the existing alias lists are used)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): none needed
- R10 text keyed: no interface text (the change notes are map data)
- R12 logic pure and tested: the redirects are tested (`entity-pages`, `url-compat`, `catalogue-row-model`); the scripts check their own output
- Prototype deferrals (R14): none
- New sources recorded in the holdings list: none
