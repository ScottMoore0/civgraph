# LANDING: w41-missing-rounds (5 Dec 2026)

Branch `w41-missing-rounds`, cut from main 484ebda32e. Full report: `D:\civgraph-intake\wave41-2026-12-05\reports\w41-missing-rounds.md`.

**Approval used:** owner, 5 Dec 2026, "add the council rounds that are absent although labelled sources exist".
**Standing approval used:** (3) re-use of approved source classes: INA and BNA, facts and citations only.

## What it does

**21 January 1920 rounds filed.** These are the PR urban council and town commissioner rounds polled on 15 Jan 1920 (47 areas, 359 candidacies):
- Antrim TC, Aughnacloy TC, Ballyclare, Ballymoney, Banbridge, Carrickfergus, Coleraine, Cookstown, Downpatrick, Dromore, Dungannon, Enniskillen, Holywood, Larne, Newcastle, Newry, Newtownards, Omagh, Portrush, Portstewart, Warrenpoint.
- 11 rounds are complete (`done`). 10 are `partial`, each with a round-completeness line.
- Newtownards is filed for 2 of its 3 areas. Castle Area is held: see "For the owner".

**Files changed.**
- New bundles in `data/elections-source/data/elections/<slug>/1920-01-15/`.
- `elections_index.json`.
- `ni-local/round-status.json`: work and expectedAreas set; the rows had no work status before.
- `round-completeness.json`: 10 lines.

**Persons.**
- 23 identity keys added to `label-blanked-identity-keys.csv`:
  - 2 put the Newcastle rows of W. Porter and John Smith (Quay) on the owner's Newcastle pieces (OT0).
  - 21 keep new 1920 rows off persons they joined on name alone in other councils or eras. This includes the two 1996 Forum curated ids 43948 (Samuel Stevenson) and 52824 (Robert Mitchell), which the 1920 rows would otherwise have revived.
- 2 rows added to `generation-mixes-kept.csv`, pending the owner: James Quinn sen. (135882) and James Davis jun. (138853), Dungannon.
- `person-owner-shortlist-ot0.test.mjs` (unit tests): the two Newcastle piece counts rise by one (7 to 8, and 3 to 4).

**New test.** `ni-council-rounds-1920.test.mjs` (elections tests), added to `test:elections-unit`.

**Regenerated outputs** from the rebuild are committed separately.

## Merge steps

1. Merge the branch onto main. The data commit touches `round-status.json`, `round-completeness.json`, `elections_index.json` and `label-blanked-identity-keys.csv`. Other streams may also edit these, so resolve by keeping both sides' rows.
2. Rebuild on main in a build slot, then run the browser suite under the lock. The generated files will be regenerated anyway; take main's and rebuild.

## What to verify

- The persons step reports **PERSON IDS OK**.
- No published id is reused. In the branch build:
  - 43948 and 52824 are not entities;
  - no 1920 row carries a person first seen after 1940, except Samuel M. Bailie 147006 (Larne 1920, then Antrim CC Larne 1946-49; plausibly one man, listed below).
- The tests pass: `ni-council-rounds-1920.test.mjs`, `person-owner-shortlist-ot0.test.mjs` and `person-generations.test.mjs` (records tests).
- `/elections` NI local 1920 shows the 21 rounds, 10 marked partial.

## For the owner

1. **Newtownards UD 1920, Castle Area.** Only J. C. Algie and Robert J. Beckett stood for 3 seats (Northern Whig 10 Jan 1920 p6). To file it, add `"newtownards-borough-council__1920-01-15": 1` to `config/election-seat-shortfalls.json`.
2. **Donaghadee UD 1920.** The North Ward is fully known, with first counts. The other ward is unopposed and unnamed. File it as partial?
3. **Six rounds print no party label at all:** Banbridge, Coleraine, Dromore, Newcastle, Newtownards and Portrush. They are filed with `none-recorded`. Drop them if "labelled sources" was meant strictly.
4. **Generation mixes.**
   - 135882 James Quinn: "sen." in 1920, joined to the 1926-52 man. The proposed split is the 1920 row on its own.
   - 138853 James Davis: "jun." in 1920, joined to the same ward's 1923-52 man, probably one man.
5. **Joins to existing persons kept as plausible.** Each joins a new 1920 row to an existing published person by name, and the place fits:
   - F. W. Malley and George Wright (Aughnacloy Urban, Clogher RD).
   - William Stuart (Ballymoney).
   - Daniel H. Christie (Londonderry CC, Coleraine).
   - Joseph F. Stewart and David G. Kennedy (Tyrone CC, Dungannon).
   - J. P. Gillin (NI Parliament 1921).
   - Samuel M. Bailie (Antrim CC, Larne 1946-49).
   - Michael Lynch and A. E. Donnelly (Tyrone CC, Omagh Urban).
   - Henry O'H. O'Neill (Londonderry CC, Portstewart).
   - Charles S. O'Hare (Newry 1926).
6. **Tooling gap, for w41-tooling.** The persons step reported PERSON IDS OK while two published curated ids were being revived for different men, because the 1920 rows shared those ids' name keys. Both are now keyed apart, but the check does not catch this case.
7. **Under-review registry.** All 21 rounds are dated 1920-01-15, before the under-review window (1921-01-01 to 1967-12-31), so no review note covers them. Three are in councils on the `cleared` list: Ballyclare, Coleraine and Downpatrick. All are new and not yet reviewed. The lander may hold them.

## Architecture rules
- Rules touched: none. These are data rows, one new data test, and two pinned counts updated in an existing test.
- Exceptions added: no arch-ok markers; no baseline entries added. The seat-shortfall baseline is untouched, which is why Newtownards Castle Area is held.
- check:architecture: new findings 0; baseline unchanged.
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (n/a)
- R10 text keyed: yes (no UI text)
- R12 logic pure and tested: yes (no new logic; a data test pins the rounds)
- Prototype deferrals (R14): none
