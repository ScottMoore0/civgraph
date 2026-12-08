# LANDING: w48-larne-1926

Branch `w48-larne-1926`, cut from main 473df64a39. Report: `D:\civgraph-intake\wave48-2026-12-07\reports\w48-larne-1926.md`.
Owner approval, 7 Dec 2026: use the line traced from the OSNI sheet ("line 3") on the 1926 DED map, the 1924-30 DED maps and the 1 Apr 1930 district map, under new file names.

## What lands
- Central (Larne), Curran and Kilwaughter's quay strip follow OSNI six-inch County Antrim sheet 40, Edition 4 (checked on Edition 3). `scripts/ingest/tailte-osi/ni_larne_harbour.py` holds the line, writes the 12 files and refuses any other change. Only the `AREA_*` fields of a changed shape change.
- 40 maps use those 12 files:
  - named by the owner (13): `deds-ni-1926`; the 11 DED editions from 1 Apr 1924 to 1 Apr 1930; `admin-areas-1930-04-01`
  - included to match (27): the 11 county electoral division editions of 1924-30, which are the DEDs joined; and the 16 district editions from 3 May 1921 to 23 Jan 1929. Without the districts, the timeline would show a false change at Larne in 1930. The six of 1921-22 come with them because they share a file with 1 Apr 1924.
- One small difference from the picture the owner approved: Curran now runs to the "U.D. Bdy" line for its whole length. In the picture a narrow gap was left between Curran and the quay (about a third of an acre).
- The sheet is cited on all 40 maps. Change notes are reworded on the 25 that have one; the other 15 get the reference only.
- Search: Newcastle North and South are one Newcastle on `deds-ni-1926` and `ded-1925-06-24`, and the Duncairn, Victoria, Curran and Kilwaughter boxes are right on both.
- `label-points.mjs` has a `--version` option, so a layer's label file can get a new name. Central's old label point would have been in the mud.
- Timeline changes rebuilt for the pairs that use these maps.

## Before publishing: copy and upload
Every key is new (each answered 404 on 8 Dec); nothing live is overwritten. From the main checkout, after the merge:

```bash
W=/c/Users/scomo/civgraph-w48-larne-1926
cp $W/data/maps/electoral-divisions/*_v[23]*.fgb data/maps/electoral-divisions/
cp $W/data/maps/local-government/*_v2.fgb data/maps/local-government/
cp $W/data/maps/labels/*-2026-12-07.labels.geojson data/maps/labels/
for m in deds-ni-1926 ded-1924-04-01 ded-1924-06-20 ded-1925-04-01 ded-1925-06-24 ded-1930-04-01 county-ed-1924-04-01 county-ed-1924-06-20 admin-areas-1921-05-03 admin-areas-1924-06-01 admin-areas-1928-01-23 admin-areas-1930-04-01; do cp $W/render/source-cache/vector-intake/$m.fgb render/source-cache/vector-intake/; done
cp $W/render/pmtiles/generated/*.pmtiles render/pmtiles/generated/

node scripts/publish/r2-upload-files.mjs $(cd $W && for f in data/maps/electoral-divisions/*_v[23]*.fgb data/maps/local-government/*_v2.fgb; do echo $f=$f; done)
node scripts/publish/r2-upload-manifest.mjs --dir $W/data/maps/labels --prefix data/maps/labels/
node scripts/publish/r2-upload-tree.mjs $W/tmp/ft-upload/deds-ni-1926 data/thumbnails/features/deds-ni-1926
node scripts/publish/layers.mjs --no-build --ids deds-ni-1926-vector,ded-1924-04-01-vector,ded-1924-06-20-vector,ded-1925-04-01-vector,ded-1925-06-24-alias,ded-1930-04-01-vector,county-ed-1924-04-01-vector,county-ed-1924-06-20-vector,admin-areas-1921-05-03-vector,admin-areas-1924-06-01-vector,admin-areas-1928-01-23-vector,admin-areas-1930-04-01-vector
```

- `maps-test.json` already names the new addresses, so **the 40 maps have no tiles until the upload is done**. `layers.mjs` verifies the upload and writes `byteRangeVerifiedAt`; until then `check:map-tiles` fails on that field. Commit the metadata it writes.
- Copy the tiles after the source files: `check:tile-freshness` wants them newer.
- Then `npm run rebuild -- --landing`.

The tiles (`.pmtiles`) go under `data/maps/test/pmtiles/generated/`; the other keys are given in full.

