/**
 * Named queries: elections, contests, candidacies, their animation payloads and aggregates
 * (storage slice ST-6). Every SQL string the Functions run lives in packages/api/src/queries/, one
 * module per table group; named-queries.test.mjs prepares each one on the records
 * build and lists the SQLite-only features they use, which is what a database swap would have to
 * replace. Parameters are numbered (?1, ?2) and passed as arrays to the RecordStore.
 */
import { T } from './tables.js';
import { PARTY_TOTALS_BODIES } from '@civgraph/core/party-totals.mjs';

export const ELECTIONS = Object.freeze({
  /** [key] -> { key, slug, compact, meta } */
  row: `SELECT key, slug, compact, meta FROM ${T.elections} WHERE key = ?1`,
  /** [key] -> { name, payload } in part order */
  aggregates: 'SELECT name, payload FROM election_aggregates WHERE election_key = ?1 ORDER BY name, part',
  /** [key] -> { seq, meta } */
  contests: 'SELECT seq, meta FROM contests WHERE election_key = ?1 ORDER BY seq',
  /** [key] -> { seq, meta } every candidacy of the election */
  candidacyMetas: 'SELECT contest_seq AS seq, meta FROM candidacies WHERE election_key = ?1 ORDER BY contest_seq, ord',
  /** [key] -> { seq, payload } */
  animations: 'SELECT contest_seq AS seq, payload FROM contest_animation WHERE election_key = ?1 ORDER BY contest_seq',
  /** [key, seq] -> { meta } */
  contestCandidacyMetas: 'SELECT meta FROM candidacies WHERE election_key = ?1 AND contest_seq = ?2 ORDER BY ord',
  /** [key, seq] -> { payload } */
  contestAnimation: 'SELECT payload FROM contest_animation WHERE election_key = ?1 AND contest_seq = ?2',
});

// ---------------------------------------------------------------- the elections API (/_api/elections)

/**
 * The elections held as party totals only (the Cork Corporation's polls of 1929-1967; owner,
 * 22-23 Dec 2026, w62-1901-cork; packages/core/src/party-totals.mjs) have a card but no
 * r_elections row. The index lists them with the columns of ELECTION_COLS, no map or count sheet,
 * plus partyTotalsOnly and countedWith: the round of the Irish local elections held the same day,
 * which they are counted with (countedElections, packages/map/src/ni-local-groups.mjs). Found by
 * body through election_cards_body.
 */
const PARTY_TOTALS_CARDS = `body_slug IN (${PARTY_TOTALS_BODIES.map((b) => `'${b}'`).join(', ')}) AND entry_kind = 'election'
      AND json_extract(card, '$.partyTotalsOnly') = 1`;
const PARTY_TOTALS_COLS =
  "key, body, body_slug AS bodySlug, NULL AS bodyGroup, title AS displayTitle, "
  + "json_extract(card, '$.contestType') AS contestType, kind, json_extract(card, '$.votingSystem') AS votingSystem, "
  + "NULL AS contestStatus, date, json_extract(card, '$.year') AS year, NULL AS sourceMapId, "
  + 'NULL AS layerId, NULL AS labelProperty, 0 AS candidateRowsExpected, 0 AS transferDataExpected, '
  + "1 AS partyTotalsOnly, json_extract(card, '$.partyTotals.sameDayRound') AS countedWith";

const ELECTION_COLS =
  'key, body, body_slug AS bodySlug, body_group AS bodyGroup, display_title AS displayTitle, '
  + 'contest_type AS contestType, kind, voting_system AS votingSystem, '
  + 'contest_status AS contestStatus, date, year, source_map_id AS sourceMapId, '
  + 'layer_id AS layerId, label_property AS labelProperty, '
  + 'candidate_rows_expected AS candidateRowsExpected, transfer_data_expected AS transferDataExpected';

