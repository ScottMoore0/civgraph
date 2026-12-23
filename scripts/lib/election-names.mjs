import { isRoiStaggeredRound, roiLocalDayTitle } from '@civgraph/core/roi-local-years.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import {
  councilNameOn, councilsById, eraTitles, plainTitleBodies, pre1973CouncilBodyNames
} from '@civgraph/registries/councils.mjs';
import { byElectionTitleOf, electionBody, generalElectionTitleOf, isGeneralElectionDate } from '@civgraph/registries/election-bodies.mjs';

/** @typedef {import('@civgraph/registries/election-bodies.mjs').ElectionBody} ElectionBody */

// The bodies data/registries/election-bodies.json describes: a body's title and whether its
// elections can be by-elections come from there, by slug or by the body's name.
const ELECTION_BODIES = loadRegistry('election-bodies');
/**
 * @param {string} bodySlug
 * @param {string} body
 * @returns {ElectionBody | null}
 */
function registeredBody(bodySlug, body) {
  return electionBody(ELECTION_BODIES, bodySlug)
    || ELECTION_BODIES.bodies.find((entry) => entry.name === String(body || '').trim())
    || null;
}

/**
 * What a title is made from: an election's body, date, constituencies and key, as the election
 * index and manifest give them. Every field may be missing.
 * @typedef {object} ElectionNameScope
 * @property {string} [body]
 * @property {string | null} [bodyGroup]          'local-government' for the NI councils
 * @property {string} [date]                      ISO day (a longer ISO string is cut to the day)
 * @property {(string | null | undefined)[]} [constituencies]
 * @property {string | null} [specialType]        'recall-petition'
 * @property {string | null} [specialDisplayName] a title the index gives outright
 * @property {string} [key]                       the election key ('<body>__<date>-<topic>' for referendums)
 * @property {string} [bodySlug]
 * @property {boolean} [sameYearGeneral]          the body held another general election in the same
 *                                                calendar year (sameYearGeneralElections): the title
 *                                                takes the month, "June 1927 Irish general election"
 */

/** A constituency that is a whole jurisdiction (data/registries/jurisdictions.json), as normalizeName spells it. */
const NATIONAL_CONSTITUENCY_NAMES = new Set(loadRegistry('jurisdictions').jurisdictions.map((j) => j.name.toLowerCase()));

// Memoised: a pure string function called hundreds of thousands of times on a few thousand
// distinct names (the largest single cost of the election manifest build). The cache lives on
// the function so it exists however early the module calls it.
/**
 * @param {unknown} value
 * @returns {string}
 */
function normalizeName(value) {
  if (typeof value !== 'string') return normalizeNameUncached(value);
  const memo = /** @type {{ cache?: Map<string, string> }} */ (/** @type {unknown} */ (normalizeName));
  const cache = memo.cache || (memo.cache = new Map());
  let result = cache.get(value);
  if (result === undefined) {
    if (cache.size > 200000) cache.clear();
    result = normalizeNameUncached(value);
    cache.set(value, result);
  }
  return result;
}

/** @param {unknown} value */
function normalizeNameUncached(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** @param {string | null | undefined} dateValue */
function dateParts(dateValue) {
  const raw = String(dateValue || '').slice(0, 10);
  const date = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return {
      year: raw.slice(0, 4) || '',
      dayMonthYear: raw
    };
  }
  return {
    year: String(date.getFullYear()),
    dayMonthYear: date.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).replace(/,/g, '')
  };
}

// The years whose local elections also elected town and borough councils, which Civgraph does not
// yet hold: their titles say the round is the administrative counties' (1942-1967 added from
// Phelim Birch's comment of 15 Nov 2026, "(administrative counties)": "You're forgetting these").
const IRELAND_LOCAL_COUNTY_ONLY_YEARS = new Set(['1942', '1945', '1950', '1967', '1974', '1979', '1985', '1999', '2004', '2009']);

