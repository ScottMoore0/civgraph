// Classifying elections and results: contest type, voting system, transfers expected, keys, subtitles.
import * as ElectionDomain from '@civgraph/core/election-domain.mjs';
import { canonicalElectionTitle, compareElectionsNewestFirst, isElectionByElectionScope, isPartyInternalBody } from '../../lib/election-names.mjs';
import { scrubUnopposedPlaceholderVotes } from '../../lib/unopposed-placeholders.mjs';
import { electionBody, votingSystemOf } from '@civgraph/registries/election-bodies.mjs';
import { kindOfContestType } from '@civgraph/registries/election-types.mjs';
import { countNoun } from '@civgraph/core/format.js';
import { OFFICIAL_CHECK_TEXT } from '@civgraph/core/official-check.mjs';
import { ELECTION_BODIES, ELECTION_TYPES, PRE1973_COUNCIL_BODY_SLUGS } from './context.mjs';
import { normalizeName, slugify, parseNumber, compactObject } from './records.mjs';
import { COUNCIL_BY_ELECTION_KEYS } from './corrections.mjs';
/** @typedef {import('./types.mjs').ContestResult} ContestResult */
/** @typedef {import('./types.mjs').ResultCandidate} ResultCandidate */
/** @typedef {import('./types.mjs').RawResult} RawResult */
/** @typedef {import('./types.mjs').ElectionEntry} ElectionEntry */
/** @typedef {import('./types.mjs').Geography} Geography */
/** @typedef {import('./types.mjs').ElectionMetadata} ElectionMetadata */
/** @typedef {import('./types.mjs').ElectionBundle} ElectionBundle */

/**
 * @param {ElectionEntry} entry
 * @returns {Partial<ElectionMetadata>}
 */
export function classifyElection(entry) {
  const contestType = contestTypeForElection(entry);
  const votingSystem = votingSystemForElection(entry);
  // Another contest type takes the kind the election-types registry lists it under: a recall
  // petition is listed with the by-elections, under its own title (Phelim Birch's review, #99).
  // A pre-1973 council poll is a by-election where the correction list files it as one
  // (data/elections/corrections/council-by-elections.json).
  const kind = contestType === 'election'
    ? (isElectionByElectionScope({ ...entry, specialType: contestType }) || COUNCIL_BY_ELECTION_KEYS.has(electionKey(entry)) ? 'by-election' : 'general')
    : kindOfContestType(ELECTION_TYPES, contestType);
  const candidateRowsExpected = contestType === 'election';
  const transferDataExpected = transferDataExpectedForElection(entry, { votingSystem, contestType, contestStatus: 'contested' });
  const votesPerElector = votingSystem === 'block-vote' ? 2 : null;
  return compactObject({
    contestType,
    kind,
    votingSystem,
    contestStatus: 'contested',
    candidateRowsExpected,
    transferDataExpected,
    votesPerElector
  });
}

/**
 * @param {ElectionEntry} entry
 * @param {ContestResult} result
 * @param {Partial<ElectionMetadata>} [parentMetadata]
 * @returns {Partial<ElectionMetadata>}
 */
export function classifyElectionResult(entry, result, parentMetadata = classifyElection(entry)) {
  const contestType = parentMetadata.contestType || contestTypeForElection(entry);
  const votingSystem = votingSystemForElection(entry, result) || parentMetadata.votingSystem;
  const contestStatus = ElectionDomain.contestStatusForResult(result, { shortNominationsUnopposed: PRE1973_COUNCIL_BODY_SLUGS.has(entry.bodySlug) });
  const candidateRowsExpected = contestType === 'election' && contestStatus !== 'uncontested';
  const transferDataExpected = transferDataExpectedForElection(entry, {
    result,
    votingSystem,
    contestType,
    contestStatus
  });
  const votesPerElector = votingSystem === 'block-vote'
    ? Math.max(2, parseNumber(result?.seatsTotal) || parseNumber(result?.seatsWon) || 2)
    : null;
  return compactObject({
    contestType,
    kind: parentMetadata.kind,
    votingSystem,
    contestStatus,
    candidateRowsExpected,
    transferDataExpected,
    votesPerElector
  });
}

/** @param {ElectionEntry | null | undefined} entry */
function contestTypeForElection(entry) {
  if (entry?.contestType) return entry.contestType;
  const bodySlug = String(entry?.bodySlug || '');
  const text = normalizeName(`${entry?.body || ''} ${entry?.displayTitle || canonicalElectionTitle(entry || {}) || ''} ${entry?.date || ''}`);
  if (bodySlug === 'ireland-referendum' || /\breferendum\b/.test(text)) return 'referendum';
  if (/\brecall petition\b/.test(text)) return 'recall-petition';
  if (bodySlug === 'house-of-commons-of-the-united-kingdom' && String(entry?.date || '').slice(0, 10) === '2018-09-19') return 'recall-petition';
  return 'election';
}

