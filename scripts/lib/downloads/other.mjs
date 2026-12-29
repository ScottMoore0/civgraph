// @ts-check
/**
 * The downloads that are neither a map's file nor a statistic's: the lists the API gives as CSV and
 * Civgraph's items on the Internet Archive. Facts of each only (sizes, dates and counts are read by
 * scripts/build/downloads/files.mjs); the words are keyed in data/i18n/strings/pages.txt.
 */

/** Where the combined files go on the bucket (data/downloads/ is in the publication allowlist). */
export const BUNDLE_PREFIX = 'data/downloads/bundles/';

/**
 * The lists the site gives whole as CSV, made when asked for. The API's lists of people and of register
 * entries stop at 5,000 rows, so those two are built files instead (people.mjs).
 * @type {readonly { id: string, path: string, group: 'elections' | 'maps' }[]}
 */
export const LISTS = Object.freeze([
  { id: 'elections', path: '/api/v1/lists?type=elections&format=csv', group: 'elections' },
  { id: 'maps', path: '/api/v1/lists?type=maps&format=csv', group: 'maps' },
]);

/** @type {readonly { id: string, item: string, group: 'statistics' | 'catalogues' }[]} */
export const ARCHIVE_ITEMS = Object.freeze([
  { id: 'census_answers', item: 'civgraph-census-ireland-1901-1911-exact-answers-full', group: 'statistics' },
  { id: 'proni', item: 'civgraph-proni-ecatalogue-csv', group: 'catalogues' },
  { id: 'qub', item: 'civgraph-qub-library-catalogue-csv', group: 'catalogues' },
]);