// Every Republic referendum's title, as Phelim Birch worded them (October 2026; without "Irish"
// since 11 Nov 2026, as only the Good Friday Agreement was voted on in both polities): the topic
// as people know it, "II" after "referendum" for a second vote on the same treaty, and the
// month wherever a year held referendums on more than one day.
const REFERENDUM_TOPIC_OVERRIDES = new Map([
  ['2024-03-08-the-family', '2024 family referendum'],
  ['2024-03-08-care', '2024 care referendum'],
  ['2019-05-24-regulation-of-divorce', '2019 divorce referendum'],
  // The council plebiscites held the same day, filed with the referendums as the 1937 plebiscite is.
  ['2019-05-24-directly-elected-mayor-cork-city', '2019 Cork City directly elected mayor plebiscite'],
  ['2019-05-24-directly-elected-mayor-limerick', '2019 Limerick directly elected mayor plebiscite'],
  ['2019-05-24-directly-elected-mayor-waterford', '2019 Waterford directly elected mayor plebiscite'],
  ['2018-10-26-repeal-of-blasphemy-offence', 'October 2018 blasphemy referendum'],
  ['2018-05-25-regulation-of-termination-of-pregnancy-repeal-of-8th-amendment', 'May 2018 abortion referendum'],
  ['2015-05-22-equal-marriage', '2015 equal marriage referendum'],
  ['2015-05-22-age-of-president', '2015 age of president referendum'],
  ['2013-10-04-abolition-of-the-seanad', '2013 Seanad abolition referendum'],
  ['2013-10-04-court-of-appeal', '2013 Court of Appeal referendum'],
  ['2012-11-10-children', 'November 2012 children referendum'],
  ['2012-05-31-fiscal-treaty', 'May 2012 Fiscal Compact referendum'],
  ['2011-10-27-houses-of-the-oireachtas-inquiries', '2011 Oireachtas inquiries referendum'],
  ['2011-10-27-judges-remuneration', '2011 judges remuneration referendum'],
  ['2009-10-02-treaty-of-lisbon-ii', '2009 Lisbon Treaty referendum II'],
  ['2008-06-12-treaty-of-lisbon-i', '2008 Lisbon Treaty referendum I'],
  ['2004-06-11-irish-citizenship', '2004 citizenship referendum'],
  ['2002-10-19-treaty-of-nice-ii', 'October 2002 Nice Treaty referendum II'],
  ['2002-03-06-protection-of-human-life-in-pregnancy', 'March 2002 abortion referendum'],
  ['2001-06-07-treaty-of-nice-i', '2001 Nice Treaty referendum I'],
  ['2001-06-07-international-criminal-court', '2001 International Criminal Court referendum'],
  ['2001-06-07-prohibition-of-death-penalty', '2001 death penalty referendum'],
  ['1999-06-11-recognition-for-local-government', '1999 local government referendum'],
  ['1998-05-22-treaty-of-amsterdam', '1998 Amsterdam Treaty referendum'],
  ['1998-05-22-northern-ireland', '1998 Good Friday Agreement referendum in the Republic of Ireland'],
  ['1997-10-30-cabinet-confidentiality', '1997 cabinet confidentiality referendum'],
  ['1996-11-28-bail', '1996 bail referendum'],
  ['1995-11-24-dissolution-of-marriage', '1995 divorce referendum'],
  ['1992-11-25-travel', 'November 1992 abortion travel referendum'],
  ['1992-11-25-information', 'November 1992 abortion information referendum'],
  ['1992-11-25-right-to-life', 'November 1992 abortion suicide referendum'],
  ['1992-06-18-european-union', 'June 1992 Maastricht Treaty referendum'],
  ['1987-05-26-ratification-of-the-single-european-act', '1987 Single European Act referendum'],
  ['1986-06-26-dissolution-of-marriage', '1986 divorce referendum'],
  ['1984-06-14-extension-of-voting-right-at-dail-elections', '1984 non-citizen voting referendum'],
  ['1983-09-07-right-to-life-of-the-unborn', '1983 abortion referendum'],
  ['1979-07-05-adoption', '1979 adoption referendum'],
  ['1979-07-05-university-representation-in-seanad', '1979 university constituencies referendum'],
  ['1972-12-07-voting-age', 'December 1972 voting age referendum'],
  ['1972-12-07-recognition-of-specified-religions', 'December 1972 recognition of specified religions referendum'],
  ['1972-05-10-accession-to-the-european-communities', 'May 1972 European Communities referendum'],
  ['1968-10-16-formation-of-dail-constituencies', '1968 Dáil constituencies referendum'],
  ['1968-10-16-change-in-voting-system', '1968 first-past-the-post referendum'],
  ['1959-06-17-change-in-voting-system', '1959 first-past-the-post referendum'],
  ['1937-07-01-plebiscite-on-the-draft-constitution', '1937 constitution plebiscite']
]);

