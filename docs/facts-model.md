# The facts model: offices, tenures, party events and affiliation

> **Status: current, 2026-11-06.** Model, schemas, validator and the first load (Elliott & Flackes, 1999) are on branch `facts-model`; the D1 tables below are a proposal for the `restructure` loader and are not built yet.

Civgraph's records were elections, candidacies, parties and people. This adds three kinds of fact the elections cannot carry:

1. **Offices and tenures.** Who held which office, from when to when, how the tenure began and ended.
2. **Party lifecycle and internal contests.** When a party was founded, renamed, split or wound up, and the ballots its own members held (leadership elections, nomination contests).
3. **Affiliation over time.** A person's party, independence or whip as dated intervals.

Every fact carries a citation in the repository's shape (`data/elections/web-checked-sources.json`). A book cites its page. Nothing is copied from a source's text. A date the source does not give is `null`, and every date records its precision (`year`, `month` or `day`). A committee is one office (kind `council-committee`), and a tenure of it has the `role` held: chair, vice-chair, deputy chair or co-chair. A citation's `note` is a working note; a `readerNote` is shown after it on the person and office pages and is a sentence the owner approves (`data/owner-wording.json`). Where a source shows only that a person was in post by a date, and not when they began, a tenure or honour has `start: null` and `startBy` (the person page reads "in post by …"); its id ends `by-<date>`.

## Files (the source of truth, in git)

| File | Holds | Schema |
|---|---|---|
| `data/offices/offices.json` | institutions, and the offices in them | `data/schemas/offices.schema.json` |
| `data/offices/tenures/*.json` | tenures, one file per group of institutions | `data/schemas/tenures.schema.json` |
| `data/elections/parties/party-events.json` | dated party events | `data/schemas/party-events.schema.json` |
| `data/elections/persons/affiliations.json` | affiliation intervals | `data/schemas/affiliations.schema.json` |
| `data/elections/persons/non-candidate-persons.json` | people who never stood (NIO ministers, civil servants, party officers) | `data/schemas/non-candidate-persons.schema.json` |
| `data/elections/persons/honours.json` | peerages, knighthoods, the Privy Council, lieutenancies, public appointments, and seats in appointed or indirectly chosen bodies (the NI Senate, Seanad Éireann, the nominated European Parliament) | `data/schemas/honours.schema.json` |
| `data/elections/parties/party-strength.json` | the seats each party held in a body (or one council, or the Northern Ireland seats in the Commons) on a date, as a cited table printed them, each table checked against a second record of the date (`check`; `note`, shown with the table, says where that check is limited). Shown on the Elections app's body pages and council control pages (`site/apps/elections/views/party-strength.js`, through the browser slice `packages/registries/src/browser/party-strength.json`) | `data/schemas/party-strength.schema.json` |
| `data/offices/body-facts.json` | dated figures and facts about a council, as a cited source prints them: members, burgesses, freemen, electors, revenue, expenditure, debt, and who the source says controlled it (`kind`). `body` is an institution of `offices.json`, or the Irish House of Commons office of a borough that had no corporation; `when` stands for a date the source does not give; money keeps the printed text beside its pounds, shillings and pence. Shown on `/pages/boroughs-1835` | `data/schemas/body-facts.schema.json` |
| `data/elections-source/data/elections/<party>-leadership/…` | internal contests, as ordinary contest files | the elections format |

Citations share `data/schemas/citation.schema.json`. `npm run check:facts` (`scripts/check/rules/facts-model.mjs`) runs the schemas and the rules a schema cannot state:

- every id is unique;
- every person, party, office and contest reference resolves;
- a date's precision is the one it carries, and a start comes before its end;
- registered people stay in their id block, share no official id with a candidate, and are in `person_registry.json`;
- a `-leadership`, `-nomination` or `-ballot` body is declared `party-internal`.
- a party-strength snapshot's id is `body:date` (or `body:council:date`, `body:area:date`), its body and council exist, and its seats with its vacancies add up to its total.
- a fact about a council is `body:kind:date`, its body and source exist, it has a date or says when it holds, and definite and indefinite members add up to the total.

The shared loader and rules are in `scripts/lib/facts-model.mjs`. The tests are in `tests/facts/` (`npm run test:facts`).

**Jurisdictions.** The schema's values are `northern-ireland`, `ireland`, `united-kingdom` and `europe`; `ireland` is both pre-partition Ireland and the state. An institution has one `jurisdiction`, which its offices take unless they name another. A party organised on both sides of the border (owner, 13 Dec 2026) also has `jurisdictions`: dated periods `{jurisdiction, from, until?, note?, citations?}`, from its founding and open while it is active, each with a citation or a note. A `northern-ireland` period starts at partition (3 May 1921, `PARTITION_DATE` in `packages/registries/src/election-bodies.mjs`) at the earliest. `checkOffices` (`packages/registries/src/offices.mjs`) holds every tenure of such an institution's office within a period of the office's own jurisdiction; dates of different precision are compared on the part both give. An institution without periods keeps the old rule: its offices share its jurisdiction. The periods are written by the Elliott & Flackes step (`ef_offices.py`, `PARTY_JURISDICTION_PERIODS`), which writes every institution that has them, with or without offices. Sinn Féin is one institution, `party-sinn-fein`: Ireland from 1905, Northern Ireland from partition; its Dáil front bench offices are `ireland`. Fianna Fáil (owner, 15 Dec 2026) is `ireland` from 16 May 1926 and `northern-ireland` from 10 December 2007, when it was registered there. The Green Party (Ireland), `party-green-ie`, is `ireland` from December 1981 and `northern-ireland` from 2006, when the Green Party in Northern Ireland became a region of it; the periods are in the same table, and `import_journal_offices.py`, which owns that institution, writes them. Before 2006 that party stood alone, and a period from 12 February 1990 to 2006 says so (w68-gaps, 26 Dec 2026), so that its leaders can be listed on the one Green Party page; a tenure may run across two periods of one jurisdiction that join.

### Ids

- An **office** id is a permanent slug (`uup-leader`, `secretary-of-state-ni`, `lord-mayor-belfast`). A renamed office keeps its id and gains a `nameHistory` entry.
- A **tenure** id is `<office>:<person>:<start>`, or `<office>:<person>:to-<end>` where only the end is known.
- A **party event** id is `<party>:<type>:<date>`.
- **Party** ids are `data/elections/parties/party_registry.json` ids, not Browse label slugs. Browse maps one to the other through the party's labels (`browsePartySlugResolver`).
- **Person** ids are `person_registry.json` ids. People who never stood are registered in `non-candidate-persons.json`, in a block of their own (900001–999999) that candidate ids never reach. `scripts/ingest/persons/build_person_registry_v2.py` appends them with `keyedBy: "registered"`, after the candidate entities, so adding one renumbers nothing.
  - `apply_person_ids_v2.py`, `merge_person_ids.py` and `audit_person_ids.py` ignore them: no candidacy is ever stamped with a registered id, and no merge is made by name.
  - A registered person later found among the candidates is merged into the candidate record by hand, never registered twice; the validator fails if the two share an official id.

