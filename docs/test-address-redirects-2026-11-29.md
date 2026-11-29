# "test" out of public addresses: renames and redirects (29 November 2026)

> **Status: point-in-time, 29 November 2026.** The renames of launch decision D6 and their redirects.

Launch decision D6 (finding 18 of the launch-readiness audit, `launch-readiness-audit-2026-11-29.md`):
rename public addresses that carried "test" as a build artefact, with permanent redirects so that
no link, bookmark, citation or search result breaks.

The full list, one old address and its new one per row, is
`test-address-redirects-2026-11-29.csv` (2,162 rows). The test `test-address-redirects.test.mjs`
reads that list and checks every row.

## What was renamed

| Kind | How many | Old | New | How the old one keeps working |
| --- | --- | --- | --- | --- |
| Layer id (in map share links, `#layers=` and `featureMap=`) | 70 | `lgd-1984-raster-image-test` | `lgd-1984-raster-image` | The map reads either spelling (the suffix rule in `layer-renames.mjs`, used by `url-compat.mjs`) |
| Layer record, `/_api/layers/<id>` | 70 | `/_api/layers/lgd-1984-raster-image-test` | `/_api/layers/lgd-1984-raster-image` | 301 (the records build writes the old id to `layer_aliases`); the old layer-details file address answers 301 to the API, which then answers 301 to the new id |
| Browse place page | 2,022 | `/browse/places/abbey-tailte-centres-of-population-vector-test-1557` | `/browse/places/abbey-tailte-centres-of-population-vector-1557` | 301 from the page Function (`entity.js` looks the old slug up under its new spelling) |

The 70 layers are the scanned-map image overlays (ward maps by council: 2 of 1972, 24 of 1984 and
39 of 1993; the 1984 district map; 4 district electoral area maps of 1993), whose ids the 7 November rename of
`-vector-test`, `-raster-test` and `-alias-test` did not cover. The 2,022 places are the Centres of
Population (Tailte Éireann) series, whose feature ids were numbered under the layer's old id.

Redirects for Browse pages and the API live in code, not in `_redirects`: Cloudflare Pages does not
apply `_redirects` to an address a Function serves.

## What was deliberately not renamed

- **Feature ids** (`tailte-centres-of-population-vector-test-1557`, and 28 more in the indexes of
  `pc-1885-ireland-vector`, `pc-1920-vector` and a flood-model layer, none of them a place page). They are keys in the feature indexes, in the
  map's feature search and in "Open on map" links (`featureId=`); only the place's public slug
  changed. A place page still shows its feature id as it is.
- **Storage keys**: R2 object keys and tile archive paths (for example the tile archive
  `tailte-centres-of-population-vector-test.pmtiles` on data.civgraph.net, whose folder name
  also still says test) and the image overlays' image files. No R2 copy or upload is needed: no image overlay key contains "test".
- **Static data file paths** the map fetches, not pages a reader visits: `maps-test.json`,
  `maps-test-index.json`, `layer-details-test2/`, `election-anchors-test2/`, `elections-test2/`.
  Renaming them is a directory rename across the build (the directory-names inventory), not a
  public-address change; listed for the owner.
- **Real words**: source titles such as "driving test statistics", "patch test" and "test map app";
  the townland Kiltest; party names containing "Protestant".
- **Map ids and thumbnails**: no map id contains "test" (checked against the catalogue and
  `maps.json`), so the thumbnail manifest and the thumbnails on R2 are unaffected.

## After landing

- The records build writes the new place slugs and the layer aliases; the next publish loads them
  into D1. Until then the live site keeps the old addresses (both are answered after it).
- The places sitemap lists the new addresses (regenerated with the records build).
