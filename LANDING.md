# w41-one-short: the 11 NI councils one held round short of passing (5 Dec 2026)

Branch `w41-one-short`, cut from main 484ebda32e. Worktree C:\Users\scomo\civgraph-w41-one-short. Nothing merged,
pushed, published or uploaded. Work folder: D:\civgraph-intake\wave41-2026-12-05\w41-one-short\ (ledger, detector
runs, per-round lists, images, scripts).

Owner approval used (5 Dec 2026, w41-one-short brief): research the one held round in each of the 11 councils the
w40-decisions stream left one round short, settle its flag on the decisions/ni-lift standard, and add the councils
that pass whole to `cleared`. Clogher RD left as it is. Standing approvals used: none.

## Commits
1. 6ef26eb3ab Data, registry `cleared` list (10 councils) and unit test.
2. (this commit) Samuel McGuinness keeps his published id, the registry browser slices and import maps regenerated,
   and the rebuild's outputs (see Checks).

## Per-council outcome
| Council | Held round (w40) | Flag | Outcome |
|---|---|---|---|
| armagh-county-council | 1924 Hockley | NAME-RARE Running | confirmed: Irish News 31 May 1924 p5 image, "J. Running (U.), 637" (same votes) -> cleared |
| armagh-urban-district-council | 1964 SW, NW | NAME-RARE Mackie, Lenny | confirmed on the cited BT 21 May 1964 p4 image -> cleared |
| cookstown-urban-district-council | 1964 | open review (defeated missing) | closed: all 24 on the returning officer's notice, Mid-Ulster Mail 23 May 1964 p10 (Sally 689, Smyrl 697); also 1923/1931/1958/1961 name flags (see below) read on the cited pages -> cleared |
| dromore-urban-district-council | 1955 | open review (ninth member) | STILL HELD: the ninth (Official Unionist) member is named in no source found |
| irvinestown-rural-district-council | 1927 | NAME-OCR/RARE Earls, NOT-ON-PAGE Hicks, Johnston | confirmed on the cited Northern Whig 7 May 1927 p2 image -> cleared |
| keady-urban-district-council | 1958 | NAME-RARE Frater | confirmed in the cited Armagh Guardian 30 May 1958 p2 ("William Frater 184") -> cleared |
| larne-rural-district-council | 1927 Cairncastle, Ardclinis | NOT-ON-PAGE | names/votes confirmed (BNL 4 Jun 1927 p8 image); NW link pointed at the wrong article (201 -> 204); note: Hunter, not Smyth, was the old member (FIXED); 1955 Templecorran review closed on the Larne Times notice -> cleared |
| londonderry-county-borough-council-aldermen | 1946 North | TABLE-SUMMARY Cooke | confirmed: Derry Journal notice "COOKE, THOMAS FITZPATRICK", BNL 3 Oct 1946 "Captain T. F. Cooke" -> cleared |
| londonderry-county-council | 1924 Garvagh | NAME-RARE Hilton | confirmed on the cited BNL 25 Apr 1924 p7 image -> cleared |
| lurgan-borough-council | 1949 | NAME-RARE Hancock | confirmed: BNL and Irish News 17 Jun 1949 ("W. D. Hancock, 3,200"); 1946 Dowey/Johnston confirmed on BNL 20 Sep 1946 image -> cleared |
| strabane-urban-district-council | 1923 East Ward | NAME-RARE McGuiness | FIXED: the page prints "Samuel M'Guin-ness" -> McGuinness; 1929/1936 name flags read on the cited pages (1936 nominations link added) -> cleared |

10 of 11 councils pass whole and are in `underReview.cleared`. Rounds: 1,113 of 1,249 pass in the final run.

### Why more rounds than one per council
Main moved after the w40 list: w41-council-parties (landed 4 Dec) added label-source links to many contests, so the
detector now compares names with those label pages and raised fresh NOT-ON-PAGE/TABLE-SUMMARY flags in other rounds
of these councils (Armagh CC 1946 Lurgan; Cookstown UD 1923, 1931, 1958, 1961; Lurgan BC 1946; Strabane UD 1929, 1936).
Each was read against its cited page (all false flags; two citation gaps linked). Larne RD 1955 Templecorran was an
open review under the full ledger set (see below).

### How the round list was produced (same rule, lift.py of w40)
`node scripts/check/rules/ni-council-quality.mjs --persons --ocr-roots <roots> --ranked-csv ... --reviewed <ledgers>`,
then `python D:/civgraph-intake/wave40-2026-12-04/decisions/ni-lift/lift.py <repo> <ranked.csv> <outdir>`.
- Ledgers: the 16 of FIXER-NOTES (8 batch4 fix-*, 7 wave19 council-audit incl. `ledger.csv`, w33) in chronological
  order, plus `ledger-w41-one-short.csv` (27 rows: 18 confirmed-ok, 8 fixed, 1 review). OCR roots: wave19's list plus
  this stream's INA page cache. Files: run-base/ (before), run-final/ (after), flags-ranked-*.csv.
- The w40 list cannot be reproduced exactly: its run evidently omitted wave19 `council-audit/ledger.csv` and read the
  ledgers in another order (Clogher 1967 Ballagh came out "not-reached" there, "review" here). See "For the owner".

