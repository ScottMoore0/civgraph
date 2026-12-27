# References printed in academic papers

Reads the text already extracted from a private set of papers and lists every reference it can find: reference lists,
footnotes, endnotes, and the archive files, parliamentary papers, debates, newspapers, censuses and Acts they name. The
result is private working data for finding sources. Nothing here writes to the site's data (`plugin.mjs`: research only).

| Step | File |
|---|---|
| 1. Text into notes and list entries | `split.py` |
| 2. A note into citations, with a guess at author, year and title | `parse.py`, `rescue.py` |
| 3. Archive files, official papers and newspapers, in one normal form each | `classes.py` |
| 4. All papers, in three shares | `extract.py` |
| 5. Works, what is held, PRONI check, parliamentary papers | `build.py`, `held.py`, `refs_norm.py`, `scope.py` |
| 6. Join to the Crossref and OpenAlex lists of the same papers | `join.py` |
| 7. Exact titles in the Open Library works file | `openlib.py` |
| 8. Tables, proposed leads and counts | `tables.py`, `accuracy.py` |

`run.sh <work folder> <prefix>` runs all of it in a folder on a fast disk; its head says what the folder must hold.
Inputs that stay private are named in a JSON file, whose place is given by `REFERENCES_SETTINGS` (`settings.py`,
`held.py`). Without one, the steps that need them are left out.

What the fields mean:

- the reference is kept as printed; author, year and title are a guess;
- an archive number is `certain`, `likely` (the archive was not named beside it, or the number was joined over a space
  or comma), `possible`, or `doubtful` (digits run together in the text);
- works are merged only on a DOI, or on the same normal title, year and first author.

Test: `python scripts/ingest/references/references_test.py`. Its citations are invented.
