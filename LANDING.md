# Landing w49-roi

Owner approvals of 8 Dec 2026. Question 20: the 40 Dublin county areas of 1985 and 1991 are filed under Dublin County Council (19c3ad6f67). Question 34: the 1999 local government referendum is filed under 11 June (77b1c85ff6).
Question 49 (the 35 empty entries of 1979) is research only: see the report, D:/civgraph-intake/wave49-2026-12-08/reports/w49-roi.md

## Steps

1. Merge `w49-roi`. Likely conflicts: web-checked-sources.json, sitemap-lastmod.tsv, sitemaps. After each later merge, search for `1999-06-10-recognition-for-local-government`: it should be left only in packages/core/src (two redirect tables), the tests, published-graph-ids.json, and the built catalogue.json until the rebuild.
2. Persons: no person id should change. The councils' "area" in the persons step is "dublin" before and after. check:stream skipped its comparison with the published ids because a publish was running: run it again, or read the landing audit.
3. Take a build slot and run `npm run rebuild -- --landing`. It also rewrites the catalogue, the Elections page's import map (a served module changed) and the council tables.
4. In the rebuilt control table, check `ireland-local-dublin-county-council`: 36 seats in 1979, 78 in 1985 and in 1991, with three successors.
5. No R2 upload is needed for this branch alone. Publishing needs the owner's yes.

## Architecture rules
- Rules touched: R6 (the change of size and the division of Dublin County Council are data, data/elections/irish-council-changes.json, not code); R13 (old addresses and keys of the referendum answer: tests/functions/election-date-renames.test.mjs, tests/unit/url-compat.test.mjs; no page address holds a council's name)
- Exceptions added: none; baseline entries added: none
- check:architecture: passed in check:stream; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes
- R4 one data door: yes
- R8 cleanup beyond listeners (maps, workers, timers): yes (no page code changed)
- R10 text keyed: yes (no interface text added)
- R12 logic pure and tested: yes (tests/unit/elections-app-bodies-model.test.mjs)
- New sources recorded in the holdings list: none used
- Prototype deferrals (R14): none