## For the owner
- **Dromore UD 1955 stays held** (the only council of the 11 not cleared). The News-Letter report (21 May 1955 p6)
  names eight elected and says Official Unionists filled seven seats; the ninth is named nowhere found. Searched now
  (OCR of every article): Banbridge Chronicle 7 May-18 Jun 1955, Northern Whig 20-21 May, Belfast Telegraph 19-20 May,
  BNA article titles of these and the News-Letter 12 May-10 Jun 1955; earlier: INA BNL/Irish News Apr-May 1955. Would
  settle it: the council's minutes (PRONI) for its first meeting after the election.
- **Three councils cleared by w40 fail the rule on today's data with the full ledger set** (not changed here, outside
  the brief; Clogher RD left as instructed):
  - clogher-rural-district-council 1967 Ballagh: an open review in wave19's ledger (T. R. Barnett not in the cited
    Strabane Chronicle page text); w40's run read a batch4 "not-reached" after it.
  - belfast-county-borough-council-aldermen 1961 Duncairn: OMIT-OCR 0.42 (the cited page block also has "Kinahan").
  - downpatrick-urban-district-council 1932: NOT-ON-PAGE/TABLE-SUMMARY 0.18 (raised after w41-council-parties' links).
- Conversely, under the same full run ten more councils pass whole but are not cleared (outside the brief):
  ballymoney UD, belfast RD, donaghadee UD, down CC, east-down RD, londonderry CB, londonderry RD, newtownabbey UD,
  omagh UD, whitehead UD. A coordinator decision: which ledger set/order is the standard.
- Irvinestown RD's 75 Impartial Reporter (frame C) contests include the 1933 and 1936 rounds whose pages are not held
  (the same caveat as Clogher RD in w40); they pass on the archive sample.
- Small discrepancies left as the cited page has them (ledger notes): Hockley 1924 initials (Lurgan Mail "George M.
  Running", "D. C. Glass"; Irish News "J. Running", "David A. Glass"); Lurgan 1949 "Wm. G. Gordon" (Portadown News)
  vs "W. J. Gordon" (BNL, Irish News); Armagh UD 1964 labels: Mackie, McManus, O'Connor, Duggan, Toner, Dougan print
  "C.R." and are filed as Ratepayers' Association like the "R.A." candidates (existing modelling, noted in the file).
- **Live id changes: none.** The McGuiness -> McGuinness fix changed the 1923 row's identity key, and the first
  rebuild gave it a new person (173085), so published 134383 lost its page (records-check failed). The row's earlier
  key `Samuel McGuiness|Irish Labour` is now declared in data/elections/persons/label-blanked-identity-keys.csv
  (w41-one-short), so the row stays person 134383, now shown as Samuel McGuinness; cg:person:samuel-mcguiness-134383
  still answers, and samuel-mcguinness is added to the address ledgers for the same id.

## Merge steps
1. Merge after the data streams of wave 41 as the lander orders; conflicts likely only in the registry's `cleared`
   list (w41-site-small changes the note to lift round by round: keep both, the cleared bodies stay cleared) and in
   tests/unit/elections-app-limits.test.mjs (keep both sets of assertions), plus generated files (take main's, rebuild).
2. `CIVGRAPH_VOTES_DIR=C:/civgraph-data/votes CIVGRAPH_POLLS_DIR=C:/civgraph-data/polls npm run rebuild`; the person
   re-stamp must print PERSON IDS OK. If label-blanked-identity-keys.csv conflicts, keep both sides' rows.
3. Verify: armagh-county-council 1924, strabane-urban-district-council 1923 and larne-rural-district-council 1927
   have no under-review note; dromore-urban-district-council 1955 keeps it; the Strabane 1923 East Ward page shows
   Samuel McGuinness; Larne RD 1927 Cairncastle cites the Northern Whig article 204 and the News-Letter.

## Checks
- `npm run rebuild -- --no-browser` (slot-2, 5 Dec 06:40-07:10, C: 103 GB free at the start): every step ok, including
  persons (PERSON IDS OK; idHighWater 173072 -> 173088, transient ids only; person 134383 is Samuel McGuinness with
  the key `Samuel McGuiness|Irish Labour`), records, records-again and records-check (published addresses answer).
  check-fast then failed on registries/browser: the commit that added the 10 councils to `cleared` had not regenerated
  packages/registries/src/browser/election-groups.{json,data.mjs}. Ran `node packages/registries/src/browser/build.mjs`
  and `npm run build:import-maps` (4 import maps).
- check:fast after that: CHECKS OK (84 steps).
- check:architecture: clean against the baseline.
- Earlier runs: one stopped while C: was full; two failed records-check (134383) before the identity-key fix took
  effect (the second because the re-stamped registry already held 173085; the person files were reset to the branch
  commit and re-stamped).
- tmp/records/civgraph-records.reversed.sqlite deleted after the final rebuild (README Disk rule).

## Architecture rules
- Rules touched: R6 (data over code: the cleared councils are registry data in data/registries/election-bodies.json,
  read through the existing registry view; contest corrections are data files). No code changed.
- Exceptions added: none (no arch-ok markers); baseline entries added: none.
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes (none added)
- R4 one data door: yes (no new reads)
- R8 cleanup beyond listeners: n/a
- R10 text keyed: yes (no new interface text; registry `why` strings are data notes, as before)
- R12 logic pure and tested: yes (tests/unit/elections-app-limits.test.mjs extended)
- Prototype deferrals (R14): none
