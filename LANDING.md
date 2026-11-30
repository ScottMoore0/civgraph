# w33-name-suffixes: generational suffixes, and the jun./sen. pairs kept apart (owner decisions of 29 Nov 2026)

Branch `w33-name-suffixes`, worktree `civgraph-w33-name-suffixes`, from main d6f2a17e6f. Nothing was pushed, deployed, published or uploaded, and no email was sent. No person id changed.

## 1. The five jun./sen. pairs kept apart

Five rows were added to `person_id_kept_apart.csv`, each marked "owner approved 29 Nov 2026" with its evidence:

| w31 pair | Kept apart |
|---|---|
| 521 | G. Elliott (140829, Fermanagh CC 1936-67) from George Elliott of Enniskillen Borough 1949-61 (139343). This respects the 13-14 Nov father-and-son split. |
| 599 | "John Rice, jun." (137071) from John Rice of Keady (135910). |
| 639 | "S. Moore, sen." / Samuel Moore (142268) from the 1952 S. Moore of Limavady (137457). |
| 729 | "James M'Corry, jun." (145003) from James M'Corry of Rocktown (144322). |
| 54 | "Felix Fox, junr." (136568) from Felix Fox of Charlemont (135346). |

## 2. Generational suffixes

### The parser

`packages/core/src/name-suffixes.mjs` is a new pure module with unit tests. It is the one reader of generations:

- `generationOf`: what one token stands for;
- `splitGenerationalSuffix`: a name with its suffix set apart;
- `printedGeneration`: the suffix a print shows;
- `suffixesConflict`: whether two suffixes are two generations;
- `generationMixes`: the person records that mix generations.

What it reads:

- the forms after a comma, in brackets, or as the last word: jun., Jun., junr., Jnr., jr, Jr., Junior, sen., Senr, senr., Snr, Sr., senior, and the rest;
- "the younger" and "the elder";
- roman numerals II to X, kept as printed, and only after a written-out word;
- a list's order ("Montague, jun., Thomas") and a vote count left at the end ("Michael Bradley Jr. 116").

How it writes them: the cleaned form is "Jnr" or "Snr"; a numeral stays as printed.

False positives are guarded, and tested:

- "James Senior" and "Thomas Junior" are surnames;
- "Amartya Sen" is a surname;
- "Jones, V", "V. Jones", "J. V" and "John V" are initials or names;
- "Sr. Mary" is not read: a suffix is read only at the end.

### Where it is used

- **Pre-1973 NI councils** (`printed-names.mjs`) use it for every suffix: comma tail, brackets, last word, numerals, "the younger". This fixes forms the table missed: "Senr" without a stop, "(jun.)", lower-case "jnr", numerals. It also stops "James Senior" being read as a senior. The `suffixes` list of `name-abbreviations.json` is gone: name-suffixes.mjs is its one home.
- **Every other candidacy** (`person-name-parts.mjs`): the `suffix` part is now the generation only, written "Jnr" or "Snr" or as a numeral. Honours ("KC", "MP") move to the `honours` part.
- **The manifest**: where the name as typed lost a suffix the print shows, the parts carry it too, read from the print (`printedGeneration`). For the NI councils the display name shows it as well, as a `suffix-as-printed` name change. `nameAsPrinted` is never altered.
- **Counts:** 144 candidacies carry a generation (Jnr 109, Snr 35). 45 of them take it from the print alone.

### The veto

`merge_person_ids.py` never joins two records, by any class, when either holds:

- two different generations ("Jnr" and "Snr"; "II" and "III");
- a suffixed name and a plain one in the same seat.

The test is made against everything each side holds so far, like the ElectionsIreland relatives veto, and a confirmed row may override it (`override_vetoes`: `generation`). The seat is the council or body with its ward or constituency, read from the stamped candidacy's `nameParts.suffix`. The re-stamp vetoed nothing new: the stamps are byte-for-byte main's.

### The audit and the records check

- `tests/records/person-generations.test.mjs` (run by records:check) fails when a person record mixes two generations, unless the record is listed in `data/elections/persons/generation-mixes-kept.csv` with a note. It also fails on a listed record that no longer mixes.
- **34 records mix generations.** All are a suffix beside a plain name in the same seat; none holds "Jnr" and "Snr" together. All 34 are listed, pending the owner.
- The proposals are in `D:\civgraph-intake\wave19-2026-11-18\landing\w33-suffix-audit.md`:
  - 5 splits proposed: Henry Grattan's 1820 row, George Wright of Aughnacloy 1936, Joseph Maybin of Kells, Joseph Daly of Moorfield, M. Smyth junr. of Keady 1920;
  - 10 unclear;
  - 19 probably one man.
