# w49-people: home addresses out of the person evidence text

Only this job is committed. The owner-approved merges and splits (questions 46 and 47) wait for his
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
