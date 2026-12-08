# LANDING: w49-labels

Branch `w49-labels`, from main 10a17506f5. Report: `D:/civgraph-intake/wave49-2026-12-08/reports/w49-labels.md`.
Approval: the owner, 8 Dec 2026 (questions 24, 39, 40, 41, 42 and 43).

## What lands
- 24: Armagh County Council, 1 June 1967: Frank Hayes's contest is Drumcree, not Killyman. The old address and its source page redirect (`RETIRED_CONTEST_SLUGS`); the old graph id resolves through the same list at the rebuild. Weir stays at Killyman, Armagh Rural, with a new citation.
- 39: Dublin University: the electorate 2,438 removed from both 1875 by-elections, with a note; a note on 1874's 1,700. The "Kept as printed" entry of `contest-arithmetic-allowlist.json` is removed: with no electorate the contest no longer fails that rule.
- 40: Dungannon Rural 1958: McNally, Hughes and O'Donnell are Independent Labour.
- 41: Newry No. 2 Rural 1952: Regan and McEnteggart Irish Labour (one rule, new evidence), Cartmill UUP, McGeeney Nationalist Party.
- 43: Warrenpoint 1949: Barry is Irish Labour (replaces the decision of 5 Dec). Limavady 1961: Morrison's Independent label, already shown through `source-checked-fixes.json`, is now in the source file too. Notes for Kilkeel 1946 and Castlewellan 1927. Larne 1964: William McKnight is also found as Harry McKnight.
- Code: `scripts/lib/person-reference-names.mjs` (new, tested) lists a familiar name as another name, not as a formal one; Browse search reads it.

## Held for the owner
- Peter Malachy Morris, Moybane 1952: Nationalist Party, printed "N." (Frontier Sentinel, 14 June 1952, p. 3). The label makes the persons step merge published person 137351 (1958) into 137350 (1952, 1955). Label and key left as they were.
- Two other likely merges, not made: F. H. Hayes 136551 and Frank Hayes 136598; William M'Knight 140180 and William McKnight 149184.

## The lander must run
- `npm run rebuild -- --landing`, once, after merging this branch and w49-people: the persons step has to run on the joined ledgers. If it stops on someone, stop.
- `label-blanked-identity-keys.csv` is changed by both branches: keep both sets of rows (six here, marked `w49-labels`).
- The rebuild rewrites the sitemaps. Until then one test fails: "every retired contest slug is gone from the sitemap and every target is in it" (`election-slug-aliases.test.mjs`).

## Checks
- check:stream: PERSON IDS OK; 38,103 published persons before and after; 0 of the 332 candidacies in the touched elections change person. Seat sums, contest arithmetic, NI council years and forename fills pass. test:unit: 2,723 pass, 1 fails (the sitemap test above).
- Not run: the rebuild, left to the lander.
- No uploads to R2.

## Architecture rules
- Rules touched: R13 (one contest address changes, with a redirect), R12 (new pure function, tested)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (none used)
- R10 text keyed: yes (no new interface text; the name is data)
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: none used
- Prototype deferrals (R14): none
