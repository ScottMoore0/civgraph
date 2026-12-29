/**
 * Path-style Browse record pages: /browse/<type>/<slug>.
 *
 * WHY
 *
 * Browse is a single-page app routed in the hash (/browse/#/persons/gerry-adams-27771).
 * A search engine never sends the hash to the server and indexes everything after it as
 * one page, so 85,000 records were one URL titled "Browse - Civgraph". The build has long
 * written path-style `browseUrl`s (/browse/elections/<slug>) into the indexes and the
 * graph, but nothing served them: they were 404s.
 *
 * This serves the same Browse shell at those paths, with the record's own <title>, meta
 * description, canonical link and Open Graph tags, and its heading and summary already in
 * the hero, so a crawler that does not run JavaScript still sees what the page is. The
 * client reads the route from the path (site/browse/router.js parseRoute) and renders as it would from
 * the hash. sitemap.xml lists these URLs (scripts/build/build-sitemap.mjs).
 *
 * WHERE THE TITLES COME FROM
 *
 *   persons, sources, register-interests  D1 person_cards, sources, register_entries: the rows
 *                                         /_api/<type> serves (records tables, data design phase 2)
 *   elections (elections and contests)    D1 r_elections + contests + candidacies
 *   elections (grouped local years)       D1 election_cards, plus the year's static file
 *                                         /render/metadata/ni-local/<year>.json and the coverage
 *                                         file, for a server-rendered hero (grouped-year.js)
 *   parties                               D1 party_cards (and party_aliases for retired slugs)
 *   offices                               D1 office_cards (the facts model's office pages)
 *   maps                                  D1 map_cards (data design phase 3; R2 details/maps before)
 *   constituencies, bodies, publishers,   D1 browse_entities (Browse phases 2 and 3, 28 Nov 2026);
 *   places                                /browse/<type>/ is their server-rendered list page
 *
 * A record's description (the meta and Open Graph description) is a line of facts joined by
 * " · " ("Person · Sinn Féin · 1982–2016 · Belfast West, Louth · 15 contests"), never a
 * sentence the code composes (the owner's rule). A description that is the record's own data (a
 * source's or a map's description, an election's meta.description) is used as it is, with
 * nothing added. One exception (owner, 20 December 2026): a year of council elections from 1921 has
 * the results text written by rule from the records (scripts/build/build-election-texts.mjs), and
 * its page's description is that text.
 *
 * A record that is definitely absent answers 404 (with the shell, which says "not found");
 * a lookup that cannot be made (no binding, a failed query, a detail file under another
 * name) answers 200 with the generic Browse head, so an outage never turns real pages into
 * 404s. A record reached by another of its ids (a person by number, an election by key)
 * is redirected to its canonical slug, so each record is indexed once.
 *
 * Only the page-types registry's types are routed: _routes.json includes /browse/<type>/* for each, so
 * /browse/, browse.js (with the modules beside it) and browse.css never invoke a Function.
 *
 * SERVER-RENDERED BODIES (behind a flag)
 *
 * For the registry's `ssr` types the whole page can instead be rendered on the server from the
 * same D1 rows, in the shared shell (packages/ui/src/templates/records/), with what links to
 * the record (browse_links, loadRecordLinks). That happens only when CIVGRAPH_SSR_RECORDS names
 * the type (or 'all'), or for ?ssr=1 when CIVGRAPH_SSR_PREVIEW is set; with neither, a record
 * gets the Browse shell with its head. The entity types have no Browse view of their own, so
 * their shell shows Browse's directory. Their list pages (/browse/<type>/) are always
 * server-rendered: there is no other list of them.
 */
import { reportError } from '../handlers/_error.js';
import { ELECTIONS_APP_NOINDEX } from '../handlers/elections/app-head.js';
import { browseMapRecord } from '../handlers/_maps.js';
import { dateText, listText, numberText, percentText, slugify, yearSpan } from '@civgraph/core/format.js';
import { datasetVersion, htmlResponse } from '../respond.js';
import { renderRecordPage, ssrMode } from '@civgraph/ui/templates/records/index.js';
import { withShareTags } from '@civgraph/ui/templates/share.js';
import { loadElectionPage, loadPersonContestSources, loadPersonLiterature } from './election.js';
import { loadEntity, loadEntityList } from './entity.js';
import { NO_LINKS, loadRecordLinks } from './links.js';
import { loadRegisterInterestPage } from './register-interest.js';
import { loadSourcePage } from './source.js';
import { loadPartyProfile } from './party.js';
import { RESULTS_PER_PAGE, VOTES_PER_PAGE, loadPersonDivisionVotes, loadPersonResults, loadPersonVotes } from './person.js';
import { renderPersonResultsPage } from '@civgraph/ui/templates/records/person-results.js';
import { renderPersonVotesPage, votesFilterExists, votesQuery } from '@civgraph/ui/templates/records/person-votes.js';
import { counted, entityFactLine, factLine, listPageNumber, pagerState, renderEntityListPage } from '@civgraph/ui/templates/records/entity-list.js';
import { groupedYearHero, groupedYearKey } from '@civgraph/ui/templates/records/grouped-year.js';
import { PAGE_TYPES } from '@civgraph/ui/page-types.mjs';
import { notAPartyLabels } from '@civgraph/core/party-names.mjs';
import { ELECTION_SOURCE_PREFIX, resolveElectionSlugAlias, retiredRoundListTarget } from '@civgraph/core/election-slug-aliases.js';
import { resolveEntitySlugAlias } from '@civgraph/core/entity-slug-aliases.js';
import { statisticOfSourceSlug } from '@civgraph/core/statistic-source-slug.mjs';
import { retiredPersonTarget } from '@civgraph/core/retired-person-ids.mjs';
import { SITE, binding } from '@civgraph/config';
import { asStore } from '@civgraph/storage/d1.js';
import { CARDS } from '../queries/cards.js';
import { ELECTION_PAGES, RECORD_PAGES } from '../queries/pages.js';

