# Landing notes: w49-people and w49-seanad

This branch holds both streams; land it once. Base: main 10a17506f5.

# w49-people

Owner's questions 46, 47, 56, 61 and 62 (approved 8 Dec 2026).

## What changes
- 25 person ids are retired, each with a redirect and a source in `person_id_confirmed_merges.csv`: 16 council records joined to their
  member (46); John Blair (two), Frank O'Kelly (two), Patrick Beegan and John Donnellan (47); James Augustine Duff and John Carson (56);
  Tony Bromell (61: 130634 into 158781, which holds his official ids).
- 18 new people. Seven are rows split off a record that held two people: James O'Kane (two), Beegan, Crawford, Johnston, Mitchell, and
  Edward McDonald of Carlow-Kilkenny 1927 (62). Eleven are Seanad candidates of 1960 and 1988.
- Ed McDonald of the 1988 Seanad by-election is joined to the Dún Laoghaire candidate of 1987 (109158).
- Followed the ids: `wikidata-persons.json` (Bromell), `display-names.csv` (four rows of retired ids removed), `forename-fills.json`,
  `name-review.csv`.
- Tests: `person-ids-w49.test.mjs` (new). `person-council-doubles-w48.test.mjs` no longer keeps the two John Blairs apart;
  `person-merges-splits-13nov.test.mjs` gives John Beirne 9 candidacies, not 7.

## At landing
1. The person ids in the branch were issued on top of main 10a17506f5. If main has issued ids since, run the persons step again: the new
   people may get other numbers.
2. Records build, catalogue (`people.json`), ledgers and sitemaps are not rebuilt here: the landing rebuild writes them.

## Architecture rules
- Rules touched: none (data and a unit test)
- Exceptions added: none; baseline entries added: none
- check:architecture: passes in check:stream; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (no page or API code)
- R8 cleanup beyond listeners: not touched
- R10 text keyed: not touched
- R12 logic pure and tested: yes
- Prototype deferrals (R14): none

# w49-seanad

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
2. 11 new people: C. Lloyd and E. O'Mahony (1960) and nine defeated candidates of 1988; their ids are in the registry of this branch.
   Eight defeated candidates of 1988 are joined to people on file, each with its source in the record.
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
