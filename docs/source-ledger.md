# Civgraph source ledger

> **Status:** generated from `data/database/source-ledger.json` by `node scripts/check/rules/source-ledger.mjs --write` (ledger as of 2027-01-01). Do not edit by hand.

Published with the site, so it lists only sources whose content Civgraph may make public: open licences (OGL, OPL, Creative Commons, CC0, ODbL, Irish PSI open terms), Crown or state copyright that has expired, the public domain, Civgraph's own or contributed work, and the results compilations used with credit to their compilers (each with the date that use was decided). An archive Civgraph only links to, and takes no facts from, is listed as such, with the date that listing was decided; a link to it is not a citation. Sources held or consulted under any other terms are tracked privately and are not listed here.

82 sources. Mirrored: complete 36, partial 34, none 12. Extracted: partial 46, complete 18, not-started 12, reference-only 6.

## elections

| Source | Rights | Mirrored | Extracted | Remaining |
|---|---|---|---|---|
| [Irish election result books and open data (Department of Housing)](https://opendata.housing.gov.ie) | CC-BY-SA | partial (local, the local election volumes of 13 rounds (1936-2024), the European volumes of all ten elections (1979-2024) and the presidential results by constituency (1945-2025)) | partial (provenanceCitations 4,927) | Ten local election sheets of 2004-2019 are misprinted or disputed and left out; the counts of 1974-1999 are still to be read; the European counts of 1999, 2004 and 2009 rest on another compilation. |
| [Oireachtas Library catalogue: printed election result books](https://web.archive.org/web/20231202064548/https://opac.oireachtas.ie/) | PSI-open | partial (local, the Dáil volumes of every general election from 1954 to 2024) | partial (provenanceCitations 937) | Three sheets are misprinted, one is cut off in the scan and one page is missing; the volume with the 1998-99 by-elections is not held. |
| [Electoral Office for Northern Ireland result sheets (incl. archived 1973-2005 sheets)](https://www.eoni.org.uk) | OGL-3.0 | partial (r2, local, 414 objects, 0.18 GB on R2 (data/sources/eoni-result-sheets/): the 2022 Assembly, 2023 council and 2024 Westminster sheets on eoni.org.uk and 330 earlier sheets and booklets (1973-2021) from Internet Archive captures, with a manifest; a further set recovered from the Internet Archive on 11 Nov 2026 is held locally, awaiting upload) | partial (provenanceCitations 2,077) | 61 figures where the sheets and Civgraph disagree await a decision; Assembly 1998 and 2003, Forum 1996 and European 1979-1999 are rotated scans not yet compared; of the sheets recovered on 11 Nov 2026, 58 of the 2011 council sheets (most of them scans), 19 scanned 2019 council sheets (Derry City and Strabane, Lisburn and Castlereagh, Newry, Mourne and Down) and 7 of the 2007 Assembly slides still need checking by eye, and the by-election results are not yet compared. For Westminster 2010-2019 EONI published results pages, not sheets. |
| [Electoral Commission (UK) results and reports](https://www.electoralcommission.org.uk) | OGL-3.0 | partial (r2, local, 31 objects, 0.02 GB on R2 (data/sources/uk-electoral-commission/): NI results spreadsheets for Westminster, Assembly, European, local and the 2011 and 2016 referendums, with a manifest) | partial (provenanceCitations 106) | The Commission's web pages answer automated requests with a browser challenge, so files were taken from direct links or archive captures; 27 figures where its spreadsheets and Civgraph disagree await a decision. |
| [House of Commons Library election statistics and constituency results](https://commonslibrary.parliament.uk) | OPL-3.0 | partial (local, general-election results by constituency 2015-2024 (spreadsheets); the 1918-2023 statistics PDF is cited live) | reference-only (provenanceCitations 381) | The UK Election Statistics 1918-2023 briefing is not held locally. |
| [Constituency Commission and Local Electoral Area boundary committee reports](https://www.electoralcommission.ie) | PSI-open | partial (r2, local, 106 objects, 0.75 GB on R2 (data/sources/ie-boundary-committee-reports/): the LEA boundary committee reports of 2008, 2013 and 2018, the Constituency Commission reports of 2004, 2007, 2012 and 2017, the 2023 constituency review and the European constituency reports of 2003-2023, with their maps and a manifest) | partial (provenanceCitations 102) | The Constituency Commission reports of 1980-1998 and the 1998 LEA committee reports are not online; the earlier Dail and LEA layers have no report linked. |
| [Civgraph NI election results compilation (own work)](https://civgraph.net) | own-work | complete (local, d1) | complete | Continuing source checks against official sheets and gazette notices. |
| [ElectionsNI open election data (ODI Belfast at NICVA)](https://github.com/NICVA/electionsni) | ODbL | partial (local, the project repository pinned at commit 2dba8e5 (2019-06-04), held offline as reference) | reference-only (provenanceCitations 0) | Its 2016 Assembly datasets are not compared with Civgraph's records. |
| [ARK Northern Ireland Elections](https://www.ark.ac.uk/elections/) | used-with-credit (owner, 2026-11-29) | partial (local, the count spreadsheets for 1973-2011 and the result pages read for checks) | partial (provenanceCitations 3,617) | Results after 2011 and Westminster before 1974 not yet compared with its pages. |
| [ElectionsIreland.org](https://electionsireland.org/) | used-with-credit (owner, 2026-11-29) | partial (local, the result and candidate pages read for imports and checks) | partial (provenanceCitations 3,206) | Some Seanad, by-election and local results not yet compared with its pages. |
| [Democracy Club candidates, NI](https://democracyclub.org.uk) | CC-BY-4.0 | partial (local, an export of Northern Ireland candidates, 2,993 rows) | partial | Northern Ireland candidates only. |
| [Elections to the House of Commons in the United Kingdom, 1832-2024](https://doi.org/10.7910/DVN/S83HOA) | CC0 | complete (local, 43 MB (Harvard Dataverse v14 release)) | partial | Review remaining discrepancies against primary parliamentary returns. |

## parliaments

| Source | Rights | Mirrored | Extracted | Remaining |
|---|---|---|---|---|
| [Oireachtas debates, full text](https://www.oireachtas.ie) | PSI-open | complete (r2, local, 52.31 GB, 50,824 objects on R2 (data/sources/oireachtas-fulltext/)) | partial | One bill PDF is missing at its source; nothing after 9 August 2026; debates are not yet linked to contests, offices or places. |
| [Oireachtas open data API (members, constituencies, parties, votes, legislation)](https://api.oireachtas.ie) | PSI-open | complete (local, about 5 GB) | partial (provenanceCitations 634) | Structured data beyond member ids (votes, questions, legislation) is not integrated; not on R2 or IA. |
| [Northern Ireland Assembly open data (members, Hansard, questions, register of interests)](https://data.niassembly.gov.uk) | OGL-3.0 | partial (local, the data service as harvested to 8 August 2026 (about 5.4 GB); membership lists for 71 dates) | partial (provenanceCitations 2) | Membership is held for 71 dates, not for every sitting; Hansard, plenary business and questions are not integrated; nothing after 8 August 2026. |
| [Parliament of Northern Ireland Hansard, 1921-1945](https://archive.org/details/civgraph-ni-hansard-1921-1945) | crown-copyright-expired | complete (r2, internet-archive, 0.38 GB, 79 objects on R2 (data/books/)) | complete | Volumes after 1945 are not held; per-item provenance for the scans is still to be recorded. |
| [Words in parliament: word and phrase counts (Civgraph-derived)](https://civgraph.net/lawmakers/words) | own-work | complete (r2, local, 0.42 GB (15,051 objects under data/parliament/words/)) | complete (objects 15,051, provenanceCitations 0) | Rebuild when new debates are added; the counts cover the debates held at the 3 Nov 2026 build. |
| [UK Parliament Members API](https://members-api.parliament.uk) | OPL-3.0 | none | partial (provenanceCitations 0) | Not harvested; queried as needed. |
| [Dail questions and debates on local elections, 1922-1985](https://api.oireachtas.ie/v1/debates) | PSI-open | partial (local, 6.7 MB (182 Oireachtas debate XML sections on local elections)) | partial | Review remaining debate answers for pre-1974 local election statistics. |
| [Hansard: debates and members, 1803 to 2005](https://hansard.millbanksystems.com) | OPL-3.0 | partial (local, historic Hansard 1803-2004 volumes and post-1919 debates XML) | partial | Additional biographical and electoral references remain to be cross-checked. |

## gazettes

| Source | Rights | Mirrored | Extracted | Remaining |
|---|---|---|---|---|
| [The Gazette (Belfast and London editions): election and boundary notices](https://www.thegazette.co.uk) | OGL-3.0 | partial (local, 8,269 issues of the Belfast Gazette with their text (126,071 pages), cited by issue and page) | partial (provenanceCitations 875) | The Gazette prints no council election returns, nominations or results, so it cannot fill council gaps: council members appear only when a later notice styles them Councillor or Alderman, which corroborates a membership but names no election. |
| [Belfast Gazette volumes, 1921-c.1969 (HathiTrust scans)](https://catalog.hathitrust.org) | crown-copyright-expired | partial (local, 65 issue PDFs, about 73 MB, with text) | partial (boundaryOrders 239, citedOnMaps 162) | 7 changes not yet drawn have no printed description (Larne 1930, 1948 and 1956, Newtownards 1938, 1950 and 1968, Coleraine 1962) and need the deposited maps or the Acts; 2 are described only in part. 27 entries for orders under the Boundary Survey (Ireland) Act 1854 (1939 to 1972) give their lines only on deposited plans, which are not held. |
| [London Gazette: Irish notices before 1922](https://www.thegazette.co.uk/London) | OGL-3.0 | none | not-started | Not held: pre-1922 Irish election writs, returns, boundary and Poor Law union orders. |
| [Iris Oifigiúil (Irish state gazette), 1922-1975](https://www.irisoifigiuil.ie) | copyright-expired | none | not-started | Not held: Dáil and local election notices, boundary and county orders since 1922. |

## census-statistics

| Source | Rights | Mirrored | Extracted | Remaining |
|---|---|---|---|---|
| [CSO PxStat statistical cubes](https://data.cso.ie) | CC-BY-4.0 | complete (r2, local, 2.21 GB, 25,060 objects on R2 (data/cso-pxstat/)) | partial (provenanceCitations 0) | Census cubes are not all joined to boundary layers. |
| [CSO historical census and statistical reports, 1841-1991](https://archive.org/details/civgraph-cso-historical-reports) | CC-BY-4.0 | complete (local, internet-archive, 2,172 reports on IA) | partial | Most report tables are not extracted. |
| [NISRA statistics mirror](https://www.nisra.gov.uk) | OGL-3.0 | complete (r2, local, internet-archive, 7.52 GB, 33,593 objects on R2 (data/nisra-files/)) | partial (provenanceCitations 0) | Many tables are mirrored but not modelled. |
| [NISRA data portal tables (cleaned)](https://data.nisra.gov.uk) | OGL-3.0 | complete (r2, local, 0.05 GB, 1,115 objects on R2 (data/nisra-portal/)) | complete | None known. |
| [NISRA pages recovered from the Wayback Machine](https://web.archive.org) | OGL-3.0 | partial (local, 24,889 files, about 15 GB) | not-started | Local only; not on R2 or IA. |
| [NI Multiple Deprivation Measure](https://www.nisra.gov.uk) | OGL-3.0 | complete (r2, local, 0.01 GB, 6 objects on R2 (data/deprivation/)) | complete | None known. |
| Northern Ireland census reports, 1926-1966 | crown-copyright-expired | partial (local, county and general reports 1926-1966) | partial | Scans not on IA; tables not extracted to data. |
| Northern Ireland census reports, 1971 and 1981 | OGL-3.0 | partial (local, county and general reports 1971 and 1981) | partial | Scans not on IA; tables not extracted to data. |
| [Northern Ireland census 2001, 2011 and 2021 outputs (incl. flexible table builder)](https://www.nisra.gov.uk/statistics/people-and-communities/census) | OGL-3.0 | complete (r2, local, 59.67 GB, 165,219 objects on R2 (data/census/)) | partial | Not all tables are joined to the DZ/SA/OA layers. |
| Irish speakers by county (Phelim Birch, irish.xlsx) | CC-BY-4.0 | complete (local, 318 KB (contributed datasets)) | complete | None for current releases. |
| Townland figures of the printed censuses, 1841 to 1911 (our readings) | own-work | complete (local, 14.2 GB (32-county 1841-1911 townland census transcription series)) | complete | Re-verify flagged anomalous figures against original census page images. |
| [Northern Ireland Census 1991: Belfast ward report and Small Area Statistics](https://www.nisra.gov.uk) | OGL-3.0 | partial (r2, local, 21 MB (Belfast report PDFs and Small Area Statistics tables)) | partial | Additional 1991 topic tables remain to be ingested. |

## boundaries-maps

| Source | Rights | Mirrored | Extracted | Remaining |
|---|---|---|---|---|
| [Irish Digitised Boundaries (contributed digitisations: EDs, DEDs, wards, constituencies, townlands)](https://civgraph.net) | own-work | complete (local, r2, three deliveries 2026 (about 5 GB)) | partial | Later deliveries (1911/1926 EDs, Leinster ward/DED series 1941-85, NI DEDs 1921) are only partly integrated; the 4 Aug 2026 delivery manifest covers EDs only. |
| [Tailte Éireann and CSO official boundaries (constituencies, LEAs, EDs, counties, small areas)](https://data-osi.opendata.arcgis.com) | CC-BY-4.0 | complete (r2, local) | partial (provenanceCitations 0) | Older ungeneralised series not all published. |
| [OSNI and NISRA boundaries (wards, DEAs, LGDs, constituencies, OA/SA/SOA, DZ/SDZ, townlands)](https://www.opendatani.gov.uk) | OGL-3.0 | complete (r2, local) | partial | Duplicated local copies not reconciled; some historical vintages (1966-1993 LGDs, 1930 DEDs) still being traced. |
| [OSNI historical six-inch maps, Editions 1-2](https://www.opendatani.gov.uk) | OGL-3.0 | complete (local, 29.82 GB, 70 files) | complete | No second copy of the originals. |
| [UK Parliamentary constituency boundaries for the island of Ireland, 1885-1918](https://zenodo.org/records/13993331) | CC-BY-4.0 | complete (local, 9.4 MB (Zenodo record 13993331)) | not-started | Compare against Civgraph townland- and DED-exact 1885-1918 parliamentary boundary builds. |
| Local Government Boundaries: Final Recommendations (F. A. L. Harrison, 1972) | crown-copyright-expired | complete (local, 251 MB (344-page complete text volume)) | partial | Verify remaining table transcriptions against page images where OCR is garbled. |
| Catholic parishes of Ireland (National Library of Ireland) | CC-BY-4.0 | complete (local, 35 MB (1,066 Catholic parish boundaries)) | partial | None for the boundary geometry. |
| [International Territorial Levels: names, codes and lookups (ONS Open Geography)](https://geoportal.statistics.gov.uk/datasets/6b9e75300d464335a4164b3da52f5ba1) | OGL-3.0 | partial (local, Northern Ireland rows of seven 2021 and 2025 ITL lookup and boundary tables) | partial | Great Britain ITL areas outside Northern Ireland are out of scope. |
| [NUTS regulations and unit lists, 2003 to 2021](https://eur-lex.europa.eu/eli/reg/2003/1059/oj) | open-other | none | complete | Check after the next Eurostat NUTS regulation revision. |
| [Marine Regions: exclusive economic zones and sea areas, version 5 (2024)](https://www.marineregions.org/downloads.php) | CC-BY-4.0 | partial (local, 19 MB (25-feature European and British-Irish seas subset of EEZ/IHO v5)) | partial | Global dataset outside north-west Europe is not needed. |
| Parlconst.org: parliamentary constituency boundaries | CC-BY-SA | none | partial | Cross-check historical Irish constituency boundaries against statutory schedules. |
| [Counties - National Statutory Boundaries - 2019](https://data-osi.opendata.arcgis.com/datasets/osi::counties-national-statutory-boundaries-2019) | CC-BY-4.0 | none | complete | None for the 2019 release. |
| [Education and Libraries (Northern Ireland) Order 1972, Schedule 1: areas of the five boards](https://www.legislation.gov.uk/nisi/1972/1263) | OGL-3.0 | complete (local, 33 MB (S.I. 1972/1263 PDF)) | complete | None; Schedule 1 fully extracted. |
| [Northern Ireland Local Government Boundary Composition Legislation (1923–1993) and FOI 1984 illustrative shapefiles](https://archive.org/details/civgraph-ni-local-government-boundary-legislation-1923-1993) | OGL-3.0 | complete (local, internet-archive, 65 MB (7 statutory PDFs and FOI 1984 illustrative shapefiles)) | not-started | Cross-check ward and DEA composition schedules against historical NI boundary layers. |
| [Peacelines Boundary in GIS format (Northern Ireland Office / NISRA)](https://www.nisra.gov.uk/publications/peacelines-boundary-gis-format) | OGL-3.0 | complete (local, 94 KB (22 features, shapefile and MapInfo release)) | not-started | Convert and publish as a curated interface-barriers map layer. |

## archives

| Source | Rights | Mirrored | Extracted | Remaining |
|---|---|---|---|---|
| [PRONI eCatalogue records](https://apps.proni.gov.uk/eCatNI_IE/) | OGL-3.0 | complete (local, d1, about 11 GB scrape; D1 proni-catalogue about 1.3 GB) | complete (records 1,538,177, provenanceCitations 0) | Document images cannot be captured (the image endpoint blocks automated access); extracted dates still need overrides review. |
| [Irish Election Literature](https://irishelectionliterature.com/) | linked-only (owner, 2026-12-05) | none | reference-only (links 4,416, posts 4,398) | 1,867 posts are not matched to an election Civgraph holds; about 300 low-confidence matches and 23 ties are not linked. |

## open-data

| Source | Rights | Mirrored | Extracted | Remaining |
|---|---|---|---|---|
| [data.gov.ie mirror (Open Data Portal Ireland)](https://data.gov.ie) | PSI-open | partial (local, r2, internet-archive, 102.45 GB, 23,566 objects on R2 (data/datagovie/)) | partial (provenanceCitations 0) | Twenty-five large zip files were cut short when downloaded; nothing after 17 June 2026; most datasets not modelled. |
| [OpenDataNI mirror](https://www.opendatani.gov.uk) | OGL-3.0 | partial (local, internet-archive, 5,331 files, about 238 GB, held locally; 2,093 files (39 GB) on the Internet Archive) | partial (provenanceCitations 0) | IA upload is partial; gap report open. |
| [Northern Ireland Legislation Corpus (legislation.gov.uk: nia, apni, mnia, nisi, aip, nisr, nisro)](https://www.legislation.gov.uk/ni) | OGL-3.0 | partial (local, catalogued Atom feed index of 28,662 NI legislation items) | not-started | Complete harvest of full NI statutory texts and extract boundary-change citations. |

## geodata

| Source | Rights | Mirrored | Extracted | Remaining |
|---|---|---|---|---|
| [Tellus airborne geophysics](https://web.archive.org/web/20240919104542/https://www2.bgs.ac.uk/gsni/tellus/) | OGL-3.0 | complete (local, 27,435 files, about 5.3 GB of grids) | complete | Source grids local only. |
| [OpenDataNI lidar point clouds (3D Tiles)](https://www.opendatani.gov.uk) | OGL-3.0 | complete (r2, local, 32.95 GB, 393,355 objects on R2 (data/pointclouds/)) | partial | North Coast 2022 clouds lack source colour; the A6 survey is raw drone photography needing an orthomosaic. |
| [Tailte Éireann National Land Cover 2018](https://www.tailte.ie) | CC-BY-4.0 | complete (r2, local, 48.48 GB, 1 objects on R2 (data/sources/tailte-national-land-cover-2018/)) | not-started | Held as one archive; not tiled. |
| [Copernicus GLO-30 digital elevation model](https://dataspace.copernicus.eu) | open-other | partial (local, Ireland tiles) | complete | None known. |
| [OS Code-Point Open (GB postcodes)](https://osdatahub.os.uk) | OGL-3.0 | complete (local) | not-started | Unused so far. |
| [Database of British and Irish Hills (v18.4)](https://www.hill-bagging.co.uk/dobih/) | CC-BY-4.0 | complete (internet-archive, the v18.4 download files and survey reports) | complete (provenanceCitations 0) | None known. |
| [Historic Environment Division records, December 2026](https://admin.opendatani.gov.uk/dataset/historic-environment-division-esri-rest-api) | OGL-3.0 | complete (local, 73 MB (defence heritage, historic buildings, industrial heritage, scheduled zones, sites and monuments)) | complete | Refresh periodically from OpenDataNI. |
| [CORINE Land Cover 2018](https://land.copernicus.eu/en/products/corine-land-cover) | open-other | none | complete | None for 2018; check for newer Copernicus CORINE releases when available. |
| [OpenStreetMap, read directly or through Townlands.ie downloads](https://www.openstreetmap.org/copyright) | ODbL | partial (local, 81 MB (Ireland and Northern Ireland extracts)) | partial | Refresh extracts when regenerating OSM-derived reference layers. |
| [NASA Shuttle Radar Topography Mission (SRTM) Global 90m (SRTM GL3), via OpenTopography](https://doi.org/10.5069/G9445JDF) | public-domain | none | partial | Full raw elevation tiles are not mirrored locally. |

## books-catalogues

| Source | Rights | Mirrored | Extracted | Remaining |
|---|---|---|---|---|
| [Open Library works dump (31 Oct 2026)](https://openlibrary.org/developers/dumps) | CC0 | complete (local, about 3.8 GiB compressed) | partial | Not published; used only as a classification aid. |
| [Internet Archive public-domain Irish books (free to download)](https://archive.org) | public-domain | none | not-started | No list yet of freely downloadable Irish-subject books (directories, almanacs, gazetteers, election histories). |
| [Council Books of Cork and Youghal; Town Book of Belfast](https://archive.org) | public-domain | partial (local, 463 MB (out-of-copyright printed municipal council books)) | partial | Additional council book volumes remain to be read. |
| [Calendar of the Ancient Records of Dublin](https://archive.org) | public-domain | partial (local, 1.2 GB (Gilbert Calendar of Ancient Records of Dublin volumes)) | partial | Later volumes remain to be read in full. |

## place-names

| Source | Rights | Mirrored | Extracted | Remaining |
|---|---|---|---|---|
| [OSNI place names gazetteer](https://www.opendatani.gov.uk) | OGL-3.0 | complete (local, about 77 kB) | reference-only | None (the 1:50k gazetteer is licensed, not open). |
| [Parliamentary Gazetteer of Ireland](https://archive.org) | public-domain | complete (local, 690 MB (1844-1846 Parliamentary Gazetteer of Ireland volumes)) | partial | Extract parish and poor-law union figures as needed. |
| [Lewis, Topographical Dictionary of Ireland, with atlas](https://archive.org) | public-domain | complete (local, 1.2 GB (1837 Topographical Dictionary of Ireland volumes)) | complete | Consult as needed for historical parish and townland boundary verification. |

## reference

| Source | Rights | Mirrored | Extracted | Remaining |
|---|---|---|---|---|
| Thom's Irish Almanac and Official Directory (pre-1926 editions) | public-domain | partial (local, the 1857 and 1884 editions) | not-started | Two editions held; their lists of MPs, poor law unions, town commissioners and officials are not extracted. |
| [Wikipedia (constituency, election and person articles)](https://en.wikipedia.org) | CC-BY-SA | partial (local, about 6,800 cached pages) | partial (provenanceCitations 4,219) | Cited sources are being replaced by primary sources where possible. |
| [Wikidata](https://www.wikidata.org) | CC0 | none | partial (provenanceCitations 0) | Wikidata records few Irish councillors and has dated offices for only part of the Stormont parliament, so most council members and some Stormont MPs have no item to link. |
| [UK and Northern Ireland legislation (legislation.gov.uk; NI public general statutes)](https://www.legislation.gov.uk) | OGL-3.0 | partial (r2, local, internet-archive, 13 statute PDFs (data/books/legislation/)) | partial (provenanceCitations 222) | Most local boundary orders of 1921-1972 were never printed in the annual volumes and are not on legislation.gov.uk; they are known from the Belfast Gazette. |
| [Irish Statute Book](https://www.irishstatutebook.ie) | PSI-open | none | reference-only (provenanceCitations 0) | Not mirrored. |
| Review Body on Local Government in Northern Ireland (Macrory Report, 1970) | crown-copyright-expired | complete (local, two parts, about 97 MB) | reference-only | Not on IA. |
| Lockwood Report (Higher Education in Northern Ireland, 1965), part | crown-copyright-expired | partial (local, part only, about 116 MB) | not-started | Relevance to Civgraph not yet assessed. |
| [Irish almanacks and court registers](https://archive.org) | public-domain | partial (local, 6.7 GB (1769-1832 Dublin, Cork and Belfast almanacks and court registers)) | partial | Additional annual editions remain unread. |
| [Printed lists of office-holders: Haydn, Who's Who 1923, Mountmorres, Hunt, inquisitions](https://archive.org) | public-domain | partial (local, 550 MB (out-of-copyright 18th- and 19th-century Irish office-holder reference works)) | partial | Remaining volumes and lists to be cross-checked. |

## Live stores

Measured 2026-12-07 for R2; 2026-11-09 for the D1 databases.

- **r2**: data/books/ 0.38 GB / 79 objects; data/browse/ 2.17 GB / 5406 objects; data/census/ 59.67 GB / 165219 objects; data/cso-pxstat/ 2.21 GB / 25060 objects; data/datagovie/ 102.45 GB / 23566 objects; data/deprivation/ 0.01 GB / 6 objects; data/documents/ 0.18 GB / 21 objects; data/downloads/ 2.20 GB / 9 objects; data/maps/ 70.93 GB / 1223753 objects; data/nisra-files/ 7.52 GB / 33593 objects; data/nisra-portal/ 0.05 GB / 1115 objects; data/parliament/ 0.42 GB / 15051 objects; data/pointclouds/ 32.95 GB / 393355 objects; data/sources/datagovie-pending-ia/ 1.23 GB / 19790 objects; data/sources/eoni-result-sheets/ 0.25 GB / 982 objects; data/sources/ie-boundary-committee-reports/ 0.75 GB / 106 objects; data/sources/oireachtas-fulltext/ 52.31 GB / 50824 objects; data/sources/tailte-national-land-cover-2018/ 48.48 GB / 1 objects; data/sources/uk-electoral-commission/ 0.02 GB / 31 objects; data/thumbnails/ 0.21 GB / 48227 objects; data/timeline-transitions/ 0.16 GB / 6 objects
- **D1 civgraph-records**: contests 21,010; candidacies 76,994; citations 44,690; graph_entities 307,826; layers 1,339; documents 26
- **D1 proni-catalogue**: records 1,538,177

