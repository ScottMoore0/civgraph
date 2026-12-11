# LANDING: w52-phelim-map-descriptions

Branch `w52-phelim-map-descriptions`, from main 4b1897c074. Report:
`D:/civgraph-intake/wave52-2026-12-09/reports/w52-phelim-map-descriptions.md` (with the import's
account and the owner's table of unmatched headings beside it, in the folder of the same name).

Owner, in chat, 10 Dec 2026: "Yes, please proceed" to importing Phelim Birch's per-map
descriptions and source lists, word for word, credited to him.

## What lands
- `data/catalogue/descriptions.json`: a new `maps` part, 286 entries keyed by map id, each with
  Phelim Birch's paragraphs and numbered sources as written (links kept; a source that is wholly
  another Civgraph map's name, 99 of them, carries that map's id); and `sources` on 22 rows (the
  source lists under a row's heading). `about` and `source` say so. No row or election text changed.
  Source: his Google Doc as exported 23:00 10 Dec 2026, `Civgraph Descriptions & Sources.docx`,
  sha256 02536d67c42329c57f49e0f38a1bb1c27b9d7a681563e8157ccbeb0efde53cbb.
- Not imported: nothing in the catalogue part of the document is red (his AI mark; the red is all in
  the site texts before it, which are out of scope); 47 texts under the rows credited to Scott Moore
  (held for the owner's word on their credit); 346 headings that match no map or more than one;
  42 headings with nothing under them. The old per-map `description` fields in maps.json stay hidden.
- `scripts/ingest/idb-phelim/descriptions-docx.mjs` (reads the .docx XML: headings, runs, colours,
  links, "Sources:" lists), `map-description-match.mjs` (headings to rows and maps, only exact or
  unambiguous matches), `import-map-descriptions.mjs` (the importer; re-runnable, replaces what an
  earlier run wrote): `node scripts/ingest/idb-phelim/import-map-descriptions.mjs --docx <file> [--write] [--report <dir>]`.
- `scripts/build/catalogue/build-catalogue.mjs`: writes a new document, `data/catalogue/map-about.json`
  (200 KB, 27 KB gzipped): each map's description, credited like the rows' ("Description: Phelim
  Birch"), and the rows' source lists. catalogue.json is byte for byte main's: /maps/'s first load
  (pane-core) does not grow (74.83% of the whole, as on main).
- Loaded on demand (coordinator, option (b)): `/_api/catalogue?view=map-about`, like ?view=contests:
  stored by the records load (`packages/loader/src/ingest-maps.mjs` MAP_SOURCES.documents), named in
  `CATALOGUE_VIEWS` (`packages/api/src/handlers/_maps.js`), a v1 contract variant `map-about`
  (contracts baseline, schemas, openapi and `packages/types/generated/api-v1.d.ts` regenerated; the
  records fixture records-mini.jsonl gains the document, cut as its builder cuts). The pane asks for
  it when a map's Details page first opens (`CatalogueNext.ensureMapAbout`, `flag.js`
  CATALOGUE_MAP_ABOUT_URL) and keeps it; until it comes the page shows "Loading..." (an existing
  string); if it fails the page shows the row's description and nothing more, and the next Details
  page asks again.
- `scripts/check/rules/catalogue.mjs`: a map description names a catalogue map, has words or
  sources, its links are http(s), a source's map exists, and it is built into map-about.json; a
  row's sources are built there too, and catalogue.json carries none.
- Details page (`packages/map/src/ui/map-details.js`, `catalogue/index.js` `mapAboutHtml`,
  `catalogue/view-maps.js` `mapAboutHtml`/`sourcesHtml`/`wordsHtml`, `styles.js`): under the row's
  description, the map's own (headed by its name in the row), its numbered sources and the credit.
  The row's source lists show on the Details page only, not in the opened row. A source naming a
  map opens that map's Details page.
- `data/i18n/strings/catalogue.txt`: the pattern "Sources ({name})" (no Irish yet).
- `config/tsconfig.pipeline-strict.json`: the three new scripts join the strict check.
- `scripts/ingest/idb-phelim/plugin.mjs`: the step `map-descriptions` (input `descriptionsDocx`) and the
  two helpers; `scripts/ingest/parity.json`: its parity, proved (1 file identical from main's
  descriptions.json).
- `data/database/status.json`, `site/pages/status.html`: regenerated (check:status asked for it).

## Tests and results
- New: phelim-map-descriptions.test.mjs (7 pass), map-descriptions.spec.cjs (4 pass: M01-M02 the
  descriptions, sources, links and credit; M03 the first load of /maps/ does not ask for
  ?view=map-about, the first Details page asks once and shows "Loading..." until it comes, the next
  draws at once; M04 a failed answer leaves the row's description, no loading line, no error).
- `npm run rebuild` in a build slot: catalogue build and check OK, bundle OK, records (32,944 files,
  with map-about.json) OK, records-check OK.
- check:fast: CHECKS OK, 88 steps, catalogue-pane-split.test.mjs included (unchanged, 75% ratio).
- test:catalogue: 55 unit pass; 108 browser pass, 0 fail.
- api-v1-contracts.test.mjs and maps.test.mjs pass (fixture and records build answer ?view=map-about).
- check:architecture: clean against the baseline. test:intake 122 pass.
- Screens: `D:/civgraph-intake/wave52-2026-12-09/screens/w52-phelim-map-descriptions/`.

## Lander's actions
1. Merge; `npm run rebuild` (catalogue, bundle, checks). catalogue.json is rebuilt from
   descriptions.json, so a main whose catalogue moved on only needs the rebuild.
2. Owner decisions before anything else is imported (report): the credit of the 47 held texts and
   3 row source lists under the Scott Moore rows; the unmatched table; whether to email Phelim the
   proposed changes listed in the report.
3. Publish only on the owner's word: the publish's records load stores map-about.json in D1;
   until then the live API answers ?view=map-about with 404 and Details pages show no map description.

## Architecture rules
- Rules touched: R1 (new files in scripts/ingest/idb-phelim, the scripts unit; node:* only in the
  importer), R4 (the catalogue pane fetches ?view=map-about itself, as it fetches ?view=contests; the API reads the stored document through the storage adapter), R6
  (no vocabulary literals), R10 (the one new interface pattern keyed), R11 (the new scripts join
  tsconfig.pipeline-strict; the view code stays in its checked config), R12 (reader, matcher and
  rendering pure, with unit tests; the Details page has a browser spec), R13 (addition only: a new
  view and v1 contract variant, baseline extended; catalogue.json unchanged; no URL or id changed)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (the importer's small zip reader is its own; no package has one)
- R3 real seams, no new dependencies: yes (node:zlib, no zip package)
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (one delegated listener on the description box, replaced with the page; a late answer for a page no longer shown is dropped)
- R10 text keyed: yes ("Sources ({name})"; "Sources" and "Description: {name}" were keyed)
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: none used (Phelim's document is the one the site's descriptions already come from)
- Prototype deferrals (R14): none