// The amendment (or amendment Bill) each referendum was on, for referendums that shared a
// polling day: lists newest first put the higher number first, so a day's referendums
// read in descending amendment order (Care, the 40th, above Family, the 39th).
const SAME_DAY_REFERENDUM_AMENDMENTS = new Map([
  ['1968-10-16-formation-of-dail-constituencies', 3],
  ['1968-10-16-change-in-voting-system', 4],
  ['1972-12-07-voting-age', 4],
  ['1972-12-07-recognition-of-specified-religions', 5],
  ['1979-07-05-adoption', 6],
  ['1979-07-05-university-representation-in-seanad', 7],
  ['1992-11-25-right-to-life', 12],
  ['1992-11-25-travel', 13],
  ['1992-11-25-information', 14],
  ['1998-05-22-treaty-of-amsterdam', 18],
  ['1998-05-22-northern-ireland', 19],
  ['2001-06-07-prohibition-of-death-penalty', 21],
  ['2001-06-07-international-criminal-court', 23],
  ['2001-06-07-treaty-of-nice-i', 24],
  ['2011-10-27-judges-remuneration', 29],
  ['2011-10-27-houses-of-the-oireachtas-inquiries', 30],
  ['2013-10-04-abolition-of-the-seanad', 32],
  ['2013-10-04-court-of-appeal', 33],
  ['2015-05-22-equal-marriage', 34],
  ['2015-05-22-age-of-president', 35],
  ['2024-03-08-the-family', 39],
  ['2024-03-08-care', 40]
]);

/** @param {string | null | undefined} keyOrDate */
export function sameDayReferendumAmendment(keyOrDate) {
  const tail = String(keyOrDate || '').split('__').pop() ?? '';
  return SAME_DAY_REFERENDUM_AMENDMENTS.get(tail) ?? null;
}

// Newest first; on a shared day, referendums by descending amendment number.
/**
 * @param {{ date?: string | undefined, key?: string }} a
 * @param {{ date?: string | undefined, key?: string }} b
 */
export function compareElectionsNewestFirst(a, b) {
  const day = String(b.date || '').slice(0, 10).localeCompare(String(a.date || '').slice(0, 10));
  if (day) return day;
  const an = sameDayReferendumAmendment(a.key || a.date);
  const bn = sameDayReferendumAmendment(b.key || b.date);
  if (an != null && bn != null && an !== bn) return bn - an;
  return String(b.date || '').localeCompare(String(a.date || ''));
}

const REFERENDUM_TOPIC_LABELS = new Map([
  ['the-family', 'family'],
  ['care', 'care'],
  ['regulation-of-divorce', 'divorce'],
  ['repeal-of-blasphemy-offence', 'blasphemy'],
  ['regulation-of-termination-of-pregnancy-repeal-of-8th-amendment', 'abortion'],
  ['eighth-amendment', 'abortion'],
  ['thirty-sixth-amendment', 'abortion'],
  ['thirty-eighth-amendment', 'divorce'],
  ['thirty-ninth-amendment', 'presidential voting'],
  ['thirty-seventh-amendment', 'women in the home'],
  ['thirty-fourth-amendment', 'marriage equality'],
  ['thirty-second-amendment', 'abolition of the Seanad'],
  ['thirty-third-amendment', 'Court of Appeal'],
  ['thirtieth-amendment', 'Oireachtas inquiries'],
  ['twenty-ninth-amendment', 'judges remuneration'],
  ['twenty-eighth-amendment', 'Lisbon Treaty'],
  ['twenty-seventh-amendment', 'citizenship'],
  ['twenty-sixth-amendment', 'Nice Treaty'],
  ['twenty-fifth-amendment', 'abortion'],
  ['twenty-fourth-amendment', 'Nice Treaty'],
  ['twenty-third-amendment', 'International Criminal Court'],
  ['twenty-first-amendment', 'death penalty'],
  ['twentieth-amendment', 'local government'],
  ['nineteenth-amendment', 'Good Friday Agreement'],
  ['belfast-agreement', 'Good Friday Agreement'],
  ['good-friday-agreement', 'Good Friday Agreement'],
  ['brexit', 'Brexit'],
  ['alternative-vote', 'Alternative Vote']
]);