// Retired election and contest slugs (packages/core/src/election-slug-aliases.js): lookupElection
// finds the record under its new slug and the handler's slug check answers 301.
export { slugify, resolveElectionSlugAlias };
export const SITE_ORIGIN = SITE.origin;
const SITE_NAME = 'Civgraph';
const DESCRIPTION_LIMIT = 300;
// What a person's party list holds for candidacies with no label: the labels the parties registry
// says stand for no party in candidacies (noPartyLabels: No label, No party recorded).
const NOT_A_PARTY = notAPartyLabels('candidacies');

/**
 * @typedef {CivgraphEnv} Env
 * @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore
 * @typedef {import('@civgraph/ui/templates/records/person.js').PersonRecord} PersonRecord
 * @typedef {import('@civgraph/ui/templates/records/grouped-year.js').YearCard} YearCard
 * @typedef {import('@civgraph/ui/templates/records/grouped-year.js').YearFile} YearFile
 * @typedef {import('@civgraph/ui/templates/records/grouped-year.js').YearCoverage} YearCoverage
 *
 * @typedef {object} RecordHeadFields  what recordMeta reads from a record of any type
 * @property {string} [title]
 * @property {string} [name]
 * @property {string} [memberName]
 * @property {string} [slug]
 * @property {string} [id]
 * @property {string} [key]
 * @property {string} [electedBody]
 * @property {string} [date]
 * @property {number} [interestCount]
 * @property {string} [description]
 * @property {string} [subtitle]
 * @property {string | string[]} [provider]
 * @property {string} [shortName]             a party: its initials
 * @property {number} [occurrenceCount]       a party: the candidacies under its label
 * @property {number} [relatedElectionCount]  a party card: the elections whose party table lists it
 * @property {unknown[]} [relatedElections]   a party detail: those elections
 * @typedef {RecordHeadFields & PersonRecord & { nonCandidate?: boolean }} BrowseRecord
 *   a Browse record (a card or detail JSON from D1): the fields this file reads
 *
 * @typedef {{ key: string, slug: string, year: number, card: YearCard }} GroupedYear
 * @typedef {object} RecordHead  a record page's head: what the shell and the redirect need
 * @property {string} title
 * @property {string} description
 * @property {string} slug                 the canonical slug
 * @property {string} [electionKey]        an election or contest page: its election
 * @property {number} [contestSeq]         a contest page: its contest
 * @property {string} [appPath]            an election or contest page: its page in the Elections app
 *                                         (/elections/<slug>/[<contest>/]), canonical once the app is public
 * @property {GroupedYear} [groupedYear]   a grouped local-election year
 */

/**
 * The record types with a page of their own, /browse/<type>/<slug>: the page-types registry
 * (packages/ui/src/page-types.mjs), in its order, with what a record page's head reads.
 * @type {Record<string, { singular: string, table?: string, aliasTable?: string, entity?: true }>}
 */
export const BROWSE_PAGE_TYPES = Object.fromEntries(PAGE_TYPES.map(({ id, singular, table, aliasTable, entity }) => [id, {
  singular,
  ...(table ? { table } : {}),
  ...(aliasTable ? { aliasTable } : {}),
  ...(entity ? { entity: /** @type {const} */ (true) } : {}),
}]));

/**
 * Whether a type's records are browse_entities rows (constituencies, bodies, publishers, places).
 * @param {string} type
 * @returns {boolean}
 */
export const isEntityType = (type) => Boolean(BROWSE_PAGE_TYPES[type]?.entity);