## Internal contests reuse the elections machinery

A leadership or nomination ballot is an ordinary election whose electorate is a party body.

- **Body.** Each party's ballots form a body with a slug of its own: `uup-leadership`, `fianna-fail-leadership`, `fianna-fail-presidential-nomination`. Its entry in `elections_index.json` carries `"bodyType": "party-internal"` and the `partyId`.
- **Contest.** The "constituency" is the electorate (`Ulster Unionist Council`, `Fianna Fáil Parliamentary Party`).
- **Ballots.** Each ballot is its own contest (`… (first ballot)`, `… (second ballot)`): a later ballot is a fresh vote, not a transfer. Each is counted `fptp`, and a ballot that chose nobody has 0 seats.
- **Pipeline.** `scripts/build/build-test2-election-manifest.mjs` gives party-internal bodies no map (results only) and `scripts/lib/election-names.mjs` titles them ("September 1995 Ulster Unionist Party leadership election", never a by-election). Results tables, Browse election pages, provenance and person ids then work as for any election.
- **Identity.** Candidates carry the ids their other candidacies carry: `Candidate_Id` for Northern Ireland records, `ei_candidate_id` for ElectionsIreland ones. The person-id rebuild therefore stamps the existing person; no candidacy elsewhere changed.
- **Link to the office.** A tenure that began with a contest names it (`contest: "uup-leadership__1995-09-08"`).
- **Ballots on a proposal** (added 1 Dec 2026, w36-hiv-research): a party's members' vote on a proposal rather than a candidate, such as the Fianna Fáil, Fine Gael and Green Party ballots on the programme for government of June 2020. The same model, with two additions:
  - the body's slug ends `-ballot` (`fianna-fail-programme-for-government-ballot`), which `isPartyInternalBody` and `check:facts` read as party-internal, like `-leadership` and `-nomination`;
  - its date entry in `elections_index.json` carries `"contestType": "referendum"`, and the contest's rows are the options (`Yes`, `No`, with `Party_Name` the same), so it is counted as a referendum is (voting system `ordinal`) and the person-id build, Browse's people and the Elections app treat the options as options, never as people. The carried option has the status `Elected`. A ballot whose party published percentages only (Fine Gael's weighted electoral college) has no vote figures; its note gives the percentages.

## Browse

- **Person pages:**
  - **Offices**: tenures, linked to office pages, with how each began and ended, cited;
  - **Affiliation timeline**: each interval, and the candidacies inside it that carried a different label. Both are shown; neither overwrites the other.
  - Registered non-candidates get a person record with no contests.
- **Party pages** (`scripts/build/build-party-profiles.mjs`):
  - **Leaders and officers** from tenures;
  - party events in the **Timeline**;
  - **Subsidiary of** and **Subsidiaries**: the parties registry's `subsidiaryOf` and its derived inverse (data/elections/parties/README.md, "Subsidiaries");
  - **Internal contests** with their ballots.
- **Office pages:** `/browse/offices/<id>` (`scripts/build/build-office-pages.mjs`, `functions/browse/offices/`) lists the holders.

## Proposed D1 tables (for the `restructure` loader)

These follow the conventions of `DESIGN.md` §2.2: a natural key, `ord` where source order matters, `row_hash`, and residual JSON in `meta`. Citations go in the general `citations` table with new `subject_type` values, so a fact's sources are one indexed lookup like a contest's.

```sql
CREATE TABLE institutions (institution_id TEXT PRIMARY KEY, name TEXT NOT NULL,
  kind TEXT NOT NULL,                      -- government|legislature|council|party|civil-service|public-body|head-of-state|church
  jurisdiction TEXT NOT NULL, party_id TEXT, body_slug TEXT, ord INTEGER, row_hash TEXT NOT NULL);

CREATE TABLE offices (office_id TEXT PRIMARY KEY, name TEXT NOT NULL,
  institution_id TEXT NOT NULL REFERENCES institutions, jurisdiction TEXT NOT NULL,
  kind TEXT NOT NULL, party_id TEXT,
  start TEXT, start_precision TEXT, end TEXT, end_precision TEXT,
  note TEXT, ord INTEGER, row_hash TEXT NOT NULL);
CREATE INDEX offices_party ON offices(party_id, office_id);

CREATE TABLE office_names (office_id TEXT NOT NULL, ord INTEGER NOT NULL, name TEXT NOT NULL,
  valid_from TEXT, valid_until TEXT, note TEXT, PRIMARY KEY (office_id, ord));

CREATE TABLE tenures (tenure_id TEXT PRIMARY KEY, person_id TEXT NOT NULL, office_id TEXT NOT NULL REFERENCES offices,
  start TEXT, start_precision TEXT, end TEXT, end_precision TEXT,
  began TEXT,                              -- elected|appointed|co-opted|acting|by-succession
  ended TEXT,                              -- resigned|dismissed|died|term-ended|defeated|office-abolished
  predecessor_id TEXT, successor_id TEXT,
  contest_key TEXT,                        -- elections.key of the internal contest it began with
  note TEXT, matched_by TEXT, source_file TEXT, row_hash TEXT NOT NULL);
CREATE INDEX tenures_person ON tenures(person_id, start, tenure_id);
CREATE INDEX tenures_office ON tenures(office_id, start, tenure_id);

-- DESIGN.md already proposes party_events from party-lineage.json; this widens it so both
-- files load into it (lineage rows keep their text in `text`, facts-model rows have none).
CREATE TABLE party_events (event_id TEXT PRIMARY KEY, party_id TEXT NOT NULL, date TEXT NOT NULL,
  precision TEXT NOT NULL,                 -- year|month|day
  kind TEXT NOT NULL,                      -- founded|dissolved|renamed|merged-into|split-from|split|began-organising-in-ni|...
  text TEXT, basis TEXT, note TEXT, origin TEXT NOT NULL, -- 'party-events' | 'party-lineage'
  ord INTEGER, row_hash TEXT NOT NULL);
CREATE INDEX party_events_party ON party_events(party_id, date, event_id);
CREATE TABLE party_event_parties (event_id TEXT NOT NULL, party_id TEXT NOT NULL, relation TEXT NOT NULL,
  PRIMARY KEY (event_id, party_id, relation));
CREATE TABLE party_event_persons (event_id TEXT NOT NULL, person_id TEXT NOT NULL, role TEXT NOT NULL,
  PRIMARY KEY (event_id, person_id, role));

CREATE TABLE affiliations (affiliation_id TEXT PRIMARY KEY, person_id TEXT NOT NULL,
  party_id TEXT, label TEXT,               -- label only where the group has no registry party
  kind TEXT NOT NULL,                      -- party|independent|group|whip
  start TEXT, start_precision TEXT, start_event TEXT,
  end TEXT, end_precision TEXT, end_event TEXT,
  note TEXT, matched_by TEXT, row_hash TEXT NOT NULL);
CREATE INDEX affiliations_person ON affiliations(person_id, start, affiliation_id);
CREATE INDEX affiliations_party ON affiliations(party_id, start, affiliation_id);
```

**Citations.** Each fact's citations load into `citations` with `subject_type` `'office'`, `'tenure'`, `'party_event'` or `'affiliation'`, `subject_key` the fact's id and `ord` its position. The columns:

- `kind 'book'`, `page`, `title`, `publisher` (`url` NULL);
- `origin 'facts-model'`;
- `document` the extraction fact id (`fact`), for traceability.

**Persons.** Registered non-candidates are ordinary `persons` rows, `provisional 0`, with `meta` `{"keyedBy":"registered"}`. `person_cards` gets them from the same Browse build. `person_aliases` covers any later merge into a candidate record.

**Internal contests need no new tables.** They are `elections` rows with `body_slug` `uup-leadership` etc., and `contests` and `candidacies` rows as usual. Two columns on `elections` make them queryable:

```sql
ALTER TABLE elections ADD COLUMN body_type TEXT;   -- 'party-internal' (NULL for public elections)
ALTER TABLE elections ADD COLUMN party_id TEXT;    -- the party whose ballot it is
CREATE INDEX elections_party_internal ON elections(party_id, date, key) WHERE body_type = 'party-internal';
```

The manifest already carries `bodyType` and `partyId` on these elections. A party page's internal contests are then `SELECT … FROM elections WHERE body_type = 'party-internal' AND party_id = ?`. Its leaders are `SELECT … FROM tenures JOIN offices USING (office_id) WHERE offices.party_id = ? AND offices.kind = 'party-leader'`. An office page is `tenures WHERE office_id = ?`.

**Loader.** Each JSON file maps one-to-one onto its table. `id` becomes the key; nested `nameHistory`, `relatedParties`, `persons` and `citations` become the child tables above. The row hash is the canonical row, as elsewhere. Nothing is derived at load time except `ord`.

## The first load: Elliott & Flackes (1999)

`scripts/ingest/facts/import_elliott_flackes_facts.py` reads the staged extraction of *Northern Ireland: A Political Directory 1968–1999* (`facts.jsonl`, outside the repo). It writes the files above and lists everything it could not load, with the reason, in `unmapped.csv`.

- People are matched to existing ids only where the name **and** the dates **and** a party or the office's body agree. A name alone never decides.
- Where two records fit, the one with official identifiers is taken; otherwise the fact is listed as ambiguous.
- A dictionary entry's other offices follow the person matched for one of them.
- A person is registered as a non-candidate only when no record of the name exists in the era, or the office is a Whitehall or Northern Ireland Office post that candidates never held.
- `scripts/ingest/facts/link_noncandidates_wikidata.py` then adds a person's Wikidata item and UK Parliament id. It does so only where exactly one Wikidata human of that name held a fitting position.
- The gaps the first load left (council co-options, offices given without dates or with several in one statement, ambiguous people, honours, unresolved parties) were filled on 7 November 2026 by hand from researched facts, each cited to the book page and a second source (Wikipedia, the Oireachtas and UK Parliament records, the Gazette, ARK, CAIN, newspapers). The importer is a one-off: re-running it would discard those additions and the batch-5 merges.
- `scripts/ingest/facts/ef_offices.py` holds the office catalogue the import resolves the book's office strings against. Honours, memberships and posts in non-party bodies are not offices and are listed as unmapped.

## The Irish governments from 1997

`scripts/ingest/oireachtas/build_government_tenures.py` writes `data/offices/tenures/ireland-governments.json`: the Taoiseach, the Tánaiste, the ministers, the Ministers of State, the Government Chief Whip, the Attorney General and the Ceann Comhairle from 26 June 1997, from the Houses of the Oireachtas member records (`harvest_government_offices.py` caches them in `.cache/oireachtas-governments/`) and the Dáil Official Report.

- The member records list the cabinet from 1997 but the Ministers of State only from June 2017 (and two from 2016). The Ministers of State of 26 June 1997 to 14 June 2017 come from the Official Report's announcements of appointments, resignations and changes, in `data/offices/ie-government-appointments.json`; one in office when the Taoiseach changed ends with the successor's appointment (Ministers and Secretaries (Amendment) (No. 2) Act 1977, section 1(2) and (3)), and so do those whose member record ends with the 2024 dissolution.
- The Attorney General (`ie-attorney-general`) and the Government Chief Whip (`ie-government-chief-whip`) are offices of their own, from the same file: each nomination and announcement in the Official Report, the Chief Whip from 2017 also from the member records' titles. A Chief Whip's Minister of State tenure stays under Minister of State. An Attorney General who was never a member of the Oireachtas is registered once as a non-candidate (`non-candidate-persons.json`, the 900001 block) and found again by name and office.
- Each ministerial title is its own office (`ie-minister-for-…`). The titles are joined into lineages by `renames` in `data/offices/offices.json`, one per Alteration of Name of Department and Title of Minister Order (`build_department_renames.py` reads them from irishstatutebook.ie), each with the title before and after, the day it came into operation and the order cited; a transfer of functions is not a rename. Office pages show the renames.
- The Taoiseach, the Tánaiste where the member records have none (2011 on, but for Joan Burton) and the Ceann Comhairle before 2016 come from the Dáil Official Report and divisions, in `data/offices/ie-government-official-report.json`, with the corrections of member-record dates the Official Report contradicts. The Ceann Comhairle's office ends with a dissolution: the outgoing Chairman is deemed re-elected a member (Electoral Act 1992, section 36) and stays chairperson of the Houses of the Oireachtas Commission until the next Ceann Comhairle is elected (Houses of the Oireachtas Commission Act 2003, section 9), and the Clerk presides at the first sitting.
- Holders who were members are joined by Oireachtas member code only; no member is ever made a person here.
- A tenure of another file for the same person and office may not overlap one written here. The four Elliott & Flackes tenures that ran past 26 June 1997 were moved into this file under their old ids, and the book is cited on them through `data/offices/tenure-extra-citations.json`, which also carries *How Ireland Voted 2020* on the 2020 government.

### The terms of the Dáil and the divisions' further citations

`scripts/ingest/oireachtas/build_dail_terms.py` writes the legislature terms registry, `data/registries/legislature-terms.json`: each Dáil's number, polling day (the general election Civgraph holds), first meeting (the Official Report), dissolution (the Proclamation the next first sitting prints, else the houses API) and the divisions on choosing the head of government at its opening, up to the first carried (the four nominations lost on 20 February 2020 among them). The records build loads it as the document `legislature-terms.json`; `/_api/votes?view=terms&body=dail` serves it and the Lawmakers app's terms list shows it.

`data/database/division-citations.json` gives a division further citations by division id (a book that gives its figures, *How Ireland Voted 2020* on the vote of 27 June 2020); `scripts/build/build_browse_votes.py` adds them to the division's record as `citations`, which `/_api/votes` returns and the Lawmakers app and Browse show.

## The Parliament of Ireland before 1801

Added 3 December 2026 (owner approval, stream w38-irish-parliament). The Parliament of Ireland, its House of Commons and House of Lords, to the Union of 1 January 1801; the Chief Secretaries for Ireland, 1566-1922; and the Irish representative peers in the House of Lords of the United Kingdom, 1800-1961. Nothing was drawn: the constituencies are names, not boundaries.

- **Config only.** The House of Commons is an election body, `irish-house-of-commons` in `data/registries/election-bodies.json` (no `geography`: results only, no map; a person history lists its polls under "Other", the entity-history groups being held to the map app's own list). Its institutions and offices are in `data/offices/offices.json`:
  - institutions `irish-house-of-commons` (bodySlug `irish-house-of-commons`), `irish-house-of-lords`, `irish-administration` (Dublin Castle) and `uk-house-of-lords`;
  - one office per constituency, `irish-commons-<seat>` ("Member for County Louth (Irish House of Commons)"), for the 32 counties, the boroughs and Dublin University as Hayton (Parliamentary History 24, 2005) lists them, cities named as Civgraph names them after 1801 (Dublin City, Cork City, Londonderry City);
  - `irish-commons-member` (a member whose source gives his years but not his seat: the History of Parliament's "MP [I] 1783-90"), `irish-commons-speaker`, `irish-lords-member`, `chief-secretary-ireland` and `irish-representative-peer`.
  - Two office kinds were added to the schema: `member` (a seat in a legislature held as a tenure) and `chief-secretary`.
- **Tenures** (`data/offices/tenures/irish-parliament.json`). A member known only from a list of one day (the division lists of 1721 and 1736, the list of the House of 1769, the Louth lists of 1773-91) has `start: null` and `startBy` that day; lists of one parliament join into one tenure. A Lords member's tenure starts by the first day a source shows him sitting.
- **Polls.** A contested poll a source dates to the day is an election of the body (`data/elections-source/data/elections/irish-house-of-commons/<date>/`): Dublin City 1749, Navan 1755, County Westmeath 1761, County Louth 1767. Its candidates are joined to persons by the person-id re-stamp, as any candidacy. Polls a source dates only to the year (County Down 1783 and 1790, Antrim 1776 and 1791, Dunleer 1715 and 1727, Youghal 1719) are not filed: an election needs its day.
- **Persons.** `scripts/ingest/facts/import_irish_parliament.py` (a one-off, in the `facts` plugin) reads the staged extraction (outside the repository) and the History of Parliament archive.
  - A man is joined to a person Civgraph holds only on evidence beyond the name: the History of Parliament biography already linked to him (`data/elections/hop/hop-person-links.json`), his seat at the Union (the members filed on 1 January 1801), or a later UK seat in the same constituency and years.
  - Mentions of one man in different sources are joined when the name agrees and the life years agree, or the same seat within ten years with neither outside the other's lifetime. Otherwise each is a new person, registered in the 900001 block (`non-candidate-persons.json`, basis the offices).
  - A name printed without a seat, in no other source, is not loaded (`unmapped.csv`). A peer named only by his title is not loaded, except in the complete list of representative peers, whose titles are the persons' names ("Altamont, 3rd Earl").
  - A member a filed poll names is left to the poll; his other rows wait for his candidate id.
- **Merging with other steps** (w59-pre1801, 18 Dec 2026). The import owns its tenures and its four polls only. A poll file of the body that is not one of its own (the Drogheda by-election of 14-16 March 1798), with its date in the elections index, and citations other steps put on its tenures with a tagged fact (`<row>@<step>`) are kept when it writes (`write_polls`, `keep_tagged_citations`); it stops rather than drop a tenure such a citation is on.
- **The pre-1801 rows of the w58-academic ledger** (owner approval of 18 Dec 2026; `import_academic_pre1801.py`, the `academic-pre1801` step). Four articles (Corcoran on Drogheda, Ó Néill on the Fortescues, Ruxton on the Ruxtons of Ardee, Sherry on the Ulster members of 1692-1714): 24 tenures in `data/offices/tenures/academic-w59-pre1801.json` (a member known only as sitting in a parliament has `startBy` its year), 18 members registered from 907001 after a search of the History of Parliament archive found no biography for any of them, the article cited on 25 held tenures, birth and death dates of 12 held persons in `reference-dates.json` (source `academic:<doi>`), and the 1798 Drogheda poll (Hardman 203, Smyth 155). The rows after 1801 that agree with a held Westminster contest are cited on it in `web-checked-sources.json`, after their votes and winners are compared (owner, 20 Dec 2026). A row that conflicts with a held fact, or gives no seat or no date, is listed in the step's report and not loaded.

## Offices from the journal articles (4 December 2026)

Added 4 December 2026 (owner approvals, stream w40-offices-import). `scripts/ingest/facts/import_journal_offices.py` (the `journal-offices` step of the `facts` plugin, after `irish-parliament`) reads three staged extractions of articles the owner holds privately (outside the repository) and takes facts only, each cited to its author, title, journal, volume, year, page and DOI.

- **Still in post.** A tenure may carry `stillInPostOn`: the last date a source shows the person in post, where the end is not known (`end` is then null). It is not an end; Browse and the office pages read "from March 1997; still in post on 3 February 2000". The rules: never with an end, never before the start or `startBy`. A tenure known only from yearly lists has `startBy` (the first list) and `stillInPostOn` (the last); lists more than 400 days apart are separate tenures.
- **Office kinds** added to the schema: `opposition-spokesperson` (a front-bench portfolio, `<party>-spokesperson-<area>`), `viceroy` (Lord Lieutenant, Lord Deputy, Lord Justice, Justiciar of Ireland), `judge` and `official` (offices of state such as the Revenue commissioners, the Surveyor-General, the Postmaster-General).
- **`data/offices/tenures/journal-articles.json`**: the Irish governments 1988-97 (cabinet, Ministers of State, the Chief Whip, the Ceann Comhairle and Cathaoirleach), opposition front benches, the Northern Ireland Executive of 1999-2000, party leaders, and the Provisional Government of Ireland from 16 January 1922 (McColgan, Irish Historical Studies 20). Tenures of other files these sources refine are moved here under their published ids, their own citations kept and the article's added.
- **`data/offices/tenures/irish-parliament-offices.json`**: the national offices of the Kingdom of Ireland (law officers, viceroys, judges, the Exchequer, the Privy Council) and the stage-4 seats and Speakers (Maryborough 1703-1800, the Speakers of 1710-1756).
- **Persons.** A yearbook group is imported only when it names one person clearly (one candidate id, who sat in the period with that party); a group the extraction matched to several ids is never imported but listed for the owner with the evidence and an empty decision column (`--decisions` applies his answers). A pre-1801 man is linked to a person Civgraph holds as the Irish Parliament import links (evidence beyond the name); a man a person Civgraph holds may be, a peer named only by his title, and a man printed by surname only are held for the owner. Others are registered from 902001 (`non-candidate-persons.json`); the Irish Parliament import keeps that block as it is. This import links to the persons as they stand and never re-runs the Irish Parliament import. That import numbers its persons afresh on every run, and its ids were published on 4 Dec 2026, so it refuses to write a run that would move one (`moved_published_ids`). `--id-map` moves tenures of Irish Parliament persons the owner merged to the surviving id. Both files are inputs of the plugin step (`journalOfficesDecisions`, `journalOfficesIdMap`), and the import stops without the decisions, which register men its stage-4 seats name. A tenure a later person merge re-keyed keeps that merge's own `matchedBy`, and the import's rows keep their places in `offices.json`.
- **Party events**: foundings and launches the yearbooks record (Aontú, Democratic Left, Renua, the Social Democrats).

## Offices from the street directories (23 December 2026)

Added 23 December 2026 (owner approval, stream w64-directories). `scripts/ingest/facts/import_ulster_directories.py` (the `ulster-directories` step of the `facts` plugin) loads the office-holders named in the Belfast and Ulster street directories that the Public Record Office of Northern Ireland has online: Belfast's aldermen, councillors and mayors, 1843-1900; the Lord Lieutenants, Vice-Lieutenants and High Sheriffs of the nine Ulster counties (and of Carrickfergus), 1852-1900; and the district councils in the directories of 1899 and 1900. Every name was read by eye on the page image.

- **Dates.** A directory shows who was in post when it was printed. A tenure has no start or end: `startBy` is the first directory that names the person and `stillInPostOn` the last of an unbroken run of the directories read. A directory in between that leaves the person out starts a second tenure. A mayor and a high sheriff have the year the directory prints for them.
- **Institutions.** Councils and county offices before partition are `ireland` and have institutions of their own: `belfast-corporation`, `irish-county-offices`, and one for each urban or rural district council (`ballymena-urban-district-council`). The councils after partition keep theirs.
- **Office kinds** added to the schema: `county-lieutenant` (the lieutenant or vice-lieutenant of a county) and `council-vice-chair`.
- **Persons.** A person Civgraph holds is used only where the name and two further facts agree, or the full name and the ward within 15 years (owner, 23 December 2026); the evidence is in `matchedBy`. Others are registered from 912001. A name printed without a forename or initial is not loaded, and a member already held as elected to the same council is not repeated.
- **Not taken**: addresses, magistrates, other officials, and private residents. No scan and no text is held.
- **Town populations** the same directories repeat from the censuses are statistics, not facts of this model: `scripts/ingest/census/history_town_populations.py`.

## Councils, boards of guardians and county offices from the directories of 1820 to 1925 (26 December 2026)

Added 26 December 2026 (owner instruction, stream w67-council-directories). `scripts/ingest/facts/import_council_directories.py` (the `council-directories` step of the `facts` plugin) loads the council members, mayors, chairmen, town clerks and high sheriffs named in Tempest's Annual (Dundalk; 1916, 1919-1921, 1923-1925), Kilgannon's Almanac (Sligo, 1906), Thom's Directories of 1857 and 1884 (the corporations, the town commissioners, the poor law unions, the lieutenants and the high sheriffs of all Ireland), Guy's Directory (Cork, its towns and its boards of guardians, 1875-76), the Newry directory of 1868 and Pigot's Directory of 1820 (the heads, clerks and, for Waterford, the whole council of the old corporations). It follows the street directories above: the same dates (`startBy`, `stillInPostOn`), the same rule for joining people and the same things left out. Its people are registered from 918001 to 919999, then from 923001 to 926999.

- **Not an election.** The lists are council membership at a date. One of them is also an election: the minute book of Dundalk Urban District Council (Louth County Archives, p. 121) holds the returning officer's return of 15 January 1920, with every candidate and the order of election but no votes, and it is filed as `ireland-local/1920-01-15`. The people elected there are candidates; once the person registry holds them the importer gives their terms the candidate's id (`candidacy` in the rows) and registers nobody for them. So the persons step runs before this step, and this step's second run settles the ids.
- **Boards of guardians** are institutions of kind `board-of-guardians` (owner, 26 December 2026). Their members are guardians (kind `member`), their chairmen of kind `chair`, their clerks `official`. The councillors of a rural district were its union's guardians by law and stay councillors; only those a directory lists as guardians are given the office.
- **Castleblayney's two rural districts** were never joined: No. 2 (Armagh) became Crossmaglen Rural District in June 1899 and was added to Newry No. 2 on 1 April 1921; No. 1 (Monaghan) had dropped its number by 1902. `RENAMED` in `import_ulster_directories.py` holds the names and dates for both importers; the ids keep the names of 1899.
- **Bagnalstown and Maryborough.** The town commissioners of Bagnalstown became those of Muine Bheag, and Maryborough's those of Portlaoise: the censuses of 1926 and 1946 print each town under the Act of 1854 with the same nine members and the same acres, first by the old name and then by both, and the list of 1936 has the new names already. Each is one body in `RENAMED`; the chairmen of 1980 (`directories` set) are on its office, and the two old addresses lead on (`entity-slug-aliases.js`).
- **Shared offices.** The county councils of Louth and Sligo, the councils of Newry and the county offices were on the site already. Both importers leave alone what another tenure file uses, and write their own rows where they stand, so either can be run again without changing the other's.
- **Town clerks**, the clerks of rural councils and unions and the secretaries of county councils are of kind `official`; a commissioner who replaced a dissolved council is of kind `commissioner`.
- **Two lists far apart.** A man found in 1857 and again in 1868 to 1884 is one person only where a second name or initial agrees too, or where the same full name holds the same post of the same body. His term is then two rows, for nothing is known of the years between: a run of lists breaks where two of them lie more than fifteen years apart.
- **The old corporations** (before 1841) are institutions of their own where no later corporation carries the name. Their heads keep the name the town used (`sovereign-armagh`, `provost-sligo`), the ids `import_books_offices.py --set old-mayors` uses. Terms its town histories hold for the same man, office and year are not written here.
- **Not taken**: harbour boards, committees, recorders and magistrates; peers printed only by a title that the site cannot put a man to.

## County councils from their own minute books (26 December 2026)

Added 26 December 2026 (owner instruction, stream w68-minute-books). `scripts/ingest/facts/import_council_minutes.py` (the `council-minutes` step of the `facts` plugin) loads members, chairmen, vice-chairmen and secretaries of county councils, and the chairmen of rural district councils who sat on them by right, from the minute books of 1899 on. Every name was read by eye on the page image. Its people are registered from 940001, with a run of numbers for each council.

- **Dates.** A list of members at a meeting has no start: `startBy` is the first meeting that names the person, `stillInPostOn` the last of an unbroken run of the councils read. A co-option, a chairman's election and a resignation have the date of the meeting. A death has the date the minutes give; otherwise the `note` has the meeting that reported it, and there is no end. Where a council was dissolved, the members at its last meeting end on the day the order took effect (Leitrim, 30 May 1923).
- **Elected.** `began` is `elected` only where the minutes say the list is of members elected. A list of those present at a first meeting has no `began`. No votes are taken and no election is made from a list: the contests the lists are evidence for are in the stream's report.
- **Citations** are of kind `official`: the meeting, the volume, the page where the book numbers it, and the image of the scan (`228L` is the left page of image 228).
- **Notes** are fields of fixed forms: `Elected for: X`, `Additional member`, `In place of: X`, `Named by: grand jury`, `Representative of X Rural District Council` (as in the council directories), `Reported dead: D`, `Seat vacant: D`, `Became chairman: D`. A seat lost by disqualification has one of the four notes the owner approved on 28 December 2026, and only on the 23 terms he approved them for (1938 to 1946): `Disqualified: rates not paid by 31 March Y`, `Disqualified: non-attendance at meetings`, `Disqualified: reason not given`, `Disqualified under section 57, Local Government Act 1941`. The texts are in `data/owner-wording.json`; any other such seat has its end date and no note.
- **Towns** (added the same day): Dundalk, Drogheda, Limerick Corporation, the two rural districts of Ballinasloe, and Ballinasloe Town Commissioners from 1841 to 1887. From 1860 a third of the commissioners were elected every October, so a term is three yearly rounds, and a man put up and not elected in between has two terms.
- **A meeting without a date.** Where the page that dates a meeting is not in the book, its facts are `startBy` the next dated meeting, and the citation names the meeting in words ("the first meeting after the election of 4 June 1914").
- **27 December 2026.** Inishowen Rural District Council, 1915 to 1918; the portreeves, recorders and town clerks of Ardee Corporation from 1769 to 1841 (a portreeve is elected on 23 April and sworn on 29 September: his term runs from one swearing to the next); from 1661 since 28 December 2026 (two portreeves a year until Michaelmas 1713; persons past 943999 go on from 942901); and the commissioner who replaced Leitrim County Council in 1923.
- **28 December 2026.** Galway County Council from July 1934 to June 2014, and Wicklow County Council from June 1940 to July 1980. After 1950 a record is a name, an office and its dates: no reason is given for a seat lost by disqualification. A member who may be living and is otherwise only a candidate in the results is joined to him only on the owner's answer for that man: 26 so joined on 28 December 2026 (13 of Limerick Corporation, 8 of Galway, 5 of Wicklow), and four left out.

## Drogheda Corporation, 1649 to 1842, and its High Sheriffs, 1877 to 1899 (28 December 2026)

`import_books_offices.py --set drogheda-minutes` (the `drogheda-minutes` step, stream w75-drogheda) loads the mayors, sheriffs, aldermen, recorders and town clerks of Drogheda from the corporation's minutes. Its people are registered from 945001; a person D'Alton's list names keeps his number.

- **One term, one step.** A mayor's or sheriff's term both the minutes and D'Alton have is in this set, with both citations, and not in `county-histories`. D'Alton's terms the minutes contradict stay there with a note: `(not in the minutes)`, `(refused)`, `(excused)`.
- **Dates.** `startBy` is the year of the election, whose day is in the note. `start` is the day he was sworn, or of an election to a vacancy. An alderman's `start` is his election. Years are counted from 1 January; the citations give both years for January to March before 1752.
- **High Sheriffs.** From 1877 the council named three men and the Lord Lieutenant appointed one of them; his letter is in the minutes. `startBy` is the day the minutes show him in office, or his year. The High Sheriff of 1883 is also in Thom's directory: his term is in `council-directories.json` and this step dates it. The minutes name none from 1842 to 1876; Thom's directories have those of 1856 and 1858.
- **Not entered**: those elected who refused, were excused, were not approved or did not serve.
- **One man or two.** The same name is one person where the gap between two offices is at most six years or the minutes say so; `person_id_confirmed_merges.csv` has the proof.

## Councils the state dissolved (27 December 2026)

`data/facts/council-dissolutions.json`, loaded by `scripts/ingest/facts/import_council_dissolutions.py` (the `council-dissolutions` step of the `facts` plugin) into `dissolutions` of an institution in `data/offices/offices.json` (owner, 27 December 2026).

- **Fields.** `dissolved`; `restored` (an elected body returned) or `abolished`; `replacedBy`, a commissioner or the county council; `commissioners`, those a source names, with the person Civgraph holds where he is registered; `citations`. Without `commissioners`, the sources read name none, and the page says so.
- **Source.** The table of local authorities dissolved since 1922 in Matthew Potter, The Municipal Revolution in Ireland (2011), pp. 444-445. Days, months and commissioners are from the pages cited beside it. The bodies of the table that Civgraph has no institution of are in `notHeld`.
- **Pages.** Every office of the body shows them, but its committees. A body with no holder recorded has one page for them.
- **Shared with the directories**: `council_facts.py` has what this importer and `import_council_directories.py` both do (registering a person on his terms, the offices without dates, the writing).
- **Not taken**: members named by surname only, unless one man of the name sat before and after; peers named only by title, unless Civgraph holds them; two men of one name whom the minutes do not tell apart; causes of a vacancy; staff other than the secretary; committees.

## Bishops, sheriffs and life dates from the reference books (26 December 2026)

Added 26 December 2026 (owner approvals of that day, stream w68-offices). Steps of the `facts` plugin; each second run writes the same files.

- **`import_books_offices.py --set directories | dib | limerick`**: bishops and county high sheriffs from *Ireland: A Directory 1981* and *Who's Who, What's What and Where in Ireland* (1973); bishops from the *Dictionary of Irish Biography* (2009); the high sheriffs, sheriffs and bailiffs of Limerick from Potter (2007). Limerick city and county are two offices, and a bailiff is not a sheriff.
- **Before 1536** a see is an office of its own that names no church: "Bishop of Meath (before 1536)" (owner, 26 Dec 2026: "I approve the terms of bishops").
- **A see is an office of one church.** A bishop is loaded only where the entry names the see, the church and a date. Sees outside Ireland and entries that do not name the church are left out. A date of consecration is noted as one.
- **`import_reference_dates.py --set dib | whos-who | officials`**, in that order: `data/elections/persons/reference-dates.json`. A date that a second work adds to an entry stands under `also`, with its own citation.
- **Whose date of birth is shown** (`birth_date_rule.py`; owner, "Show dates of birth"): in full for every office-holder and elected member, living or not. A candidate never elected who held no office keeps the earlier rule.
- **Where two works disagree**, only the part both give is held (1895, or April 1699), or no date where they share nothing.
- **A more exact date** (`exact` in the rows): the Dictionary's day for a year already shown. The date and its citation become the Dictionary's; the first work's own reading stays in the entry (`also.<field>.first`), and `preferOver` and `hopGives` name what was shown before.
- **`oneSource`** marks a date of someone who may be living that rests on Wikipedia or Wikidata alone (owner, "Include them, don't leave them out").
- **`DECIDED_ENDS`** (`import_irish_parliament.py`): seats that an article ends with the parliament, though the member died in it, or leaves without an end.
- **`DECIDED_HOLDERS`** (the same script) and **`SETTLED_PERSONS`** (`import_books_offices.py`): terms filed under a man who was dead, or a child, when they began. Each is given to the man a source names, or to a person of his own. The new people are 927001 to 927006.

## The heads of government, and the papers of stage 6 (23 December 2026)

Added 23 December 2026 (owner approvals of that day, stream w64-papers). Three steps of the `facts` plugin, in this order, after every step that writes a tenure file.

- **`green-ni-leaders`** (`import_green_ni_leaders.py`, w68-gaps): `data/offices/tenures/green-ni-leaders.json` holds the leaders of the Green Party in Northern Ireland from 2002 to 2007 (office `green-ni-leader`), each with the first and last day a source shows him or her in post.
- **`heads-of-government`** (`import_heads_of_government.py`): `data/offices/tenures/heads-of-government.json` holds the President of Dáil Éireann (1919-22), the Chairman of the Provisional Government (1922), the President of the Executive Council (1922-37), the Taoiseach to 1987, the President of Ireland and the Prime Minister of Northern Ireland. Every term rests on two sources, named in the script. The President of the Executive Council is an office of its own, joined to the Taoiseach by a `renames` entry of 29 December 1937. Terms other files held are moved here under their published ids, their citations kept.
- **`oireachtas-chairs`** (`import_oireachtas_chairs.py`, 28 Dec 2026): `data/offices/tenures/oireachtas-chairs.json` holds the Ceann Comhairle to 26 June 1997, the Leas-Cheann Comhairle, the Cathaoirleach and the Leas-Chathaoirleach. Each election was read in the Official Report of its day; two Wikipedia lists are the second source, and a citation's note says what they give where they differ. One tenure is one unbroken holding, its later elections in the note. A deputy's term that ran out with a Dáil or a Seanad ends with a year. It runs after every other step that writes one of the four offices: terms other files held are folded in under their published ids, their citations kept, and a held tenure that fits no term stops it.
- **`drogheda-articles`** (`import_books_offices.py --set drogheda-articles`, 28 Dec 2026): `data/offices/tenures/journal-drogheda-mayors.json` holds the mayors of Drogheda in 13 years, 1354 to 1585, for which D'Alton's list names nobody, from three journal articles. The rows are in `data/facts/drogheda-articles-offices.json`; people from 953001. `startBy` is the year the article prints. A year in which two sources name different men is left out.
- **`dublin-mayors`** (`import_books_offices.py --set dublin-mayors`, 29 Dec 2026): `data/offices/tenures/dublin-mayors-1787-1883.json` holds the Lord Mayors and sheriffs of Dublin for the years 1787 to 1883 that `old-mayors` and `council-directories` lack, from the list on p. 1328 of Thom's Official Directory for 1884. The rows, with each name as printed, are in `data/facts/dublin-mayors-1787-1883.json`; people from 965001. `startBy` is the year the office year began. Run it after those two sets, whose people it uses.
- **`thom-1884-state`** (`import_books_offices.py --set thom-1884-state`, 29 Dec 2026): `data/offices/tenures/thom-1884-state-offices.json` holds 294 terms of the Lords Lieutenant, commanders of the forces, Lord Chancellors, Masters of the Rolls, judges of the three common-law courts and law officers of Ireland, from the lists on pp. 750, 751 and 753 of Thom's Official Directory for 1884: only terms no other step holds. The rows, with each name as printed, are in `data/facts/thom-1884-state-offices.json`; people from 966001. A Lord Lieutenant before 1692 is there only where a second source agrees. Run it after the steps whose people it uses.
- **`almanacks-magistrates`** (`import_books_offices.py --set almanacks-magistrates`, 29 Dec 2026): `data/offices/tenures/almanacks-magistrates.json` holds the sovereigns, mayors, provosts, portreeves, burgomasters, recorders, town clerks, deputies, sheriffs and bailiffs of the corporate towns of Ireland, from the lists of “Magistrates of Towns” in the Dublin almanacks: only offices and years no other step holds. A list shows a man in post in the year it is dated, so a term has `startBy` (the first list that names him) and `stillInPostOn` (the last of an unbroken run), never a start or an end; a yearly office runs on only over lists of years that follow. The aldermen of Cork in 1778, and its deputy recorder, are from the Cork almanacks of 1778 and 1781. The rows, with each name as printed, are in `data/facts/almanacks-magistrates.json`; people from 967001. Run it after the steps whose people it uses.
- **`thom-lieutenants-judges`** (`import_books_offices.py --set thom-lieutenants-judges`, 29 Dec 2026): `data/offices/tenures/thom-lieutenants-judges.json` holds 201 terms: the judges of the courts set up under Victoria and of the Admiralty, the serjeants-at-law from 1793 and the recorders of Dublin from 1564 (p. 752 of Thom's Official Directory for 1884), the lieutenants of counties and cities in Thom's for 1857 and 1884 that no other step holds, the 30 lords lieutenant of counties in the Treble Almanack for 1832 (p. 86), and the chairman of Dungannon in 1884. A recorder has the date the Corporation's Assembly Roll gives his choice; Thom's year stands only where the Calendar has none. A lieutenant or chairman has `startBy`, the year of the book. The rows, with each name as printed, are in `data/facts/thom-lieutenants-judges.json`; people from 968001. Run it after `thom-1884-state` and `almanacks-magistrates`, whose people it uses.
- **`haydn-bishops`** (`import_books_offices.py --set haydn-bishops`, 28 Dec 2026): `data/offices/tenures/haydn-bishops.json` holds bishops of the Church of Ireland from Haydn and Ockerby, *The Book of Dignities* (1890), where an almanack or Thom's directory gives the same year of appointment, or where Haydn alone prints both the year and how the term ended (a death, a resignation, a deprivation, or a move he prints). The rows are in `data/facts/haydn-bishops-offices.json`; people from 954001. An end is one a source prints for that bishop at that see, never the start of the next bishop; otherwise `stillInPostOn` is the year before the last almanack that names him, because an almanack was printed before its year began. A term on which the sources differ is left out.
- **`catholic-bishops`** (`import_books_offices.py --set catholic-bishops`, 29 Dec 2026): `data/offices/tenures/catholic-bishops.json` holds bishops of the Catholic Church. Kildare and Leighlin come from Comerford, *Collections relating to the Dioceses of Kildare and Leighlin* (1883), where he prints how a term ended or Thom's directory also names the bishop; the other sees come from Thom's directories of 1857 and 1884, Thom's *Irish Who's Who* (1923) and Guy's Cork directory of 1875-76. The rows are in `data/facts/catholic-bishops-offices.json`; people from 956001. Its `dated` rows give fifteen terms of `dib-bishops` a last year in post or, for one, an end: run it again after that step. The rules for an end and for `stillInPostOn` are those of `haydn-bishops`. A day of consecration is `startBy` only where the page says for which see. Otherwise it is the note, and `startBy` is the year of the book: six of the 27 bishops in Thom's list of 1884 had been consecrated as coadjutors two years or more before they had the see, by his own lives and his list of 1857. Bishops of the 1640s and 1650s, a doubtful end and a man who never had possession of the see are left out.
- **`dib-bishops-ends`** (`import_books_offices.py --set dib-bishops-ends`, 29 Dec 2026): the ends that the *Dictionary of Irish Biography* (2009, volumes 1, 2, 5, 6 and 8) prints for 117 terms that `dib-bishops` and `catholic-bishops` hold. A death ends a term only where the entry shows the man still in the see; the start of the next man never does. The day is as printed, so Oliver Plunkett's is 11 July 1681. The rows are in `data/facts/dib-bishops-ends.json`; run it after both sets.
- **`diocesan-histories`** (`import_books_offices.py --set diocesan-histories`, 29 Dec 2026): `data/offices/tenures/diocesan-histories.json` holds bishops of the Catholic Church at Kilmore, Ossory, Meath, Clonmacnoise, Raphoe and Ardagh, and the coadjutors and the bishops of Armagh, Dublin, Dromore, Clogher and Ferns they name, from five histories of dioceses: O'Connell (1937), Carrigan (vol. 1, 1905), Cogan (vol. 2, 1867), Maguire (1920) and Monahan (1886), with the Dictionary of Irish Biography (2009) cited where it gives a start or an end they leave open. The rows are in `data/facts/diocesan-histories-offices.json`; people from 957501. A start is the brief, the Pope's approval or the translation. `startBy` is the consecration to the see, or the first year the page shows the bishop in it. The rules for an end are those of `haydn-bishops`; without one, `stillInPostOn` is the last year the page shows him living. Where two pages differ on a day, only the month or the year both give is held. Its `dated` rows give nine terms of `catholic-bishops` a start, an end or a later year in post: run it again after that step.
- **`church-of-ireland-bishops-1923`** (`import_books_offices.py --set church-of-ireland-bishops-1923`, 29 Dec 2026): `data/offices/tenures/church-of-ireland-bishops-1923.json` holds bishops of the Church of Ireland from Thom's *Irish Who's Who* (1923), whose preface is of December 1922, by the rules of `catholic-bishops`; an election to the see is a start. People from 957001. The book can be out of date: it has John Baptist Crozier, who died on 11 April 1920, as Archbishop of Armagh. Its `dated` rows give his term and John Henry Bernard's at Dublin an end.
- **`sees`** in `data/offices/offices.json` (29 Dec 2026): the 32 sees that the Catholic Church and the Church of Ireland each had a bishop of, and every office of either church whose title names the see, alone or united with others (Kerry is Ardfert and Aghadoe). The page of each office has a row "Same see" that links to the offices of the other church, so neither list reads as the only one. Coadjutors are left out. A new bishop's office goes into its see here; `tests/facts/catholic-bishops.test.mjs` fails until it does.
- **`papers-agreements`** (`import_papers_agreements.py`): the facts of 607 papers that agree with a held record, as citations. A figure of a whole election is cited once for the election and article, in `data/elections/article-agreements.json` (the election's page lists them folded), never on each of its contests; a figure of one contest goes to `web-checked-sources.json` (batch `journal-figures-2026-12-23`); an office holder or party leader to his tenure; a founding or an end to its party event. A row whose name or dates do not fit the record is left out and listed: a given name alone is no match, and on a side where a term has no date a paper's date may lie 40 years off at most. Rows read again and settled by hand are in its `DECIDED` table.
- **`papers-new-facts`** (`import_papers_new_facts.py`): the new office terms, party dates and life dates that fit a record the site has. Each was looked at by hand; the tables in the script name the person and why he is the man. Four viceroys the site lacked are registered here (949001 to 949004), each checked against a second work. Run `belfast-gazette` again after it. Census figures of another year or measure, and men the site does not hold, are left for a later record type.
