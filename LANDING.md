# w64-yearbooks: office-holders from six reference books

Owner approvals of 23 December 2026: council heads, committee chairs and vice-chairs, council chief executives; facts from the books in full; permanent secretaries, judges and church leaders.

## What it adds
- Councils (Northern Ireland Yearbook 2003, 2004, 2008): 531 tenures, 191 offices, 34 people (909001-909034).
- Everything else in those books, with the Ulster Year Book 1960-62 and 1973 and the Irish Almanac 1997-99: 1,255 tenures of 475 offices (399 new), 490 people (910001-910490). One preparation for all the books, so a person in two of them is one person.
- New kinds: institution church; offices church-leader, department-head, chief-executive, party-officer (and the three council kinds).
- Browse's offices list leaves the 130 council committees behind a button. A council's control page links to its offices.

## Left out, each with its reason
- 25 council rows (yearbooks-left-out.csv) and 132 others (books-offices-held.csv), in D:/civgraph-intake/wave61-2026-12-22/yearbooks. The largest groups: below the head of a body (undecided), and people who match on one fact besides the name.
- 8 ministers' terms are left to w64-papers, which holds them with its articles. The two disagree on when Andrews gave way to Brooke in 1943: 28 April in the almanac, 1 May in the article.
- The Green Party in Northern Ireland's leaders of 2002-04: the owner decided on 15 December that no second institution stands for the party.

## For the owner
21 drafts in data/owner-wording.json block a publish until approved.

## Architecture rules
- Rules touched: R6 (new kinds and roles in the schemas and the generated types), R10, R11, R12, R13 (additions only)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): none needed
- R10 text keyed: yes (Irish and Ulster-Scots are not drafted)
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: yes (three entries for the six books, 23 Dec 2026)
- Prototype deferrals (R14): none