const htmlEscape = (/** @type {unknown} */ value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

/**
 * Cut at a word boundary, so a description never ends mid-word.
 * @param {unknown} text
 * @param {number} [limit]
 * @returns {string}
 */
export function clip(text, limit = DESCRIPTION_LIMIT) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > limit * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

/**
 * The parsed JSON of a D1 text column, or null.
 * @param {unknown} text
 * @returns {unknown}
 */
function parseJson(text) {
  try {
    return JSON.parse(/** @type {string} */ (text));
  } catch {
    return null;
  }
}

/** "Gerry Adams – Person – Civgraph"; elections already say what they are. */
/**
 * @param {string} type
 * @param {string} title
 * @returns {string}
 */
export function pageTitle(type, title) {
  const singular = BROWSE_PAGE_TYPES[type]?.singular;
  return type === 'elections' || !singular
    ? `${title} – ${SITE_NAME}`
    : `${title} – ${singular} – ${SITE_NAME}`;
}

/**
 * A person page's description: "Person · Sinn Féin · 1982–2016 · Belfast West, Louth · 15
 * contests · elected 13". "No label" is the absence of a party, not one (site QA 12 Nov).
 * @param {BrowseRecord} record
 * @returns {string}
 */
export function personDescription(record) {
  const parties = (record.parties || []).map((party) => party.name)
    .filter((name) => name && !NOT_A_PARTY.has(name));
  const places = (record.constituencies || []).map((place) => place.name);
  const stood = Number(record.totals?.stood) || (record.elections || []).length;
  const elected = Number(record.totals?.elected)
    || (record.elections || []).filter((row) => row.elected).length;
  // A registered non-candidate (a Northern Ireland Office minister): the office is the record.
  if (!stood && !places.length && record.nonCandidate && record.subtitle) return factLine(['Person', record.subtitle]);
  return factLine([
    'Person',
    listText(parties, 3),
    yearSpan(record.firstYear, record.lastYear),
    listText(places, 4),
    counted(stood, 'contest', 'contests'),
    elected ? `elected ${numberText(elected)}` : '',
  ]);
}

/**
 * A party page's description: "Party / label · UUP · 1905–2024 · 1,234 candidacies · 12
 * elections with party results". The candidacies are counted as well as the elections whose
 * party table lists it: 315 ballot-paper labels are in no party table, however many candidacies
 * carried the label (site QA 12 Nov).
 * @param {BrowseRecord} record
 * @param {string} title
 * @returns {string}
 */
export function partyDescription(record, title) {
  const linked = Number(record.relatedElectionCount ?? record.relatedElections?.length) || 0;
  return factLine([
    BROWSE_PAGE_TYPES['parties']?.singular,
    record.shortName && record.shortName !== title ? record.shortName : '',
    yearSpan(record.firstYear, record.lastYear),
    counted(record.occurrenceCount, 'candidacy', 'candidacies'),
    counted(linked, 'election with party results', 'elections with party results'),
  ]);
}

/**
 * A map page's description. A full description is the map's own and stays as written. Many maps
 * share their category's tagline ("Electoral ward boundaries" on 19 maps): a tagline is a fact
 * of the map, so it goes in the map's fact line, after its type.
 * @param {string} title
 * @param {string} description
 * @returns {string}
 */
export function mapDescription(title, description) {
  const text = String(description || '').trim();
  if (!text || /[.!?]$/.test(text) || text.length > 80 || text.toLowerCase().includes(String(title).toLowerCase())) return text;
  return factLine([BROWSE_PAGE_TYPES['maps']?.singular, text]);
}

/**
 * @param {string} type
 * @param {BrowseRecord} record
 * @returns {RecordHead}
 */
function recordMeta(type, record) {
  const title = record.title || record.name || record.memberName || record.slug;
  const singular = BROWSE_PAGE_TYPES[type]?.singular || '';
  let description = '';
  if (type === 'persons') description = personDescription(record);
  else if (isEntityType(type)) description = entityFactLine(type, /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (record)));
  else if (type === 'register-interests') {
    description = factLine([
      'Register of interests',
      record.memberName || title,
      record.electedBody,
      dateText(record.date),
      counted(record.interestCount, 'interest', 'interests'),
    ]);
  } else if (type === 'parties' && !record.description) {
    description = partyDescription(record, /** @type {string} */ (title));
  } else {
    description = record.description || record.subtitle || '';
    if (type === 'maps') description = mapDescription(/** @type {string} */ (title), description);
    const provider = Array.isArray(record.provider) ? record.provider.join(', ') : record.provider;
    if (!description && provider) description = factLine([singular, provider]);
  }
  return {
    title: /** @type {string} */ (title),   // every record has at least its slug
    description: clip(description || factLine([singular, title])),
    slug: /** @type {string} */ (record.slug || slugify(record.id || record.key || title)),
  };
}

/**
 * @param {RecordStore | D1Database} source
 * @param {string} table       the cards table (person_cards, sources, register_entries)
 * @param {string} slug
 * @param {string} [aliasTable]
 * @returns {Promise<BrowseRecord | null>}
 */
async function lookupTableRecord(source, table, slug, aliasTable = `${table}_aliases`) {
  const db = asStore(source);
  // Ordered, so a value that is one record's slug and another's id resolves the same way
  // whatever order the rows were loaded in (data design 4.3, query 7).
  const row = await db.first(CARDS.bySlug(table, 'card AS record'), [slug]);
  if (row?.['record']) return /** @type {BrowseRecord | null} */ (parseJson(row['record']));
  // An old address (a source merged into another, a person's earlier id) redirects to the
  // record it now belongs to: the caller sends a 301 when the slugs differ.
  let aliased = null;
  try {
    aliased = await db.first(CARDS.byAlias(table, 'card AS record', aliasTable), [slug]);
  } catch {
    return null;   // no aliases table yet
  }
  if (aliased?.['record']) return /** @type {BrowseRecord | null} */ (parseJson(aliased['record']));
  // An election's source page follows its election's renamed slug (Bangor and Lisburn 1920).
  // The _redirects lines for these never fired: Pages does not apply _redirects to a route a
  // Function serves (site QA 12 Nov).
  if (table === 'sources' && String(slug).startsWith(ELECTION_SOURCE_PREFIX)) {
    const renamed = ELECTION_SOURCE_PREFIX + resolveElectionSlugAlias(String(slug).slice(ELECTION_SOURCE_PREFIX.length));
    if (renamed !== slug) return lookupTableRecord(db, table, renamed, aliasTable);
  }
  // A person's slug is their name and registry id. When a re-stamp retires the id (a merge) or
  // the name changes, the published slug is neither a record nor an alias; its id still is
  // (the person's own id, or a merged-away id in person_aliases), so the address is answered
  // through it and the caller's slug check sends the 301.
  const id = table === 'person_cards' ? /^[a-z0-9-]+-(\d+)$/.exec(String(slug))?.[1] : null;
  return id ? lookupTableRecord(db, table, id, aliasTable) : null;
}

/**
 * An election, an election's overall results, or one contest (a constituency or DEA).
 *
 * Election slugs are the key with "__" made "-" (dail-eireann__2024-11-29 ->
 * dail-eireann-2024-11-29); a contest adds the constituency's slug, and the NI Forum's
 * province-wide list is "regional-list". No election slug is a prefix of another, so the
 * longest match is the only match.
 */
/**
 * A grouped local-election year (ni-local-1946, ireland-local-1911): not an r_elections row but a
 * Browse card listing its council rounds. Null when there is no such year.
 * @param {RecordStore | D1Database} source
 * @param {string} slug
 * @returns {Promise<RecordHead | null>}
 */
export async function lookupGroupedYear(source, slug) {
  const grouped = groupedYearKey(slug);
  if (!grouped) return null;
  const row = await asStore(source).first(ELECTION_PAGES.groupedYear, [grouped.slug]);
  const card = /** @type {(YearCard & { slug?: string }) | null} */ (parseJson(row?.['card'] || ''));
  if (!card) return null;
  const title = card.title || grouped.key;
  return {
    title,
    description: clip(card.description || factLine(['Council elections', String(grouped.year)])),
    slug: card.slug || grouped.slug,
    groupedYear: { ...grouped, card },
  };
}