/**
 * @param {ElectionEntry} entry
 * @param {ContestResult | null} [result]
 * @returns {string}
 */
function votingSystemForElection(entry, result = null) {
  const contestType = contestTypeForElection(entry);
  if (contestType === 'referendum' || contestType === 'recall-petition') return 'ordinal';
  const bodySlug = String(entry?.bodySlug || '');
  const year = Number(String(entry?.date || '').slice(0, 4));
  const resultName = normalizeName(result?.constituency || result?.featureName || result?.matchName || '');
  // A registered body's system, or its contest's where the body counts some contests otherwise
  // (the Seanad's university constituencies), or its date's (the Dail's 1918 election, held as
  // the UK general election: first past the post).
  const registeredSystem = votingSystemOf(electionBody(ELECTION_BODIES, bodySlug), result?.constituency || '', entry?.date);
  if (registeredSystem) return registeredSystem;
  if (bodySlug === 'dail-eireann') return 'stv-hare';
  if (bodySlug === 'president-of-ireland' || bodySlug === 'ireland-president') return 'stv-hare';
  if (bodySlug === 'ireland-local') return 'stv-hare';
  if (bodySlug === 'ireland-european') return 'stv-hare';
  if (bodySlug === 'european-parliament') return 'stv-gregory';
  if (bodySlug === 'local-government') return 'stv-gregory';
  // Each ballot of a party's leadership or nomination contest is one vote a member: a later
  // ballot is a fresh vote, not a transfer, so each is its own contest.
  if (isPartyInternalBody({ bodySlug })) return 'fptp';
  if (PRE1973_COUNCIL_BODY_SLUGS.has(bodySlug)) {
    // 1920 counts moved whole ballot papers, never fractions (Proportional Representation
    // (Ireland) Order 1919): the Hare-type rules the Dail kept, not Gregory.
    if (String(entry?.date || '').startsWith('1920')) return 'stv-hare';
    const seats = parseNumber(result?.seatsTotal) || parseNumber(result?.seatsWon);
    return seats && seats > 1 ? 'block-vote' : 'fptp';
  }
  if (bodySlug === 'northern-ireland-assembly') return 'stv-gregory';
  if (bodySlug === 'northern-ireland-constitutional-convention') return 'stv-gregory';
  if (bodySlug === 'northern-ireland-forum-for-political-dialogue') {
    return resultName === 'northern ireland' ? 'ordinal' : 'party-list-dhondt';
  }
  // Stormont 1921 and 1925 counted under the Representation of the People Act 1918 rules
  // (Government of Ireland Act 1920 s.14(3)): whole-paper transfers, as Elliott's tables show.
  // From 1929 the territorial seats were single-member, first past the post; Queen's University kept
  // its four members and the single transferable vote at every general election until it was abolished
  // (House of Commons (Method of Voting and Redistribution of Seats) Act (NI) 1929; Walker 1918-92;
  // Elliott 1921-72). Its by-elections were for one seat.
  if (bodySlug === 'parliament-of-northern-ireland') {
    const seats = parseNumber(result?.seatsTotal) || parseNumber(result?.seatsWon);
    return year > 0 && (year < 1929 || (seats && seats > 1)) ? 'stv-hare' : 'fptp';
  }
  if (bodySlug === 'house-of-commons-of-the-united-kingdom') {
    const seats = parseNumber(result?.seatsTotal) || parseNumber(result?.seatsWon);
    return seats && seats > 1 ? 'block-vote' : 'fptp';
  }
  return 'fptp';
}

// The winners of an unopposed return read "Elected unopposed", and only they do: a contested
// win is plain "Elected". "Made Quota" goes too, since no count was held (the 1921 Dail
// returns carry it with a placeholder vote of 1). A status that says more than "Elected" (the
// Ceann Comhairle's "Elected (auto returned)") is the record's own and is kept.
const PLAIN_ELECTED_STATUS = /^(|elected|deemed elected|made quota)$/i;
/**
 * @param {ContestResult} result
 * @param {Partial<ElectionMetadata>} resultMetadata
 */
