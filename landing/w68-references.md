# w68-references: tools that collect the references printed in papers

Adds `scripts/ingest/references/` (Python, research only): splits notes and reference lists out of
extracted text, reads each reference, groups them into works, archive files and official papers, joins
them to reference lists from Crossref and OpenAlex, and lists what is not held. It reads private files
named in a settings file outside the repository and writes only to the work folder given to it.
Nothing it makes is committed, and nothing the site serves changes.

- Tests: `python -P -X utf8 scripts/ingest/references/references_test.py` (invented citations);
  `node --test tests/intake/ingest-plugins.test.mjs`.
- That second test has one failure of its own on the parent commit 6d9a6f5c27 (`explorer-ireland.mjs`
  not named in the census plugin); it is already mended on w66-pipeline.
- Publishing: nothing to upload or build.

## Architecture rules
- Rules touched: R1 (new folder inside the existing ingest unit, with its `plugin.mjs`), R15.
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes
- R3 real seams, no new dependencies: yes (Python standard library only)
- R4 one data door: yes (does not read or write site data)
- R8 cleanup beyond listeners (maps, workers, timers): not applicable
- R10 text keyed: not applicable (no page text)
- R12 logic pure and tested: yes for reading and grouping references; the joins and tables were checked on real data only
- New sources recorded in the holdings list: yes (the dataset itself)
- Prototype deferrals (R14): none
