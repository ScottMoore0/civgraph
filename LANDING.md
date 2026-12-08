# w49-people: home addresses out of the person evidence text

Only the address work is committed (two commits). The owner-approved merges and splits (questions 46 and 47) wait for his
answer on two people; their inputs are not in this commit.

- `person_id_confirmed_merges.csv` (115 rows), `person_id_merges.csv` (112, the same text repeated) and
  `person_id_kept_apart.csv` (17): home addresses replaced in the evidence columns. No id, key, name,
  year or other column changed, and no row added, removed or moved.
- `tests/unit/person-evidence-no-addresses.test.mjs`: a house number and street in those columns fails.
  It can't catch a street or a house name alone.
- The persons step was not run. It writes `person_id_merges.csv` again from the confirmed file, which
  is now clean.
- The records database keeps the merge rows' text (`person_merges.meta`), so the next publish changes
  about 115 rows there.
- Git history still holds the old text.
- Rows that name a townland as a home are unchanged: the owner has not decided on those.

Second commit (coordinator's follow-up, 8 Dec 2026):
- 17 result files under `data/elections-source`: streets and house names out of the notes and checks,
  and out of three printed names the site shows (`Name_As_Printed`: Dungannon Urban 1955 West Ward,
  Lurgan Borough 1949 councillors, Portrush Urban 1952). No id, name key, party or figure changed.
- `data/database/spn-verified.json`: the 13 `residence` and 6 `agentAddress` fields removed (nothing
  reads them); its notes and `docs/review/SPN-OCR-PROVENANCE.md` no longer print an address.
- Three tests no longer print a street. PEA-03 holds the council results' notes and printed names to
  the house-number-and-street pattern.
- The live pages change with the next publish, which must rebuild the records from these files.

## Architecture rules
- Rules touched: none (data text and one test)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (the test uses the loader's parseCsv)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners: not touched
- R10 text keyed: not touched
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: none used
- Prototype deferrals (R14): none