const CONS_COL_LIST = [
  'seq', 'name', 'winner_party AS winnerParty', 'winner_name AS winnerName',
  'leading_party AS leadingParty', 'leading_name AS leadingName', 'leading_votes AS leadingVotes',
  'leading_pct AS leadingPct', 'turnout_pct AS turnoutPct', 'majority', 'majority_pct AS majorityPct',
  'seats_won AS seatsWon', 'seats_total AS seatsTotal', 'quota', 'electorate', 'source_file AS sourceFile',
];
const CONS_COLS = CONS_COL_LIST.join(', ');

/**
 * A candidacy's person's own slug (person_cards, through its id index), so a person link names the
 * page itself rather than the id, which answers a 301 to it (fast links, 12 Nov 2026). Null for a
 * candidacy with no person. For a query over candidacies unaliased.
 */
export const PERSON_SLUG_COL = '(SELECT p.slug FROM person_cards p WHERE p.id = candidacies.person_id ORDER BY p.ord LIMIT 1) AS personSlug';

const CAND_COLS =
  'candidate_id AS id, name, party_label AS party, person_id AS personId, ' + PERSON_SLUG_COL + ', '
  + 'first_prefs AS firstPrefs, final_votes AS finalVotes, elected, elected_at AS electedAt, '
  + 'excluded, excluded_at AS excludedAt, status, colour, gender, meta';

/**
 * A citation's columns, for the citations views. scope, match and checkNote (the citation's
 * "check": which figures the source was checked for, e.g. "every figure read from the page
 * image") were added for the Elections app's per-figure sources (11 Nov 2026); accessed (the
 * day Civgraph fetched the source and compared it figure by figure, held on the web-check
 * citations of data/elections/web-checked-sources.json) for its "data checked" dates (14 Nov 2026).
 * urlDead (1 when the link review found the url dead, data/database/dead-links.json; the
 * archiveUrl then shows first) was added on 24 Nov 2026.
 */
const CITE_COLS = 'ci.title, ci.publisher, ci.url, ci.archive_url AS archiveUrl, ci.host, ci.kind, ci.basis, ci.checked, '
  + "ci.scope, ci.match, json_extract(ci.citation, '$.check') AS checkNote, json_extract(ci.citation, '$.accessed') AS accessed, "
  + "json_extract(ci.citation, '$.urlDead') AS urlDead";
/** The join from a contest (alias k) to its citations (alias ci): by the contest file's path. */
const CITES_CONTEST = "ci.subject_type = 'contest' AND ci.subject_key = "
  + "(CASE WHEN k.source_file LIKE 'data/elections-source/data/elections/%' THEN substr(k.source_file, 38) ELSE k.source_file END)";
/**
 * A contest's own citations: not those given for a whole election by a Wikipedia article about it
 * (scope 'article'), which every contest of that article was given whether or not the source holds
 * its result (citations review S08, owner-approved 24 Nov 2026). The contest's Sources list them no more.
 */
export const OWN_CITATION = "ci.scope IS NOT 'article'";

/**
 * Election literature (w40-leaflets, 4 Dec 2026): links to the items an archive holds, by contest
 * (election_literature, source_file as the citations' subject_key) or for a whole election
 * (source_file ''). Each item's candidates are candidacy names of its contest, given with their
 * person ids as read (so a re-stamped or merged id is never stale).
 */
const LIT_CONTEST = 'l.election_key = k.election_key AND l.source_file = '
  + "(CASE WHEN k.source_file LIKE 'data/elections-source/data/elections/%' THEN substr(k.source_file, 38) ELSE k.source_file END)";
const LIT_COLS = 'l.title, l.url, l.published, l.kind, l.archive';
const LIT_PEOPLE = "(SELECT json_group_array(json_object('name', j.value, 'personId', "
  + '(SELECT c.person_id FROM candidacies c WHERE c.election_key = k.election_key AND c.contest_seq = k.seq AND c.name = j.value ORDER BY c.ord LIMIT 1))) '
  + 'FROM json_each(l.candidates) j) AS candidates';

/**
 * A candidacy that won a seat: marked elected or unopposed, or carrying an unopposed status
 * wording. SQLite LIKE is ASCII case-insensitive, so prefix matches avoid both LOWER() and
 * leading-wildcard scans while matching every built unopposed status.
 */
