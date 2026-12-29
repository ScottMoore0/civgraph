# Landing sheet: w85-index-check, then w85-gaps-1

Worktree `H:/civgraph-worktrees/w81-people` (it holds `w85-gaps-1`). Nothing is pushed. Delete this file when both have landed.

## Order

1. `w85-index-check`, tip `5c6c7d7535`, on main `46cb312d9c` (publish 15).
2. `w85-gaps-1`, on top of `w85-index-check`: merging it brings both.

If `w84-dates-land` lands first, a trial merge conflicts in four files, all about one correction both branches make (Brian
Faulkner at Commerce to 24 January 1969, Roy Bradford from that day):
`data/facts/belfast-gazette-offices.json`, `data/offices/tenures/ni-government.json`,
`scripts/ingest/facts/import_books_offices.py`, `tests/facts/belfast-gazette.test.mjs`. Take the `w84-dates-land` side of each
(it has the same three changes). Then run
`import_books_offices.py --set belfast-gazette --rows data/facts/belfast-gazette-offices.json --write` twice: the second run must
change nothing. `w85-council-stage-totals` does not conflict. `w82-fifth-municipal` conflicts in the shared people, office and
importer files, as it already does with main. No number of a person is used for two people in any of these branches.

## Commits

| Branch | Commit | What |
|---|---|---|
| index-check | `e22e265b2b` | The central index check no longer reads a term's own title as a source, and flags a source key with no notice |
| index-check | `5c6c7d7535` | 77 citations of Irish ministers moved to the term they date from; Gerald William Balfour's first name |
| gaps-1 | `a17d4e3a11` | Lord Mayors and sheriffs of Dublin, 1787-1883 (Thom 1884, p. 1328) |
| gaps-1 | `8336ec5897` | Lords Lieutenant, commanders, judges and law officers of Ireland (Thom 1884, pp. 750, 751, 753); three pairs joined |
| gaps-1 | `2dbf77e00d` | Dates of Michael D'Arcy, Brian Faulkner and Roy Bradford by the official record; one term taken off |
| gaps-1 | `047aa63538` | Eight pairs joined |
| gaps-1 | `b96ab060d0`, `8d0c248837` | Magistrates of towns, 1768-1806 (thirteen Dublin almanacks) |
| gaps-1 | `fc515e3585` | Later courts, serjeants, recorders of Dublin, lieutenants (Thom 1857 and 1884) |
| gaps-1 | `d6810d3820`, `e5a0c8a619` | Aldermen of Cork in 1778 and its deputy recorder |
| gaps-1 | `28fc213a4d` | Francis Leigh and James Wandesford Butler joined |
| gaps-1 | `e6c27c1851` | The 30 lords lieutenant of 1832; Lord Oxmantown joined to the 3rd Earl of Rosse; Bagnalstown is Muine Bheag, Maryborough Portlaoise |
| gaps-1 | `44a82e1d68` | Rossmore's seat and year of death put under the number he keeps (left out of `8336ec5897`) |

## Totals against main `46cb312d9c`

| | Main | After both | Change |
|---|---|---|---|
| Office terms | 29,015 | 30,350 | +1,335 |
| People held only as office holders | 19,414 | 20,094 | 691 new, 11 joined to others |
| Offices | 3,089 | 3,218 | 131 new, 2 folded into another |
| Institutions | 721 | 753 | 34 new, 2 folded into another |

| New set (`import_books_offices.py --set`) | Terms | New people | Numbers |
|---|---|---|---|
| `dublin-mayors` | 185 | 102 | 965001- |
| `thom-1884-state` | 294 | 114 | 966001- |
| `almanacks-magistrates` | 658 | 415 | 967001- |
| `thom-lieutenants-judges` | 201 | 60 | 968001- |

1,338 terms in the four sets, less two shared by a pair now joined and the one taken off. `w85-index-check` adds no person and no term.

14 rows are new in `person_id_confirmed_merges.csv`: 13 old person addresses must lead on (two of candidates, 125844 and 126188);
965103 was never on the site. Two office addresses lead on through `packages/core/src/entity-slug-aliases.js`:
`chair-muine-bheag-town-commissioners` and `chair-portlaoise-town-commissioners`.

## To do at landing

1. Rebuild the person registry in the usual order: test CML-04 fails until then.
2. `npm run rebuild -- --plan`, then the browse, graph, sitemap, address ledger and dossier files. No built file is in these commits.
3. The full suite, the builds and the browser tests.
4. Look at the pages of 126478, 901058, `lord-lieutenant-kings-county`, `chair-bagnalstown-town-commissioners` and the two old office addresses.

Do not run `--set directories` again from its old rows without the Gazette, dictionary and minute-book steps after it: it takes their dates off.

## Tests run

- `tests/facts/*` with the unit tests on offices, parity, people, joins, dates, registries, councils and the Irish Parliament, at `44a82e1d68`:
  950 tests, 947 pass, 2 skipped, 1 fail (CML-04, above).
- `tests/unit/source-index` and `ie-governments`: 23 pass.
- `tests/functions/entity-pages` and `election-date-renames`: 26 pass, with a copy of the built `site/browse/index.html` put in for the run.
- The four new sets run again: the same bytes. eslint, py_compile and `check:architecture` clean.
- Readings: every list read twice on the page image, then compared again: 45 drawn of the Dublin list, 45 of the state offices, 48 and 48
  of the almanacks, 48 of the judges and lieutenants, all 20 of Cork and all 30 of 1832. No misreading.

## Not run

The full suite, any build, any browser or screen test, the records load, and the type check of the whole repository.

## Architecture rules
- Rules touched: R2 (the renamed bodies use `RENAMED` of `import_ulster_directories.py` and the one list of old addresses); R12 (importers and their tests)
- Exceptions added: none; no baseline entry
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): none used
- R10 text keyed: no new text of the interface
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: yes
- Prototype deferrals (R14): none
