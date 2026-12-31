// The censuses (NISRA and its predecessors, the CSO) and the statistics catalogues beside them:
// the parsed historic tables, the cleaned 2001 and 2011 builds, the Census Explorer bundle, the
// approved-publication gate records, and the Internet Archive mirrors.
import { definePlugin } from '@civgraph/intake/plugins.mjs';

const DERIVED = 'data/census/derived/';
const INVENTORY = 'data/census/source-inventory/';
const CANDIDATES = 'data/census/candidates/';

export default definePlugin({
  id: 'census',
  title: 'Censuses and statistics catalogues (NISRA, CSO, OpenDataNI)',
  kinds: ['census', 'catalogue', 'sources'],
  personalData: { contains: false, handling: 'none', note: 'Aggregate statistics only.' },
  sources: [
    { id: 'nisra-census', title: 'Census of Northern Ireland, 1926-2021 (reports, tables and small-area statistics)', publisher: 'NISRA and HMSO Belfast', url: 'https://www.nisra.gov.uk/', rights: 'OGL', licence: 'Open Government Licence' },
    { id: 'cso-census', title: 'Census of Ireland reports and PxStat tables', publisher: 'Central Statistics Office', url: 'https://www.cso.ie/', rights: 'CC-BY', licence: 'CC BY 4.0' },
    { id: 'nisra-publications', title: 'NISRA statistical publications', publisher: 'NISRA', url: 'https://www.nisra.gov.uk/publications', rights: 'OGL', licence: 'Open Government Licence' },
    { id: 'opendatani', title: 'Open Data NI datasets', publisher: 'OpenDataNI', url: 'https://www.opendatani.gov.uk/', rights: 'OGL', licence: 'Open Government Licence' },
  ],
  inputs: {
    candidates: { description: 'a census candidate file for merge-pilot' },
    harvest: { description: 'a harvest JSON for the catalogue emitters' },
    files: { description: 'a NISRA publication-files manifest (the nisra-publication-files output)' },
  },
  steps: {
    // Parsed historic tables (local OCR markdown into data/census/derived/).
    'religion-1971': { title: '1971 religion counts from the printed County Reports', argv: ['python', 'scripts/ingest/census/parse_1971_religion.py'], outputs: [DERIVED], needs: ['data/census/census-1971.md'] },
    'table8a-1981': { title: '1981 Table 8A: the "other and not stated" decomposition', argv: ['python', 'scripts/ingest/census/parse_1981_table8a.py'], outputs: [DERIVED], needs: ['data/census/census-1981.md'] },
    'wards-1981': { title: '1981 ward populations from the Preliminary Report', argv: ['python', 'scripts/ingest/census/parse_1981_wards.py'], outputs: [DERIVED], needs: ['data/census/census-1981.md'] },
    'religion-1991-lgd': { title: '1991 religion by the 26 districts (Religion Report Table 2)', argv: ['python', 'scripts/ingest/census/parse_1991_religion_lgd.py'], outputs: [DERIVED], needs: ['data/census/1991/1991-census-religion-report.md'] },
    'religion-common-basis': { title: '1971, 1981 and 1991 Catholic share on one basis', argv: ['python', 'scripts/ingest/census/build_religion_common_basis.py'], outputs: [DERIVED] },
    'sas-1991-dz': { title: 'The full 1991 small-area statistics on the data-zone frame (give the crosswalk folder after --)', argv: ['python', 'scripts/ingest/census/build_1991_sas_dz_frame.py'], outputs: [DERIVED], needs: ['data/census/1991/sas/sas91ni_wards_full.csv.gz'] },
    'ward1972-layer': { title: 'A unique join key for the 1972 wards and their 1981 populations', argv: ['python', 'scripts/ingest/census/build_ward1972_pop_layer.py'], outputs: [DERIVED, 'data/maps/local-government/staged-w72id/'] },
    'ward1972-crosswalk': { title: 'W72_ID to civ_fid crosswalk (data/database/census-join-crosswalks/wards-1972.json)', argv: ['python', 'scripts/ingest/census/build_ward1972_civfid_crosswalk.py'], needs: ['data/census/derived/ward1972-pop-1981.csv'] },
    'ni-electors-1971': { title: 'Electors on the 1971 register by the wards and districts of 1972, from the Boundaries Commissioner\'s report (ni-electors-1971.txt holds the figures as printed)', argv: ['python', 'scripts/ingest/census/build_ni_electors_1971.py'], outputs: [DERIVED], needs: ['scripts/ingest/census/ni-electors-1971.txt'] },
    'census-seats': { title: 'People, electors and seats of each Dail, Stormont and Westminster constituency at each census, 1891 and 1926 to 1991, and the electors of 1835, from the printed reports (census-seats.txt holds the tables as printed); then build:owner-notes and build:data-entries', argv: ['python', 'scripts/ingest/census/build_census_seats.py'], outputs: [DERIVED, 'data/database/data-entries/census-seats.json'], needs: ['scripts/ingest/census/census-seats.txt', 'scripts/ingest/census/census-electoral-areas.txt'] },
    'census-electoral-areas': { title: 'People and members of each county and borough electoral area of the Republic at each census, 1936 to 1991, and the wards of the borough areas to 1961, from the printed reports (census-electoral-areas.txt and census-borough-wards.txt hold the tables as printed)', argv: ['python', 'scripts/ingest/census/build_census_electoral_areas.py'], outputs: [DERIVED], needs: ['scripts/ingest/census/census-electoral-areas.txt', 'scripts/ingest/census/census-borough-wards.txt'] },
    'census-county-divisions': { title: 'People, houses, area and valuation of each county electoral division of Northern Ireland in 1926 and 1937, from the printed county reports (census-county-divisions.txt holds the tables as printed); then build:owner-notes and build:data-entries', argv: ['python', 'scripts/ingest/census/build_census_county_divisions.py'], outputs: [DERIVED, 'data/database/data-entries/census-county-divisions.json'], needs: ['scripts/ingest/census/census-county-divisions.txt'] },
    'census-ni-housing': { title: 'People, households and rooms of each ward of Northern Ireland in 1981 and each district electoral division in 1926, 1937, 1951, 1961 and 1971, from the printed reports (census-ni-wards-1981.txt and census-ni-deds-<year>.txt hold the tables as printed); then build:data-entries', argv: ['python', 'scripts/ingest/census/build_census_ni_housing.py'], outputs: [DERIVED, 'data/database/data-entries/census-ni-housing.json'], needs: ['scripts/ingest/census/census-ni-wards-1981.txt', 'scripts/ingest/census/census-ni-deds-1926.txt', 'scripts/ingest/census/census-ni-deds-1937.txt', 'scripts/ingest/census/census-ni-deds-1951.txt', 'scripts/ingest/census/census-ni-deds-1961.txt', 'scripts/ingest/census/census-ni-deds-1971.txt', 'data/database/census-join-crosswalks/wards-1972.json'] },
    'census-island-deds': { title: 'The whole island by district electoral division in 1926, 1951, 1961, 1966 and 1971: density, change and the share of women, the Republic\'s statistics with Northern Ireland\'s divisions (after census-ni-housing, history_deds_printed.py and build:owner-notes); then build:data-entries', argv: ['python', 'scripts/ingest/census/build_census_island_deds.py'], outputs: [DERIVED, 'data/database/data-entries/island-deds.json'], needs: [1926, 1951, 1961, 1971].map((year) => `data/census/derived/ni-${year}-ded.csv`) },
    'census-1901-seats': { title: 'People of each Westminster constituency in 1901 by religion and those who could not read or write, from the county books (census-1901-seats.txt holds the table as printed); then build:owner-notes and build:data-entries', argv: ['python', 'scripts/ingest/census/build_census_1901_seats.py'], outputs: [DERIVED, 'data/database/data-entries/census-1901-seats.json'], needs: ['scripts/ingest/census/census-1901-seats.txt', 'data/census/derived/ireland-1891-westminster-constituency.csv'] },
    // Cleaned builds and the explorer.
    'cleaned-2001': { title: 'The cleaned 2001 tables (build-2001-cleaned/)', argv: ['python', 'scripts/ingest/census/build-2001-cleaned/run2001.py'], network: true },
    'cleaned-2011': { title: 'The cleaned 2011 tables (build-2011-cleaned/)', argv: ['python', 'scripts/ingest/census/build-2011-cleaned/run.py'], network: true },
    'cleaning-model': { title: 'The census cleaning model over data/census', argv: ['node', 'scripts/ingest/census/build-census-cleaning-model.mjs'], outputs: ['data/census/'] },
    'explorer-bundle': { title: 'The Census Explorer data files (explorer/ holds its table lists)', argv: ['node', 'scripts/ingest/census/build-census-explorer-bundle.mjs'], network: true },
    'density-1821-1831': { title: 'People per km² by barony and civil parish in 1821 and 1831, from the printed abstracts (explorer/ireland-1821-1831-*.csv hold every row as printed, and which boundary each is); then build:owner-notes and build:data-entries', argv: ['node', 'scripts/ingest/census/density-1821-1831.mjs'], outputs: [DERIVED, 'data/database/data-entries/history-1821-1831.json'], needs: ['scripts/ingest/census/explorer/ireland-1821-1831-rows.csv', 'scripts/ingest/census/explorer/ireland-1821-1831-baronies.csv'] },
    // The Northern Ireland census maps (data/database/data-entries/ni.json).
    'ni-stats': { title: 'Census 2001, 2011 and 2021 maps: CSVs, map entries and checks from the held NISRA tables', argv: ['python', 'scripts/ingest/census/build_ni_stats.py'], outputs: [DERIVED, 'data/database/data-entries/ni.json'] },
    'island-stats': { title: 'Census 2021 with 2022, and 2011, for the whole island: harmonised CSVs, map entries and checks (after ni-stats and the Republic\'s SAPS maps; give the folders after --)', argv: ['python', 'scripts/ingest/census/build_island_stats.py'], outputs: ['data/database/data-entries/island.json'] },
    // Inventories and the approved-publication gate.
    'source-inventory': { title: 'The census source inventory (data/census/source-inventory/)', argv: ['node', 'scripts/ingest/census/build-census-source-inventory.mjs'], outputs: [INVENTORY] },
    'cso-failed-links': { title: 'The CSO historical reports\' failed-link report', argv: ['node', 'scripts/ingest/census/build-cso-failed-link-report.mjs'], outputs: [INVENTORY] },
    'cso-ia-manifest': { title: 'The committed manifest of the civgraph-cso-historical-reports Internet Archive item', argv: ['node', 'scripts/ingest/census/build-cso-historical-reports-ia-manifest.mjs'], outputs: [INVENTORY], network: true },
    'cso-reports': { title: 'Scrape the CSO historical census reports', argv: ['node', 'scripts/ingest/census/scrape-cso-historical-reports.mjs'], outputs: [INVENTORY], network: true },
    'gate-records': { title: 'Category-1 census records for the CSO CC-BY tranche (approved-publication gate)', argv: ['node', 'scripts/ingest/census/census-emit-gate-records.mjs'], needs: ['data/review-inputs/census-publish-ready/publish-tranche-cso-highconf.csv'] },
    'cso-carveout': { title: 'The CSO carve-out records (SPLIT-nisra-ogl.csv rows for CSO review)', argv: ['node', 'scripts/ingest/census/census-emit-cso-carveout-records.mjs'], needs: ['data/review-inputs/census-publish-ready/SPLIT-nisra-ogl.csv'] },
    'pxstat-gap': { title: 'Complete the CSO PxStat coverage in the gate', argv: ['node', 'scripts/ingest/census/cso-emit-pxstat-gap-records.mjs'] },
    'merge-pilot': { title: 'Merge a census candidate file into the gate under a named counts bucket', argv: ['node', 'scripts/ingest/census/merge-census-pilot.mjs', '{input:candidates}'] },
    'nisra-publication-records': { title: 'Catalogue records for NISRA non-census publications', argv: ['node', 'scripts/ingest/census/emit-nisra-publication-records.mjs', '{input:harvest}'], outputs: [CANDIDATES] },
    'opendatani-records': { title: 'Catalogue records for Open Data NI datasets not yet on Civgraph', argv: ['node', 'scripts/ingest/census/emit-opendatani-catalogue-records.mjs', '{input:harvest}'], outputs: [CANDIDATES] },
    'nisra-fetch-index': { title: 'List the NISRA files fetched on 9-10 Dec 2026 (website, census and portal) with their R2 copies (give the manifest, the publication-page crawl, the portal collection and the held portal folder after --)', argv: ['python', 'scripts/ingest/census/build_nisra_fetch_index.py'], outputs: ['data/catalogues/'] },
    'nisra-portal-retake': { title: 'Re-take the 58 NISRA portal tables revised since the copies of 16 Jul 2026 and clean the 200 new ones: dated cleaned copies for R2, what changed, and the guards on published figures and power-of-ten errors (give the 9-10 Dec manifest, the 9 Dec and current portal collections, the folder of tables fetched again, the held portal folder and the R2 output folder after --); a later batch with --batch <date> <codes>', argv: ['python', 'scripts/ingest/census/build_nisra_portal_retake.py'], outputs: ['data/catalogues/'], needs: ['data/catalogues/nisra-portal-2026-12-09.csv'] },
    'nisra-portal-records': { title: 'One gate record for each NISRA portal table new on 9 Dec 2026 (then merge-pilot with nisraPortal20261209 cat1-nisra-portal-2026-12-09); a later batch with --batch <date>', argv: ['node', 'scripts/ingest/census/emit-nisra-portal-table-records.mjs'], needs: ['data/catalogues/nisra-portal-2026-12-09.csv'] },
    'nisra-files-enrich': { title: 'Give the NISRA publication records that have none their download links', argv: ['node', 'scripts/ingest/census/enrich-nisra-records-with-files.mjs', '{input:files}'] },
    'nisra-r2-copies': { title: 'Add the Civgraph copy of each NISRA file fetched on 9-10 Dec 2026 beside the NISRA link on its publication record', argv: ['node', 'scripts/ingest/census/enrich-nisra-records-with-r2-copies.mjs'], needs: ['data/catalogues/nisra-files-2026-12-09.csv'] },
    'opendatani-ia-enrich': { title: 'Add each Open Data NI file\'s Internet Archive copy to its record', argv: ['node', 'scripts/ingest/census/reenrich-opendatani-with-ia.mjs'] },
    // Crawls and mirrors (outside writes: the Internet Archive uploads need the owner's approval).
    'nisra-publications': { title: 'Enumerate the NISRA publications catalogue', argv: ['node', 'scripts/ingest/census/crawl-nisra-publications.mjs'], network: true },
    'nisra-publication-files': { title: 'Find each NISRA publication\'s data-file URLs', argv: ['node', 'scripts/ingest/census/crawl-nisra-publication-files.mjs'], network: true },
    'nisra-ia-mirror': { title: 'Mirror NISRA data files to the Internet Archive (uploads)', argv: ['node', 'scripts/ingest/census/mirror-nisra-files-to-ia.mjs'], network: true },
    'opendatani-harvest': { title: 'Harvest the Open Data NI catalogue (CKAN package_search) into the harvest JSON opendatani-records reads', argv: ['node', 'scripts/ingest/census/harvest-opendatani-catalogue.mjs'], network: true },
    'opendatani-ia-mirror': { title: 'Mirror Open Data NI files to the Internet Archive (uploads)', argv: ['node', 'scripts/ingest/census/mirror-opendatani-to-ia.mjs'], network: true },
    'wayback-nisra': { title: 'Recover lost NISRA files from the Wayback Machine', argv: ['node', 'scripts/ingest/census/wayback-nisra-recover.mjs'], network: true },
  },
  // The historic censuses 1926-2011 on 2021 Data Zones (docs/census-historic-ni-data-zones.md):
  // research scripts whose outputs stay outside the repository; run by hand with --out.
  // verify_ni_stats.py and ni-stats-breaks.mjs go with the ni-stats step and are run by hand too. So are
  // the Republic's SAPS maps (build_roi_*), the "Most common" and average maps made from both countries' tables
  // (build_category_maps.py first, then the island's and the averages) and the county and DED series (history_*):
  // held files in, CSVs out.
  research: ['build_roi_saps.py', 'build_roi_lea_cso_2022.py', 'build_category_maps.py', 'build_island_category_maps.py', 'build_average_maps.py', 'verify_category_maps.py', 'category_maps_test.py', 'history_counties.py', 'irish_county.py', 'one_room_dwellings.py', 'history_ded_join.py', 'history_deds_1911.py', 'history_deds_1926.py', 'history_entries.py', 'history_deds_printed.py', 'history_town_populations.py', 'history_returns.py', 'history_returns_1926.py', 'history_places_1926.py', 'returns_townlands.py', 'returns_answers.py', 'history_townlands.py', 'history_townlands_test.py', 'history_townland_gaps_test.py', 'history_townland_volumes.py', 'history_townland_volumes_test.py', 'history_parish_religion.py', 'history_townland_entries.py',
    'verify_ni_stats.py', 'ni-stats-breaks.mjs', 'island-stats-breaks.mjs', 'probe-nisra-throttle.mjs', 'hist_census_1926.py', 'hist_census_ocr.py', 'hist_census_parse.py',
    'hist_census_religion.py', 'hist_census_crosswalk.py', 'hist_census_1971.py', 'hist_census_1981_towns.py',
    'hist_census_1991_2011.py', 'hist_census_series.py', 'hist_census_stock_series.py', 'hist_census_stock_test.py',
    // The townland census series 1841-1911 from the printed county volumes (private outputs, run by
    // hand: the county drivers of the two reading passes, their reports and the hand-check sheets).
    'townland_census_county.py', 'townland_census_pass2_county.py', 'townland_census_report.py',
    'townland_census_pass2_report.py', 'townland_census_handcheck.py'],
  helpers: ['explorer-ireland.mjs', 'ni-electors-1971.txt', 'census-seats.txt', 'census-electoral-areas.txt', 'census-borough-wards.txt', 'census-county-divisions.txt', 'census-roi-shared-divisions.txt', 'census-ni-wards-1981.txt', 'census-ni-deds-1926.txt', 'census-ni-deds-1937.txt', 'census-ni-deds-1951.txt', 'census-ni-deds-1961.txt', 'census-ni-deds-1971.txt', 'census-1901-seats.txt', 'ni_stats_sources.py', 'ni_stats_topics.py', 'ni_stats_commissioned.py', 'category_sets.py', 'category_counts.py', 'history_lib.py', 'history_townland_readings.py', 'history_townland_gaps.py', 'hist_census_lib.py', 'hist_census_paths.py',
    'townland_census_lib.py', 'townland_census_ocr.py', 'townland_census_parse.py', 'townland_census_pages.py',
    'townland_census_volume.py', 'townland_census_glyphs.py', 'townland_census_grid.py', 'townland_census_digits.py',
    'townland_census_pass2.py', 'townland_census_cross.py', 'townland_census_match.py', 'townland_census_series.py', 'find_townland_pieces.py'],
  data: ['explorer/', 'nisra-portal-checks.json', 'category-maps-checks.json', 'average-maps-checks.json', 'roi-saps-published.json', 'roi-saps-report.json', 'roi-saps-topics.json', 'ded-1911-map-join.csv', 'ded-1926-map-join.csv', 'ni-county-population-1841-1971.csv', 'ni-stats-breaks.json', 'ni-stats-checks.json', 'ni-stats-ward1993.json', 'island-stats-breaks.json', 'island-stats-report.json', 'island-stats-topics.json', 'hist-census-pages.json', 'townland-census-layouts.json', 'townland-joint-figures.json', 'townland-census-volumes.json', 'townland-parts-by-book.json', 'townland-pieces.json', 'townland-second-shapes.json'],
});
