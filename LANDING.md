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
- `scripts/build/catalogue/build-catalogue.mjs`: a map's description is built into its catalogue
  record as `about`, credited like the rows' ("Description: Phelim Birch"). catalogue.json grows by
  about 193 KB (27 KB gzipped).
- `scripts/check/rules/catalogue.mjs`: a map description names a catalogue map, has words or
  sources, its links are http(s), a source's map exists, and it is built.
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
- New: phelim-map-descriptions.test.mjs (7 pass), map-descriptions.spec.cjs (2 pass).
- `npm run rebuild` in a build slot: catalogue build and catalogue:check OK, bundle OK, records-again,
  records-check OK.
- check:architecture: clean against the baseline. Strict pipeline typecheck OK. test:intake 122 pass.
- test:catalogue: 55 unit pass; 106 browser pass, 0 fail.
- check:fast: 1 failure caused by this branch, NOT fixed here, for a decision:
  catalogue-pane-split.test.mjs "the core ... is a third smaller" asserts /maps/'s first-load core is
  under 75% of the pane document. Main is at 74.83%; the map descriptions add 193 KB (27 KB gzipped)
  to the core, 76.48%. Either the owner accepts the larger first load (the assertion becomes a byte
  budget or a higher ratio) or a follow-up serves map descriptions as a third pane document read when
  a Details page opens. The test was not changed.
- Screens: `D:/civgraph-intake/wave52-2026-12-09/screens/w52-phelim-map-descriptions/`.

## Lander's actions
1. Settle the pane-size test above first (it fails on this branch).
2. Merge; `npm run rebuild` (catalogue, bundle, checks). catalogue.json is rebuilt from
   descriptions.json, so a main whose catalogue moved on only needs the rebuild.
3. Owner decisions before anything else is imported (report): the credit of the 47 held texts and
   3 row source lists under the Scott Moore rows; the unmatched table; whether to email Phelim the
   proposed changes listed in the report.
4. Publish only on the owner's word.

## Architecture rules
- Rules touched: R1 (new files in scripts/ingest/idb-phelim, the scripts unit; node:* only in the
  importer), R4 (the Details page reads the catalogue document it already has; no new fetch), R6
  (no vocabulary literals), R10 (the one new interface pattern keyed), R11 (the new scripts join
  tsconfig.pipeline-strict; the view code stays in its checked config), R12 (reader, matcher and
  rendering pure, with unit tests; the Details page has a browser spec), R13 (addition only:
  catalogue.json gains `about` on map records; no URL or id changed)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (the importer's small zip reader is its own; no package has one)
- R3 real seams, no new dependencies: yes (node:zlib, no zip package)
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (the source links' listeners are on elements of the Details page, replaced with it)
- R10 text keyed: yes ("Sources ({name})"; "Sources" and "Description: {name}" were keyed)
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: none used (Phelim's document is the one the site's descriptions already come from)
- Prototype deferrals (R14): none
