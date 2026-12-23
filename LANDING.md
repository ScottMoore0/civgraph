# w64-yearbooks: council office-holders from the Northern Ireland Yearbooks

Owner approvals of 23 December 2026: the 166 clearest entries, the committee chairs and vice-chairs, and the council chief executives. No other council officers.

## What it adds
- 531 tenures from the yearbooks of 2003, 2004 and 2008: 148 council heads and deputies, 18 members the last election did not elect, 331 committee chairs and vice-chairs, 34 chief executives. All say "in post by" a year; none has a start or an end.
- 2 institutions (Banbridge and Moyle councils), 191 offices (130 of them committees), 34 people known only as chief executives (909001-909034).
- 25 rows left out: 15 committee entries (14 with an uncertain person, 1 unreadable committee name), 5 heads (4 uncertain, 1 "No Deputy"), 5 chief executive rows (3 for Rodney Connor, probably 17853, who needs a source; a two-name entry; a vacancy).
- Browse's offices list leaves the committees behind a button. A council's control page links to its offices.

## State
- NOT rebuilt. The person re-stamp was started and stopped on 23 December to leave the PC to w63-combined; its half-written output was put back. `check:facts` fails until it runs, because the 34 new people are not in person_registry.json yet.
- Before landing: merge w63-combined's final tip, run the rebuild (it re-stamps person ids), then the suites, the browser spec council-offices.spec.cjs and the screenshots.
- No published person id is changed by hand. The re-stamp's own report has still to be read.

## For the owner
Nine drafts are registered in data/owner-wording.json and block a publish until approved: three date notes, the member note, a heading, and four texts of the offices list. The table labels (Posts, Committees, Office, Committee, Records, Years) are new too.

## Architecture rules
- Rules touched: R6 (the new office kinds and tenure roles are in the schemas and the generated types), R10, R11, R12, R13 (additions only)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): none needed
- R10 text keyed: yes (Irish and Ulster-Scots are not drafted)
- R12 logic pure and tested: yes; the browser spec is written but not yet run
- New sources recorded in the holdings list: not yet (the three yearbooks)
- Prototype deferrals (R14): none
