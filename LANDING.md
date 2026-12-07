# Landing notes: w48-seanad-votes

Seanad general elections, votes and full counts (B10). Cut from main 473df64a39. One commit an election.

## What changes
- `data/elections/seanad-certificates.json`: 12 counts read from the returning officers' certificates.
- `source-checked-fixes.json`: batch `seanad-certificates-2026-12-07`, 12 records beside the other Seanad fills. Four replace
  `ei-seanad-2026-11-29` records (1993 Administrative, Cultural and Educational, Industrial and Commercial, Labour).
- `scripts/ingest/seanad/certificates.py` writes the records; plugin step `seanad/certificates`, parity entry proved.
- `tests/unit/seanad-certificates.test.mjs`.

## At landing
1. `source-checked-fixes.json` is also changed by w48-roi-1974-99. On a conflict take the other side, then run
   `python scripts/ingest/seanad/certificates.py`.
2. Person-id re-stamp and records build. 22 new people; the dry run gave them 173446-173467, which other streams also
   use, so they are issued at landing. No published id changes.
3. `check:stream` stops on `forename fills --check`: `name-review.csv` is out of date, as w48-roi-1974-99 found on main
   (7d4a6e7b61). Regenerate it after the merges.
4. Contest arithmetic reports 1993 Cultural and Educational (`stv-exclusion`, count 16). The certificate prints it so;
   the contest has a note. Six later panel counts are reported for the same rule.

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