/**
 * A polling day of 1934, 1955 or 1960 held only as council statistics (stream w52-local-stat-dates),
 * or an election held only as party totals (the Cork Corporation's, w62-1901-cork):
 * an election card and detail with no r_elections row and no contests. Its head only: there is no
 * server-rendered election page for it (no electionKey), so Browse serves its shell, and the
 * Elections app's page shows the council table. Null when there is no such day.
 * @param {RecordStore} db
 * @param {string} slug
 * @returns {Promise<RecordHead | null>}
 */
async function lookupStatisticsOnlyDay(db, slug) {
  const row = /** @type {{ slug: string, title: string | null, description: string | null } | null} */ (
    await db.first(ELECTION_PAGES.statisticsOnlyDay, [slug]));
  if (!row) return null;
  return {
    title: row.title || row.slug,
    description: clip(row.description || ''),
    slug: row.slug,
    appPath: `/elections/${encodeURIComponent(row.slug)}/`,
  };
}

/**
 * @param {RecordStore | D1Database} source
 * @param {string} slug
 * @returns {Promise<RecordHead | null>}
 */
export async function lookupElection(source, slug) {
  const db = asStore(source);
  const wanted = resolveElectionSlugAlias(slug);
  // A grouped year first: its slug is no election's, and r_elections does not hold it.
  if (groupedYearKey(wanted)) {
    const year = await lookupGroupedYear(db, wanted);
    if (year) return year;
  }
  // r_elections.slug is the key with "__" made "-". A contest slug is its election's slug plus
  // the contest's own (contests.slug), so the election is the longest slug that prefixes it.
  const election = /** @type {{ key: string, slug: string | null, title: string | null, body: string | null, date: string | null, votingSystem: string | null, meta: string | null } | null} */ (
    await db.first(ELECTION_PAGES.electionOfSlug, [wanted]));
  if (!election) return lookupStatisticsOnlyDay(db, wanted);
  const meta = /** @type {{ constituencies?: unknown, description?: string }} */ (parseJson(election.meta || '') || {});
  const electionTitle = election.title || election.key;
  const electionSlug = election.slug || slugify(election.key);
  const remainder = wanted === election.key || wanted === electionSlug ? '' : wanted.slice(electionSlug.length + 1);
  const when = election.date ? dateText(election.date) : '';
  // A referendum has options, not candidates, parties or seats (site QA 12 Nov: "1 seat ...
  // Elected: No.").
  const referendum = /referendum/i.test(`${electionTitle} ${election.body || ''} ${election.key}`);

  if (!remainder) {
    const count = Array.isArray(meta.constituencies) ? meta.constituencies.length : 0;
    return {
      title: electionTitle,
      description: clip(meta.description || factLine([referendum ? 'Referendum' : 'Election', election.body, when, counted(count, 'constituency', 'constituencies')])),
      slug: electionSlug,
      electionKey: election.key,
      appPath: `/elections/${encodeURIComponent(electionSlug)}/`,
    };
  }
  if (remainder === 'overall-results') {
    return {
      // The same title the Browse build gives the card (electionResultEntryLabel), en dash and all.
      title: `Overall results – ${electionTitle}`,
      description: clip(factLine(['Overall results', electionTitle, when])),
      slug: `${electionSlug}-overall-results`,
      electionKey: election.key,
      appPath: `/elections/${encodeURIComponent(electionSlug)}/`,
    };
  }

  const contest = /** @type {{ seq: number, name: string, slug: string, electorate: number | null, turnoutPct: number | null, seatsTotal: number | null, quota: number | null } | null} */ (
    await db.first(ELECTION_PAGES.contestOfSlug, [election.key, remainder]));
  if (!contest) return null;
  const forum = contest.slug === 'regional-list';
  const name = forum ? 'Regional List' : contest.name;
  const elected = /** @type {{ name: string, party: string | null, elected: number | boolean | string | null }[]} */ (
    await db.all(ELECTION_PAGES.contestWinners, [election.key, contest.seq]));
  const winners = elected
    .filter((row) => row.elected === 1 || row.elected === true || row.elected === '1')
    .map((row) => row.name);
  const outcome = !winners.length ? ''
    : referendum ? `Majority: ${listText(winners, 2)}` : `Elected: ${listText(winners, 6)}`;
  const description = factLine([
    referendum ? 'Referendum result' : 'Constituency result',
    electionTitle,
    when,
    referendum ? '' : counted(contest.seatsTotal, 'seat', 'seats'),
    contest.electorate ? `electorate ${numberText(contest.electorate)}` : '',
    contest.turnoutPct ? `turnout ${percentText(contest.turnoutPct)}` : '',
    contest.quota && !referendum ? `quota ${numberText(contest.quota)}` : '',
    outcome,
  ]);
  return {
    title: `${name} – ${electionTitle}`,
    description: clip(description),
    slug: `${electionSlug}-${contest.slug}`,
    electionKey: election.key,
    contestSeq: contest.seq,
    appPath: `/elections/${encodeURIComponent(electionSlug)}/${encodeURIComponent(contest.slug)}/`,
  };
}

/** A party's detail record from D1, following a retired slug to the party it is now. */
/**
 * @param {RecordStore | D1Database} source
 * @param {string} slug
 * @returns {Promise<BrowseRecord | null>}
 */
export async function lookupPartyRecord(source, slug) {
  const wanted = slug.toLowerCase();
  const row = await asStore(source).first(RECORD_PAGES.party, [wanted]);
  if (!row) return null;
  return /** @type {BrowseRecord | null} */ (parseJson(row['detail'] || '') || parseJson(row['card'] || ''));
}

/** An office's page record from D1 (office_cards, built by scripts/build/build-office-pages.mjs). */
/**
 * @param {RecordStore | D1Database} source
 * @param {string} slug
 * @returns {Promise<BrowseRecord | null>}
 */
