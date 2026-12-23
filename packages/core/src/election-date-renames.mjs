/**
 * Elections whose polling date was corrected, which changed their keys: every old key and slug
 * keeps answering (R13).
 *
 * The map rewrites the old keys in a share link (packages/map/src/app/url-compat.mjs), the
 * Elections app rewrites them in its addresses (elections-app-routes.mjs), and the API answers
 * an old key with a 301: /_api/elections and /api/v1/elections (key=), the election documents
 * under /render/metadata/ and the detail files under /data/browse/. A round's Browse pages and
 * its contests' pages are redirected by slug (election-slug-aliases.js), and the open data
 * release keeps the old file names (scripts/build/elections-app/open-data.mjs).
 *
 * No DOM, no Node APIs.
 */

// [body slug, old date, new date, the body's name as a slug where that is another]: a map link
// names the body by its name. An old date may be a year alone that the new date continues
// ("1961" -> "1961-05-17"): a key is rewritten only where the old date ends there, so the new key
// (and another round of that year, "1961-06-29") is never rewritten again.
/** @type {Array<[string, string, string, string?]>} */
// arch-ok R6: a redirect table of retired election keys (R13: old links keep working), not the list of bodies
export const RENAMED_ELECTION_DATES = [
  ['house-of-commons-of-the-united-kingdom', '1968-04-17', '1969-04-17'], // Mid Ulster by-election (Devlin)
  ['house-of-commons-of-the-united-kingdom', '2011-06-06', '2011-06-09'], // Belfast West by-election
  ['northern-ireland-assembly', '1983-04-27', '1983-04-20'], // Armagh by-election
  // Belfast's 1961 triennial round, filed under the year until the Corporation's register of
  // members (PRONI LA/7/1/CA/1/3) gave its poll date, Wednesday 17 May 1961 (11 Nov 2026).
  ['belfast-county-borough-council', '1961', '1961-05-17'],
  ['belfast-county-borough-council-aldermen', '1961', '1961-05-17'],
  // The Republic's local elections of 1999 were filed under 10 June, the day Northern Ireland
  // voted in the European election; the Republic voted on 11 June (owner approval, 7 Dec 2026).
  ['ireland-local', '1999-06-10', '1999-06-11', 'local-authorities-of-ireland'],
  // The local government referendum was held with them (Local Elections, 1999, Volume 1, p. vii;
  // owner approval, 8 Dec 2026). A referendum's date carries its topic.
  ['ireland-referendum', '1999-06-10-recognition-for-local-government', '1999-06-11-recognition-for-local-government', 'referendum-ireland'],
  // The North Antrim recall petition was filed under 29 August 2018, the middle of its signing
  // period; it closed on 19 September 2018 (the Petition Officer's notice of its outcome, 20
  // September 2018; owner, 23 Dec 2026).
  ['house-of-commons-of-the-united-kingdom', '2018-08-29', '2018-09-19'],
];

/**
 * The current key or slug for an election's old one ("ireland-local__1999-06-10", or
 * "ireland-local-1999-06-10"); any other value comes back as it was. The whole value must be the
 * old key or slug: a contest's slug is election-slug-aliases.js's business.
 * @param {string} value
 * @returns {string}
 */
export function currentElectionKey(value) {
  const lower = String(value || '').toLowerCase();
  for (const [body, from, to] of RENAMED_ELECTION_DATES) {
    for (const joint of ['__', '-']) {
      if (lower === `${body}${joint}${from}`) return `${body}${joint}${to}`;
    }
  }
  return value;
}
