# LANDING: w48-council-doubles

Members (TDs, senators, Stormont MPs, MLAs, MPs) who had a second person record for their council candidacies. Owner approval of 8 Dec 2026; the merges fall under standing approval 1 of 3 Dec 2026. Based on main 254acc87d0.

## What changes
- 184 rows in `person_id_confirmed_merges.csv`, each with its source: 154 people, **181 ids retired, all redirecting**. No new ids, and no person outside these lists changed (compared candidacy by candidacy with main).
- About 35 rows in `label-blanked-identity-keys.csv`: council rows with no key of their own are declared under the member's.
- `person_id_kept_apart.csv`: 40 rows for pairs that are two people. The w48-roi-1974-99 row "Lorcan Allen||Gorey 1985" is removed: its own text says to remove it if they are one man, and his biography says so.
- Vivian O'Callaghan: the Taoiseach's nominee 900113 is the candidate 172387. `seanad-nominee-checks.csv`, `non-candidate-persons.json` and `seanad.json` were edited by hand as `build_seanad_nominees.py` would write them, because its `.cache/seanad` harvest isn't on disk.
- Pat Moylan's 2002 Seanad tenure moves from 130903 to 118817. Four Wikidata links moved with `rekey-wikidata-persons.mjs`.
- `display-names.csv`: 12 rows on retired ids removed. Each kept person keeps the name main shows.
- Drum 1958 (Limavady Rural): J. T. Brolly, Nationalist Party (printed "N.", Northern Whig, 6 June 1958, p. 3).
- Belfast Shankill 1920 shows "S. Kyle" as printed, not "Samuel Kyle": his rows now have both Sam and Samuel, so the forename rule no longer fills it. It is listed in `name-review.csv`.

## Live id changes
The 181 ids are the `drop` column of the rows marked "w48-council-doubles" in `person_id_confirmed_merges.csv`. `check:stream` counts 211 redirects against the published ids: the others are already in main.

## To land
- Landing rebuild: records, catalogue (`data/catalogue/people.json` still names retired ids), grouped NI years (1 file), sitemaps, figures.
- Shared files: the person ledgers (`data/elections/persons/*`), `ni-local/forename-fills.json` and `name-review.csv`. w48-roi-1974-99, w48-ni-1967 and w48-seanad-votes also changed these; all three are in main and merged here, so there is no conflict at 254acc87d0. If main's ids move first, take main's generated ledgers and run `npm run persons:rebuild` again.

## Tested
- `npm run persons:rebuild`: PERSON IDS OK, against main 254acc87d0 as the baseline.
- `check:stream`: everything passed except one unit test, the Elections import map, which was an untracked page not rebuilt since the merge of main. After `npm run build:pages` the whole of `test:unit` was run again: pass 2713 fail 0.
- New: `tests/unit/person-council-doubles-w48.test.mjs` (PCD-01 to PCD-03).
- Not run: the records, graph and catalogue builds, and the browser tests.

## Architecture rules
- Rules touched: none (data rows and one test; no code)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no change)
- R8 cleanup beyond listeners: yes (nothing to clean up)
- R10 text keyed: yes (no interface text)
- R12 logic pure and tested: yes (no new logic)
- New sources recorded in the holdings list: no new source site (Wikipedia, the Oireachtas debates, the Stormont biographies and newspapers, all cited on the site already)
- Prototype deferrals (R14): none