export async function lookupOfficeRecord(source, slug) {
  const row = await asStore(source).first(RECORD_PAGES.office, [String(slug)]);
  if (!row) return null;
  return /** @type {BrowseRecord | null} */ (parseJson(row['detail'] || '') || parseJson(row['card'] || ''));
}

/**
 * A map's page record from D1 (map_cards, the Browse build's map pages): by slug, or by map id.
 * Null when it certainly does not exist; undefined when the table is empty (a database loaded
 * without the Browse build), so the page keeps the generic head rather than answering 404.
 * @param {RecordStore | D1Database} source
 * @param {string} slug
 * @returns {Promise<BrowseRecord | null | undefined>}
 */
export async function lookupMapRecord(source, slug) {
  const db = asStore(source);
  const row = await browseMapRecord(db, String(slug));
  if (row) return /** @type {BrowseRecord | null} */ (parseJson(row['detail'] || '') || parseJson(row['card'] || ''));
  const any = await db.first(RECORD_PAGES.anyMap);
  return any ? null : undefined;
}

/**
 * An entity page's record (browse_entities.detail): null when it certainly does not exist,
 * undefined when that cannot be told (no binding, no table, an empty one).
 * @param {Env} env
 * @param {string} type
 * @param {string} slug
 * @returns {Promise<BrowseRecord | null | undefined>}
 */
export async function lookupEntityRecord(env, type, slug) {
  const db = binding(env, 'ELECTIONS_DB');
  if (!isEntityType(type) || !slug || !db) return undefined;
  return /** @type {Promise<BrowseRecord | null | undefined>} */ (loadEntity(/** @type {D1Database} */ (db), type, slug));
}

/**
 * The whole browse_* record for a D1-backed type (persons, sources, register-interests):
 * the object, null when it certainly does not exist, undefined when that cannot be told.
 * @param {Env} env
 * @param {string} type
 * @param {string} slug
 * @returns {Promise<BrowseRecord | null | undefined>}
 */
export async function lookupBrowseTableRecord(env, type, slug) {
  const config = BROWSE_PAGE_TYPES[type];
  if (!config?.table || !slug || !binding(env, 'ELECTIONS_DB')) return undefined;
  return lookupTableRecord(/** @type {D1Database} */ (binding(env, 'ELECTIONS_DB')), config.table, slug, config.aliasTable);
}

/**
 * @param {Env} env
 * @param {string} type
 * @param {string} slug
 * @returns {Promise<RecordHead | null | undefined>}
 *   the record's head; null when it certainly does not exist; undefined when that cannot
 *   be told, in which case the page is served with the generic head.
 */
export async function lookupBrowseRecord(env, type, slug) {
  const config = BROWSE_PAGE_TYPES[type];
  if (!config || !slug) return undefined;
  if (config.entity) {
    const record = await lookupEntityRecord(env, type, slug);
    return record ? recordMeta(type, record) : record;
  }
  if (config.table) {
    const record = await lookupBrowseTableRecord(env, type, slug);
    return record ? recordMeta(type, record) : record;
  }
  if (type === 'elections') {
    if (!binding(env, 'ELECTIONS_DB')) return undefined;
    return lookupElection(/** @type {D1Database} */ (binding(env, 'ELECTIONS_DB')), slug);
  }
  if (type === 'parties') {
    if (!binding(env, 'ELECTIONS_DB')) return undefined;
    const item = await lookupPartyRecord(/** @type {D1Database} */ (binding(env, 'ELECTIONS_DB')), slug);
    return item ? recordMeta(type, item) : null;
  }
  if (type === 'offices') {
    if (!binding(env, 'ELECTIONS_DB')) return undefined;
    try {
      const item = await lookupOfficeRecord(/** @type {D1Database} */ (binding(env, 'ELECTIONS_DB')), slug);
      return item ? recordMeta(type, item) : null;
    } catch {
      return undefined;   // a database without office_cards: the generic head
    }
  }
  if (type === 'maps') {
    if (!binding(env, 'ELECTIONS_DB')) return undefined;
    try {
      const item = await lookupMapRecord(/** @type {D1Database} */ (binding(env, 'ELECTIONS_DB')), slug);
      return item ? recordMeta(type, item) : item;
    } catch {
      return undefined;   // a database without map_cards: the generic head
    }
  }
  return undefined;
}

/**
 * @param {string} type
 * @param {string} slug
 * @returns {string}
 */
export function canonicalUrl(type, slug) {
  return `${SITE_ORIGIN}/browse/${type}/${encodeURIComponent(slug)}`;
}

/**
 * A record page's canonical address: its Browse address, except an election's or a contest's
 * once the Elections app is public, which is its page in the app (owner decision O1, 28 Nov 2026:
 * the app's pages are canonical and Browse points to them). While the app is not public
 * (ELECTIONS_APP_NOINDEX, cleared by the go-public change set) Browse keeps its own.
 * @param {string} type @param {{ slug: string, appPath?: string }} found
 * @param {boolean} [appPublic]
 * @returns {string}
 */
export function recordCanonical(type, found, appPublic = !ELECTIONS_APP_NOINDEX) {
  if (type === 'elections' && appPublic && found.appPath) return `${SITE_ORIGIN}${found.appPath}`;
  return canonicalUrl(type, found.slug);
}

/**
 * Put a record's head and hero into the Browse shell.
 *
 * String edits rather than HTMLRewriter so the same code runs under Node in
 * browse-pages.test.mjs. The shell is our own file (browse/index.html) and every
 * edit asserts nothing: a pattern that no longer matches leaves the shell as it was, which
 * still works, just without the record's head.
 * @param {string} html  the shell
 * @param {{ title?: string, description?: string, canonical?: string, kicker?: string, heading?: string, heroHtml?: string | null }} head
 * @returns {string}
 */
