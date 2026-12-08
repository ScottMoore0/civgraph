# Landing notes: w48-seanad-votes

Seanad elections, votes and full counts (B10), and the official 1997 volume (owner, 8 Dec 2026). Cut from main 473df64a39.

## What changes
- `data/elections/seanad-certificates.json`: 26 contests: the returning officers' certificates, and the official result volumes
  for the five panels of 1989, all seven contests of 1997 and the by-elections of 23 Feb 1996 and 28 Jan 1997.
- `source-checked-fixes.json`: batch `seanad-certificates-2026-12-07`, 26 records beside the other Seanad fills. Eleven replace
  `ei-seanad-2026-11-29` records (1993 Administrative, Cultural and Educational, Industrial and Commercial, Labour; all seven of 1997).
- `scripts/ingest/seanad/certificates.py` writes the records; plugin step `seanad/certificates`, parity entry proved.
- `label-blanked-identity-keys.csv`: three rows (Frank O'Kelly, 1989; Jim Doolan and Terry Leyden, 1996 by-election): the name
  alone is ambiguous.
- `tests/unit/seanad-certificates.test.mjs`.

## At landing
1. `source-checked-fixes.json` is also changed by w48-roi-1974-99. On a conflict take the other side, then run
   `python scripts/ingest/seanad/certificates.py`.
2. Person-id re-stamp and records build. 47 new people; the dry run gave them ids from 173446, which other streams also
   use, so they are issued at landing. No published id changes.
3. `check:stream` stops on `forename fills --check`: `name-review.csv` is out of date, as w48-roi-1974-99 found on main
   (7d4a6e7b61). Regenerate it after the merges.
4. Contest arithmetic reports 1993 Cultural and Educational (count 16) and 1989 Administrative (count 11) as
   `stv-exclusion`. The sources print them so (the sub-panel minimum); both contests have a note. Six later panel counts are reported for the same rule.

## Holding
`E:\civgraph-sources\ie-seanad` (13 files, `manifest.json`): for the private master list. The result volumes print candidates'
home addresses, so the scans stay private.

## Architecture rules
- Rules touched: none beyond a new ingest step in an existing plugin
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (uses `check_sheet` from official_counts.py)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page or API code)
- R8 cleanup beyond listeners: not touched
- R10 text keyed: not touched (notes are data)
- R12 logic pure and tested: yes
- Prototype deferrals (R14): none

## Don't join without more evidence
Giving the 1989 candidates Joseph Lennon (ie:12362) and Frank O'Kelly (ei:3509) the ids on file makes the persons step
merge two published people each (158692 into 131678; the people of ei:3509 and ei:4252). Both are left as new people.