export function markUnopposedReturns(result, resultMetadata) {
  if (resultMetadata?.contestStatus !== 'uncontested') return;
  const relabel = (/** @type {ResultCandidate} */ candidate) => (candidate?.elected && PLAIN_ELECTED_STATUS.test(String(candidate.status || '').trim())
    ? {
      ...candidate,
      status: 'Elected unopposed',
      ...(Array.isArray(candidate.counts) ? {
        counts: candidate.counts.map((count) => (PLAIN_ELECTED_STATUS.test(String(count?.status || '').trim()) && count?.status
          ? { ...count, status: 'Elected unopposed' }
          : count))
      } : {})
    }
    : candidate);
  if (Array.isArray(result.candidates)) result.candidates = result.candidates.map(relabel);
  if (Array.isArray(result.elected)) result.elected = result.elected.map(relabel);
  // Placeholder votes of 1 (and the valid poll they sum to) go: no poll was held.
  // It tests countInfo and the payload's sheet before it reads them, so a null countInfo and whatever
  // payload it holds are safe; its parameter type is narrower than what it accepts.
  scrubUnopposedPlaceholderVotes(/** @type {Parameters<typeof scrubUnopposedPlaceholderVotes>[0]} */ (result));
}

/**
 * @param {ElectionEntry} entry
 * @param {{ result?: ContestResult | null, votingSystem?: string | null | undefined, contestType?: string | null, contestStatus?: string }} [options]
 */