- **Two of the 34 were made by w32 joins:** 135414 took in "M. Smyth, junr." (w31 pairs 17, 595, 597), and 108462 took in "A. Ruddy, Sen." (pair 584). My w31 check missed the suffix after a comma.
- **No split was applied to a live id.**

## 3. The forename fills, regenerated after the w32 merges

Main's `forename-fills.json` was stale after the w32 merges. `build-forename-fills.mjs --check` failed on main with **965 stale review decisions**: the merged records now fill those candidacies by the same-person rule.

- **964** of those automatic fills give the reviewed forename exactly.
- **1**, M. Beattie (Antrim CC 1939, Dunmurry, kept as printed), now fills as Mary, from the approved Beattie merge.

The 965 decisions were taken off `name-review-decisions.json`: resolved 532, kept 139. The fills were regenerated: layer 2 2,993, reviewed 532. `name-review.csv` gains 70 rows and loses 4, mostly "other-ward-only" leads that the merged records now raise.

## Gates

### Passed

- **Person rebuild:** PERSON IDS OK. No live id changed. The stamped candidacies are byte-for-byte main's, and the new veto blocked no join.
  - The re-stamp's churn was put back to main's bytes: 351 transient drop ids renumbered in `person_registry.json` and `person_id_merges.csv`, and line endings only in `alias_candidates.csv` and `person_id_corrections.csv`.
  - The branch's only person-data changes are the 5 kept-apart rows and `generation-mixes-kept.csv`.
- **Records check:** `tests/records/person-generations.test.mjs` passes against the stamped bundles. 34 mixes, all listed; none unlisted, none stale.
- **Unit tests:** name-suffixes, printed-names, person-name-parts, ni-local-round-status and losers-not-printed give 36 of 36.
- **Forename fills:** `build-forename-fills.mjs --check` exits 0 (filled 2,993; reviewed 532; stale 0). `npm run intake -- parity ni-local --step forename-fills` gives PARITY, 2 identical, 0 differing.
- **Architecture:** `check:architecture` is clean against the baseline. `check:dir-names` PASS: 465 (≤485, not re-pinned).
- **Types:** check:types packages, records, pipeline, shared, intake and ui pass. Pipeline needed bracket access on `nameParts` in the manifest.
- **Graph:** the semantic graph builds on its own: exit 0, 319,564 entities.

### Third rebuild, 30 Nov (build slot 2): failed because C: was full

- **Person step:** PERSON IDS OK.
- **records:build:** FAIL, "cannot rollback - no transaction is active". The SQLite write failed with C: at 811 MB free of 930 GB, and the person-page specs failed for the same reason. Nothing in the branch is at fault.
- This worktree's `tmp/` is 8.4 GB, almost all of it `tmp/records`, the build output.
- The next run needs space freed on C:.

### Earlier: held under the coordinator's build pause (out of memory, 29 Nov)

- **records:build:** the two full `npm run rebuild` runs both failed inside it. The graph step crashed with exit 3221226505 (0xC0000409), with only about 10 GB of 30 GB free. It is the same crash as main's publish, and the graph built cleanly when run alone.
- **Still to run after "RESUME BUILDS":**
  - `npm run rebuild`: the records build, the rest of records:check, check:fast, catalogue and browser;
  - the person-page specs: person-page, person-portraits, browse-record-pages, browse-records, browse-share-urls, browse-search-lists.

## Architecture rules

- **Rules touched:**
  - R2: one reader of generations (name-suffixes.mjs) for both name readers. The manifest and the records check use it too. Python reads its result from the bundles (`nameParts.suffix`) and does not copy it.
  - R6: the abbreviation table loses a list that the code module now owns. It is a small, tested parser vocabulary, like person-name-parts' titles.
  - R11: typedefs GenerationRow and GenerationMix; NameParts documented.
  - R12: pure and unit-tested (tests/unit/name-suffixes.test.mjs, 11 tests).
  - R13: no URL, id or v1 change. `nameParts.suffix` keeps its field; for other bodies it now holds the generation only, and honours move to `honours`, a field the contract already has.
- Exceptions added: none. Baseline entries added: none.
- R2 no copies: yes.
- R3 real seams, no new dependencies: yes.
- R4 one data door: yes.
- R8: n/a.
- R10: n/a (no interface text).
- R12 logic pure and tested: yes.
- Prototype deferrals (R14): none.