const RETURNED_CANDIDACY = "(c.elected = 1 OR c.unopposed = 1 OR c.status LIKE 'Elected unopposed%' OR c.status LIKE 'Elected (unopposed%' OR c.status LIKE 'Unopposed%' OR c.status LIKE 'Returned unopposed%')";

export const ELECTIONS_API = Object.freeze({
  /** [electionKey] -> { key, date, kind, bodySlug } (view=outgoing) */
  outgoingElection: `SELECT key, date, kind, body_slug AS bodySlug FROM ${T.elections} WHERE key = ?1`,
  /** [bodySlug, date] -> the body's elections before that date, oldest first */
  outgoingBefore: `SELECT key, date, kind FROM ${T.elections} WHERE body_slug = ?1 AND contest_type = 'election' AND COALESCE(placeholder, 0) = 0
     AND date < ?2 ORDER BY date, key`,
  /** [keys JSON] -> those elections' contests, with the boundary area each matched and its notes */
  outgoingContests: `SELECT k.election_key AS electionKey, k.seq, k.name, k.slug, k.seats_total AS seats, json_extract(k.meta, '$.contestNotes') AS notes,
       CASE WHEN f.matched = 1 THEN f.layer_id || '#' || f.feature_id END AS area
     FROM json_each(?1) w CROSS JOIN contests k ON k.election_key = w.value
     LEFT JOIN contest_features f ON f.election_key = k.election_key AND f.contest_seq = k.seq
     ORDER BY k.election_key, k.seq`,
  /** [keys JSON] -> those elections' candidacies, with the person's ids in other systems */
  outgoingCandidates: `SELECT candidacies.election_key AS electionKey, candidacies.contest_seq AS seq, candidacies.name, candidacies.person_id AS personId, ${PERSON_SLUG_COL},
       COALESCE(json_extract(candidacies.meta, '$.partyName'), candidacies.party_label) AS party, candidacies.party_id AS partyId, candidacies.colour,
       candidacies.elected, candidacies.unopposed, candidacies.status,
       json_extract(candidacies.meta, '$.sourcePersonId') AS sourceId, json_extract(candidacies.meta, '$.officialPersonIds') AS officialIds
     FROM json_each(?1) w CROSS JOIN candidacies ON candidacies.election_key = w.value
     ORDER BY candidacies.election_key, candidacies.contest_seq, candidacies.ord`,
  /** [electionKey] -> { key, date, title, counted: a general election to a body, not a placeholder } (view=elected-gender) */
  genderElection: `SELECT key, date, display_title AS title, (kind = 'general' AND contest_type = 'election' AND COALESCE(placeholder, 0) = 0) AS counted FROM ${T.elections} WHERE key = ?1`,
  /** [electionKey] -> each contest's seats */
  genderSeats: 'SELECT seq, seats_total AS seats FROM contests WHERE election_key = ?1',
  /** [electionKey] -> those elected (a seat with no poll has its member marked unopposed), with the person record's gender and its sources */
  genderElected: `SELECT c.contest_seq AS contest, c.person_id AS personId, json_extract(p.card, '$.gender') AS gender, json_extract(p.card, '$.genderSource') AS source
     FROM candidacies c LEFT JOIN person_cards p ON p.id = c.person_id
     WHERE c.election_key = ?1 AND ${RETURNED_CANDIDACY}`,
  /** [ids JSON] -> { id, slug } of those persons, the first card of each last */
  outgoingPersons: 'SELECT p.id, p.slug FROM json_each(?1) w CROSS JOIN person_cards p ON p.id = w.value ORDER BY p.ord DESC',
  /** [keyOrSlug] -> { key }: the key first, then the slug */
  keyFor: `SELECT key FROM ${T.elections} WHERE key = ?1 OR slug = ?1 ORDER BY (key = ?1) DESC, key LIMIT 1`,
  /** [] -> the election columns, every election by date */
  index: `SELECT ${ELECTION_COLS} FROM ${T.elections} ORDER BY date, key`,
  /** [bodySlug] -> the election columns of one body's elections */
  indexOfBody: `SELECT ${ELECTION_COLS} FROM ${T.elections} WHERE body_slug = ?1 ORDER BY date, key`,
  /** [] -> the elections held as party totals only, as index rows (PARTY_TOTALS_COLS) */
  partyTotalsIndex: `SELECT ${PARTY_TOTALS_COLS} FROM election_cards WHERE ${PARTY_TOTALS_CARDS} ORDER BY date, key`,
  /** [bodySlug] -> those of one body */
  partyTotalsIndexOfBody: `SELECT ${PARTY_TOTALS_COLS} FROM election_cards WHERE ${PARTY_TOTALS_CARDS} AND body_slug = ?1 ORDER BY date, key`,
  /** [key, contestSlug] -> { seq } */
  contestBySlug: 'SELECT seq FROM contests WHERE election_key = ?1 AND slug = ?2 ORDER BY seq LIMIT 1',
  /** [key] -> { seq, name } */
  contestNames: 'SELECT seq, name FROM contests WHERE election_key = ?1 ORDER BY seq',
  /** [key, contestSlug] -> { name }: a contest's name by its slug (the Elections app's page titles) */
  contestNameBySlug: 'SELECT name FROM contests WHERE election_key = ?1 AND slug = ?2 ORDER BY seq LIMIT 1',
  /** [bodySlug] -> { body }: a body's name */
  bodyName: `SELECT COALESCE((SELECT body FROM ${T.elections} WHERE body_slug = ?1 AND body IS NOT NULL ORDER BY date DESC, key LIMIT 1),
      (SELECT body FROM election_cards WHERE ${PARTY_TOTALS_CARDS} AND body_slug = ?1 AND body IS NOT NULL ORDER BY date DESC, key LIMIT 1)) AS body`,
  /** [contestSlug] -> { name }: an area page's name, its latest contest's (as area-history names it) */
  areaName: `SELECT k.name FROM contests k JOIN ${T.elections} e ON e.key = k.election_key WHERE k.slug = ?1 ORDER BY e.date DESC, k.election_key DESC LIMIT 1`,
  /** [key, seq] -> the contest columns and meta */
  contest: `SELECT ${CONS_COLS}, meta FROM contests WHERE election_key = ?1 AND seq = ?2`,
  /** [key, seq] -> the candidacy columns, by first preferences */
  contestCandidates: `SELECT ${CAND_COLS} FROM candidacies WHERE election_key = ?1 AND contest_seq = ?2 ORDER BY first_prefs DESC, ord`,
  /** [key, seq] -> the count rows */
  contestCounts: `SELECT candidate_id AS candidateId, count_number AS countNumber, total_votes AS totalVotes, transfers, status FROM ${T.counts} WHERE election_key = ?1 AND contest_seq = ?2 ORDER BY count_number, ord`,
  /** [key, seq] -> the contest's map feature match */
  contestFeature: 'SELECT layer_id AS layerId, feature_id AS featureId, feature_name AS featureName, match_name AS matchName, matched FROM contest_features WHERE election_key = ?1 AND contest_seq = ?2',
  /** [key] -> the election columns and meta */
  election: `SELECT ${ELECTION_COLS}, meta FROM ${T.elections} WHERE key = ?1`,
  /** [key] -> { key, displayTitle, body, date, modes }: the election and its geography modes (results by area) */
  areaModes: `SELECT key, display_title AS displayTitle, body, date, json_extract(meta, '$.geographyModes') AS modes FROM ${T.elections} WHERE key = ?1`,
  /** [key] -> every contest with its feature match */
  electionContests: `SELECT ${CONS_COL_LIST.map((c) => `c.${c}`).join(', ')}, c.meta, `
    + 'f.feature_id AS featureId, f.feature_name AS featureName, f.matched '
    + 'FROM contests c '
    + 'LEFT JOIN contest_features f '
    + '  ON f.election_key = c.election_key AND f.contest_seq = c.seq '
    + 'WHERE c.election_key = ?1 ORDER BY c.seq',
  /** [] -> { entry } */
  manifest: 'SELECT entry FROM election_manifest ORDER BY ord, key',
  /** [key] -> { summary } */
  summary: 'SELECT summary FROM election_summaries WHERE election_key = ?1',
  /** [key] -> { shard } */
  provenance: 'SELECT shard FROM provenance_shards WHERE election_key = ?1',
  /** [file] -> { summary }: render/metadata's summaries by file name */
  summaryOfFile: 'SELECT summary FROM election_summaries WHERE file = ?1',
  // The original sources of the results (QA H5): the contest citations of
  // data/database/election-provenance.json, in the citations table under the contest file's
  // path relative to data/elections-source/data/elections/.
  /** [key, seq] -> one contest's own citations (OWN_CITATION), in their order */
  contestCitations: `SELECT ${CITE_COLS} FROM contests k JOIN citations ci ON ${CITES_CONTEST} WHERE k.election_key = ?1 AND k.seq = ?2 AND ${OWN_CITATION} ORDER BY ci.ord`,
  /** [key] -> an election's distinct sources, with how many of its contests cite each (and, for a dead link, its archived copy) */
  electionCitations: `SELECT ci.title, ci.publisher, ci.url, ci.host, ci.kind, COUNT(DISTINCT k.seq) AS contests, `
    + "MAX(ci.archive_url) AS archiveUrl, MAX(json_extract(ci.citation, '$.urlDead')) AS urlDead "
    + `FROM contests k JOIN citations ci ON ${CITES_CONTEST} `
    + 'WHERE k.election_key = ?1 GROUP BY ci.title, ci.publisher, ci.url, ci.host, ci.kind ORDER BY contests DESC, ci.title, ci.url LIMIT 40',
  /** [key] -> { n } how many contests the election has */
  electionContestCount: 'SELECT COUNT(*) AS n FROM contests WHERE election_key = ?1',
  /** [personId] -> each of a person's candidacies with its contest's citations */
  personCitations: `SELECT c.election_key AS electionKey, k.seq, k.name AS constituency, ${CITE_COLS} FROM candidacies c `
    + 'JOIN contests k ON k.election_key = c.election_key AND k.seq = c.contest_seq '
    + `JOIN citations ci ON ${CITES_CONTEST} WHERE c.person_id = ?1 AND ${OWN_CITATION} ORDER BY c.election_key, k.seq, c.ord, ci.ord`,
  /** [key, seq] -> one contest's election literature, in order: title, url, published, kind, archive, candidates (JSON [{ name, personId }]) */
  contestLiterature: `SELECT ${LIT_COLS}, ${LIT_PEOPLE} FROM contests k JOIN election_literature l ON ${LIT_CONTEST} WHERE k.election_key = ?1 AND k.seq = ?2 ORDER BY l.ord`,
  /** [key] -> the election literature about a whole election (no contest), in order */
  electionLiterature: `SELECT ${LIT_COLS} FROM election_literature l WHERE l.election_key = ?1 AND l.source_file = '' ORDER BY l.ord`,
  /** [personId] -> the election literature of a person's candidacies: electionKey, seq, constituency and the item */
  personLiterature: `SELECT c.election_key AS electionKey, k.seq, k.name AS constituency, ${LIT_COLS} FROM candidacies c `
    + 'JOIN contests k ON k.election_key = c.election_key AND k.seq = c.contest_seq '
    + `JOIN election_literature l ON ${LIT_CONTEST} `
    + 'WHERE c.person_id = ?1 AND EXISTS (SELECT 1 FROM json_each(l.candidates) j WHERE j.value = c.name) ORDER BY c.election_key, k.seq, l.ord',
  // The places contests were held (the Elections app's place search and area pages, 14 Nov 2026).
  // A place is a contest slug within a body: the records hold no identity for an area across
  // redistributions, so a page groups contests by their slug and says so.
  /** [] -> { slug, name, bodySlug, body, contests, firstYear, lastYear } per contest slug and body, elections only */
  areaIndex: `SELECT k.slug, MAX(k.name) AS name, e.body_slug AS bodySlug, MAX(e.body) AS body, COUNT(*) AS contests, MIN(e.year) AS firstYear, MAX(e.year) AS lastYear
     FROM contests k JOIN ${T.elections} e ON e.key = k.election_key
     WHERE e.contest_type = 'election' AND k.slug IS NOT NULL AND k.slug <> ''
     GROUP BY k.slug, e.body_slug ORDER BY k.slug, e.body_slug`,
  /**
   * [slug] -> the areas of a name, for the place lookup ("galway": Galway, County Galway, Galway
   * West): { slug, name, contests, bodies, body, firstYear, lastYear }, the name itself first, then
   * those with the most contests. The range ('galway-' up to 'galway.') is the slugs that start "galway-".
   */
  areasNamed: `SELECT k.slug, MAX(k.name) AS name, COUNT(*) AS contests, COUNT(DISTINCT e.body_slug) AS bodies, MAX(e.body) AS body, MIN(e.year) AS firstYear, MAX(e.year) AS lastYear
     FROM contests k JOIN ${T.elections} e ON e.key = k.election_key
     WHERE e.contest_type = 'election' AND (k.slug = ?1 OR k.slug = 'county-' || ?1 OR (k.slug >= ?1 || '-' AND k.slug < ?1 || '.'))
     GROUP BY k.slug ORDER BY k.slug = ?1 DESC, k.slug = 'county-' || ?1 DESC, contests DESC, k.slug LIMIT 12`,
  /**
   * [contestSlug] -> every contest with that slug, any body, oldest first: the election, the
   * contest, its boundary map (the election's source map and its name) and the feature match. The
   * CROSS JOINs keep SQLite on the elections, then contests_slug (election_key, slug), not a
   * scan of every contest.
   */
  areaContests: `SELECT e.key AS electionKey, e.slug AS electionSlug, e.display_title AS displayTitle, e.body, e.body_slug AS bodySlug,
       e.date, e.year, e.kind, e.contest_type AS contestType, e.voting_system AS votingSystem, e.contest_status AS contestStatus,
       e.layer_id AS layerId, e.source_map_id AS mapId, (SELECT m.name FROM maps m WHERE m.map_id = e.source_map_id) AS mapName,
       k.seq, k.name, k.slug AS contestSlug, k.seats_total AS seatsTotal, k.electorate, k.turnout_pct AS turnoutPct, k.quota, k.majority,
       f.matched
     FROM ${T.elections} e CROSS JOIN contests k ON k.election_key = e.key AND k.slug = ?1
     LEFT JOIN contest_features f ON f.election_key = k.election_key AND f.contest_seq = k.seq
     ORDER BY e.date, e.key, k.seq`,
  /** [contestSlug] -> the candidacies of every contest with that slug, in contest then ballot order */
  areaCandidates: `SELECT a.electionKey, a.seq, c.name, c.party_label AS party, c.party_as_printed AS partyAsPrinted, c.party_id AS partyId,
       json_extract(c.meta, '$.partyName') AS partyName, c.person_id AS personId,
       (SELECT p.slug FROM person_cards p WHERE p.id = c.person_id ORDER BY p.ord LIMIT 1) AS personSlug,
       c.first_prefs AS firstPrefs, c.elected, c.unopposed, c.status, c.colour, json_extract(c.meta, '$.seats') AS seats
     FROM (SELECT k.election_key AS electionKey, k.seq, e.date FROM ${T.elections} e CROSS JOIN contests k ON k.election_key = e.key AND k.slug = ?1) AS a
     CROSS JOIN candidacies c ON c.election_key = a.electionKey AND c.contest_seq = a.seq
     ORDER BY a.date, a.electionKey, a.seq, c.ord`,
  /**
   * [parts JSON: [[layer id, feature id, share 0-1], ...]] -> every election contest held on one of
   * those boundary features, with the share of the place in it and one row per member elected
   * (none for a contest with no winner on record): the place lookup (owner O-B, 29 Nov 2026;
   * packages/core/src/place-lookup.mjs contestsOf). Uses contest_features' (layer_id, feature_id) index.
   */
  placeContests: `WITH want AS (SELECT json_extract(value, '$[0]') AS layer, CAST(json_extract(value, '$[1]') AS TEXT) AS fid, json_extract(value, '$[2]') AS share FROM json_each(?1))
     SELECT e.key, e.slug, e.display_title AS title, e.body, e.body_slug AS bodySlug, e.date, e.kind,
       k.seq, k.name AS contest, k.slug AS contestSlug, k.seats_total AS seats, MAX(w.share) AS share,
       c.name AS winner, c.party_label AS party,
       (SELECT p.slug FROM person_cards p WHERE p.id = c.person_id ORDER BY p.ord LIMIT 1) AS personSlug, c.ord
     FROM want w
     JOIN contest_features f ON f.layer_id = w.layer AND f.feature_id = w.fid AND f.matched = 1
     JOIN contests k ON k.election_key = f.election_key AND k.seq = f.contest_seq
     JOIN ${T.elections} e ON e.key = f.election_key
     LEFT JOIN candidacies c ON c.election_key = k.election_key AND c.contest_seq = k.seq AND ${RETURNED_CANDIDACY}
     WHERE (e.contest_type IS NULL OR e.contest_type = 'election') AND COALESCE(e.placeholder, 0) = 0
     GROUP BY e.key, k.seq, c.ord
     ORDER BY e.date, e.key, k.seq, c.ord`,
});