function transferDataExpectedForElection(entry, { result = null, votingSystem = null, contestType = null, contestStatus = 'contested' } = {}) {
  const type = contestType || contestTypeForElection(entry);
  if (type !== 'election' || contestStatus === 'uncontested') return false;
  // Sources that name only the winners give no count to transfer.
  if (ElectionDomain.isWinnersOnlyRecord(result)) return false;
  const system = votingSystem || votingSystemForElection(entry, result);
  if (!['stv-hare', 'stv-gregory'].includes(system)) return false;
  const seats = parseNumber(result?.seatsTotal) || parseNumber(result?.seatsWon);
  if (seats !== null && seats <= 1) return false;
  return true;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A noteFields label: one of the correction table's, or a candidate's name. @param {string} field */
const noteFieldLabel = (field) => ({ names: OFFICIAL_CHECK_TEXT.namesFrom, votes: OFFICIAL_CHECK_TEXT.votesFrom, elected: OFFICIAL_CHECK_TEXT.membersFrom }[field] ?? `${field}:`).replace(/:$/, '');

/**
 * What a contest file says about the contest beyond its figures -- the cause of a by-election,
 * the day polling began where it differs from the election's date, the outcome of a petition,
 * an estimated electorate, the right of election -- for the result panel. The 1801-1832 files
 * carry these from Walker and the History of Parliament; until now none of it left the file.
 * @param {RawResult | null | undefined} raw
 * @returns {Array<{ label: string, text: string }>}
 */
export function contestNotes(raw) {
  if (!raw || typeof raw !== 'object') return [];
  const day = (/** @type {unknown} */ iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return m ? `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}` : String(iso || '');
  };
  // The filter keeps the pairs whose text is a non-empty string.
  const electorate = Number(raw.Constituency?.countInfo?.['Total_Electorate']);
  const electorateSourced = raw.electorateSource && electorate
    ? `${electorate.toLocaleString('en-GB')}: ${raw.electorateSource.replace(/,\s*(\d{4})/, ' in $1')}`
    : null;
  const noteFigure = raw.electorateNote?.match(/about [\d,]+/)?.[0];
  return /** @type {Array<[string, string]>} */ ([
    ['Cause', raw.cause],
    // Walker's dates are dates of return from 1818 (before that, the day polling began).
    [raw.pollDateKind === 'return' ? 'Date of return' : 'Polling began', raw.pollDate ? day(raw.pollDate) : null],
    // A seat's own date in an 1832-1880 general election (Walker overlay): date of return, or polling day.
    [raw.dateNote?.label || 'Date', raw.dateNote ? `${day(raw.dateNote.date)} (Walker, p. ${raw.dateNote.page})` : null],
    ['Note', raw.note && raw.note !== 'Returned unopposed.' ? raw.note : null],
    // The shown figure's source, then the file's own note, unless the source already gives the
    // note's figure (the History of Parliament's "about 2,100" for Galway Borough in 1831).
    ['Electorate', [electorateSourced, noteFigure && electorateSourced?.includes(noteFigure) ? null : raw.electorateNote].filter(Boolean).join('. ')],
    ['Right of election', raw.franchise],
    // What the contest's area was, where the map draws it from another layer (Belfast 1920).
    ['Boundaries', raw.boundaryNote],
    ['Corrected', raw.correctionNote],
    ['Source note', raw.sourceNote],
    // What a town council's sources say beside its list of members (noteFields), under the labels the correction tables use.
    ...(raw.noteFields ?? []).map(([field, text]) => [noteFieldLabel(field), text]),
    // Where a contest's count-by-count figures come from (the Irish local elections' results books).
    ['Counts', raw.countSourceNote],
  ].filter(([, text]) => typeof text === 'string' && text.trim()))
    .map(([label, text]) => ({ label, text: text.trim() }));
}

/**
 * @param {number} year
 * @param {Array<[number, string]>} rows
 * @returns {Geography}
 */
export function sourceByYear(year, rows) {
  for (const [fromYear, sourceMapId] of rows) {
    if (year >= fromYear) return { sourceMapId };
  }
  return { sourceMapId: null };
}

/** @param {ElectionBundle} bundle */
export function resultsOnlyElection(bundle) {
  // The Republic's local elections without an LEA map, and referendums on constituencies with
  // no map (1937, on the 1935 set): their results are shown without a layer.
  return !bundle.loadable
    && (['ireland-local', 'ireland-referendum'].includes(bundle.bodySlug) || PRE1973_COUNCIL_BODY_SLUGS.has(bundle.bodySlug) || isPartyInternalBody(bundle))
    && !bundle.sourceMapId
    && (bundle.results || []).some((result) => (result.candidates || []).length > 0);
}

/**
 * @param {ElectionEntry} entry
 * @param {unknown[]} results
 * @param {number} unmatchedCount
 * @param {boolean} [hasMap]
 */
export function formatElectionSubtitle(entry, results, unmatchedCount, hasMap = true) {
  const total = results.length || entry.constituencies.length;
  const noun = electionBody(ELECTION_BODIES, entry.bodySlug)?.contestNoun;
  // An area of a divided council ("Bray East, Bray Town Council") names its council last: 80 councils, not 88 contests.
  if (noun && !hasMap) return countNoun(entry.constituencies.length === total ? new Set(entry.constituencies.map((name) => name.split(', ').pop())).size : total, noun);
  const prefix = entry.bodySlug === 'ireland-local'
    // Coverage is stated, because ElectionsIreland holds results for only some areas of
    // some years: 2024 has 63 of 166.
    ? (entry.totalAreas && entry.totalAreas > total ? `results for ${total} of ${entry.totalAreas} LEAs` : countNoun(total, 'LEA'))
    : entry.bodyGroup === 'local-government'
      // No list (undefined) is not more than one.
      ? (/** @type {number} */ (entry.bodies?.length) > 1 ? countNoun(total, 'DEA') : entry.body)
      : PRE1973_COUNCIL_BODY_SLUGS.has(entry.bodySlug)
        ? countNoun(total, 'ward')
        : isPartyInternalBody(entry)
          ? `party ballot${total === 1 ? '' : `s (${total})`}`
          : countNoun(total, 'constituency', 'constituencies');
  // RoI local years with no boundary map (1991-2004) have nothing to match against, so a
  // count of every area as "unmatched" would read as a matching failure.
  if ((entry.bodySlug === 'ireland-local' || PRE1973_COUNCIL_BODY_SLUGS.has(entry.bodySlug) || isPartyInternalBody(entry)) && !hasMap) return prefix;
  return unmatchedCount > 0 ? `${prefix}; ${unmatchedCount} unmatched` : prefix;
}

/**
 * @param {string} mode
 * @param {Array<{ matched?: boolean, [field: string]: unknown }>} results
 */
export function modeAvailable(mode, results) {
  const field = /** @type {string} */ (/** @type {Record<string, string>} */ ({
    winner: 'winnerParty',
    leadingParty: 'leadingParty',
    voteShare: 'leadingPct',
    turnout: 'turnoutPct',
    majority: 'majorityPct',
    seats: 'seatsWon',
    quota: 'quota'
  })[mode]);
  return results.some((result) => result.matched && result[field] !== null && result[field] !== undefined && result[field] !== '');
}

/** @param {{ bodySlug?: string | null, body?: unknown, date?: unknown }} entry */
export function electionKey(entry) {
  const bodyKey = entry.bodySlug === 'local-government'
    ? `local-government-${slugify(entry.body)}`
    : (entry.bodySlug || slugify(entry.body));
  return `${bodyKey}__${slugify(entry.date)}`;
}

/**
 * @param {{ key?: string, bodySlug?: string | null, body?: unknown, date?: string }} a
 * @param {{ key?: string, bodySlug?: string | null, body?: unknown, date?: string }} b
 */
export function compareElectionEntries(a, b) {
  const dateCompare = compareElectionsNewestFirst({ key: a.key || electionKey(a), date: a.date }, { key: b.key || electionKey(b), date: b.date });
  if (dateCompare !== 0) return dateCompare;
  return String(a.body).localeCompare(String(b.body));
}
