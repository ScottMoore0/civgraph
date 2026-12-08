# LANDING: w48-larne-others

Branch `w48-larne-others`, cut from `w48-larne-1926` at 0c46a2d1b1, so **land that branch first**. This file replaces that branch's LANDING.md; its upload list is at 0c46a2d1b1.
Report: `D:/civgraph-intake/wave48-2026-12-07/reports/w48-larne-others.md`.
Owner approval, 8 Dec 2026: the approved Larne line on the maps credited to Scott Moore. **The uploads below are not approved yet.**

## What lands
- 14 files take the approved shoreline at Larne in place of the modern port. No line is drawn anew: `scripts/ingest/tailte-osi/ni_larne_harbour_districts.py` takes it from `NI_DEDs_1930_v2.fgb`.
  - to be added (6): `plu-1901`, `plu-1911`, `plu-1921`, `plu-ni-1921-04-01`, `plu-ni-1924-04-01`, `administrative-counties-1899`
  - hidden (8): `plu-parts-1901`, `-1911`, `-1921`; `rural-urban-districts-1901`, `-1911`; `dispensary-districts-ni-1921-04-01`, `-1924-04-01`, `-1929-01-01`
- Only Larne's rows change (Antrim's in the county file), with the fields computed from their area.
- The sheet is cited on all 14. The 11 with a change note get two sentences more; the three union-parts maps have no note.
- None of the 14 has a layer in `maps-test.json`, so there are no tiles, label points or feature indexes to rebuild. The old tiles and `render/metadata/feature-indexes/` files of these maps still hold the modern port: rebuild them if a map gets its layer back.

## Before publishing: copy and upload (needs the owner's yes)
Every key is new (each answered 404 on 8 Dec); nothing live is overwritten. 559 MB in all. From the main checkout, after the merge:

```bash
W=/c/Users/scomo/civgraph-w48-larne-others
cp $W/data/maps/local-government/*_v2.fgb data/maps/local-government/
cp $W/data/maps/health/*_v2.fgb data/maps/health/
node scripts/publish/r2-upload-files.mjs $(cd $W && for f in data/maps/local-government/*_v2.fgb data/maps/health/*_v2.fgb; do echo $f=$f; done)
```

Until then the 14 maps' download links do not work, so don't publish this branch before the upload. Then `npm run rebuild -- --landing`.

| R2 key | Bytes | SHA-256 |
|---|---|---|
| `data/maps/local-government/Administrative_Counties_1899_v2.fgb` | 34,911,704 | 34911a450f52e0c1c359456226eb7858a7eb76e19dac5141ab9d274e1f663a81 |
| `data/maps/local-government/Poor_Law_Union_Parts_1901_v2.fgb` | 52,910,568 | ba7990336bf5a1a37f95e027fdf29dd80fb7af347b33e067e752732f99e883c8 |
| `data/maps/local-government/Poor_Law_Union_Parts_1911_v2.fgb` | 52,830,608 | 0e036c8daf75959b675c96988926fd95cbee3481bb929e582974a2c9899ad2ed |
| `data/maps/local-government/Poor_Law_Union_Parts_1921_v2.fgb` | 52,533,712 | cc8524ae2119d170c01521b151b46f2ac09165c5ff3f4d09968e9760b033d4a8 |
| `data/maps/local-government/Poor_Law_Unions_1901_v2.fgb` | 49,913,328 | 300e842c3513e6cf9bdb415642901cd0e4fe6f0fd539a297e713a57ce44d89e6 |
| `data/maps/local-government/Poor_Law_Unions_1911_v2.fgb` | 49,834,200 | 7d7d7a486f77bdbbc13b072272a595013d94e464c04cb6fe1264dc252548973c |
| `data/maps/local-government/Poor_Law_Unions_1921_v2.fgb` | 49,610,880 | 720b276c18bced624b352e13498b06c5022e1d95a8ffeb783ddee234e7ff88d2 |
| `data/maps/local-government/Poor_Law_Unions_NI_1921-04-01_v2.fgb` | 12,135,096 | b2cf63ade07edb3fd89ac06251863c31635be4ff74a40c55c2052199d50f8ff4 |
| `data/maps/local-government/Poor_Law_Unions_NI_1924-04-01_v2.fgb` | 11,969,472 | 5165a7437d175d38c156d02ae662f99a97efd2c858af602cf93ebe1cfb2cf89b |
| `data/maps/local-government/Rural_Urban_Districts_1901_v2.fgb` | 56,914,232 | b85e8b47de66a4dacd89c620a65d540abdd5135bd92de9ff6bfd92094cbd4b5e |
| `data/maps/local-government/Rural_Urban_Districts_1911_v2.fgb` | 57,170,432 | 622843fa8bfc3e786184d072ce7e39b8ba2467eb1d362c4a8d84cecc465adb29 |
| `data/maps/health/Dispensary_Districts_NI_1921-04-01_v2.fgb` | 26,214,072 | 6631898a0502c62b702a3957f450efaa9098a226373db8324e6b2c768a41d24c |
| `data/maps/health/Dispensary_Districts_NI_1924-04-01_v2.fgb` | 26,214,072 | cd8cb3afefb8a8932f774bfd799cf940acd93f7a2d0a28b6022cfa9d42ea6ee2 |
| `data/maps/health/Dispensary_Districts_NI_1929-01-01_v2.fgb` | 26,214,080 | 2611b5ee3f8a56d7c931e7697e0dae4d5146bf2117e672f5b151095e67c4ad7b |

## Checks
- `check:stream` OK (2,656 unit tests).
- `check:fast`: 75 of 76 pass, 10 skipped for want of the records snapshot. `check:map-tiles` fails only on `byteRangeVerifiedAt` for the 12 layers of `w48-larne-1926`, until its upload.
- `test:catalogue`: 103 pass, 1 fails ("C19 search finds parties"). It passed on `w48-larne-1926`, which has the records snapshot; this worktree has none, the likely cause. Run it again after the landing rebuild.
- `intake parity tailte-osi --step larne-harbour-districts`: 14 outputs identical.
- New shore against `NI_DEDs_1930_v2.fgb`: about 2 square metres' difference at the harbour, in the four files compared (one of each kind). No change outside the harbour in any of the 14.

## Architecture rules
- Rules touched: R1 (one script in the existing `tailte-osi` unit, a step of its plugin), R13 (new file names only; the old files stay)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (the script imports `ni_larne_harbour.py`'s line, rewrite and verify)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page code)
- R8 cleanup beyond listeners (maps, workers, timers): none needed
- R10 text keyed: no interface text (the change notes are map data)
- R12 logic pure and tested: the script checks its own output; no unit test, as its inputs are not in the repository
- Prototype deferrals (R14): none
- New sources recorded in the holdings list: none (the sheet is `proni-viewer-tiles`, already listed; the 1901 and 1911 census volumes are the CSO copies already held)
