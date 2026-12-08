# Landing w49-roi-2

Owner approval of 8 Dec 2026, question 49. 49a: the 32 entries of the 1979 local elections that were not contests are removed. 49b: Galway Borough 1979 (Galway No 1, No 2, No 3) is filled, with every count. 49c (1974) is research only: D:/civgraph-intake/wave49-2026-12-08/reports/w49-roi-2.md

## Steps

1. Merge `w49-roi-2`. Likely conflicts: source-checked-fixes.json (new records at the end of the file and one new batch line) and person_id_confirmed_merges.csv (two rows at the end): keep both sides.
2. Persons step. Expect PERSON IDS OK, 14 new ids, no id retired and no redirect lost (check:stream compared with the last published database). The numbers below are from this branch alone and will differ after w49-people; check the names:
   - Galway No 1: Noel Heaney 173986, Anna McHugh 173987, Billy Dillon 173988, Joe Fox 173984
   - Galway No 2: Jimmy Horan 173983, Mairead Mullan 173999, Mary Keogh 174000
   - Galway No 3: Gerry Molloy 173989, Walter Regan 173990, Mary Bennett 173991, Pat McNamara 173985, Tom Monaghan 173992, Mary Rodgers 173994, Gerry Jordan 173995
3. The two new rows of person_id_confirmed_merges.csv are "Redirect only": 173979 to Michael Leahy 118211 and 173978 to Henry O'Connor 118847. Both redirects are already published; without the rows the step drops them.
4. Mary Byrne's 1979 row (Galway No 2) has no source id on purpose. With ie:9485 the step merged published person 156019 (1967) into 138500 (1985), which nobody has confirmed, and stopped.
5. Take a build slot and run `npm run rebuild -- --landing`. Then check that the 1979 local elections read "152 LEAs" (they read "results for 149 of 184 LEAs"), and that Galway City Council has 12 members for 1979 in the council tables.
6. Addresses: none of the 32 removed entries is in published-graph-ids.json, so none had a page and no redirect is needed. Three new pages: ireland-local-1979-06-07-galway-no-1, -2 and -3.
7. No R2 upload is needed for this branch alone. Publishing needs the owner's yes.

## Architecture rules
- Rules touched: R6 (data only: source files, fixes, count files); R13 (no published address or id removed; two published redirects kept)
- Exceptions added: none; baseline entries added: none
- check:architecture: passed in check:stream; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (no page code changed)
- R10 text keyed: yes (no interface text added)
- R12 logic pure and tested: yes (roi-local-counts.test.mjs, elections-app-bodies-model.test.mjs)
- New sources recorded in the holdings list: not yet. The Galway Advertiser's own archive (archive.advertiser.ie) is new; the list is private and was read only here
- Prototype deferrals (R14): none
