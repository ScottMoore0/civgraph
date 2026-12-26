# LANDING: w65-directory-whoswho

Branch `w65-directory-whoswho`, off `w64-yearbooks` (merge that first: this uses its office kinds and its offices). Local only: nothing pushed, uploaded or published. Owner, 23 December 2026, of these books: "Extract the facts and data from these in full, and for those appropriate to bring onto the website, bring them onto the website." Report: `D:\civgraph-intake\wave61-2026-12-22\reports\books-directory-whoswho.md`.

The person ids have NOT been re-stamped and no site build has been run, on the coordinator's instruction: the w65 branches are built once, together.

## What changed
- 616 terms of 353 offices (213 new) from Ireland: A Directory 1981 and Who's Who, What's What and Where in Ireland (1973): `data/offices/tenures/directory-1981-whos-who-1973.json`. 236 people are registered, 916001-916236 (`data/facts/directory-whoswho-register.json`).
- `import_books_offices.py` has two sets of books: `--set yearbooks` (the default, which still writes its files byte for byte) and `--set directories`. A step of the facts plugin, `directory-whoswho-offices`, after `books-offices`.
- 131 occupations, 10 father-and-son links (20 rows) and 3 birth dates in `data/elections/persons/reference-*.json`. The three people's deaths are recorded: Joseph Lenehan, Patrick W. Ryan, Fintan Kennedy.
- 17 merges in `person_id_confirmed_merges.csv`, each with its evidence.
- Four councils of before 1973 are linked to their offices in `data/registries/councils.json`: Antrim and Fermanagh County Councils, Banbridge RDC, Ballymoney UDC. The council-offices slice is rebuilt.

## What the joined build must check
1. **Persons re-stamp** (`npm run persons:rebuild`). In check mode on this branch, all 17 merges apply and none is vetoed. The step adds the 236 people to `person_registry.json`. Until then `check:facts` reports 760 problems, every one "is not in person_registry.json": 524 are w64-yearbooks' people and 236 are this branch's.
2. **Each retired id answers with its survivor**: 155926>110843, 173819>112595, 173729>103241, 173872>112197, 173716>109232, 131677>113286, 173590>113282, 173752>100279, 173759>103451, 138550>158551, 173779>102001, 127770>127209, 155540>112721, 179621>100063, 140753 and 79112>104001, 155653>103500.
3. **With w64-person-rules**: none of these ids is in its list of splits. The rule must accept the 17 as confirmed pairs. Look at Edward Collins (113282): he then holds two council seats won on 7 June 1979, Waterford City and Tramore. The directory prints him on both councils.
4. **With w65-nealon**: it lists the same Mary Harney pair (102001, 173779) as a lead, and it also adds to `reference-occupations.json` and `reference-relations.json`. Keep both sides, one entry a person; keep one Harney row.
5. **With w64-directories, w64-papers and w65-potter-boundary**: `offices.json`, `non-candidate-persons.json` and the file list in `tests/facts/journal-offices.test.mjs` conflict; keep both sides. Id blocks do not overlap.
6. Rebuild the graph, Browse and records. Look at the pages of Seamus Keating (County Manager of Kerry, then Galway), the office "Parliamentary Secretary (Ireland)", Samuel Magee (909001) and Antrim County Council.
7. Browser tests, the records gate and `check:fast` have not been run.

## For the owner
- Two reader notes in `data/owner-wording.json` are drafts and block a publish: "The book does not date its lists. Civgraph reads them as November 1980." and "The book does not date this. Civgraph reads it as spring 1973."
- Bishops (82 terms) and District Justices (61) are ready in `w65-offices-HELD-FOR-OWNER.json`, beside the import in `H:\civgraph-work\wave65\books\irelanddirectory0000unse\out`. County High Sheriffs are staged only. The four terms as High Sheriff of Belfast are in: the site already has that office.
- Birth dates of people with no recorded death are held.

## Redirects and R2
17 person redirects, made by the re-stamp. No upload, no D1 migration.

## Architecture rules
- Rules touched: R2 (one importer for both sets of books), R6 (offices, councils and wording are data), R12 (tests), R13 (additions; 17 ids retire with redirects)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): none needed
- R10 text keyed: the two notes are data, as the yearbooks' are
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: yes (two entries, 24 Dec 2026)
- Prototype deferrals (R14): none

Tests run: the facts tests, the intake tests, the registries tests and 22 person and office unit files, all passing; check:architecture and check:boundaries clean; types of the intake scripts clean.