| R2 key | Bytes | SHA-256 |
|---|---|---|
| `data/maps/electoral-divisions/NI_County_Electoral_Divisions_1924-04-01_v2_partial.fgb` | 21,597,712 | 68882e6949aab1b59e7a3c888ab1498983121b44da168e9c56c8c09664037541 |
| `data/maps/electoral-divisions/NI_County_Electoral_Divisions_1924-06-20_v2.fgb` | 22,207,248 | 5e80ab4f6fad6bb5f416a50b7ed88e5500485cb81a194724c310b40002fbd150 |
| `data/maps/electoral-divisions/NI_DEDs_1924-04-01_v2_partial.fgb` | 42,538,232 | 18b106276b4aa39615967c55ffbf5598bb206c5ff7db28ed03fad3dfa9c37abd |
| `data/maps/electoral-divisions/NI_DEDs_1924-06-20_v2_partial.fgb` | 42,866,632 | a430d0f761dada46cbcef9316bb2266030a5d62fbfe9a726661925f122a98dfb |
| `data/maps/electoral-divisions/NI_DEDs_1925-04-01_v3_partial.fgb` | 42,866,632 | 520a1fa80b3c7bce090cbd3f8488579af91a080586c9131d7c877fea2ab356da |
| `data/maps/electoral-divisions/NI_DEDs_1930-04-01_v2_partial.fgb` | 43,028,512 | 1b332030d648c58a09b579a9ba6a642928cad721be6086174d9db97151bebe18 |
| `data/maps/electoral-divisions/NI_DEDs_1930_v2.fgb` | 43,063,800 | 6646bb21441401d3fd071b93e6afe268b2585d4c512074917a8189079f7bc821 |
| `data/maps/electoral-divisions/NorthernIrelandDEDs1926_v2.fgb` | 43,051,480 | b43529764e7da94807eac263c97e6a957f229f04f19e4f4b8b5ac9a6007c19dc |
| `data/maps/local-government/Admin_Areas_01-04-1930_v2.fgb` | 12,855,464 | 9361b04683a946b927315ec3619d504e801b6823448c008d21e28400b7d94010 |
| `data/maps/local-government/NI_Admin_Areas_1921-05-03_1924-04-01_v2.fgb` | 7,341,856 | b6f1759b3d5402d3e50e97aed868aa642d73d11078c0380f6f5c9ca1bfbd97af |
| `data/maps/local-government/NI_Admin_Areas_1924-06-01_1927-04-01_v2.fgb` | 7,415,368 | 3c770a7fe4d570ff556be877e407ac9ab888d2a2e521723cbe3ccdf8c30aeb16 |
| `data/maps/local-government/NI_Admin_Areas_1928-01-23_1929-01-23_v2.fgb` | 7,415,376 | df5f81d5a57eb6eeb076ce8d4e81d91aa75e107a246d534569db2f165972c8de |
| `data/maps/labels/ded-1924-04-01-vector-2026-12-07.labels.geojson` | 114,192 | 1b7991419d87f3eb34016fa4e01e04c139dea5e7a156317db468cc069b9dc5d0 |
| `data/maps/labels/ded-1924-06-20-vector-2026-12-07.labels.geojson` | 115,348 | 22527151516c06c612f7294d0657e370abcadc30d2f21f4b2539dfaefb57ca8c |
| `data/maps/labels/ded-1925-04-01-vector-2026-12-07.labels.geojson` | 115,348 | 22527151516c06c612f7294d0657e370abcadc30d2f21f4b2539dfaefb57ca8c |
| `data/maps/labels/ded-1925-06-24-alias-2026-12-07.labels.geojson` | 115,860 | 5512ad4ad592443331650760622837fb9ee21f103b6b79bbc8f31817e49def89 |
| `data/maps/labels/ded-1930-04-01-vector-2026-12-07.labels.geojson` | 115,518 | 578437283f1368ea358dd92310cd7dd508c86c1e8380278009913e8b05a09b8f |
| `admin-areas-1921-05-03-vector.pmtiles` | 897,178 | 9397ae850c574aace83b50d3d5edbc7da8be939764bbb8a05abb5bea7a9ae491 |
| `admin-areas-1924-06-01-vector.pmtiles` | 903,408 | 95bc83df7556cc2579fd17004f9d9dc399c1f7d8ddbc772632e6ffdb6a3186ee |
| `admin-areas-1928-01-23-vector.pmtiles` | 903,590 | d4b4a1669f25a3ae738fd6e84a5cda0d673e35a60d31f95f0f77b53d9dec895d |
| `admin-areas-1930-04-01-vector.pmtiles` | 1,589,629 | 49fb20c307e98da0a2c55ea0cd313d71f93a1be16bff970ff141d95dda9c7276 |
| `county-ed-1924-04-01-vector-2026-12-07.pmtiles` | 2,652,474 | 98acb5a527a7eb150fc4b381ed32e5375be8a4927f09dc66f1025d34e37555ea |
| `county-ed-1924-06-20-vector.pmtiles` | 2,672,474 | 6283409758da4137a56cdef3728cd166a41c2c7a5c63110707357ce1172a2c63 |
| `ded-1924-04-01-vector-2026-12-07.pmtiles` | 5,247,138 | b733d8633915441447583827570d4f92307188f65fd8fbab8d856b674b387126 |
| `ded-1924-06-20-vector-2026-12-07.pmtiles` | 5,279,636 | 3fbf60927238774d850db6dd91295ab0bcaff0b752e51ba8d1efbf27021301bc |
| `ded-1925-04-01-vector-2026-12-07.pmtiles` | 5,279,661 | 71bae83052b8f3dacc4d7b238b8ad44f366148e22399ed4b3b05b848f8bce21e |
| `ded-1925-06-24-alias-2026-12-07.pmtiles` | 5,640,356 | 186f00a7d8a5297bdeed3960d02a25577ecde09c0fac3a92cb2d0ff80e93c0cb |
| `ded-1930-04-01-vector-2026-12-07.pmtiles` | 5,295,190 | 7ddcbd25c028340a3696b3a78c1a1e10361aab44ba17ae64799e2ffdb763af8c |
| `deds-ni-1926-vector.pmtiles` | 5,596,497 | a28d41d5d432568822df2ae70c9bcc7bbe9a869e6fe5fccf8d4f10e04b465f11 |
| `data/thumbnails/features/deds-ni-1926/feature-deds-ni-1926-35772904.png` | 2,977 | ea90c67b2d61e5672d6c9de29cf4325d605a59fd3e5755cfe55f945d554401a5 |
| `data/thumbnails/features/deds-ni-1926/feature-deds-ni-1926-6f9d9b4f.png` | 5,914 | 3bf0db01f5016fa4731a7fb24221bac56102336aed1ed9a18346b7e0a399a631 |
| `data/thumbnails/features/deds-ni-1926/feature-deds-ni-1926-83b96751.png` | 5,481 | f024c0ed18d7e3e77c37177aea64d5a96a23cb99c9799b6bf91da72902b3e940 |
| `data/thumbnails/features/deds-ni-1926/feature-deds-ni-1926-c5d1c88b.png` | 4,342 | cb0135725a578f30be45ad349faa98da917a68442f503f72f4caab64bb7136fd |
| `data/thumbnails/features/deds-ni-1926/feature-deds-ni-1926-d5bc107c.png` | 3,958 | 596052bfdd159cd3d84b1ef71d7e46d0d9f415ef11c4cc580c5c1485b8cc4e30 |

## Checks
- `check:stream` OK (2,656 unit tests). `check:fast`: 85 of 86 pass; `check:map-tiles` fails only on `byteRangeVerifiedAt` for the 12 layers, as above. `test:catalogue` 104 pass.
- `test:browser:maps`: 53 pass, 1 fails: a person's Election history table in `election-layout.spec.cjs`, as before this change. This worktree has no records database, the likely cause. Run it again after the landing rebuild.
- `intake parity tailte-osi --step larne-harbour`: 24 outputs identical.
- Previewed at Larne with the new tiles: `deds-ni-1926`, `ded-1930-04-01`, `admin-areas-1930-04-01`, `county-ed-1927-04-01`.

## Architecture rules
- Rules touched: R1 (one script in the existing `tailte-osi` unit, a step of its plugin), R13 (new file names only; the old files stay)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (the script imports the Newcastle merge's helpers)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page code)
- R8 cleanup beyond listeners (maps, workers, timers): none needed
- R10 text keyed: no interface text (the change notes are map data)
- R12 logic pure and tested: the script checks its own output; no unit test, as its inputs are not in the repository
- Prototype deferrals (R14): none
- New sources recorded in the holdings list: none (the sheets are `proni-viewer-tiles`, already listed)