/** @param {string} value */
function slugToWords(value) {
  return String(value || '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** @param {string} value */
function titleCaseTopic(value) {
  return slugToWords(value).replace(/\b([a-z])/g, (match) => match.toUpperCase());
}

/** @param {ElectionNameScope} [scope] */
function referendumTopicFromKey({ key = '', bodySlug = '', date = '' } = {}) {
  const datePrefix = String(date || '').slice(0, 10);
  const rawKey = String(key || '');
  const rawBodySlug = String(bodySlug || '');
  const candidates = [
    rawKey.includes('__') ? rawKey.split('__').pop() ?? '' : rawKey,
    String(date || ''),
    rawBodySlug
  ].filter(Boolean);
  for (const candidate of candidates) {
    const normalized = candidate
      .toLowerCase()
      .replace(/^ireland-referendum__/, '')
      .replace(/^referendum-ireland__/, '')
      .replace(new RegExp(`^${datePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-`), '')
      .replace(/^\d{4}-\d{2}-\d{2}-/, '')
      .replace(/^referendum-/, '')
      .replace(/^ireland-/, '');
    if (normalized && normalized !== 'referendum' && normalized !== 'ireland-referendum') {
      return normalized;
    }
  }
  return '';
}

const NI_REFERENDUM_TITLES = new Map([
  ['1973-03-08-border-poll', '1973 Northern Ireland border poll'],
  ['1975-06-05-eec-membership', '1975 EC membership referendum in Northern Ireland'],
  ['1998-05-22-belfast-agreement', '1998 Good Friday Agreement referendum in Northern Ireland'],
  ['2011-05-05-alternative-vote', '2011 Alternative Vote referendum in Northern Ireland'],
  ['2016-06-23-eu-membership', '2016 EU referendum in Northern Ireland']
]);

/**
 * @param {ElectionNameScope} [params]
 * @returns {string}
 */
function niReferendumTitle(params = {}) {
  const { year } = dateParts(params.date);
  const rawKey = String(params.key || '');
  const dateKey = rawKey.includes('__') ? rawKey.split('__').pop() ?? '' : String(params.date || '');
  if (NI_REFERENDUM_TITLES.has(dateKey)) return /** @type {string} */ (NI_REFERENDUM_TITLES.get(dateKey));
  return `${year} Northern Ireland referendum`.trim();
}

/**
 * @param {ElectionNameScope} [params]
 * @returns {string}
 */
function referendumTitle(params = {}) {
  const { year } = dateParts(params.date);
  const datePrefix = String(params.date || '').slice(0, 10);
  const topic = referendumTopicFromKey(params);
  const exactKey = topic ? `${datePrefix}-${topic}` : datePrefix;
  if (REFERENDUM_TOPIC_OVERRIDES.has(exactKey)) return /** @type {string} */ (REFERENDUM_TOPIC_OVERRIDES.get(exactKey));
  const normalizedTopic = REFERENDUM_TOPIC_LABELS.get(topic) || titleCaseTopic(topic).toLowerCase();
  if (!normalizedTopic) return `${year} referendum`.trim();
  const prefix = ['brexit', 'alternative vote', 'good friday agreement'].includes(normalizedTopic.toLowerCase())
    ? titleCaseTopic(normalizedTopic)
    : normalizedTopic;
  return `${year} ${prefix} referendum`.trim();
}

/** @param {string | null | undefined} dateValue */
export function electionYear(dateValue) {
  return dateParts(dateValue).year;
}

/** @param {string | null | undefined} dateValue */
export function formatElectionDayMonthYear(dateValue) {
  return dateParts(dateValue).dayMonthYear;
}

/**
 * The constituency names, trimmed, deduplicated, without the national ones ("Ireland").
 * @param {(string | null | undefined)[] | null} [constituencies]
 * @returns {string[]}
 */
export function electionConstituencyNames(constituencies = []) {
  return [...new Set((constituencies || [])
    .map((name) => String(name || '').trim())
    .filter(Boolean)
    .filter((name) => !NATIONAL_CONSTITUENCY_NAMES.has(normalizeName(name))))];
}

// The pre-1973 NI councils come from the councils registry (data/registries/councils.json, REG-1):
//   NI_COUNCIL_ERA_TITLES   councils titled for the era, one body each across its life, dated to
//                           the day: [first poll date of the era, name], newest first, '' for the
//                           earliest (the boroughs' charters, the town commissioners before their
//                           urban districts, the three rural districts renamed 1954-66); the
//                           dates and their sources are the registry's names[].
//   NI_COUNCILS_1923_67_PLAIN_TITLES  the 1923-67 councils titled by their one name.
//   PRE1973_COUNCIL_BODIES  every pre-1973 council body (one per council): their elections can
//                           have one or two wards and are still whole-council elections.
//   ARMAGH_PILOT_BODIES     the County Armagh pilot's councils (flag armaghPilot), titled
//                           "<year> <body> election" (Lurgan and Portadown are dated by year first).
// Names are normalised as normalizeName does (it drops the full stop of "Newry No. 1").
const COUNCILS = loadRegistry('councils');
const NI_COUNCIL_ERA_TITLES = eraTitles(COUNCILS);
const NI_COUNCILS_1923_67_PLAIN_TITLES = plainTitleBodies(COUNCILS);
const PRE1973_COUNCIL_BODIES = pre1973CouncilBodyNames(COUNCILS);
const COUNCILS_BY_ID = councilsById(COUNCILS);
const ARMAGH_PILOT_BODIES = new Set(COUNCILS.councils.filter((c) => c.flags?.armaghPilot).map((c) => normalizeName(c.indexName || c.name)));

/**
 * A council's registry name in a year (the councils the code dates by year: Lurgan, Portadown, Strabane).
 * @param {string} id
 * @param {string | number} year
 */
function councilNameInYear(id, year) {
  const council = COUNCILS_BY_ID.get(id);
  if (!council) throw new Error(`councils registry has no ${id}`);
  return councilNameOn(council, String(year));
}

/**
 * @param {string} normalizedBody
 * @param {string | null | undefined} date
 * @returns {string | null}
 */
function niCouncilEraName(normalizedBody, date) {
  const eras = NI_COUNCIL_ERA_TITLES.get(normalizedBody);
  if (!eras) return null;
  const day = String(date || '');
  const dated = /** @type {[string, string][]} */ (eras);
  return (dated.find(([from]) => day >= from) || /** @type {[string, string]} */ (dated.at(-1)))[1];
}

/** @param {ElectionNameScope} [scope] */
export function isElectionByElectionScope({ body = '', bodyGroup = null, date = '', constituencies = [], specialType = null, bodySlug = '' } = {}) {
  const normalizedBody = normalizeName(body);
  const registered = registeredBody(bodySlug, body);
  if (registered?.wholeArea) return false;
  if (PRE1973_COUNCIL_BODIES.has(normalizedBody)) return false;
  // A party's own ballot (leader, nominee) is never a by-election, however few its contests.
  if (isPartyInternalBody({ body, bodySlug })) return false;
  if (
    specialType === 'recall-petition'
    || (normalizedBody === 'house of commons of the united kingdom' && String(date || '').slice(0, 10) === '2018-09-19')
  ) {
    return false;
  }
  // The fifteen by-elections of 23 January 1986, held on one day when the unionist MPs resigned
  // their seats over the Anglo-Irish Agreement: by-elections, however many (Elections benchmark of
  // 29 Nov 2026, fix 5; Browse had corrected only its own title).
  if (normalizedBody === 'house of commons of the united kingdom' && String(date || '').slice(0, 10) === '1986-01-23') return true;
  const names = electionConstituencyNames(constituencies);
  if (!names.length) return false;
  // A day the body's registry lists as a general election is one, however few its contests.
  if (isGeneralElectionDate(registered, date)) return false;
  if (bodyGroup === 'local-government') return names.length <= 2;
  if (normalizedBody === 'european parliament' || normalizedBody === 'european parliament ireland') return false;
  if (normalizedBody === 'president of ireland' || normalizedBody === 'referendum ireland') return false;
  // The Dail has never held a general election in fewer than 22 constituencies, but it has
  // held seven by-elections on one day (11 March 1925) and three on another (18 November
  // 1924); at two or fewer those read as the "1925 Irish general election".
  if (normalizedBody === 'dail eireann') return names.length < 20;
  // Before partition every Westminster general election in Ireland covered 60 seats or more;
  // afterwards Northern Ireland's have 10 to 18, so the rule applies only before November 1922.
  if (normalizedBody === 'house of commons of the united kingdom' && String(date || '').slice(0, 10) < '1922-11-15') {
    return names.length < 20;
  }
  return names.length <= (registered?.byElectionMaxContests || 2);
}

/**
 * @param {string} body
 * @param {string | null} bodyGroup
 */
function byElectionRegion(body, bodyGroup) {
  if (bodyGroup === 'local-government') return 'Northern Ireland';
  const normalizedBody = normalizeName(body);
  if (
    normalizedBody === 'house of commons of the united kingdom'
    || normalizedBody === 'northern ireland assembly'
    || normalizedBody === 'parliament of northern ireland'
    || normalizedBody === 'northern ireland forum for political dialogue'
    || normalizedBody === 'northern ireland constitutional convention'
    || normalizedBody === 'european parliament'
  ) {
    return 'Northern Ireland';
  }
  return 'Irish';
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** @param {string | null | undefined} date the month of an ISO day, in words ('' for none) */
function monthName(date) {
  return MONTH_NAMES[Number(String(date || '').slice(5, 7)) - 1] || '';
}

/**
 * The general elections whose body held another general election in the same calendar year
 * (the Dail in June and September 1927 and in February and November 1982, Westminster in
 * January and December 1910 and in February and October 1974): their titles take the month
 * (canonicalElectionTitle's sameYearGeneral). By-elections, referendums and recall petitions
 * are passed over by `isGeneral`; a body is its slug and name together, so each council of the
 * local-government slug is its own body.
 * @template {{ body?: string, bodySlug?: string | null, date?: string }} T
 * @param {T[]} entries
 * @param {(entry: T) => boolean} isGeneral
 * @returns {Set<T>}
 */
export function sameYearGeneralElections(entries, isGeneral) {
  /** @type {Map<string, T[]>} */
  const byBodyYear = new Map();
  for (const entry of entries) {
    const year = String(entry.date || '').slice(0, 4);
    if (!/^\d{4}$/.test(year) || !isGeneral(entry)) continue;
    const id = `${entry.bodySlug || ''}|${String(entry.body || '').trim()}|${year}`;
    byBodyYear.set(id, [...(byBodyYear.get(id) || []), entry]);
  }
  return new Set([...byBodyYear.values()].filter((group) => group.length > 1).flat());
}

/**
 * A general election's title with its month before the year when the body held two general
 * elections that year ("1927 Irish general election" -> "June 1927 Irish general election").
 * @param {string} title  a title that starts with the year
 * @param {{ date?: string, sameYearGeneral?: boolean }} scope
 */
function withSameYearMonth(title, { date = '', sameYearGeneral = false }) {
  const month = sameYearGeneral ? monthName(date) : '';
  return month && /^\d{4} /.test(title) ? `${month} ${title}` : title;
}

/** The slug ending of a party-internal body (docs/facts-model.md). */
export const PARTY_INTERNAL_SLUG = /-(leadership|nomination|ballot)$/;

/**
 * A party-internal body: a party's leadership or nomination ballots, or its members' ballots on a
 * proposal (the 2020 programme-for-government ballots), whose electorate is a party body
 * (data/elections-source/data/elections_index.json bodyType "party-internal"; the slug ends
 * -leadership, -nomination or -ballot, which scripts/check/rules/facts-model.mjs holds to).
 * @param {ElectionNameScope} [scope]
 */
export function isPartyInternalBody({ body = '', bodySlug = '' } = {}) {
  if (bodySlug) return PARTY_INTERNAL_SLUG.test(String(bodySlug));
  return /\b(leadership|nomination|ballot)$/i.test(String(body || '').trim());
}

/**
 * @param {ElectionNameScope} [scope]
 * @returns {string}
 */
export function canonicalElectionTitle({
  body = '',
  bodyGroup = null,
  date = '',
  constituencies = [],
  specialType = null,
  specialDisplayName = null,
  key = '',
  bodySlug = '',
  sameYearGeneral = false
} = {}) {
  if (specialDisplayName) return specialDisplayName;
  /** A general election's title, with the month when the body held two that year. @param {string} title */
  const general = (title) => withSameYearMonth(title, { date, sameYearGeneral });
  const { year } = dateParts(date);
  const registered = registeredBody(bodySlug, body);
  // A body whose general elections take its title template names its by-elections by its
  // by-election templates (the Seanad's "2026 Seanad by-election (Cultural and Educational Panel)").
  if (registered?.byElectionTitle && isElectionByElectionScope({ body, bodyGroup, date, constituencies, specialType, bodySlug })) {
    const byTitle = byElectionTitleOf(registered, date, electionConstituencyNames(constituencies));
    if (byTitle) return byTitle;
  }
  // A title the registry gives for the day (titlesByDate: the Seanad's April and August 1938)
  // already tells that year's elections apart; its template takes the month like the others.
  const registeredTitle = generalElectionTitleOf(registered, date);
  if (registeredTitle) return registered?.titlesByDate?.[String(date || '').slice(0, 10)] ? registeredTitle : general(registeredTitle);
  // The Republic's local elections are one body contested across every council on the same
  // day, never a by-election and not the Northern Ireland local-government group, so they
  // are named before either of those checks can claim them.
  // In the years town and borough councils were elected on the same day, the round Civgraph
  // holds is the administrative counties' alone (Phelim Birch's review, 11 Nov 2026).
  // A polling day of 1928, 1934, 1955 or 1960 is one of several that year, so it is named with its day.
  if (isRoiStaggeredRound({ bodySlug, date })) return roiLocalDayTitle(date);
  if (bodySlug === 'ireland-local') return `${year} Irish local elections${IRELAND_LOCAL_COUNTY_ONLY_YEARS.has(year) ? ' (administrative counties)' : ''}`.trim();
  // A party's own ballots (docs/facts-model.md): "September 1995 Ulster Unionist Party leadership
  // election", "September 1997 Fianna Fáil presidential nomination", "June 2020 Fianna Fáil programme
  // for government ballot". The month is in the title
  // because one party can hold two in a year (the UUP in March and September 1995).
  if (isPartyInternalBody({ body, bodySlug })) {
    const month = monthName(date);
    const name = String(body || '').trim();
    return `${month ? `${month} ` : ''}${year} ${name}${/leadership$/i.test(name) ? ' election' : ''}`.trim();
  }
  const normalizedBody = normalizeName(body);
  const inferredSpecialType = specialType
    || (normalizedBody === 'house of commons of the united kingdom' && String(date || '').slice(0, 10) === '2018-09-19' ? 'recall-petition' : null);
  const names = electionConstituencyNames(constituencies);
  const byElection = isElectionByElectionScope({ body, bodyGroup, date, constituencies, specialType: inferredSpecialType });

  if (inferredSpecialType === 'recall-petition') {
    const constituency = names[0] || 'Northern Ireland';
    return `${year} ${constituency} recall petition`.trim();
  }

  if (byElection) {
    // Dáil and Seanad contests are "bye-elections", the Oireachtas spelling (Phelim Birch, 19 Oct
    // 2026, restored from his comment of 15 Nov 2026); Westminster, Stormont, the Assembly and the
    // councils keep "by-election". The Seanad's own titles are its registry templates.
    const by = normalizedBody === 'dail eireann' || normalizedBody === 'seanad eireann' ? 'bye' : 'by';
    if (names.length > 1) {
      const partitioned = !(normalizedBody === 'house of commons of the united kingdom' && String(date || '').slice(0, 10) < '1922-11-15');
      return `${year} ${partitioned ? byElectionRegion(body, bodyGroup) : 'Irish'} ${by}-elections`.trim();
    }
    return `${year} ${names[0]} ${by}-election`.trim();
  }

  if (bodyGroup === 'local-government') {
    return `${year} Northern Ireland local elections`.trim();
  }

  // Victoria Ward's poll of 21 May 1958 was cancelled on a candidate's death and held on 19 June.
  if (normalizedBody === 'belfast county borough council' && String(date || '').slice(0, 10) === '1958-06-19') {
    return '1958 Belfast County Borough Council election (Victoria Ward, postponed poll)';
  }
  if (normalizedBody === 'belfast county borough council') return `${year} Belfast County Borough Council election`.trim();
  if (normalizedBody === 'belfast county borough council aldermen') return `${year} Belfast County Borough Council aldermanic election`.trim();
  // Titled for the era by year (the registry's names[], with their sources): Strabane's town
  // commissioners became an urban district council under the 1898 Act; Lurgan and Portadown were
  // urban districts until incorporated as municipal boroughs (Portadown 2 Oct 1947, Lurgan 7 Jul 1949).
  if (normalizedBody === 'strabane urban district council') {
    return `${year} ${councilNameInYear('strabane-urban-district-council', year)} election`.trim();
  }
  if (normalizedBody === 'lurgan borough council') return `${year} ${councilNameInYear('lurgan-borough-council', year)} election`;
  if (normalizedBody === 'portadown borough council') return `${year} ${councilNameInYear('portadown-borough-council', year)} election`;
  if (ARMAGH_PILOT_BODIES.has(normalizedBody)) {
    // normalizeName drops the full stop: keyed "newry no 2", not "newry no. 2", or the two
    // No. 2 districts lost the word "election" from every title.
    return `${year} ${body} election`.trim();
  }
  if (normalizedBody === 'londonderry county borough council') {
    return `${year} ${body} election`.trim();
  }
  if (normalizedBody === 'londonderry county borough council aldermen') return `${year} Londonderry County Borough Council aldermanic election`.trim();
  if (normalizedBody === 'enniskillen borough council aldermen') return `${year} Enniskillen Borough Council aldermanic election`.trim();
  const niCouncilEra = niCouncilEraName(normalizedBody, date);
  if (niCouncilEra) return `${year} ${niCouncilEra} election`.trim();
  if (NI_COUNCILS_1923_67_PLAIN_TITLES.has(normalizedBody)) return `${year} ${body} election`.trim();

  // The general elections of the parliaments, assemblies and the presidency: a body that held two
  // in one year has the month in each title (sameYearGeneral). The councils above do not: their
  // polls are filed as whole-council elections, several a year, often two in one month.
  if (normalizedBody === 'dail eireann') return general(`${year} Irish general election`.trim());
  if (normalizedBody === 'european parliament ireland') return general(`${year} European election in the Republic of Ireland`.trim());
  if (normalizedBody === 'european parliament') return general(`${year} European election in Northern Ireland`.trim());
  if (normalizedBody === 'northern ireland assembly') return general(`${year} Northern Ireland Assembly election`.trim());
  if (normalizedBody === 'house of commons of the united kingdom') {
    // Before partition the Westminster elections in Ireland were all-Ireland; the first held in
    // Northern Ireland alone was on 15 November 1922.
    const day = String(date || '').slice(0, 10);
    if (day && day < '1922-11-15') return general(`${year} UK general election in Ireland`.trim());
    return general(`${year} UK general election in Northern Ireland`.trim());
  }
  if (normalizedBody === 'northern ireland forum for political dialogue') return '1996 Northern Ireland Forum election';
  if (normalizedBody === 'northern ireland constitutional convention') return '1975 Northern Ireland Constitutional Convention election';
  if (normalizedBody === 'parliament of northern ireland') return general(`${year} Parliament of Northern Ireland election`.trim());
  if (normalizedBody === 'president of ireland') return general(`${year} Irish presidential election`.trim());
  if (normalizedBody === 'referendum northern ireland') return niReferendumTitle({ date, key, bodySlug });
  if (normalizedBody === 'referendum ireland') return referendumTitle({ body, bodyGroup, date, constituencies, specialType, specialDisplayName, key, bodySlug });

  return `${year} ${String(body || '').trim()}`.trim();
}

// The site separates the parts of a title with a spaced en dash ("Cromac – 1920 Belfast ...").
/**
 * @param {string} parentTitle
 * @param {string | null | undefined} resultName
 * @param {{ regionalList?: boolean, overall?: boolean }} [options]
 */
export function electionResultEntryLabel(parentTitle, resultName, { regionalList = false, overall = false } = {}) {
  if (overall) return `Overall results – ${parentTitle}`;
  const label = regionalList ? 'Regional List' : String(resultName || '').trim();
  return label ? `${label} – ${parentTitle}` : parentTitle;
}
