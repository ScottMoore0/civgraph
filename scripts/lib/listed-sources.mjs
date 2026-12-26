/**
 * The 2,346 listed sources (data/database/medium-priority-publication-sources.json): what their
 * pages say, and which of their keywords are catalogue working codes that no reader sees.
 *
 * Each record says whether Civgraph has a map of it (`civgraphMap`, never sent to the site):
 *   held "yes"     the maps are named, with how each was matched; the page links them and has no sentence
 *   held "unsure"  a map of the same thing in another edition, or data from the source, may be on the
 *                  site; the page has neither a sentence nor a link
 *   held "no"      the page has the sentence below
 */

/** The owner's words, approved 26 Dec 2026 (data/owner-wording.json, listed-source-no-map). */
export const NO_MAP_SENTENCE = 'Civgraph lists this source; it has no map of it yet.';

export const LISTED_SOURCE_TYPE = 'approved-medium-priority-source';

/** Status chips that spoke of the work still to be done on a record, not of the source. */
export const WORKING_CHIPS = new Set(['Approved', 'Runtime review pending', 'Conversion pending', 'Variant candidate', 'Existing record enrichment']);

const WORKING_KEYWORDS = new RegExp(`^(?:${[
  'medium-priority-publication', 'approved-publication', 'approved-source-record', 'source-record-with-runtime-review',
  'publish', 'merge', 'variant', 'catalogue', 'features', 'NULL', 'DB_TABLE', 'Ireland / unspecified',
  'general-reference', 'resolved-local-source', 'source-download-only', 'hold-special-format', 'new-interactive-map',
  'already-on-site-enrichment', 'duplicate-source-match', 'variant-child-map', 'boundary-variant', 'transport-public-asset',
  'ArcGIS item provenance', 'provider metadata', 'source URL', 'service URL', 'alternative service link',
  'review:.*', 'enrich-existing-.*', '.*-batch-review', '(?:la|oda|dl|transport|spatial)-source', 'source-(?:data|reference)',
  'Irish election source/enrichment data', 'Authoritative boundary variants from .*', 'Open Data NI boundary and statistical-geography files',
  'Local authority planning/property/open-data layers', 'Transport, roads, infrastructure, public assets',
].join('|')})$`);

/** Whether a keyword is a working code or a working group's name. @param {unknown} keyword */
export const isWorkingKeyword = (keyword) => WORKING_KEYWORDS.test(String(keyword));

/** Any working text a reader could meet in a field of one of these records. */
export const WORKING_TEXT = /medium-priority|runtime|this publication pass|maplibre|\bpending\b|standalone|local mirror|source\/enrichment|staging|provenance record/i;
