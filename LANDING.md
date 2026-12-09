# LANDING: w52-phelim-deds

Branch `w52-phelim-deds`, based on main 2da787bde4. Report: `D:/civgraph-intake/wave52-2026-12-09/reports/w52-phelim.md`.
Before/after images and a one-page contact sheet: `D:/civgraph-intake/wave52-2026-12-09/screens/phelim-deds/index.html`.

## What lands
- `scripts/ingest/idb-phelim/ded_error_note_2026_10_24.py`, a new step `idb-phelim/ded-error-note-2026-10-24` in
  `scripts/ingest/idb-phelim/plugin.mjs` (one new source: the Tailte Eireann Dublin townlands, CC BY 4.0), and its
  `scripts/ingest/parity.json` entry (run twice, 4 output files byte-identical).
- Nothing else. No map points at the new file yet: `maps.json` and the tile metadata change only after the upload below.

## What the step does (Phelim Birch's note "1926 & 1911 DED map errors", Drive, 24 Oct 2026)
Seven of the ten points were already right on the site's 1911 maps by 1 Nov 2026. What still stands is on the
Leinster file of the 1 Oct 1921 edition (`eds-1926`, file `Leinster1926EDs.fgb`; the hidden `eds-roi-1921-06-28`
uses the same file). The step writes `Leinster1926EDs_2026-12-09.fgb` (1019 -> 1017 features) and its tile
source `eds-leinster-1926-2026-12-09.fgb` (from `eds-leinster-1926-area-ids-2026-12-08.fgb`, same changes):
- a) Wicklow Urban: the three ward polygons (Castle, Kilmantin, Abbey), which already share OBJECTID 875,
  CSO_ID 15007 and one area, are dissolved into one DED (783.81 acres). Merge only, no new line. Row 276 keeps it;
  the last two rows (1018 KILCULLIHEEN, 1017 RATHPATRICK) move into rows 277 and 278. In the tile source the
  merged DED's `area_id` is `875`; the ids `875-wicklow-urban-castle`, `-kilmantin` and `-abbey` go (R13: retiring
  them needs the owner; a link to one could redirect to `875`).
- b) three whole townlands moved along the townland layer's own lines (Townlands_Dublin.fgb): Clonskeagh [B:
  Uppercross] (0.35 a) Rathmines and Rathgar East -> Donnybrook; Conyngham Road (2.54 a) Arran Quay -> New
  Kilmainham; Roebuck [B: Dublin] (6.11 a) Dundrum -> Pembroke East. No slivers; no overlap. The results equal
  Phelim's own 1910 and 1 Oct 1921 maps (Donnybrook 382.13 a; 1911 census 382.27 a).
- c) Drogheda: review candidates only, written outside the repo (`--review-dir`), never applied. They need the
  owner's review; the 1901 and 1911 census areas back the lines now on the site (see the report).

No line is drawn by an AI: a) dissolves existing polygons; b) uses Tailte Eireann's townland lines; the c)
candidates use Phelim's own lines from his `1921 10 01 ROI.fgb`.

## Run
```
python scripts/ingest/idb-phelim/ded_error_note_2026_10_24.py --src-dir <main>/data/maps/electoral-divisions \
  --cache-dir <main>/render/source-cache/vector-intake --townlands <main>/data/maps/townlands/Townlands_Dublin.fgb \
  --phelim-1921 "D:/civgraph-intake/phelim-drive-2026-10-24/EDs/1926 & 1911 DED map errors/1921 10 01 ROI.fgb" \
  --review-dir D:/civgraph-intake/wave52-2026-12-09/w52-phelim/review
```

## What would need uploading (after the owner's yes; new keys only, nothing overwritten)
1. `data/maps/electoral-divisions/Leinster1926EDs_2026-12-09.fgb` (29,557,760 bytes, sha256
   582549555fffcdbf108c9dcb008e12af750cc32ec55a4e7593f7aa0671a1916a) to the same key.
2. Not built yet: the PMTiles `eds-leinster-1926-vector-2026-12-09.pmtiles` and the label points
   `eds-leinster-1926-vector-2026-12-09.labels.geojson`, built by the /test tile pipeline from
   `render/source-cache/vector-intake/eds-leinster-1926-2026-12-09.fgb` (29,567,648 bytes, sha256
   b20755cadc3b1eb24c2dd5c32bd5e7e5b4087fa7185579a448aa1b2cb0e9d0e1), uploaded under
   `data/maps/test/pmtiles/generated/` and `data/maps/labels/`.
3. Then, in one "AFTER THE R2 UPLOAD ONLY" commit: the `Leinster1926EDs.fgb` URLs in `maps.json` (eds-1926
   variant `eds-leinster-1926`, the standalone `eds-leinster-1926`, and `eds-roi-1921-leinster`) to the new name;
   the eds-leinster-1926-vector rows of `render/metadata/maps-test.json`, `maps-test-index.json`,
   `cdn-upload-manifest.json` and `main-site-port-plan.json`; `data/database/label-points.json`; a changeNote
   crediting Phelim Birch; `scripts/ingest/census/history_ded_join.py` LAYERS[1926] leinster to the new file and
   `ded-1926-map-join.csv` rebuilt (the census joins by CSO_ID, so the data entries are unaffected; WW03001 maps
   to one feature instead of three).
4. Drogheda only if the owner approves a line change after review: the candidate files in
   `D:/civgraph-intake/wave52-2026-12-09/w52-phelim/review/`.

## Architecture rules
- Rules touched: R1 (the new Python step lives in the idb-phelim ingest unit; it reaches SQLite only through
  `packages/storage/src/sqlite.py`, as `tailte-osi` does); R13 (no URL or id changes until the after-upload commit;
  the three Wicklow ward area ids would retire then, which needs the owner).
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged (`npm run check:stream` OK; `test:intake` 122/0)
- R2 no copies: yes (the GeoPackage rewrite is the same pattern as `ni_deds_newcastle_merge.py`, written for
  row removal; no shared module exists for Python steps)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no browser code)
- R8 cleanup beyond listeners (maps, workers, timers): n/a
- R10 text keyed: n/a (no interface text)
- R12 logic pure and tested: the step is a data build, proved by parity (two runs, identical bytes) and a row-by-row
  check (only the 7 intended rows change; union of the changed area unchanged)
- New sources recorded in the holdings list: none new (Phelim's Drive files and the Dublin townlands are already held);
  the coordinator updates `sources.json` from the report
- Prototype deferrals (R14): none
