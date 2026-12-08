# w50-labels-ids

Two branches. Land them in this order.

1. **w50-labels-ids** needs no upload. Land it on its own at any time. It corrects the county map.
2. **w50-labels-ids-upload** is one more commit on top. It needs the owner's yes and 11 new R2 files first. Without them, six maps would not draw.

## Landing 1
- Merge, then `npm run rebuild`. `render/metadata/maps-test-index.json` is already rebuilt in the branch.
- Until landing 2, county labels sit mid-tile, as they did before 24 November. The names are right.

## Landing 2 (after approval)
1. Upload the files in `D:\civgraph-intake\wave50-2026-12-08\r2\w50-labels-ids\` to the keys in `w50-labels-ids-upload.tsv` beside it. All 11 keys were unused on 8 December.
2. Copy the six `*-area-ids-2026-12-08.fgb` files from `D:\civgraph-intake\wave50-2026-12-08\sources\labels-ids-source\` to `render/source-cache/vector-intake/` in the main checkout. They are the tile sources.
3. Run `verify-pmtiles-cdn.mjs` for the six layers, as after the Larne upload. `cdn-upload-manifest.json` has them as not yet verified.
4. Merge, then `npm run rebuild`.

## Checks
check:stream passes on both branches (2,733 unit tests). check:types pipeline, packages and ui pass on the first. map-feature-link and spatial-index-wards browser specs pass on the first. The full rebuild and the rest of the browser tests were not run.
A trial merge of the first two commits with each of the five w50-stats branches had no conflicts.

## Architecture rules
- Rules touched: R12 (the id rules are pure, in `packages/maps-pipeline/src/area-ids.mjs`, with a unit test); R13 (old links still work: each changed layer keeps its old id field as `spatialIdProperty`)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners: nothing new to clean up
- R10 text keyed: no new interface text
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: none used
- Prototype deferrals (R14): none
