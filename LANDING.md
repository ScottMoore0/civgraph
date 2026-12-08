# Landing notes: w49-seanad

Seanad counts from archived Oireachtas library scans (owner, 8 Dec 2026). Cut from main a1bc2bf51a.

## What changes
- `data/elections/seanad-certificates.json`: five more contests (31 in all): the University of Dublin by-elections filed under 1960-05-13
  and 1979-12-11 (returning officers' certificates), the by-election of 1988-12-19 (the official 1989 volume), and both university contests
  of 1993 (official 1993 volume). The five
  1993 panels gain their electorate, 965.
- `source-checked-fixes.json`: the same contests, batch `seanad-certificates-2026-12-07`. The two 1993 university records replace
  `ei-seanad-2026-11-29` ones.
- `scripts/ingest/seanad/certificates.py` (descriptions only) and `seanad-certificates.test.mjs` (31 contests).
- `label-blanked-identity-keys.csv`: one row (Jim Doolan, 1988): the name alone is ambiguous, as in 1996.

## At landing
1. If `source-checked-fixes.json` conflicts, take the other side, then run `python scripts/ingest/seanad/certificates.py`.
2. Person-id re-stamp and records build. 12 new people: C. Lloyd and E. O'Mahony (1960) and ten defeated candidates of 1988. Issue their
   ids again at landing. Seven candidates of 1988 are joined to people on file, each with its source in the record. No published id
   is redirected, lost or changed.
3. Contest arithmetic still reports 1993 Cultural and Educational (count 16), as before; the contest has a note.

## Date of the 1979 by-election
11 December 1979 stands. The certificate prints it as the date of the Minister's order, but the Belfast Telegraph of 12 December 1979
(p. 15) already reports the result. The record's reason says so.

## Holding
`E:\civgraph-sources\ie-seanad\w49-scans` (`manifest.json`): for the private master list. The 1993 volume prints home addresses, so it
stays private.

## Architecture rules
- Rules touched: none (data, and text in an existing ingest step)
- Exceptions added: none; baseline entries added: none
- check:architecture: passes in check:stream; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page or API code)
- R8 cleanup beyond listeners: not touched
- R10 text keyed: not touched (notes are data)
- R12 logic pure and tested: yes
- Prototype deferrals (R14): none