export function renderBrowseShell(html, { title, description, canonical, kicker, heading, heroHtml }) {
  let out = html;
  if (title) out = out.replace(/<title>[^<]*<\/title>/i, `<title>${htmlEscape(title)}</title>`);
  if (description) {
    out = out.replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${htmlEscape(description)}">`);
  }
  if (canonical) {
    // The record's canonical, Open Graph and Twitter card in place of the shell's own (/browse/'s),
    // so a pasted record link previews as the record, with the share image (QA 2026-11-11, H1).
    out = withShareTags(out, {
      title: title || SITE_NAME,
      description,
      url: canonical,
      type: kicker === 'Person' ? 'profile' : 'website',
    });
  }
  if (heroHtml) {
    out = out.replace(/(<div id="browseHero" class="browse-hero">)(<\/div>)/, (_m, open, close) => `${open}${heroHtml}${close}`);
  } else if (heading) {
    const hero = `<p class="browse-kicker">${htmlEscape(kicker || 'Browse')}</p>`
      + `<h1 class="browse-title">${htmlEscape(heading)}</h1>`
      + (description ? `<p class="browse-description">${htmlEscape(description)}</p>` : '');
    out = out.replace(/(<div id="browseHero" class="browse-hero">)(<\/div>)/, `$1${hero}$2`);
  }
  return out;
}

/**
 * @param {FunctionContext} context
 * @param {URL} url
 */
async function fetchShell(context, url) {
  const shellUrl = new URL('/browse/', url);
  if (binding(context.env, 'ASSETS')?.fetch) return /** @type {NonNullable<Env['ASSETS']>} */ (binding(context.env, 'ASSETS')).fetch(new Request(shellUrl));
  return fetch(shellUrl);
}

/** A committed static JSON file (the grouped years' files), or null. */
/**
 * @param {FunctionContext} context
 * @param {URL} url
 * @param {string} pathname
 * @returns {Promise<unknown>}
 */
