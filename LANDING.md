# Landing notes: w49-seanad

Seanad counts from archived Oireachtas library scans (owner, 8 Dec 2026). Cut from main a1bc2bf51a.

## What changes
- `data/elections/seanad-certificates.json`: four more contests (30 in all): the University of Dublin by-elections filed under 1960-05-13
  and 1979-12-11 (returning officers' certificates), and both university contests of 1993 (official result volume). The five
  1993 panels gain their electorate, 965.
- `source-checked-fixes.json`: the same contests, batch `seanad-certificates-2026-12-07`. The two 1993 university records replace
  `ei-seanad-2026-11-29` ones.
- `scripts/ingest/seanad/certificates.py` (descriptions only) and `tests/unit/seanad-certificates.test.mjs` (30 contests).

## At landing
1. If `source-checked-fixes.json` conflicts, take the other side, then run `python scripts/ingest/seanad/certificates.py`.
2. Person-id re-stamp and records build. Two new people (C. Lloyd and E. O'Mahony, 1960), given 173983 and 173984 in the dry run:
   issue them again at landing. `check:stream` compared with the published database: 2 new ids, none redirected, lost or changed.
3. Contest arithmetic still reports 1993 Cultural and Educational (count 16), as before; the contest has a note.

## Open question
The 1979 by-election is filed under 11 December 1979, the start of Catherine McGuinness's membership in the Houses' data. The
certificate gives that as the date of the Minister's order; it is stamped for the Dáil's order paper of 20 February 1980. The date
and the published address are left as they are; the record's reason says this.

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
