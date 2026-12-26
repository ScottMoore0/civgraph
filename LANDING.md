# w68-offices: bishops, high sheriffs, and officials' dates of birth

Owner approvals of 26 December 2026: bishops and High Sheriffs ("Yeah why not. Go for it"), the Dictionary of Irish Biography's life dates ("I approve"), and full dates of birth for officials ("Show dates of birth").

## What it adds
- Bishops, 1981 directory and 1973 Who's Who: 78 terms, 64 new people. High Sheriffs of Northern Ireland counties after 1946: 12 terms, 7 new people.
- Bishops, Dictionary of Irish Biography: 239 terms of 81 sees (46 new), 144 new people.
- Limerick from 1197: 1,201 terms (643 bailiffs, 479 sheriffs, 79 high sheriffs), 1,116 new people.
- Life dates: reference-dates.json goes from 540 people to 1,409. Registered office-holders with a date of birth: 44 to 609, of 5,456.
- 13 registered office-holders joined to people already held, two facts besides the name each (person_id_confirmed_merges.csv).
- Thomas Clutterbuck's and Walter Carey's Irish seats end at their deaths, not in 1760.

## Joined branches
- w65-directory-whoswho: all of it. w65-potter-boundary: the mayors part only; its other parts still have to be landed.
- w66-pipeline as it stood at 61dcbbfce6. It has moved on since, so merge it again before landing.

## Before and at landing
- Rebuild the person registry. Until then check:facts fails with 1,639 lines, all of them about the registry: 1,625 new people not in it, and 14 people joined to others still in it.
- Combine the almanac's duplicates of the Limerick mayors Leddin and Harrington at that rebuild.
- Do not run `import_heads_of_government.py --write` again: it drops citations added later.

## For the owner
- The w68 drafts in data/owner-wording.json block a publish until approved.
- 194 rows for the disagreement log are proposed, not entered.

## Architecture rules
- Rules touched: R6 (new offices by data, no new kind of record), R10 (reader-facing words are drafts in owner-wording.json), R11 and R12 (importers as plugin steps with tests), R13 (additions; the ids that go are redirected)
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (the two importers were extended, not copied; `referenceDate` moved to scripts/lib and is imported from there)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): none needed
- R10 text keyed: no new interface text; source notes await the owner
- R12 logic pure and tested: yes
- New sources recorded in the holdings list: no; a row for Potter (2007) is proposed
- Prototype deferrals (R14): none