export const ELECTION_CARDS = Object.freeze({
  /** [slugOrKey] -> { slug } an election's Browse slug */
  slugFor: "SELECT slug FROM election_cards WHERE (slug = ?1 OR key = ?1) AND entry_kind = 'election' ORDER BY (slug = ?1) DESC, ord LIMIT 1",
  /** [slug] -> { slug, entryKind, electionKey } */
  card: 'SELECT slug, entry_kind AS entryKind, election_key AS electionKey FROM election_cards WHERE slug = ?1',
  /** [offset] -> { card }: data/browse/elections.json in pages of 1,000 */
  cardsPage: 'SELECT card FROM election_cards ORDER BY ord, slug LIMIT 1000 OFFSET ?1',
  /** [] -> { list_card } the whole elections list */
  listCards: 'SELECT list_card FROM election_cards WHERE list_card IS NOT NULL ORDER BY ord, slug',
  /** [] -> { slug, parent }: every contest or overall entry with its election's slug */
  contestParents: `SELECT c.slug, p.slug AS parent FROM election_cards c
        JOIN election_cards p ON p.key = c.election_key AND p.entry_kind = 'election'
        WHERE c.entry_kind <> 'election' ORDER BY c.ord, c.slug`,
  /** [slug] -> { detail } */
  detail: 'SELECT detail FROM election_details WHERE slug = ?1',
  /** [slug] -> { title, key, date, body }: an election's title, key, date and body (the Elections app's page heads) */
  head: "SELECT json_extract(detail, '$.title') AS title, json_extract(detail, '$.key') AS key, json_extract(detail, '$.date') AS date, json_extract(detail, '$.body') AS body FROM election_details WHERE slug = ?1",
  /** [slug] -> { contests } */
  contests: 'SELECT contests FROM election_details WHERE slug = ?1',
  /** Filter clauses of the elections list, over placeholders such as ?1 */
  bodyFilter: (/** @type {string[]} */ slugs, /** @type {string[]} */ names) => `(body_slug IN (${slugs.join(', ')}) OR body IN (${names.join(', ')}))`,
  decadeFilter: (/** @type {string[]} */ decades) => `decade IN (${decades.join(', ')})`,
  wordFilter: (/** @type {string} */ placeholder) => `search_norm LIKE ${placeholder}`,
  /** [...binds] -> { list_card }; `page` is '' or ' LIMIT n OFFSET m' over bounded numbers */
  list: (/** @type {string} */ clause, /** @type {string} */ page) => `SELECT list_card FROM election_cards ${clause} ORDER BY ord, slug${page}`,
  /** [...binds] -> { n } */
  listCount: (/** @type {string} */ clause) => `SELECT COUNT(*) AS n FROM election_cards ${clause}`,
});