async function fetchStaticJson(context, url, pathname) {
  try {
    const assetUrl = new URL(pathname, url);
    const res = binding(context.env, 'ASSETS')?.fetch ? await /** @type {NonNullable<Env['ASSETS']>} */ (binding(context.env, 'ASSETS')).fetch(new Request(assetUrl)) : await fetch(assetUrl);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** The server-rendered hero of a grouped year: its rounds, completeness, hatching and map link. */
/**
 * @param {FunctionContext} context
 * @param {URL} url
 * @param {GroupedYear} grouped
 * @returns {Promise<string>}
 */
async function groupedYearHeroHtml(context, url, grouped) {
  const [yearFile, coverage] = /** @type {[(YearFile & { key?: string }) | null, { years?: (YearCoverage & { key?: string })[] } | null]} */ (await Promise.all([
    fetchStaticJson(context, url, `/render/metadata/ni-local/${grouped.year}.json`),
    fetchStaticJson(context, url, '/render/metadata/ni-local-coverage.json'),
  ]));
  const year = yearFile && yearFile.key === grouped.key ? yearFile : null;
  const cover = (coverage?.years || []).find((y) => y.key === grouped.key) || null;
  return String(groupedYearHero({ card: grouped.card, yearFile: year, coverage: cover }));
}

/** @param {string} value */
function decodePath(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * /browse/<entity type>/: the type's list, server-rendered, one page of 50 (?page=N). A page
 * number that is not one, or past the end, is a 404; a database without the entity pages (or an
 * outage) sends the reader to Browse's own list, as the older types' empty paths do.
 * @param {FunctionContext} context
 * @param {URL} url
 * @param {string} type  an entity page type
 * @returns {Promise<Response>}
 */
async function entityListResponse(context, url, type) {
  const fallback = () => Response.redirect(`${url.origin}/browse/#/${type}`, 302);
  const db = binding(context.env, 'ELECTIONS_DB');
  if (!db) return fallback();
  const wanted = listPageNumber(url.searchParams.get('page'));
  const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=60' } });
  if (wanted === null) return notFound();
  /** @type {Awaited<ReturnType<typeof loadEntityList>>} */
  let list;
  try {
    list = await loadEntityList(/** @type {D1Database} */ (db), type, wanted);
  } catch (error) {
    reportError(context.env, `browse-list:${type}`, error);
    list = undefined;
  }
  if (!list) return fallback();
  const state = pagerState(list.total, list.page, list.perPage);
  if (state.page > state.pages) return notFound();
  return htmlResponse(context.request, renderEntityListPage(list), {
    cacheControl: 'public, max-age=300',
    datasetVersion: await datasetVersion(db),
  });
}

/**
 * /browse/persons/<slug>/results: a person's election results, server-rendered, one page of 50
 * (?page=N; packages/ui/src/templates/records/person-results.js). Always rendered here, as the
 * entity lists are: Browse has no other readable list of them. A person reached by another of
 * their ids or an old slug is sent to the canonical address; a person who does not exist, a
 * page number that is not one or a page past the end is a 404; a database outage sends the reader
 * to the person's page.
 * @param {FunctionContext} context
 * @param {URL} url
 * @param {string} slug  the person's slug as asked
 * @returns {Promise<Response>}
 */
async function personResultsResponse(context, url, slug) {
  const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=60' } });
  const wanted = listPageNumber(url.searchParams.get('page'));
  if (wanted === null || !slug || slug.includes('/')) return notFound();
  const personPage = () => Response.redirect(`${url.origin}/browse/persons/${encodeURIComponent(slug)}`, 302);
  const db = binding(context.env, 'ELECTIONS_DB');
  if (!db) return personPage();
  /** @type {BrowseRecord | null | undefined} */
  let record;
  /** @type {Awaited<ReturnType<typeof loadPersonResults>>} */
  let results;
  try {
    record = await lookupBrowseTableRecord(context.env, 'persons', slug);
    if (record === null) return notFound();
    if (!record) return personPage();
    const head = recordMeta('persons', record);
    if (head.slug && head.slug !== slug && head.slug.toLowerCase() !== slug.toLowerCase()) {
      return Response.redirect(`${url.origin}/browse/persons/${encodeURIComponent(head.slug)}/results${url.search}`, 301);
    }
    results = await loadPersonResults(/** @type {D1Database} */ (db), record.id ?? null, wanted);
  } catch (error) {
    reportError(context.env, 'browse-person-results', error);
    return personPage();
  }
  const state = pagerState(results.total, wanted, RESULTS_PER_PAGE);
  if (state.page > state.pages) return notFound();
  const head = recordMeta('persons', record);
  const elections = /** @type {import('@civgraph/ui/templates/records/person-results.js').ResultsShare[]} */ (record.elections || []);
  return htmlResponse(context.request, renderPersonResultsPage({
    person: { name: head.title, slug: head.slug || slug, elections },
    rows: results.rows,
    total: results.total,
    page: state.page,
    perPage: RESULTS_PER_PAGE,
  }), {
    cacheControl: 'public, max-age=300',
    datasetVersion: await datasetVersion(db),
  });
}

/**
 * /browse/persons/<slug>/votes: a person's votes in divisions, server-rendered, one page of 50
 * (?chamber=<body>&year=YYYY&page=N; packages/ui/src/templates/records/person-votes.js), always
 * rendered here as the results page is. The person lookup, then one batch (the person's vote counts
 * by body and year, the page's rows, the votes index). A person reached by another of their ids or
 * an old slug is sent to the canonical address; a person who does not exist or has no votes, a
 * malformed query, a chamber or year they did not vote in, or a page past the end is a 404; a
 * database outage sends the reader to the person's page.
 * @param {FunctionContext} context
 * @param {URL} url
 * @param {string} slug  the person's slug as asked
 * @returns {Promise<Response>}
 */
async function personVotesResponse(context, url, slug) {
  const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=60' } });
  const wanted = votesQuery(url.searchParams);
  if (wanted === null || !slug || slug.includes('/')) return notFound();
  const personPage = () => Response.redirect(`${url.origin}/browse/persons/${encodeURIComponent(slug)}`, 302);
  const db = binding(context.env, 'ELECTIONS_DB');
  if (!db) return personPage();
  /** @type {BrowseRecord | null | undefined} */
  let record;
  /** @type {Awaited<ReturnType<typeof loadPersonDivisionVotes>>} */
  let votes;
  try {
    record = await lookupBrowseTableRecord(context.env, 'persons', slug);
    if (record === null) return notFound();
    if (!record) return personPage();
    const head = recordMeta('persons', record);
    if (head.slug && head.slug !== slug && head.slug.toLowerCase() !== slug.toLowerCase()) {
      return Response.redirect(`${url.origin}/browse/persons/${encodeURIComponent(head.slug)}/votes${url.search}`, 301);
    }
    votes = await loadPersonDivisionVotes(/** @type {D1Database} */ (db), record.id ?? null, { page: wanted.page, ...wanted.filter });
  } catch (error) {
    reportError(context.env, 'browse-person-votes', error);
    return personPage();
  }
  if (!votesFilterExists(votes.facets, wanted.filter) || !votes.rows.length) return notFound();
  const head = recordMeta('persons', record);
  return htmlResponse(context.request, renderPersonVotesPage({
    person: { name: head.title, slug: head.slug || slug },
    facets: votes.facets,
    rows: votes.rows,
    index: votes.index,
    filter: wanted.filter,
    page: wanted.page,
    perPage: VOTES_PER_PAGE,
  }), {
    cacheControl: 'public, max-age=300',
    datasetVersion: await datasetVersion(db),
  });
}

/** The onRequestGet for /browse/<type>/*. */
/**
 * @param {string} type  a BROWSE_PAGE_TYPES key
 * @returns {(context: FunctionContext) => Promise<Response>}
 */
export function browsePageHandler(type) {
  return async function onRequestGet(context) {
    const url = new URL(context.request.url);
    const prefix = `/browse/${type}/`;
    const slug = decodePath(url.pathname.slice(prefix.length)).replace(/\/+$/, '').trim();
    if (!slug && isEntityType(type)) return entityListResponse(context, url, type);
    if (!slug) return Response.redirect(`${url.origin}/browse/#/${type}`, 302);
    // A retired entity, office, map or source slug (packages/core/src/entity-slug-aliases.js) answers 301 to the page it
    // became: /browse/publishers/opendatani is /browse/publishers/open-data-ni.
    const renamed = resolveEntitySlugAlias(type, slug);
    if (renamed !== slug) return Response.redirect(`${url.origin}/browse/${type}/${encodeURIComponent(renamed)}${url.search}`, 301);
    // A retired person id (the 1996 Forum's party lists, which were never people; owner, 4 Dec
    // 2026) answers 301 with its party's page, or the Forum election (core retired-person-ids.mjs).
    const retired = type === 'persons' ? retiredPersonTarget(slug.replace(/\/(?:results|votes)$/, '')) : null;
    if (retired) return Response.redirect(`${url.origin}/browse/${retired}`, 301);
    // A retired round page whose year holds several council by-elections answers 301 with the
    // Elections list of them (owner approval, 13 Dec 2026; core election-slug-aliases.js).
    const roundList = type === 'elections' ? retiredRoundListTarget(slug) : null;
    if (roundList) return Response.redirect(`${url.origin}/browse/${roundList}`, 301);
    // A person's election results, page by page.
    if (type === 'persons' && slug.endsWith('/results')) return personResultsResponse(context, url, slug.slice(0, -'/results'.length));
    // A person's votes in the chamber, page by page.
    if (type === 'persons' && slug.endsWith('/votes')) return personVotesResponse(context, url, slug.slice(0, -'/votes'.length));

    const { ssr, preview } = ssrMode(context.env, type, url);
    /** @type {RecordHead | null | undefined} */
    let found;
    /** @type {object | null | undefined} */
    let record;
    try {
      if (ssr && type === 'elections') {
        found = await lookupBrowseRecord(context.env, type, slug);
        record = found ? await loadElectionPage(/** @type {D1Database} */ (binding(context.env, 'ELECTIONS_DB')), found) : found;
      } else if (ssr && isEntityType(type)) {
        record = await lookupEntityRecord(context.env, type, slug);
        found = record ? recordMeta(type, /** @type {BrowseRecord} */ (record)) : record;
      } else if (ssr && (type === 'offices' || type === 'maps')) {
        const db = binding(context.env, 'ELECTIONS_DB');
        record = db ? await (type === 'offices' ? lookupOfficeRecord : lookupMapRecord)(/** @type {D1Database} */ (db), slug) : undefined;
        found = record ? recordMeta(type, /** @type {BrowseRecord} */ (record)) : record;
      } else if (ssr && type === 'parties') {
        record = binding(context.env, 'ELECTIONS_DB') ? await lookupPartyRecord(/** @type {D1Database} */ (binding(context.env, 'ELECTIONS_DB')), slug) : undefined;
        found = record ? recordMeta(type, record) : record;
        // The party's profile (history, leaders, lineage, seats and votes by body) is its own column.
        if (record) {
          const party = /** @type {import('@civgraph/ui/templates/records/party.js').PartyRecord} */ (record);
          party.profile = /** @type {import('@civgraph/ui/templates/records/party.js').PartyProfile | null} */ (
            await loadPartyProfile(/** @type {D1Database} */ (binding(context.env, 'ELECTIONS_DB')), String(party.slug || found?.slug || slug)));
        }
      } else if (ssr) {
        record = await lookupBrowseTableRecord(context.env, type, slug);
        found = record ? recordMeta(type, record) : record;
        // A person's results cite their contests' sources (QA H5).
        const db = binding(context.env, 'ELECTIONS_DB');
        if (record && type === 'persons' && db) {
          const person = /** @type {PersonRecord} */ (record);
          const [contestSources, votes, contestLiterature] = await Promise.all([
            loadPersonContestSources(/** @type {D1Database} */ (db), person.id ?? null).catch(() => []),
            loadPersonVotes(/** @type {D1Database} */ (db), person.id ?? null),
            // Links to the election literature of their candidacies (w40-leaflets).
            loadPersonLiterature(/** @type {D1Database} */ (db), person.id ?? null).catch(() => []),
          ]);
          person.contestSources = contestSources;
          person.contestLiterature = contestLiterature;
          // Their votes in divisions (vote_persons): the summary by term and the latest votes.
          if (votes) person.votes = votes;
        }
        // A register entry's interests and sources are in its detail row, not its card.
        if (record && type === 'register-interests' && db) {
          record = await loadRegisterInterestPage(/** @type {D1Database} */ (db), /** @type {BrowseRecord} */ (record)).catch(() => record);
        }
        // A source's references, downloads, Internet Archive link and related records are in its
        // detail row too: its card caps the related records at five and keeps only counts.
        if (record && type === 'sources' && db) {
          record = await loadSourcePage(/** @type {D1Database} */ (db), /** @type {BrowseRecord} */ (record)).catch(() => record);
        }
      } else {
        found = await lookupBrowseRecord(context.env, type, slug);
      }
    } catch (error) {
      reportError(context.env, `browse-page:${type}`, error);
      found = undefined;
      record = undefined;
    }

    // One URL per record: a person reached by number, an election by its key.
    if (found && found.slug && found.slug !== slug && found.slug.toLowerCase() !== slug.toLowerCase()) {
      return Response.redirect(`${url.origin}/browse/${type}/${encodeURIComponent(found.slug)}${url.search}`, 301);
    }

    // A census statistic's old source page: the statistic's one page (owner, 8 Dec 2026).
    const statistic = found === null && type === 'sources' ? statisticOfSourceSlug(slug) : null;
    if (statistic) return Response.redirect(`${url.origin}/browse/maps/${encodeURIComponent(statistic)}${url.search}`, 301);

    // The server-rendered page, when the flag asks for it and the record was found. A miss
    // or an outage falls through to the Browse shell below, as without the flag.
    if (ssr && record && found) {
      let body = null;
      try {
        // What links here, and what the record links to (browse_links): none when the table is
        // missing or the lookup fails, never an error.
        const db = binding(context.env, 'ELECTIONS_DB');
        const links = db ? await loadRecordLinks(/** @type {D1Database} */ (db), type, found.slug) : NO_LINKS;
        body = renderRecordPage({
          type,
          record,
          meta: found,
          pageTitle: pageTitle(type, found.title),
          canonical: recordCanonical(type, found),
          preview,
          links,
        });
      } catch (error) {
        // A record the template cannot render still gets the Browse shell with its head.
        reportError(context.env, `browse-page-ssr:${type}`, error);
      }
      if (body !== null) {
        return htmlResponse(context.request, body, {
          cacheControl: preview ? 'private, no-store' : 'public, max-age=300',
          datasetVersion: await datasetVersion(binding(context.env, 'ELECTIONS_DB')),
        });
      }
    }

    const shell = await fetchShell(context, url);
    if (!shell.ok) return shell;
    const html = await shell.text();
    let heroHtml = null;
    if (found?.groupedYear) {
      try {
        heroHtml = await groupedYearHeroHtml(context, url, found.groupedYear);
      } catch (error) {
        reportError(context.env, 'browse-page:grouped-year', error);
      }
    }
    const page = found
      ? renderBrowseShell(html, {
        title: pageTitle(type, found.title),
        description: found.description,
        canonical: recordCanonical(type, found),
        kicker: BROWSE_PAGE_TYPES[type]?.singular || 'Browse',
        heading: found.title,
        heroHtml,
      })
      : html;
    return new Response(page, {
      status: found === null ? 404 : 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': found === null ? 'public, max-age=60' : 'public, max-age=300',
      },
    });
  };
}
