import statuses from '../../registries/src/browser/statuses.mjs';
import partyPalettes from '../../registries/src/browser/party-palettes.mjs';
import { isUnionRollRecord, isUnopposedCandidate, isWinnersOnlyRecord, missingFirstPrefs, UNION_ROLL, WINNERS_ONLY } from './unopposed.mjs';
import { contestStages, electionOrder } from './stv-stages.mjs';
import { ballotCandidates, ballotOrder, ballotsOf } from './repeated-ballots.mjs';
import { seatsWonBy, seatsWonByAll } from './election-seat-sums.mjs';
import { withShownParties } from './raw-copy-parties.mjs';

export { candidateReturnWithoutPoll, isUncontestedResult, isUnopposedCandidate, isWinnersOnlyRecord, partyHadNoPoll, UNOPPOSED_SEATS_NOTE, WINNERS_ONLY } from './unopposed.mjs';

/** @typedef {import('../../types/index.js').Candidacy} Candidacy */
/** @typedef {import('../../types/index.js').Contest} Contest */
/** @typedef {Pick<Candidacy, 'displayName' | 'nameAsPrinted' | 'nameParts' | 'nameChanges' | 'nameFillEvidence'>} PrintedNameEntry */

/**
 * A row as a source writes it: a count row of a results file (the source CSVs' PascalCase:
 * Candidate_Id, Count_Number, Total_Votes, Party_Name, Status ...), a scraper candidate, a forum
 * list row, or a payload's meta. The domain reads fields by name and coerces what it finds
 * (fixText, parseNumber), so each field is unknown until then.
 * @typedef {{ [field: string]: unknown }} SourceRow
 */

/**
 * The contest of a count-group results file (`{ Constituency: ... }`), or the one
 * normalizeScraperPayloadForMain writes for a scraper payload.
 * @typedef {SourceRow & {
 *   countInfo?: SourceRow,
 *   countGroup?: SourceRow[],
 *   forum?: (SourceRow & { rows?: SourceRow[] }) | null,
 *   __syntheticCountGroup?: boolean,
 *   __syntheticCountStages?: boolean
 * }} SourceConstituency
 */

/**
 * One contest's raw result as its file holds it: a count-group file (`Constituency`) or a
 * scraper payload (`candidates`, `meta`, `seats`, `officialDail`).
 * @typedef {SourceRow & {
 *   Constituency?: SourceConstituency | undefined,
 *   candidates?: SourceRow[],
 *   meta?: SourceRow,
 *   metaData?: SourceRow,
 *   officialDail?: SourceRow | null
 * }} RawResult
 */

/**
 * A raw result with the constituency its file is filed under (the manifest build's input).
 * @typedef {{ raw?: RawResult | null, constituency?: string, name?: string | null | undefined }} RawResultEntry `name`: the contest's name as its result has it, where a correction changed the source's
 */

/**
 * One count of a candidate in a contest result: the votes held after it, the transfer it
 * brought, and the status recorded at it.
 * @typedef {{ count: number, total: number | null, transfers: number | null, status: string, firstPrefs?: number | null }} CandidateCount
 */

/**
 * A candidate of a contest result (summarizeCandidateRows, summarizeForumRows; an election
 * bundle result's `candidates[]`): Candidacy with the fields the summaries add.
 * @typedef {Candidacy & {
 *   votes?: number | null,
 *   voteShare?: number | null,
 *   seats?: number | null,
 *   candidateName?: string,
 *   autoReturnedCeannComhairle?: boolean,
 *   sourcePersonId?: string,
 *   dailAbbreviation?: string,
 *   officialCandidateId?: string,
 *   officialStatus?: string,
 *   partyInferred?: boolean,
 *   partyBasis?: string,
 *   workedOut?: string[],
 *   subPanel?: string,
 *   counts?: CandidateCount[] | undefined,
 *   decidedAt?: number,
 *   droppedAt?: number,
 *   candidacyKind?: typeof PARTY_LIST_CANDIDACY
 * }} ResultCandidate
 */

/**
 * The kind of a candidacy that is a party's list, not a person: a row of the 1996 Forum's list
 * contests ("UUP list"; summarizeForumRows). Its votes and seats are real; it never gets a person
 * id, a person page or a person entity (owner, 4 Dec 2026; the ids it had are retired,
 * packages/core/src/retired-person-ids.mjs). The members it returned are its list candidates.
 */
export const PARTY_LIST_CANDIDACY = 'party-list';

/**
 * True for a candidacy that is a party's list (PARTY_LIST_CANDIDACY), not a person.
 * @param {object | null | undefined} candidate  any candidate row
 */
export const isPartyListCandidacy = (candidate) => /** @type {{ candidacyKind?: unknown } | null | undefined} */ (candidate)?.candidacyKind === PARTY_LIST_CANDIDACY;

/**
 * One contest's result as summarizeResult builds it (an election bundle's `results[]` item):
 * Contest's fields, every one optional, plus the summary's own. Loaders and the map app attach
 * more; those stay readable, as unknown.
 * @typedef {Pick<Contest, 'seatsTotal' | 'seatsWon' | 'electorate' | 'quota' | 'turnoutPct'
 *     | 'winnerParty' | 'leadingParty' | 'leadingName' | 'leadingVotes' | 'leadingPct'
 *     | 'majority' | 'majorityPct' | 'matched' | 'matchName' | 'featureId' | 'featureName'>
 *   & {
 *   [field: string]: unknown,
 *   constituency?: string,
 *   winnerName?: string | null | undefined,
 *   tiedParties?: string[] | null,
 *   candidates?: ResultCandidate[],
 *   elected?: ResultCandidate[],
 *   validPoll?: number | null,
 *   totalPoll?: number | null,
 *   totalVotes?: number | null,
 *   spoiled?: number | null,
 *   colour?: string | undefined,
 *   leadingColour?: string | undefined,
 *   countInfo?: SourceRow | null,
 *   countGroup?: SourceRow[],
 *   countNumbers?: number[],
 *   localBody?: string
 * }} ContestResult
 */

/**
 * A candidate's stages in a contest by count number (the main-like summaries): the votes held,
 * the transfer, and the status the row records.
 * @typedef {{ [count: number]: { total: number, transfers: number, status: unknown } }} CountStages
 */

/**
 * A candidate row of the main-like candidate summary: the contest, the share and the outcome,
 * with `counts` the stages list (scraper payloads) or the stages by count number.
 * @typedef {PrintedLabelEntry & {
 *   id: string,
 *   personId: null,
 *   sourcePersonId?: string,
 *   constituency: string,
 *   name: string,
 *   party: string,
 *   colour: string,
 *   firstPrefs: number | null,
 *   votes: number | null,
 *   constPct: number | null,
 *   firstPrefPct: number | null,
 *   finalVotes: number,
 *   elected: boolean,
 *   electedAt: number | null,
 *   excluded: boolean,
 *   excludedAt: number | null,
 *   resolvedCount: number | null,
 *   countDisplay: string,
 *   status: string,
 *   autoReturnedCeannComhairle?: boolean,
 *   counts: CandidateCount[] | CountStages,
 *   candidateKey?: string
 * }} MainLikeCandidateRow
 */

/**
 * A candidate of buildEntityIndex: totals over the contests, and one appearance per contest.
 * @typedef {{
 *   id: string, key: string, name: string | undefined, party: string | null | undefined, colour: string,
 *   firstPrefs: number, finalVotes: number, electedCount: number, constituencies: Set<string | undefined>,
 *   appearances: Array<{ constituency: string | undefined, firstPref: number, finalVotes: number, status: string }>
 * }} EntityCandidateEntry
 */

/**
 * A party of buildEntityIndex: totals over the contests, and its candidates.
 * @typedef {{
 *   name: string, colour: string, firstPrefs: number, finalVotes: number, stood: number, elected: number,
 *   constituencies: Set<string | undefined>,
 *   candidates: Array<{ id: string, name: string | undefined, constituency: string | undefined, firstPref: number, finalVotes: number, status: string }>
 * }} EntityPartyEntry
 */

/**
 * A party's row of a seats-and-votes summary (buildPartySummary, the main-like summary).
 * `unopposedSeats` (present only when above 0) counts the seats returned without a poll: they
 * are in `seats` and `stood` but add nothing to `votes`, and a party whose every candidate was
 * returned unopposed has a `share` of null, not 0 (no vote was cast for or against it).
 * `votesNotRecorded` (present only when above 0) counts the polled candidates whose votes no source
 * gives: `votes` is then only what is known, and `share` is null.
 * @typedef {{ party: string, partyId?: string, labels?: string[], seats: number, stood: number, votes: number, colour: string, share: number | null, unopposedSeats?: number, votesNotRecorded?: number }} PartySummaryRow
 */

// The election palette: the parties registry's (data/registries/parties/palettes.json, through
// registries/browser/party-palettes.json), keyed by normalised party name: every name the registry
// gives a party that has a colour, each from the party's one row there (by party id).
const DEFAULT_PARTY_COLOURS = new Map(/** @type {Array<[string, string]>} */ (partyPalettes.elections).map(([name, colour]) => /** @type {[string, string]} */ ([normalizeName(name), colour])));

// The names that do not settle a colour alone, so the colour a candidacy carries stands: a label
// two parties share ("National Party"), a party with a colour for each jurisdiction (the Greens),
// and Yes and No. The build stamped the candidacy's colour by its party id and its election.
const FILE_COLOUR_KEYS = new Set(partyPalettes.electionsFileWins.map((name) => normalizeName(name)));

// The labels that only their brackets tell from another party's ("Communist Party of Ireland
// (Marxist-Leninist)"), which normalizeName drops: keyed as printed.
const BRACKETED_PARTY_COLOURS = new Map(/** @type {Array<[string, string]>} */ (partyPalettes.electionsBracketed).map(([name, colour]) => /** @type {[string, string]} */ ([name.toLowerCase(), colour])));

/**
 * A bracketed label's own colour, where its brackets change it.
 * @param {unknown} party
 * @returns {string | undefined}
 */
const bracketedPartyColour = (party) => (typeof party === 'string' && party.includes('(') ? BRACKETED_PARTY_COLOURS.get(party.trim().toLowerCase()) : undefined);

// The same colours by party id (party-resolver.mjs electionColoursById), and the ids that have
// another colour for some bodies or dates.
const PARTY_COLOURS_BY_ID = new Map(/** @type {Array<[string, string]>} */ (partyPalettes.electionsById));
const PARTY_IDS_VARYING = new Set(partyPalettes.electionsByIdVaries);

/** The colour of a party with none of its own, or of no party (the build's fallback slate). */
export const NEUTRAL_PARTY_COLOUR = partyPalettes.neutral;

/** The colours some parties take as area fills on a map (the registry's mapFill palette): by name, and by the party's own colour. */
const MAP_FILL_COLOURS = new Map(/** @type {Array<[string, string]>} */ (partyPalettes.mapFill || []).map(([name, fill]) => /** @type {[string, string]} */ ([normalizeName(name), fill])));
const MAP_FILL_BY_COLOUR = new Map(/** @type {Array<[string, string]>} */ (partyPalettes.mapFillByColour || []));

/**
 * A party's colour where it fills an area on a map at partial opacity: the registry's mapFill
 * colour where it has one (Sinn Féin's #326760, the UUP's and the Independents' read as the base
 * map there: data/registries/parties/palettes.json mapFill), by the party's name or, for a label
 * that depends on the election, by the colour the build gave it; else the colour given. Seat dots,
 * tables, charts and labels keep the party's own colour.
 * @param {unknown} party
 * @param {string} colour
 * @returns {string}
 */
export function mapFillColour(party, colour) {
  return MAP_FILL_COLOURS.get(normalizeName(party)) || MAP_FILL_BY_COLOUR.get(String(colour || '').trim().toLowerCase()) || colour;
}

// Colours that mean "no colour": the build's fallback slate (NEUTRAL_PARTY_COLOUR) and the neutral
// greys importers wrote as placeholders (the palettes part's `placeholders`). A party that has a
// colour of its own is never drawn in one.
const PLACEHOLDER_PARTY_COLOURS = new Set([NEUTRAL_PARTY_COLOUR, ...partyPalettes.placeholders]);

/**
 * @param {unknown} colour
 * @returns {boolean}
 */
function isNeutralGrey(colour) {
  const text = String(colour || '').trim().toLowerCase();
  if (!text) return true;
  if (PLACEHOLDER_PARTY_COLOURS.has(text)) return true;
  const match = text.match(/^#([0-9a-f]{6})$/);
  if (!match) return false;
  const [r, g, b] = /** @type {[number, number, number]} */ ([0, 2, 4].map((offset) => parseInt(/** @type {string} the pattern's one group */ (match[1]).slice(offset, offset + 2), 16)));
  return Math.max(r, g, b) - Math.min(r, g, b) <= 8 && r >= 0x60 && r <= 0xc0;
}

/**
 * True when a source colour is a placeholder that a known party colour should replace.
 * @param {unknown} colour
 * @returns {boolean}
 */
export function isPlaceholderPartyColour(colour) {
  return isNeutralGrey(colour);
}

/**
 * True when the registry settles a party's colour by its name, whatever a file says.
 * @param {unknown} party
 * @returns {boolean}
 */
export function isRegistryColourParty(party) {
  const key = normalizeName(party);
  return DEFAULT_PARTY_COLOURS.has(key) && !FILE_COLOUR_KEYS.has(key);
}

/**
 * The colour a party is drawn in: the registry's, whatever the result file says (owner, 20 Dec
 * 2026: one authority). The candidacy's own colour stands for a party the registry has no colour
 * for, and for a name that does not settle it (FILE_COLOUR_KEYS), unless it is a placeholder grey.
 * @param {unknown} party
 * @param {unknown} [sourceColour] the result file's colour (Party_Colour), or the one the build stamped
 * @param {string} [fallback]
 * @returns {string}
 */
export function resolvePartyColour(party, sourceColour = '', fallback = NEUTRAL_PARTY_COLOUR) {
  const bracketed = bracketedPartyColour(party);
  if (bracketed) return bracketed;
  const key = normalizeName(party);
  const registry = DEFAULT_PARTY_COLOURS.get(key);
  if (registry && !FILE_COLOUR_KEYS.has(key)) return registry;
  const source = String(sourceColour || '').trim();
  if (source && !(registry && isNeutralGrey(source))) return source;
  return registry || source || fallback;
}

// Memoised: a pure string function called hundreds of thousands of times on a few thousand
// distinct names (the largest single cost of the election manifest build). The cache lives on
// the function so it exists however early the module calls it.
/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeName(value) {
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

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeNameUncached(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/['\u2018\u2019`]/g, '')
    .replace(/[-_/.,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * The text with the sources' mojibake repaired and its whitespace collapsed.
 * @param {unknown} value
 * @returns {string}
 */
export function fixText(value) {
  return String(value ?? '')
    .replace(/\u00c3\u00a1/g, 'a')
    .replace(/\u00c3\u00a9/g, 'e')
    .replace(/\u00c3\u0089/g, 'E')
    .replace(/\u00e2\u20ac\u2122/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// ARK's re-issued result sheets named some NI council contests "Omagh Area C corrected"; the
// word is the sheet's, not the area's, so it is dropped from the name shown. So is the asterisk
// ElectionsIreland.org sets after some names ("Castlerea*"): the Department's results books of
// 1974 to 1999 print none.
/**
 * @param {unknown} value
 * @returns {string}
 */
function contestName(value) {
  return fixText(value).replace(/\*/g, '').replace(/\s+corrected$/i, '');
}

/**
 * A number from a source field ("1,234", "12.5%", 7); null when there is none.
 * @param {unknown} value
 * @returns {number | null}
 */
export function parseNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(String(value).replace(/,/g, '').replace(/%$/, ''));
  return Number.isFinite(number) ? number : null;
}

/**
 * @param {unknown} value
 * @returns {number}
 */
export function numberOrZero(value) {
  const number = parseNumber(value);
  return number === null ? 0 : number;
}

/**
 * @param {number} value
 * @param {number} [places]
 * @returns {number}
 */
export function round(value, places = 2) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/**
 * The party name the site uses for a source spelling ("Sinn Fein" -> "Sinn Féin"); '' for none.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeParty(value) {
  const text = fixText(value || '').trim();
  if (!text) return '';
  return text
    .replace(/^Sinn Fein$/i, 'Sinn F\u00e9in')
    .replace(/^Fianna Fail$/i, 'Fianna F\u00e1il')
    .replace(/^Labour$/i, 'Irish Labour')
    .replace(/^People Before Profit(?: Alliance)?$/i, 'PBP');
}

/**
 * @param {unknown} value a party name
 * @param {string} [fallback]
 * @returns {string}
 */
export function partyColour(value, fallback = NEUTRAL_PARTY_COLOUR) {
  return bracketedPartyColour(value) || DEFAULT_PARTY_COLOURS.get(normalizeName(value)) || fallback;
}

/**
 * The colour of a party by its id (the party resolver's), or '' when the registry has none.
 * @param {unknown} partyId
 * @returns {string}
 */
export function partyColourForId(partyId) {
  if (partyId === null || partyId === undefined || partyId === '') return '';
  return PARTY_COLOURS_BY_ID.get(String(partyId)) || '';
}

/**
 * The colour a party-summary row is drawn in: by its party id, else by its name, else by a label
 * as printed (the palettes); failing those, the colour its candidates' result files give most
 * often, a placeholder grey aside; else the neutral colour. Keyed by id first because the records
 * name a party as the registry does ("Democratic Unionist Party"), which the name-keyed palette
 * ("dup") does not hold (Elections benchmark of 29 Nov 2026, fix 1). A party with a colour for each
 * jurisdiction or period takes the one the build stamped on its candidates.
 * @param {{ partyId?: unknown, party?: unknown, labels?: unknown[] }} row
 * @param {Map<string, number>} [candidateColours] colour -> candidates drawn in it
 * @returns {string}
 */
export function summaryPartyColour(row, candidateColours) {
  const byName = [row.party, ...(row.labels || [])].map((name) => DEFAULT_PARTY_COLOURS.get(normalizeName(name))).find(Boolean);
  const fromFiles = [...(candidateColours || new Map())]
    .filter(([colour]) => /^#[0-9a-f]{6}$/i.test(colour) && !isNeutralGrey(colour))
    .sort((a, b) => b[1] - a[1])[0]?.[0];
  const stamped = fromFiles ? fromFiles.toLowerCase() : '';
  return (PARTY_IDS_VARYING.has(String(row.partyId ?? '')) && stamped) || partyColourForId(row.partyId) || byName || stamped || NEUTRAL_PARTY_COLOUR;
}

// What a candidate's Status means (RG-01), in the order tried: the statuses registry's
// candidate-count kindPatterns (data/registries/statuses.json; registries/browser/statuses.json).
const STATUS_KIND_PATTERNS = /** @type {[string, string][]} kind and pattern pairs */ (statuses.candidateKindPatterns).map(([kind, pattern]) => ({ kind, pattern: new RegExp(pattern) }));

/**
 * What a candidate's Status means ('elected', 'excluded', ...), or the normalized status itself.
 * @param {unknown} status
 * @returns {string}
 */
export function statusKind(status) {
  const normalized = normalizeName(status);
  if (!normalized) return '';
  for (const { kind, pattern } of STATUS_KIND_PATTERNS) {
    if (pattern.test(normalized)) return kind;
  }
  return normalized;
}

/**
 * @param {SourceRow} [row]
 * @param {string} [fallback]
 * @returns {string}
 */
export function candidateDisplayName(row = {}, fallback = '') {
  return fixText(row['candidateName'] || row['name'] || [row['Firstname'], row['Surname']].filter(Boolean).join(' ') || fallback);
}

/**
 * True for the 1996 Forum's regional top-up pool: its list votes are the constituency votes
 * summed, so a party table counts its seats only.
 * @param {unknown} result
 * @returns {boolean}
 */
export function isRegionalListPool(result) {
  const forum = /** @type {{ forum?: { totals?: { is_regional_listing?: unknown } } | null } | null | undefined} */ (result)?.forum;
  return forum?.totals?.is_regional_listing === true;
}

/**
 * The party lists of a forum election (1996), one candidate-like row per list.
 * @param {SourceRow[]} [rows]
 * @returns {ResultCandidate[]}
 */
export function summarizeForumRows(rows = []) {
  return rows.map((row, index) => {
    const party = normalizeParty(row['party']);
    return {
      id: /** @type {string | number} */ (row['party_id'] || row['id'] || `${party || 'list'}-${index + 1}`),
      name: row['party'] ? `${fixText(row['party'])} list` : `List ${index + 1}`,
      candidacyKind: PARTY_LIST_CANDIDACY,
      party,
      firstPrefs: parseNumber(row['votes']),
      finalVotes: parseNumber(row['votes']),
      voteShare: parseNumber(row['vote_share']),
      elected: Number(row['allocated_seats'] || 0) > 0,
      seats: parseNumber(row['allocated_seats']),
      status: Number(row['allocated_seats'] || 0) > 0 ? 'Elected' : '',
      colour: partyColour(party)
    };
  });
}

// Harvest bookkeeping that must not reach the published bundles. ei_candidate_id rides
// on the intermediate count rows only so summarizeCandidateRows can read it, and
// ei_candidates is the raw roster of the source page; the published identity is the
// candidate's sourcePersonId. Carried through verbatim they added over a hundred
// thousand lines to the election bundles -- on every count row and inside the raw
// animation payload -- and from there to the browse indexes and D1.
const HARVEST_FIELDS = new Set(['ei_candidate_id', 'eiCandidateId', 'ei_candidates', 'source_person_id']);
/**
 * The value with the harvest fields taken out at every depth; its shape is otherwise the same.
 * @template T
 * @param {T} value
 * @returns {T}
 */
function withoutHarvestFields(value) {
  if (Array.isArray(value)) return /** @type {T} */ (value.map(withoutHarvestFields));
  if (!value || typeof value !== 'object') return value;
  /** @type {{ [field: string]: unknown }} */
  const out = {};
  for (const [key, inner] of Object.entries(value)) {
    if (!HARVEST_FIELDS.has(key)) out[key] = withoutHarvestFields(inner);
  }
  return /** @type {T} */ (out);
}

/**
 * @param {SourceRow | null | undefined} row
 * @returns {string}
 */
function sourcePersonIdFor(row) {
  const ei = String(row?.['ei_candidate_id'] ?? row?.['eiCandidateId'] ?? '').trim();
  if (/^\d+$/.test(ei)) return `ei:${Number(ei)}`;
  // Another source's own person id ("ie:<n>" from IrelandElection.com), carried on scraper
  // rows that ElectionsIreland has no page for (source-checked fills).
  const existing = String(row?.['sourcePersonId'] || row?.['source_person_id'] || '').trim();
  return existing || '';
}

/**
 * The verbatim label fields a candidate row carries, for the candidate summaries: the label as
 * printed, the ballot paper description, and an inferred label's flag and evidence. Only those
 * present, so a summary row without them stays as small as before ("Show labels as printed",
 * src/printed-labels.mjs, reads them).
 * @param {SourceRow} [row]
 * @returns {PrintedLabelEntry}
 */
function printedLabelEntry(row = {}) {
  /** @type {PrintedLabelEntry} */
  const out = {};
  const printed = fixText(row['Party_As_Printed'] || row['partyAsPrinted'] || '');
  const ballot = fixText(row['Ballot_Description'] || row['ballotDescription'] || '');
  if (printed && printed !== ballot) out.partyAsPrinted = printed;
  if (ballot) out.ballotDescription = ballot;
  if (row['Party_Inferred'] === true || row['partyInferred'] === true || String(row['Party_Inferred'] || '') === 'true') {
    out.partyInferred = true;
    const basis = fixText(row['Party_Basis'] || row['partyBasis'] || '');
    if (basis) out.partyBasis = basis;
  }
  return Object.assign(out, workedOutEntry(row));
}

/**
 * What no source prints for this candidate (source-checked-fixes.json, `workedOut`): `votes` got from a party's total, or
 * `elected` where the member's area is got from the one contest he stood in. The mark goes with the figure into every
 * record made from it; nothing for a row without one.
 * @param {SourceRow} row
 * @returns {{ workedOut?: string[] }}
 */
function workedOutEntry(row) {
  const figures = row['Worked_Out'] ?? row['workedOut'];
  return Array.isArray(figures) && figures.length ? { workedOut: figures.map(String) } : {};
}

/** @typedef {{ partyAsPrinted?: string, ballotDescription?: string, partyInferred?: true, partyBasis?: string, workedOut?: string[] }} PrintedLabelEntry */

/**
 * The cleaned name of a count row, where the manifest build has cleaned it (Name_Display, the
 * pre-1973 NI councils; packages/core/src/printed-names.mjs): the display name where it differs
 * from `name`, the name as printed, the parts, each change
 * and the evidence of a filled forename. Nothing for a row the build did not clean.
 * @param {SourceRow} row
 * @param {string} name  the candidacy's name (the name the person ids are keyed on)
 * @returns {PrintedNameEntry}
 */
export function printedNameEntry(row, name) {
  const display = typeof row['Name_Display'] === 'string' ? fixText(row['Name_Display']) : '';
  if (!display) return {};
  /** @type {PrintedNameEntry} */
  const out = {};
  if (display !== name) out.displayName = display;
  // The verbatim form (where none was filed, the name as typed from the source), on every cleaned
  // candidacy: a person's page compares it with the person's name, which may be another
  // candidacy's ("Mrs. J. Glasgow" on John Glasgow's page).
  // Verbatim (decision O5): trimmed, nothing else.
  const printed = String(row['Name_As_Printed'] ?? '').trim() || name;
  if (printed) out.nameAsPrinted = printed;
  // The cleaned name's parts, already in the one shape of person-name-parts.mjs (the manifest
  // build writes them with printed-names.mjs cleanedNameParts and does not read the name a second
  // time with personNameParts).
  const parts = /** @type {Candidacy['nameParts']} */ (row['Name_Parts']);
  if (parts?.last) out.nameParts = parts;
  const changes = /** @type {Candidacy['nameChanges']} */ (row['Name_Changes']);
  if (Array.isArray(changes) && changes.length) out.nameChanges = changes;
  const evidence = /** @type {Candidacy['nameFillEvidence']} */ (row['Name_Fill_Evidence']);
  if (Array.isArray(evidence) && evidence.length) out.nameFillEvidence = evidence;
  return out;
}

/**
 * `{ sourcePersonId }` when the source names the person, otherwise nothing at all.
 * @param {SourceRow} row
 * @returns {{ sourcePersonId?: string }}
 */
function sourcePersonIdEntry(row) {
  const id = sourcePersonIdFor(row);
  return id ? { sourcePersonId: id } : {};
}

/**
 * The candidates of a contest from its count rows: one entry per candidate, with first
 * preferences, final votes, outcome and the count-by-count stages.
 *
 * The stages a candidate was elected and excluded at follow the owner's conventions (28 Nov 2026,
 * packages/core/src/stv-stages.mjs): elected at the stage they reached the quota (given the
 * contest's quota), else at the stage the source records; excluded at the stage at whose end they
 * were lowest, the stage before their votes went out; a candidate the source marks excluded but
 * who still holds votes at the last stage was continuing when the seats were filled: not excluded.
 * @param {SourceRow[]} [rows]
 * @param {{ quota?: unknown }} [options]  the contest's quota (countInfo Quota)
 * @returns {ResultCandidate[]}
 */
export function summarizeCandidateRows(rows = [], { quota = null } = {}) {
  /** @type {Map<unknown, ResultCandidate & { counts: CandidateCount[] }>} */
  const byCandidate = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const name = candidateDisplayName(row);
    const party = normalizeParty(row['Party_Name'] || row['Party'] || row['party'] || row['party_name']);
    const key = countRowCandidateId(row);
    if (!String(key || '').trim() || isNonTransferableRow(row, key, name, party)) continue;
    /** @type {ResultCandidate & { counts: CandidateCount[] }} */
    // arch-ok R6: elected and excluded are a candidate row's own fields, not status values
    const existing = byCandidate.get(key) || {
      id: String(key),
      name,
      party,
      firstPrefs: null,
      finalVotes: null,
      elected: false,
      electedAt: null,
      autoReturnedCeannComhairle: String(row['Auto_Returned_Ceann_Comhairle'] || '') === '1',
      excluded: false,
      excludedAt: null,
      status: '',
      colour: resolvePartyColour(party, row['Party_Colour']),
      gender: fixText(row['Gender'] || row['gender'] || ''),
      dailAbbreviation: fixText(row['Dail_Abbreviation'] || row['Party_Abbreviation'] || row['dailAbbreviation'] || row['partyAbbreviation'] || ''),
      officialCandidateId: fixText(row['Official_Candidate_Id'] || row['officialCandidateId'] || ''),
      officialStatus: fixText(row['Official_Status'] || row['officialStatus'] || ''),
      // What the ballot paper said, where it differs from the party: kept apart from `party` so a
      // joke description ("Ereck Shun's All Night Party") never stands in for the party stood for.
      ballotDescription: fixText(row['Ballot_Description'] || row['ballotDescription'] || ''),
      // A label the sources did not print for this election, inferred from the same person's
      // label at other elections (Party_Inferred), with the evidence for it (Party_Basis).
      partyInferred: row['Party_Inferred'] === true || String(row['Party_Inferred'] || '') === 'true',
      partyBasis: fixText(row['Party_Basis'] || ''),
      // The label exactly as the source printed it ("HR (P)", "Rep Clubs"), where a source-checked
      // fix or the declaration sheets' file records it (Party_As_Printed: the wording of the results
      // sheet or the cited report; the ballot paper's own wording is ballotDescription). Printed labels are shown as printed beside the party.
      partyAsPrinted: fixText(row['Party_As_Printed'] || ''),
      ...workedOutEntry(row),
      // The PERSON, where the source names one. `id` above is a candidacy key and on
      // older contests it is a row index -- id '1' sits on 2,260 candidacies under
      // unrelated names -- so it cannot carry identity. ElectionsIreland does name the
      // person, and the same id follows Seamus Pattison from 1961 to 1997 while the two
      // Jim Gibbonses keep ids of their own. Namespaced, because a second source with
      // its own numbering must not silently collide with this one.
      sourcePersonId: sourcePersonIdFor(row),
      // The Seanad sub-panel the candidate stood on (Oireachtas or Nominating Bodies), where a
      // source gives it (Sub_Panel, scripts/lib/candidate-sub-panels.mjs).
      subPanel: fixText(row['Sub_Panel'] || ''),
      ...printedNameEntry(row, name),
      counts: []
    };
    const countNo = parseNumber(row['Count_Number']) || 1;
    const firstPref = parseNumber(row['Candidate_First_Pref_Votes'] ?? row['first_pref'] ?? row['firstPreferenceVotes'] ?? row['votes']);
    const totalVotes = parseNumber(row['Total_Votes'] ?? row['final_votes'] ?? row['finalVote']);
    const transfers = parseNumber(row['Transfers'] ?? row['transfer'] ?? row['transfers']);
    const status = fixText(row['Status'] || row['status'] || row['outcome'] || '');
    if ((countNo === 1 || existing.firstPrefs === null) && firstPref !== null) existing.firstPrefs = firstPref;
    if (totalVotes !== null) existing.finalVotes = Math.max(existing.finalVotes || 0, totalVotes);
    if (!existing.status && status) existing.status = status;
    if (!existing.gender && (row['Gender'] || row['gender'])) existing.gender = fixText(row['Gender'] || row['gender'] || '');
    if (!existing.dailAbbreviation && (row['Dail_Abbreviation'] || row['Party_Abbreviation'] || row['dailAbbreviation'] || row['partyAbbreviation'])) {
      existing.dailAbbreviation = fixText(row['Dail_Abbreviation'] || row['Party_Abbreviation'] || row['dailAbbreviation'] || row['partyAbbreviation'] || '');
    }
    if (!existing.officialCandidateId && (row['Official_Candidate_Id'] || row['officialCandidateId'])) {
      existing.officialCandidateId = fixText(row['Official_Candidate_Id'] || row['officialCandidateId'] || '');
    }
    if (!existing.officialStatus && (row['Official_Status'] || row['officialStatus'])) {
      existing.officialStatus = fixText(row['Official_Status'] || row['officialStatus'] || '');
    }
    if (!existing.sourcePersonId) existing.sourcePersonId = sourcePersonIdFor(row);
    if (!existing.ballotDescription && (row['Ballot_Description'] || row['ballotDescription'])) {
      existing.ballotDescription = fixText(row['Ballot_Description'] || row['ballotDescription'] || '');
    }
    if (!existing.partyAsPrinted && row['Party_As_Printed']) existing.partyAsPrinted = fixText(row['Party_As_Printed']);
    if (!existing.subPanel && row['Sub_Panel']) existing.subPanel = fixText(row['Sub_Panel']);
    // The order of election, where the source prints it (Order_Of_Election or Elected_Order).
    const printedOrder = parseNumber(row['Order_Of_Election'] ?? row['Elected_Order']);
    if (printedOrder && !existing['sourceOrder']) existing['sourceOrder'] = printedOrder;
    // Many files (the NI council ones) mark Status on EVERY row of a candidate and record the stage
    // that decided it in Occurred_On_Count; the first such row is count 1, not that stage.
    const occurred = parseNumber(row['Occurred_On_Count']);
    if (statusKind(status) === 'elected' || row['Elected'] === true || row['counted_as_elected'] === true) {
      existing.elected = true;
      existing.electedAt ||= countNo;
      if (occurred) existing.decidedAt = Math.max(existing.decidedAt || 0, occurred);
      if (!existing.status) existing.status = 'Elected';
    }
    if (statusKind(status) === 'excluded') {
      existing.excluded = true;
      existing.excludedAt ||= countNo;
      if (occurred) existing.decidedAt = Math.max(existing.decidedAt || 0, occurred);
    }
    // The count at which the candidate's votes went out and left nothing: a recorded stage after this
    // cannot be right (Carrick Castle 2018 records every candidate at its last count).
    if (transfers !== null && transfers < 0 && totalVotes !== null && totalVotes <= 0.005 && !existing.droppedAt) existing.droppedAt = countNo;
    existing.counts.push({
      count: countNo,
      total: totalVotes,
      transfers,
      status,
      firstPrefs: firstPref
    });
    byCandidate.set(key, existing);
  }
  // Carried only where the source names a person. Emitting an empty string on every
  // candidacy would add a quarter of a million meaningless lines to the metadata, the
  // browse indexes and D1, and would make "we do not know who this is" look like data.
  // The stages by the shared rules (packages/core/src/stv-stages.mjs contestStages), from the stage
  // the source records (Occurred_On_Count where it gives one) and the figures. Padded figures
  // (the ElectionsIreland imports and scraper payloads repeat first preferences at every count)
  // keep the recorded stages.
  const list = [...byCandidate.values()];
  // arch-ok R6: elected and excluded are a candidate row's own fields, not status values
  const stages = contestStages(list.map((candidate) => ({
    elected: candidate.elected, excluded: candidate.excluded, counts: candidate.counts,
    electedAt: candidate.decidedAt || candidate.electedAt, excludedAt: candidate.decidedAt || candidate.excludedAt,
  })), { quota });
  list.forEach((candidate, i) => {
    const stage = /** @type {(typeof stages)[number]} */ (stages[i]);
    if (candidate.elected) candidate.electedAt = stage.electedAt;
    else if (candidate.excluded) {
      candidate.excludedAt = stage.excludedAt;
      if (stage.excludedAt === null) {
        // Still in the count when the seats were filled, or never passed on: not excluded.
        candidate.excluded = false;
        if (statusKind(candidate.status) === 'excluded') candidate.status = 'Not Elected';
      }
    }
  });
  for (const candidate of byCandidate.values()) {
    delete candidate.decidedAt;
    delete candidate.droppedAt;
    if (!candidate.sourcePersonId) delete candidate.sourcePersonId;
    if (!candidate.subPanel) delete candidate.subPanel;
    // Only where the source records one. Kept verbatim even where it repeats the party: it is what
    // the "Show labels as printed" column shows (src/printed-labels.mjs); the default view does not.
    if (!candidate.ballotDescription) delete candidate.ballotDescription;
    // Only where the source printed one, and not where it repeats the ballot description that
    // column already shows.
    if (!candidate.partyAsPrinted || candidate.partyAsPrinted === candidate.ballotDescription) delete candidate.partyAsPrinted;
  }
  return [...byCandidate.values()].sort((a, b) => numberOrZero(b.firstPrefs) - numberOrZero(a.firstPrefs));
}

/**
 * Two candidates of one printed name and party in one contest, told apart. A count row with no
 * Candidate_Id is known by its name and party, so Belfast's two R. Dicksons of 1923 (St George's,
 * both O.U., both elected) became one candidate and the seat left over went to the best-placed
 * loser; Coleraine's two Robert Hunters of 1929 likewise. Where a name and party stand twice at
 * the same count, every row of that name is given the Candidate_Id it would have had, and the
 * second man's (in the order printed at each count) ends "#2". The first keeps the key the person
 * registry already knows; the second's is new, so he is a person of his own.
 *
 * The manifest build calls it on the file as read, before anything keys a row by name. Rows with
 * a Candidate_Id or person_id are left alone, and a contest with no such pair is returned as it is.
 * @template {RawResult | null | undefined} R
 * @param {R} raw
 * @returns {R}
 */
export function withNamesakeIds(raw) {
  const cg = raw?.Constituency?.countGroup;
  if (!raw || !Array.isArray(cg)) return raw;
  /** @type {Map<string, number>} name and party at one count -> rows seen there */
  const atCount = new Map();
  /** @type {Set<string>} */
  const shared = new Set();
  const keyed = cg.map((row) => {
    if (!row || String(row['Candidate_Id'] || '').trim() || row['person_id']) return null;
    const name = candidateDisplayName(row);
    const party = normalizeParty(row['Party_Name']);
    const key = `${name}|${party}`;
    if (!name || isNonTransferableRow(row, key, name, party)) return null;
    const slot = `${parseNumber(row['Count_Number']) || 1}\u0000${key}`;
    const nth = (atCount.get(slot) || 0) + 1;
    atCount.set(slot, nth);
    if (nth > 1) shared.add(key);
    return { key, nth };
  });
  if (!shared.size) return raw;
  const countGroup = cg.map((row, i) => {
    const k = keyed[i];
    return k && shared.has(k.key) ? { ...row, Candidate_Id: k.nth > 1 ? `${k.key}#${k.nth}` : k.key } : row;
  });
  return { ...raw, Constituency: { ...raw.Constituency, countGroup } };
}

/**
 * A scraper payload (`{ candidates, meta }`) rewritten as a count-group results file
 * (`{ Constituency: { countInfo, countGroup } }`), one first-count row per candidate; any other
 * payload is returned as it is. The payload gives first preferences and the count each candidate
 * was elected or excluded at (Occurred_On_Count), no later totals: until 6 Dec 2026 each later
 * count was filled with the first preferences again, a count nobody held (Kerry South 1944).
 * @param {RawResult | null | undefined} payload
 * @param {string} [fallbackConstituency]
 * @returns {RawResult | null | undefined}
 */
export function normalizeScraperPayloadForMain(payload, fallbackConstituency = '') {
  if (!payload || payload.Constituency || !Array.isArray(payload.candidates)) return payload;
  const meta = payload.meta || {};
  const encodedCounts = payload.candidates
    .map((candidate) => scraperCandidateEventCount(candidate))
    .filter((count) => count !== null);
  const lastCount = Math.max(1, ...encodedCounts);
  // The source says what later counts decided, not their figures.
  const laterCountsUnfigured = lastCount > 1;
  const votesUnrecorded = scraperVotesUnrecorded(payload);
  const countGroup = payload.candidates.flatMap((candidate, index) => {
    const autoReturned = scraperCandidateIsAutoReturned(candidate);
    const firstPref = scraperCandidateFirstPref(candidate);
    const occurredOn = scraperCandidateEventCount(candidate) || 1;
    const elected = scraperCandidateIsElected(candidate);
    const name = fixText(candidate['name'] || '').trim();
    const space = name.indexOf(' ');
    const firstname = space > 0 ? name.slice(0, space) : name;
    const surname = space > 0 ? name.slice(space + 1) : '';
    const party = scraperCandidateParty(candidate);
    const status = autoReturned
      ? (candidate['status'] || 'Elected (auto returned)')
      : (candidate['status'] || (elected ? 'Elected' : ''));
    return [{
      Auto_Returned_Ceann_Comhairle: autoReturned ? '1' : '',
      // A ROW INDEX, despite the name, and the reason the person registry cannot key
      // on it: '1' is whoever happened to be listed first, in every contest. The
      // person travels in ei_candidate_id below instead.
      Candidate_Id: String(index + 1),
      ei_candidate_id: candidate['ei_candidate_id'] ?? candidate['eiCandidateId'] ?? '',
      source_person_id: candidate['sourcePersonId'] || '',
      Candidate_First_Pref_Votes: votesUnrecorded ? '' : String(firstPref),
      Constituency_Number: String(payload['constituencyNumber'] || payload.officialDail?.['constituencyNumber'] || meta['Constituency_Number'] || ''),
      Count_Number: '1',
      Dail_Abbreviation: candidate['dailAbbreviation'] || candidate['partyAbbreviation'] || '',
      Firstname: firstname,
      Gender: candidate['gender'] || '',
      Official_Candidate_Id: candidate['officialCandidateId'] || '',
      Official_Status: candidate['officialStatus'] || '',
      Ballot_Description: candidate['ballotDescription'] || '',
      // Set on a few candidates by source-checked fixes; written only where present.
      ...(candidate['Party_As_Printed'] || candidate['partyAsPrinted'] ? { Party_As_Printed: candidate['Party_As_Printed'] || candidate['partyAsPrinted'] } : {}),
      ...(candidate['partyInferred'] === true || candidate['Party_Inferred'] === true ? { Party_Inferred: true } : {}),
      ...(candidate['partyBasis'] || candidate['Party_Basis'] ? { Party_Basis: candidate['partyBasis'] || candidate['Party_Basis'] } : {}),
      ...(Array.isArray(candidate['workedOut']) ? { Worked_Out: candidate['workedOut'] } : {}),
      Party_Abbreviation: candidate['partyAbbreviation'] || candidate['dailAbbreviation'] || '',
      Surname: surname,
      Occurred_On_Count: String(occurredOn),
      Party_Colour: partyColour(party),
      Party_Name: party,
      Status: status,
      Synthetic_Scraper_Row: '1',
      Synthetic_Scraper_Stage_Row: laterCountsUnfigured ? '1' : '',
      Total_Votes: votesUnrecorded ? '' : String(firstPref),
      Transfers: votesUnrecorded ? '' : '0',
      candidateName: name,
      id: index
    }];
  });
  const validPoll = parseNumber(meta['Valid_Poll'] ?? meta['valid_poll'] ?? meta['validPoll'])
    || countGroup
      .filter((row) => Number(row.Count_Number) === 1)
      .reduce((sum, row) => sum + numberOrZero(row.Candidate_First_Pref_Votes), 0);
  const electorate = parseNumber(meta['Total_Electorate'] ?? meta['electorate'] ?? meta['electorate_total']);
  const turnoutPct = parseNumber(meta['turnout_pct'] ?? meta['turnoutPct']);
  const explicitTotalPoll = parseNumber(meta['Total_Poll'] ?? meta['total_poll'] ?? meta['totalPoll']);
  // A total poll inferred from a turnout must hold the valid poll (a turnout of the valid vote,
  // rounded, can put it a vote or two short): otherwise there is no total poll.
  const turnoutPoll = electorate !== null && turnoutPct !== null ? Math.round(electorate * turnoutPct / 100) : null;
  const totalPoll = explicitTotalPoll ?? (turnoutPoll !== null && (!validPoll || turnoutPoll >= validPoll) ? turnoutPoll : null);
  const explicitSpoiled = parseNumber(meta['Spoiled'] ?? meta['spoiled']);
  const spoiled = explicitSpoiled ?? (totalPoll !== null && validPoll
    ? Math.max(0, totalPoll - validPoll)
    : null);
  const seatCount = parseNumber(payload['seats'])
    || countGroup.filter((row) => statusKind(row.Status) === 'elected').length;
  return {
    Constituency: {
      __syntheticCountGroup: true,
      __syntheticCountStages: laterCountsUnfigured,
      countInfo: {
        Constituency_Name: payload['constituency'] || fallbackConstituency || '',
        Constituency_Number: String(payload['constituencyNumber'] || payload.officialDail?.['constituencyNumber'] || meta['Constituency_Number'] || ''),
        Number_Of_Seats: seatCount ? String(seatCount) : '',
        Quota: meta['Quota'] != null || meta['quota'] != null ? String(meta['Quota'] ?? meta['quota']) : '',
        Spoiled: spoiled != null ? String(spoiled) : '',
        Total_Electorate: electorate != null ? String(electorate) : '',
        Total_Poll: totalPoll != null ? String(totalPoll) : '',
        Valid_Poll: validPoll ? String(validPoll) : '',
        ...(meta['Candidates_Recorded'] ? { Candidates_Recorded: String(meta['Candidates_Recorded']) } : {})
      },
      countGroup
    },
    officialDail: payload.officialDail || null,
    constituencyId: payload['constituencyId'] || payload.officialDail?.['constituencyId'] || null,
    constituencyNumber: payload['constituencyNumber'] || payload.officialDail?.['constituencyNumber'] || null
  };
}

/**
 * @param {RawResult | null | undefined} [payload]
 * @returns {payload is RawResult & { candidates: SourceRow[] }}
 */
function isScraperCandidatePayload(payload = {}) {
  return Boolean(payload && !payload.Constituency && Array.isArray(payload.candidates));
}

/** @type {Map<string, string>} */
const CEANN_COMHAIRLE_AFFILIATION_BY_NAME = new Map([
  ['michael hayes', 'Cumann na nGaedheal'],
  ['frank fahy', 'Fianna F\u00e1il'],
  ['patrick hogan', 'Irish Labour'],
  ['cormac breslin', 'Fianna F\u00e1il'],
  ['seamus pattison', 'Irish Labour'],
  ['seamus kirk', 'Fianna F\u00e1il'],
  ['sean barrett', 'Fine Gael'],
  ['sean o fearghail', 'Fianna F\u00e1il'],
  ["rory o'hanlon", 'Fianna F\u00e1il'],
  ['rory ohanlon', 'Fianna F\u00e1il']
]);

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isCeannComhairleParty(value) {
  return normalizeName(value).includes('ceann comhairle');
}

/**
 * True for the Ceann Comhairle, returned without a contest.
 * @param {SourceRow} [candidate] a scraper payload's candidate
 * @returns {boolean}
 */
export function scraperCandidateIsAutoReturned(candidate = {}) {
  return isCeannComhairleParty(candidate['party']);
}

/**
 * The party a Ceann Comhairle belonged to, by name.
 * @param {SourceRow} [candidate] a scraper payload's candidate
 * @returns {string}
 */
export function scraperCandidateAffiliatedParty(candidate = {}) {
  const candidateName = normalizeName(fixText(candidate['name'] || ''));
  return CEANN_COMHAIRLE_AFFILIATION_BY_NAME.get(candidateName) || 'Ceann Comhairle (Speaker)';
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function positiveInteger(value) {
  const parsed = parseNumber(value);
  return typeof parsed === 'number' && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * @param {SourceRow} [candidate]
 * @returns {number | null}
 */
function scraperCandidateElectedOrder(candidate = {}) {
  if (Array.isArray(candidate['counts'])) {
    const order = positiveInteger(candidate['counts'][3]);
    if (order !== null) return order;
  }
  return null;
}

/**
 * @param {SourceRow} [candidate]
 * @returns {number | null}
 */
function scraperCandidateEventCount(candidate = {}) {
  if (scraperCandidateIsAutoReturned(candidate)) return 1;
  if (Array.isArray(candidate['counts'])) {
    const encodedCount = positiveInteger(candidate['counts'][2]);
    if (encodedCount !== null) return encodedCount;
  }
  return null;
}

/**
 * @param {SourceRow} [candidate]
 * @returns {boolean}
 */
function scraperCandidateIsElected(candidate = {}) {
  return statusKind(candidate['status']) === 'elected'
    || candidate['counted_as_elected'] === true
    || scraperCandidateElectedOrder(candidate) !== null
    || scraperCandidateIsAutoReturned(candidate);
}

/**
 * True for a contested election whose source prints who was elected but no votes, with those who stood (Dundalk
 * Urban District, 1920) or marked as the members alone (WINNERS_ONLY): its votes are not known, which is not 0.
 * @param {RawResult} payload
 */
function scraperVotesUnrecorded(payload) {
  const candidates = payload.candidates || [];
  const seats = parseNumber(payload['seats']);
  const contested = payload.meta?.['Candidates_Recorded'] === WINNERS_ONLY || (Boolean(seats) && candidates.length > Number(seats));
  return contested && candidates.some((candidate) => scraperCandidateIsElected(candidate))
    && candidates.every((candidate) => candidate['first_pref'] == null && !Array.isArray(candidate['counts']) && !scraperCandidateIsAutoReturned(candidate));
}

/**
 * @param {SourceRow} [candidate]
 * @returns {number}
 */
function scraperCandidateFirstPref(candidate = {}) {
  if (scraperCandidateIsAutoReturned(candidate)) return 0;
  return parseNumber(
    candidate['first_pref'] != null
      ? candidate['first_pref']
      : (Array.isArray(candidate['counts']) ? candidate['counts'][0] : null)
  ) || 0;
}

/**
 * @param {SourceRow} [candidate]
 * @returns {string}
 */
function scraperCandidateParty(candidate = {}) {
  if (scraperCandidateIsAutoReturned(candidate)) {
    return normalizeParty(scraperCandidateAffiliatedParty(candidate));
  }
  return normalizeParty(String(candidate['party'] || '').replace(/\s*Lozenge\s*$/i, '').trim() || 'Independent');
}

/**
 * The national seats-and-votes table of an election, straight from its raw results.
 * @param {RawResultEntry[]} [rawEntries]
 * @returns {{ rows: PartySummaryRow[], totals: { validPoll: number, totalPoll: number | null, totalElectorate: number | null, totalSpoiled: number | null, totalSeats: number } }}
 */
export function buildMainLikePartySummaryFromRawResults(rawEntries = []) {
  /** @type {Map<string, Omit<PartySummaryRow, 'share'>>} */
  const partyTotals = new Map();
  let totalValid = 0;
  let totalPoll = 0;
  let totalElectorate = 0;
  let totalSpoiled = 0;
  let totalSeats = 0;

  for (const entry of rawEntries || []) {
    const raw = entry?.raw;
    if (isScraperCandidatePayload(raw)) {
      const meta = raw.meta || {};
      let constituencyValid = parseNumber(meta['Valid_Poll'] ?? meta['valid_poll'] ?? meta['validPoll']);
      let inferredValid = 0;
      let explicitSeats = parseNumber(raw['seats'] ?? meta['seats'] ?? meta['Number_Of_Seats']);
      let electedCount = 0;

      for (const candidate of raw.candidates || []) {
        const party = scraperCandidateParty(candidate);
        const votes = scraperCandidateFirstPref(candidate);
        inferredValid += votes;
        if (!partyTotals.has(party)) {
          partyTotals.set(party, {
            party,
            seats: 0,
            stood: 0,
            votes: 0,
            colour: partyColour(party)
          });
        }
        const totals = /** @type {Omit<PartySummaryRow, 'share'>} */ (partyTotals.get(party)); // set above
        const elected = scraperCandidateIsElected(candidate);
        const autoReturned = scraperCandidateIsAutoReturned(candidate);
        if (!autoReturned) {
          totals.votes += votes;
          totals.stood += 1;
        }
        if (elected) {
          const seatParty = scraperCandidateParty(candidate);
          if (!partyTotals.has(seatParty)) {
            partyTotals.set(seatParty, {
              party: seatParty,
              seats: 0,
              stood: 0,
              votes: 0,
              colour: partyColour(seatParty)
            });
          }
          /** @type {Omit<PartySummaryRow, 'share'>} */ (partyTotals.get(seatParty)).seats += 1;
          electedCount += 1;
        }
      }

      if (constituencyValid === null) constituencyValid = inferredValid;
      const electorate = parseNumber(meta['Total_Electorate'] ?? meta['electorate'] ?? meta['electorate_total']);
      const turnoutPct = parseNumber(meta['turnout_pct'] ?? meta['turnoutPct']);
      const explicitTotalPoll = parseNumber(meta['Total_Poll'] ?? meta['total_poll'] ?? meta['totalPoll']);
      const turnoutPoll = electorate !== null && turnoutPct !== null ? Math.round(electorate * turnoutPct / 100) : null;
      const constituencyTotalPoll = explicitTotalPoll
        ?? (turnoutPoll !== null && (constituencyValid === null || turnoutPoll >= constituencyValid) ? turnoutPoll : null);
      const explicitSpoiled = parseNumber(meta['Spoiled'] ?? meta['spoiled']);
      const constituencySpoiled = explicitSpoiled ?? (constituencyTotalPoll !== null && constituencyValid !== null
        ? Math.max(0, constituencyTotalPoll - constituencyValid)
        : null);
      totalValid += constituencyValid || 0;
      totalPoll += numberOrZero(constituencyTotalPoll);
      totalElectorate += numberOrZero(electorate);
      totalSpoiled += numberOrZero(constituencySpoiled);
      totalSeats += explicitSeats !== null && explicitSeats > 0 ? explicitSeats : electedCount;
      continue;
    }

    const payload = withCandidateRowIds(normalizeScraperPayloadForMain(entry.raw, entry.constituency));
    const cg = payload?.Constituency?.countGroup || [];
    const info = payload?.Constituency?.countInfo || {};
    if (!cg.length) continue;

    const validPoll = safeValidPoll(info, cg);
    totalValid += validPoll;
    totalPoll += numberOrZero(info['Total_Poll']);
    totalElectorate += numberOrZero(info['Total_Electorate']);
    totalSpoiled += numberOrZero(info['Spoiled']);
    totalSeats += numberOrZero(info['Number_Of_Seats']);

    // Before 1832 no party was printed at all (partyLabels: "none-recorded"): a blank there is
    // "No party recorded", as the contest's own tables say; elsewhere it is "No label".
    const blankParty = (entry.raw?.['partyLabels'] || entry.raw?.Constituency?.['partyLabels']) === 'none-recorded'
      ? NO_PARTY_RECORDED : NO_LABEL;
    const seenCandidates = new Set();
    const missing = rowsWithoutVotes(cg, info);
    for (const row of cg) {
      if (!isValidCandidateRow(row)) continue;
      const countNum = parseInt(String(row['Count_Number']), 10) || 1;
      const candidateId = String(row['Candidate_Id'] || '');
      const party = normalizeParty(row['Party_Name']) || blankParty;
      if (!partyTotals.has(party)) {
        partyTotals.set(party, {
          party,
          seats: 0,
          stood: 0,
          votes: 0,
          colour: resolvePartyColour(party, row['Party_Colour'])
        });
      }
      if (countNum === 1 && !seenCandidates.has(candidateId)) {
        seenCandidates.add(candidateId);
        const totals = /** @type {Omit<PartySummaryRow, 'share'>} */ (partyTotals.get(party)); // set above
        totals.stood += 1;
        // An unopposed return: a seat (counted below) and a candidate, but no votes.
        if (isUnopposedCandidate(row)) totals.unopposedSeats = (totals.unopposedSeats || 0) + 1;
        else if (missing.has(candidateId)) totals.votesNotRecorded = (totals.votesNotRecorded || 0) + 1;
        else totals.votes += numberOrZero(row['Total_Votes']);
      }
    }

    // payload is set: its countGroup has rows (above).
    for (const member of extractMainLikeElected(/** @type {RawResult} */ (payload))) {
      const party = normalizeParty(member.party) || blankParty;
      if (!partyTotals.has(party)) {
        partyTotals.set(party, {
          party,
          seats: 0,
          stood: 0,
          votes: 0,
          colour: resolvePartyColour(party, member.colour)
        });
      }
      /** @type {Omit<PartySummaryRow, 'share'>} */ (partyTotals.get(party)).seats += 1;
    }
  }

  const rows = [...partyTotals.values()]
    .map((row) => ({
      ...row,
      share: partyShare(row, totalValid)
    }))
    .sort((a, b) => numberOrZero(b.seats) - numberOrZero(a.seats)
      || numberOrZero(b.votes) - numberOrZero(a.votes)
      || String(a.party || '').localeCompare(String(b.party || '')));

  return {
    rows,
    totals: {
      validPoll: totalValid,
      totalPoll,
      totalElectorate,
      totalSpoiled,
      totalSeats
    }
  };
}

/**
 * The members a contest returned, in the order elected.
 * @param {ContestResult} [result]
 * @returns {ResultCandidate[]}
 */
export function extractElected(result = {}) {
  const candidates = Array.isArray(result.candidates) ? result.candidates : [];
  const seats = parseNumber(result.seatsTotal ?? result.seatsWon);
  const complete = completeElectedCandidateSet(candidates, seats);
  const explicit = complete.filter((candidate) => candidate.elected);
  if (explicit.length) {
    return explicit
      .map((candidate) => ({ ...candidate, colour: resolvePartyColour(candidate.party, candidate.colour) }))
      .sort((a, b) => numberOrZero(a.electedAt) - numberOrZero(b.electedAt) || numberOrZero(b.finalVotes) - numberOrZero(a.finalVotes))
      .slice(0, seats && seats > 0 ? seats : explicit.length);
  }
  if (seats && seats > 0) {
    return [...complete]
      .filter((candidate) => !candidate.excluded)
      .sort((a, b) => numberOrZero(b.finalVotes ?? b.firstPrefs) - numberOrZero(a.finalVotes ?? a.firstPrefs))
      .slice(0, seats)
      // A win inferred from the votes is a plain "Elected"; only a return with no vote is unopposed.
      .map((candidate) => ({
        ...candidate,
        elected: true,
        status: candidate.status || (numberOrZero(candidate.finalVotes ?? candidate.firstPrefs) > 0 ? 'Elected' : 'Elected unopposed'),
        colour: resolvePartyColour(candidate.party, candidate.colour)
      }));
  }
  return [];
}

/**
 * @param {ResultCandidate} [candidate]
 * @returns {number}
 */
function candidateLastCount(candidate = {}) {
  const counts = Array.isArray(candidate.counts) ? candidate.counts : [];
  return Math.max(1, ...counts.map((count) => parseNumber(count?.count) || 0));
}

/**
 * The candidates, with the winners the files do not mark (the top polls, up to the seats)
 * marked elected, each at the stage the shared rules give (contestStages): the stage they reached
 * the quota, else their last. The NI feed marks nobody whose surplus never moved, and until 29 Dec
 * 2026 all of these were put at the last stage (John Hume 1979: 6, where the official sheet credits
 * him with nothing after reaching the quota at stage 3).
 * @param {ResultCandidate[]} [candidates]
 * @param {number | null} [seatsTotal]
 * @param {unknown} [quota]  the contest's quota
 * @returns {ResultCandidate[]}
 */
function completeElectedCandidateSet(candidates = [], seatsTotal = null, quota = null) {
  const seats = parseNumber(seatsTotal);
  if (!seats || seats <= 0 || !Array.isArray(candidates) || !candidates.length) return candidates;
  const explicit = candidates.filter((candidate) => candidate.elected);
  const explicitSeats = seatsWonByAll(explicit);
  if (explicitSeats >= seats) return candidates;

  const explicitIds = new Set(explicit.map((candidate) => candidate.id || `${candidate.name}|${candidate.party}`));
  const needed = seats - explicitSeats;
  const inferred = candidates
    .filter((candidate) => {
      const id = candidate.id || `${candidate.name}|${candidate.party}`;
      if (explicitIds.has(id)) return false;
      if (candidate.excluded || statusKind(candidate.status) === 'excluded') return false;
      if (candidate.autoReturnedCeannComhairle) return false;
      return numberOrZero(candidate.finalVotes ?? candidate.firstPrefs) > 0;
    })
    .sort((a, b) => numberOrZero(b.finalVotes ?? b.firstPrefs) - numberOrZero(a.finalVotes ?? a.firstPrefs)
      || numberOrZero(b.firstPrefs) - numberOrZero(a.firstPrefs)
      || String(a.name || '').localeCompare(String(b.name || '')))
    .slice(0, needed);

  if (!inferred.length) return candidates;
  const inferredIds = new Set(inferred.map((candidate) => candidate.id || `${candidate.name}|${candidate.party}`));
  const isInferred = (/** @type {ResultCandidate} */ candidate) => inferredIds.has(candidate.id || `${candidate.name}|${candidate.party}`);
  const stages = contestStages(candidates.map((candidate) => (isInferred(candidate)
    ? { elected: true, electedAt: candidate.electedAt || candidateLastCount(candidate), counts: candidate.counts || null }
    : { counts: candidate.counts || null })), { quota });
  return candidates.map((candidate, i) => {
    if (!isInferred(candidate)) return candidate;
    const electedAt = stages[i]?.electedAt || candidateLastCount(candidate);
    // These candidates polled (finalVotes > 0 above): a contested win reads "Elected", as the
    // sources' own winners do. "Deemed elected" was shown on every inferred winner, including
    // first-past-the-post seats and the last STV seats filled without a quota.
    const counts = Array.isArray(candidate.counts)
      ? candidate.counts.map((count) => Number(count?.count) >= electedAt
        ? { ...count, status: count.status || 'Elected' }
        : count)
      : candidate.counts;
    // arch-ok R6: elected and excluded are a candidate row's own fields, not status values
    return {
      ...candidate,
      elected: true,
      electedAt,
      excluded: false,
      excludedAt: null,
      status: 'Elected',
      counts
    };
  });
}

/**
 * @param {RawResult} [payload] a count-group results file
 * @returns {Array<{ name: string, party: string, colour: string, count: number }>}
 */
function extractMainLikeElected(payload = {}) {
  const cg = payload.Constituency?.countGroup || [];
  if (!cg.length) return [];
  const info = payload.Constituency?.countInfo || {};
  const numSeats = parseNumber(info['Number_Of_Seats']) || 5;
  /** @type {Array<{ name: string, party: string, colour: string, count: number }>} */
  const elected = [];
  /** @type {Set<unknown>} */
  const excluded = new Set();
  /** @type {Set<unknown>} */
  const seen = new Set();
  const lastCount = Math.max(...cg.map((row) => parseInt(String(row['Count_Number']), 10) || 0), 1);
  /** @type {Map<unknown, { rows: SourceRow[], name: string, party: string, colour: string }>} */
  const grouped = new Map();

  for (const row of cg) {
    const cid = row['Candidate_Id'];
    if (!cid || String(cid).toLowerCase() === 'nontransferable') continue;
    if (!grouped.has(cid)) {
      grouped.set(cid, {
        rows: [],
        name: candidateDisplayName(row),
        party: normalizeParty(row['Party_Name']),
        colour: resolvePartyColour(row['Party_Name'], row['Party_Colour'])
      });
    }
    /** @type {{ rows: SourceRow[] }} */ (grouped.get(cid)).rows.push(row);
  }

  grouped.forEach((entry, cid) => {
    /** @type {{ counts: CountStages }} */
    const candidate = { counts: {} };
    for (const row of entry.rows) {
      candidate.counts[parseInt(String(row['Count_Number']), 10) || 1] = {
        total: numberOrZero(row['Total_Votes']),
        transfers: numberOrZero(row['Transfers']),
        status: row['Status'] || ''
      };
      if (statusKind(row['Status']) === 'excluded') excluded.add(cid);
    }
    const lifecycle = inferMainLikeCandidateLifecycle(candidate, info, lastCount);
    if (lifecycle.electedAt && !seen.has(cid)) {
      seen.add(cid);
      elected.push({
        name: entry.name,
        party: entry.party,
        colour: entry.colour,
        count: lifecycle.electedAt
      });
    }
  });

  // The seats left go to those the source says were elected, then to those with most votes.
  if (elected.length < numSeats) {
    const finalRound = cg
      .filter((row) => (parseInt(String(row['Count_Number']), 10) || 0) === lastCount)
      .sort((a, b) => Number(statusKind(b['Status']) === 'elected') - Number(statusKind(a['Status']) === 'elected') || numberOrZero(b['Total_Votes']) - numberOrZero(a['Total_Votes']));
    for (const row of finalRound) {
      if (!seen.has(row['Candidate_Id'])
        && !excluded.has(row['Candidate_Id'])
        && row['Candidate_Id'] !== 'nontransferable') {
        seen.add(row['Candidate_Id']);
        elected.push({
          name: candidateDisplayName(row),
          party: normalizeParty(row['Party_Name']),
          colour: resolvePartyColour(row['Party_Name'], row['Party_Colour']),
          count: lastCount
        });
      }
    }
  }

  return elected.sort((a, b) => numberOrZero(a.count) - numberOrZero(b.count)).slice(0, numSeats);
}

/**
 * The counts a candidate was elected and excluded at, read from the vote totals and the quota.
 * @param {{ counts: CountStages }} candidate
 * @param {SourceRow | null | undefined} info the contest's countInfo
 * @param {number} lastCount
 * @returns {{ electedAt: number | null, excludedAt: number | null, terminalCount: number | null, lastCount: number }}
 */
function inferMainLikeCandidateLifecycle(candidate, info, lastCount) {
  const quota = parseNumber(info?.['Quota']);
  const counts = Object.keys(candidate.counts || {})
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  /** @type {number | null} */
  let electedAt = null;
  /** @type {number | null} */
  let excludedAt = null;
  /** @type {number | null} */
  let terminalCount = null;

  counts.forEach((countNum, index) => {
    const current = candidate.counts[countNum];
    const previous = index > 0 ? candidate.counts[/** @type {number} index is past the first */ (counts[index - 1])] : null;
    const total = current?.total ?? 0;
    const transfer = current?.transfers ?? 0;

    if (!electedAt && typeof quota === 'number' && Number.isFinite(quota) && total >= (quota - 0.01)) electedAt = countNum;
    // Excluded at the stage at whose end they were lowest, the one before their votes went out
    // (packages/core/src/stv-stages.mjs, owner 28 Nov 2026).
    if (!excludedAt && previous && previous.total > 0.01 && total <= 0.01 && transfer < -0.01) {
      excludedAt = /** @type {number} index is past the first */ (counts[index - 1]);
      terminalCount = countNum;
    }
    if (!terminalCount && previous && typeof quota === 'number' && Number.isFinite(quota) && previous.total > (quota + 0.01)
      && Math.abs(total - quota) <= 0.01 && transfer < -0.01) {
      terminalCount = countNum;
    }
  });

  return { electedAt, excludedAt, terminalCount, lastCount };
}

/**
 * The ids of a count-group contest's candidates whose first preferences no source gives
 * (missingFirstPrefs), read from the rows of its first count.
 * @param {SourceRow[]} countGroup
 * @param {SourceRow} info  the contest's countInfo
 * @returns {Set<string>}
 */
function rowsWithoutVotes(countGroup, info) {
  /** @type {Map<string, { id: string, firstPrefs: number | null, status: unknown }>} */
  const first = new Map();
  for (const row of countGroup) {
    const id = String(row['Candidate_Id'] || '');
    if (!isValidCandidateRow(row) || first.has(id) || (parseInt(String(row['Count_Number']), 10) || 1) !== 1) continue;
    first.set(id, { id, firstPrefs: parseNumber(row['Total_Votes']), status: row['Status'] });
  }
  return new Set(missingFirstPrefs([...first.values()], parseNumber(info['Number_Of_Seats'])).map((c) => c.id));
}

/**
 * The valid poll the file states, else the first preferences counted (none while some are
 * missing), else poll less spoiled.
 * @param {SourceRow} [info]
 * @param {SourceRow[]} [countGroup]
 * @returns {number}
 */
function safeValidPoll(info = {}, countGroup = []) {
  const explicit = parseNumber(info['Valid_Poll']);
  if (explicit !== null) return explicit;
  const seen = new Set();
  let total = 0;
  for (const row of countGroup) {
    const cid = String(row['Candidate_Id'] || '');
    const countNum = parseInt(String(row['Count_Number']), 10) || 1;
    if (countNum !== 1 || !isValidCandidateRow(row) || seen.has(cid)) continue;
    seen.add(cid);
    total += numberOrZero(row['Total_Votes']);
  }
  if (rowsWithoutVotes(countGroup, info).size) {
    // The known votes are not the poll, and the poll is not the valid poll while the spoiled votes are not known.
    if (total > 0 || parseNumber(info['Spoiled']) === null) return 0;
  } else if (total > 0) return total;
  const fallback = numberOrZero(info['Total_Poll']) - numberOrZero(info['Spoiled']);
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
}

/**
 * The candidate a count row belongs to: its id, else its name and party (the pre-1973 council and
 * 1801-1922 Westminster files leave Candidate_Id blank). A candidate's own `id` is this (summarizeCandidateRows).
 * @param {SourceRow} row
 * @returns {unknown}
 */
export function countRowCandidateId(row) {
  return row['Candidate_Id'] || row['person_id']
    || `${candidateDisplayName(row)}|${normalizeParty(row['Party_Name'] || row['Party'] || row['party'] || row['party_name'])}`;
}

/**
 * @param {unknown} name
 * @param {unknown} party
 * @returns {string}
 */
function candidateKey(name, party) {
  const norm = (/** @type {unknown} */ value) => String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
  return `${norm(name)}|${norm(party)}`;
}

/**
 * Count rows with no Candidate_Id (the 1801-1922 Westminster files, imported from Wikipedia and
 * Walker, leave it blank) get one from the candidate's name and party, so the national tables
 * count each candidate once instead of skipping every row: the pre-1922 party table showed
 * every party with 0 candidates and 0 votes.
 * @param {RawResult | null | undefined} payload
 * @returns {RawResult | null | undefined}
 */
function withCandidateRowIds(payload) {
  const cg = payload?.Constituency?.countGroup;
  if (!Array.isArray(cg) || cg.every((row) => String(row?.['Candidate_Id'] || '').trim())) return payload;
  const countGroup = cg.map((row) => {
    if (String(row?.['Candidate_Id'] || '').trim()) return row;
    const name = candidateDisplayName(row, '');
    return name ? { ...row, Candidate_Id: `row:${name}|${normalizeParty(row['Party_Name'])}` } : row;
  });
  // payload is set: its countGroup is an array (above).
  return { ...payload, Constituency: { .../** @type {RawResult} */ (payload).Constituency, countGroup } };
}

/**
 * @param {SourceRow} [row]
 * @returns {boolean}
 */
function isValidCandidateRow(row = {}) {
  const cid = String(row['Candidate_Id'] || '').trim();
  const name = candidateDisplayName(row, '');
  if (!cid || cid.toLowerCase() === 'nontransferable') return false;
  if (!name || name.toLowerCase() === 'party') return false;
  return true;
}

/**
 * The national candidates table of an election, straight from its raw results.
 * @param {RawResultEntry[]} [rawEntries]
 * @returns {{ rows: MainLikeCandidateRow[], totals: { validPoll: number } }}
 */
export function buildMainLikeCandidateSummaryFromRawResults(rawEntries = []) {
  /** @type {MainLikeCandidateRow[]} */
  const rows = [];
  let totalValid = 0;

  for (const entry of rawEntries || []) {
    const raw = entry?.raw;
    if (isScraperCandidatePayload(raw)) {
      const meta = raw.meta || {};
      const inferredValid = (raw.candidates || []).reduce((sum, candidate) => sum + scraperCandidateFirstPref(candidate), 0);
      const constValid = parseNumber(meta['Valid_Poll'] ?? meta['valid_poll'] ?? meta['validPoll']) || inferredValid;
      const constituency = contestName(entry.name || raw['constituency'] || entry.constituency || '');
      totalValid += constValid;

      for (const [index, candidate] of (raw.candidates || []).entries()) {
        const name = fixText(candidate['name'] || '').trim();
        const party = scraperCandidateParty(candidate);
        const votes = scraperCandidateFirstPref(candidate);
        const autoReturned = scraperCandidateIsAutoReturned(candidate);
        const elected = scraperCandidateIsElected(candidate);
        const excluded = statusKind(candidate['status']) === 'excluded';
        const finalCount = parseNumber(candidate['final_count']);
        const resolvedCount = typeof finalCount === 'number' && Number.isInteger(finalCount) && finalCount > 0 ? finalCount : null;
        const status = autoReturned ? 'Elected (auto returned)' : (elected ? 'Elected' : (excluded ? 'Excluded' : fixText(candidate['status'] || '') || 'Not Elected'));
        // arch-ok R6: elected and excluded are a candidate row's own fields, not status values
        rows.push({
          id: String(index + 1),
          // `id` is a per-constituency row index, not a person. The real personId is
          // stamped afterwards by scripts/ingest/persons/apply_person_ids_v2.py; until then it is unknown.
          personId: null,
          // The person as the source names them, so the stamper resolves this row on
          // evidence. Without it the row fell back to its name, and 1,627 summary rows
          // disagreed with the results they summarise: the 1918 Austin Stack was filed
          // under the 2024 candidate of the same name.
          ...sourcePersonIdEntry(candidate),
          constituency,
          name,
          party,
          ...printedLabelEntry(candidate),
          colour: partyColour(party),
          firstPrefs: votes,
          votes,
          constPct: constValid > 0 ? (votes / constValid * 100) : 0,
          firstPrefPct: constValid > 0 ? (votes / constValid * 100) : 0,
          finalVotes: votes,
          elected,
          electedAt: elected ? (resolvedCount || 1) : null,
          excluded,
          excludedAt: excluded ? (resolvedCount || null) : null,
          resolvedCount,
          countDisplay: resolvedCount ? String(resolvedCount) : '',
          status,
          autoReturnedCeannComhairle: autoReturned,
          counts: [{
            total: votes,
            transfers: 0,
            status: fixText(candidate['status'] || ''),
            firstPrefs: votes,
            count: resolvedCount || 1
          }],
          candidateKey: candidateKey(name, party)
        });
      }
      continue;
    }

    const payload = withCandidateRowIds(normalizeScraperPayloadForMain(entry.raw, entry.constituency));
    const cg = payload?.Constituency?.countGroup || [];
    const info = payload?.Constituency?.countInfo || {};
    if (!cg.length) continue;

    const constValid = safeValidPoll(info, cg);
    const seatCount = parseNumber(info['Number_Of_Seats']) || 0;
    const constituency = contestName(entry.name || entry.constituency || info['Constituency_Name'] || '');
    totalValid += constValid;

    /** @type {Map<string, MainLikeCandidateRow & { counts: CountStages }>} */
    const byCandidate = new Map();
    const countNums = unique(cg.map((row) => parseInt(String(row['Count_Number']), 10) || 1)).sort((a, b) => a - b);
    const lastCount = countNums[countNums.length - 1] || 1;
    const totalCountCount = countNums.length || 1;
    const missing = rowsWithoutVotes(cg, info);
    const decidedAt = new Map(cg.map((row) => [String(row['Candidate_Id'] || ''), parseNumber(row['Occurred_On_Count'])]));

    for (const row of cg) {
      if (!isValidCandidateRow(row)) continue;
      const cid = String(row['Candidate_Id'] || '');
      const countNum = parseInt(String(row['Count_Number']), 10) || 1;
      if (!byCandidate.has(cid)) {
        const name = candidateDisplayName(row);
        const party = normalizeParty(row['Party_Name']);
        // arch-ok R6: elected and excluded are a candidate row's own fields, not status values
        byCandidate.set(cid, {
          id: cid,
          // Candidate_Id is a row index here too; see the scraper branch above.
          personId: null,
          ...sourcePersonIdEntry(row),
          constituency,
          name,
          party,
          ...printedLabelEntry(row),
          colour: resolvePartyColour(party, row['Party_Colour']),
          firstPrefs: 0,
          votes: 0,
          constPct: 0,
          firstPrefPct: 0,
          finalVotes: 0,
          elected: false,
          electedAt: null,
          excluded: false,
          excludedAt: null,
          resolvedCount: null,
          countDisplay: '',
          status: '',
          counts: {}
        });
      }
      const candidate = /** @type {MainLikeCandidateRow & { counts: CountStages }} */ (byCandidate.get(cid)); // set above
      const total = numberOrZero(row['Total_Votes']);
      if (countNum === 1 && missing.has(cid)) {
        candidate.firstPrefs = null;
        candidate.votes = null;
        candidate.constPct = null;
        candidate.firstPrefPct = null;
      } else if (countNum === 1) {
        candidate.firstPrefs = total;
        candidate.votes = total;
        candidate.constPct = constValid > 0 ? (total / constValid * 100) : missing.size ? null : 0;
        candidate.firstPrefPct = candidate.constPct;
      }
      candidate.counts[countNum] = {
        total,
        transfers: numberOrZero(row['Transfers']),
        status: row['Status'] || ''
      };
      if (total > candidate.finalVotes) candidate.finalVotes = total;
    }

    byCandidate.forEach((candidate) => {
      const lifecycle = inferMainLikeCandidateLifecycle(candidate, info, lastCount);
      candidate.electedAt = lifecycle.electedAt;
      candidate.excludedAt = lifecycle.excludedAt;
    });

    const explicitElected = [...byCandidate.values()].filter((candidate) => !!candidate.electedAt).length;
    if (seatCount > 0 && explicitElected < seatCount) {
      const needed = seatCount - explicitElected;
      // Those the source says were elected first: a file may lack the votes that show it.
      const saidElected = (/** @type {{ counts: CountStages }} */ candidate) => Object.values(candidate.counts).some((stage) => statusKind(stage.status) === 'elected');
      [...byCandidate.values()]
        .filter((candidate) => !candidate.electedAt && !candidate.excludedAt)
        .sort((a, b) => Number(saidElected(b)) - Number(saidElected(a)) || numberOrZero(b.finalVotes) - numberOrZero(a.finalVotes))
        .slice(0, needed)
        .forEach((candidate) => {
          candidate.electedAt ||= lastCount;
        });
    }

    byCandidate.forEach((candidate) => {
      candidate.resolvedCount = candidate.electedAt
        ? (candidate.electedAt || lastCount)
        : candidate.excludedAt
        ? (candidate.excludedAt || lastCount)
        : lastCount;
      candidate.elected = Boolean(candidate.electedAt);
      candidate.excluded = Boolean(candidate.excludedAt);
      candidate.status = candidate.electedAt ? 'Elected' : (candidate.excludedAt ? 'Excluded' : 'Not Elected');
      // Decided at a later count than the file has: which of how many is not known.
      candidate.countDisplay = (decidedAt.get(candidate.id) || 0) > lastCount ? '' : `${candidate.resolvedCount}/${totalCountCount}`;
      candidate.candidateKey = candidateKey(candidate.name, candidate.party);
      rows.push(candidate);
    });
  }

  return {
    rows: rows.sort((a, b) => {
      const pctDelta = numberOrZero(b.constPct) - numberOrZero(a.constPct);
      if (Math.abs(pctDelta) > 1e-9) return pctDelta;
      return numberOrZero(b.votes) - numberOrZero(a.votes)
        || String(a.name || '').localeCompare(String(b.name || ''));
    }),
    totals: {
      validPoll: totalValid
    }
  };
}

export const NO_PARTY_RECORDED = 'No party recorded';

/**
 * The label summaries and tables give a candidate with no party or independent label: nothing
 * was printed against the name and nothing could be inferred. It is a group of its own in seat
 * and vote summaries, never folded into Independent (an independent is a label someone stood
 * under; this is the absence of one), drawn in neutral grey and given no party page.
 */
export const NO_LABEL = 'No label';

/**
 * The seats one elected row filled: a party list (the 1996 Forum) the members it returned
 * (seatsWonBy, the seat-sum gate's rule), any other elected candidate one.
 * @param {unknown} candidate  a row already known to be elected
 * @returns {number}
 */
export function seatsOfElected(candidate) {
  return isPartyListCandidacy(/** @type {object | null | undefined} */ (candidate)) ? seatsWonBy(/** @type {{ elected?: unknown, seats?: unknown }} */ (candidate)) || 1 : 1;
}

/**
 * The seats a contest's elected rows filled (Σ seatsOfElected): the Forum's 5 for a constituency
 * whose three lists returned two, two and one members.
 * @param {ReadonlyArray<unknown>} elected
 * @returns {number}
 */
export function electedSeatCount(elected) {
  let sum = 0;
  for (const candidate of elected || []) sum += seatsOfElected(candidate);
  return sum;
}

/**
 * The seats each party won in one contest, from its elected candidates: party -> seats, in the
 * order the Elections app's results map ranks them (site/apps/elections/lib/most-seats.js): most
 * seats first, then most first-preference votes of the party's elected, then name; no party is
 * NO_PARTY_RECORDED there and here. A contest's election summary carries it for multi-member seats
 * (scripts/build/build-test2-election-summaries.mjs, as seatsByParty), so the overview and
 * Compare (lib/winner.js) find a tie at the top by the map's rule; winnerParty alone names one of
 * the tied.
 * @param {Array<{ party?: unknown, firstPrefs?: unknown }>} elected
 * @returns {Record<string, number>}
 */
export function seatCountsByParty(elected) {
  /** @type {Map<string, { seats: number, votes: number }>} */
  const by = new Map();
  for (const candidate of elected || []) {
    const party = String(candidate?.party || '').trim() || NO_PARTY_RECORDED;
    const row = by.get(party) || { seats: 0, votes: 0 };
    row.seats += seatsOfElected(candidate);
    row.votes += Number(candidate?.firstPrefs) > 0 ? Number(candidate?.firstPrefs) : 0;
    by.set(party, row);
  }
  return Object.fromEntries([...by].sort((a, b) => b[1].seats - a[1].seats || b[1].votes - a[1].votes || a[0].localeCompare(b[0])).map(([party, row]) => [party, row.seats]));
}

/**
 * One contest's result from its raw file: the candidates, who was elected, the winner and
 * leader, poll figures and the count detail.
 * @param {RawResult | null | undefined} raw
 * @param {string} [fallbackConstituency]
 * @returns {ContestResult}
 */
export function summarizeResult(raw, fallbackConstituency) {
  const mainPayload = normalizeScraperPayloadForMain(raw, fallbackConstituency);
  const source = /** @type {SourceConstituency} */ (mainPayload?.Constituency || raw?.Constituency || raw || {});
  const syntheticCountGroup = Boolean(source.__syntheticCountGroup);
  const info = source.countInfo || raw?.meta || raw?.metaData || {};
  const forumRows = Array.isArray(source.forum?.rows) ? source.forum.rows : null;
  const rows = forumRows || source.countGroup || raw?.candidates || [];
  const constituency = contestName(source['constituency'] || raw?.['constituency'] || info['Constituency_Name'] || fallbackConstituency);
  const recallPetition = source['recallPetition'] || raw?.['recallPetition'] || raw?.['petition'] || null;
  let candidates = forumRows ? summarizeForumRows(forumRows) : summarizeCandidateRows(rows, { quota: info['Quota'] ?? raw?.meta?.['quota'] ?? raw?.['quota'] });
  // Before 1832 no party was printed against a candidate. Such a contest says so
  // (partyLabels: "none-recorded") and a blank party reads "No party recorded" rather than
  // falling through to "Independent", which nobody was.
  if ((raw?.['partyLabels'] || source['partyLabels']) === 'none-recorded') {
    candidates = candidates.map((candidate) => (candidate.party ? candidate : { ...candidate, party: NO_PARTY_RECORDED }));
  }
  const ranked = [...candidates].sort((a, b) => numberOrZero(b.firstPrefs) - numberOrZero(a.firstPrefs));
  const seatsTotal = parseNumber(info['Number_Of_Seats'] ?? raw?.meta?.['seats'] ?? raw?.['seats']);
  if (!forumRows) candidates = completeElectedCandidateSet(candidates, seatsTotal, info['Quota'] ?? raw?.meta?.['quota'] ?? raw?.['quota']);
  // The order of election (owner, 28 Nov 2026): the source's where it prints one, else derived
  // from the count where that is unambiguous (packages/core/src/stv-stages.mjs electionOrder).
  {
    const orders = electionOrder(candidates.map((candidate) => ({
      elected: candidate.elected, electedAt: candidate.electedAt, sourceOrder: candidate['sourceOrder'],
      counts: (candidate.counts || []).map((k) => ({ count: Number(k.count), total: k.total ?? null, transfers: k.transfers ?? null })),
    })), { quota: info['Quota'] ?? raw?.meta?.['quota'] ?? raw?.['quota'] });
    candidates = candidates.map((candidate, i) => {
      const { sourceOrder: _printed, ...rest } = /** @type {typeof candidate & { sourceOrder?: number }} */ (candidate);
      const o = /** @type {import('./stv-stages.mjs').ElectionOrder} */ (orders[i]);
      return o.order === null ? rest : { ...rest, electedOrder: o.order, electedOrderBasis: o.basis };
    });
  }
  // Repeated ballots (repeated-ballots.mjs): each ballot was a fresh vote on fewer names, so the
  // contest has no first preferences, valid poll, leader, majority or order of election.
  const ballots = ballotsOf(info);
  if (ballots) {
    candidates = ballotOrder(ballotCandidates(candidates, ballots), (c) => ({ elected: Boolean(c.elected), counts: c.counts || [] }))
      .map((candidate) => ({ ...candidate, firstPrefs: null }));
  }
  let elected = extractElected({ candidates, seatsTotal });
  // While some candidate's first preferences are not in the sources, the known ones are not the
  // valid poll, and who led and by how much is not known (missingFirstPrefs).
  const votesMissing = ballots !== null || missingFirstPrefs(candidates, seatsTotal).length > 0;
  const leading = votesMissing ? null : ranked[0] || null;
  const runnerUp = votesMissing ? null : ranked[1] || null;
  const validPoll = parseNumber(info['Valid_Poll'] ?? raw?.['validPoll'] ?? raw?.meta?.['valid_poll'] ?? raw?.meta?.['validPoll']);
  const totalPoll = parseNumber(info['Total_Poll'] ?? raw?.['totalPoll'] ?? raw?.meta?.['total_poll'] ?? raw?.meta?.['totalPoll']);
  const spoiled = parseNumber(info['Spoiled'] ?? raw?.['spoiled'] ?? raw?.meta?.['spoiled']);
  const electorate = parseNumber(info['Total_Electorate'] ?? raw?.['electorate'] ?? raw?.meta?.['electorate']);
  const totalVotes = validPoll || (votesMissing ? 0 : candidates.reduce((sum, candidate) => sum + numberOrZero(candidate.firstPrefs), 0));
  // Shares are of votes on record: a contest that names only its winners may have the poll's total from
  // an official table and no candidate's votes (the Republic's town councils of 1974 and 1979).
  const shareBase = isWinnersOnlyRecord({ countInfo: info }) && !candidates.some((candidate) => numberOrZero(candidate.firstPrefs) > 0) ? 0 : totalVotes;
  const turnoutPct = parseNumber(info['Turnout_Pct'] ?? raw?.['turnoutPct'] ?? raw?.['turnout_pct'] ?? raw?.meta?.['turnout_pct'] ?? raw?.meta?.['turnoutPct'])
    || (electorate && totalPoll ? round((totalPoll / electorate) * 100, 2) : null);
  const majority = leading && runnerUp ? numberOrZero(leading.firstPrefs) - numberOrZero(runnerUp.firstPrefs) : null;
  const majorityPct = majority !== null && shareBase ? round((majority / shareBase) * 100, 2) : null;
  // The party with most seats: where parties are level, the one whose elected had most first
  // preferences (seatCountsByParty's order, the summaries' and the results maps'), never whichever
  // of the tied the file listed first (w53-display-fixes, owner 13 Dec 2026). A tie is drawn as one
  // (packages/core/src/seat-ties.mjs); winnerParty names the party a label must name.
  const seatRanking = Object.entries(seatCountsByParty(elected.map((candidate) => ({ ...candidate, party: candidate.party || NO_LABEL }))));
  const topElectedParty = seatRanking.length ? { key: /** @type {[string, number]} */ (seatRanking[0])[0], count: /** @type {[string, number]} */ (seatRanking[0])[1] } : null;
  const winnerParty = topElectedParty?.key || leading?.party || null;
  // The parties level on most seats, in that order, where more than one is: a tie, shown as one
  // wherever a display would name a party (core seat-ties.mjs), and the API's tiedParties.
  const topSeats = topElectedParty?.count || 0;
  const level = topSeats ? seatRanking.filter(([, seats]) => seats === topSeats).map(([party]) => party) : [];
  const tiedParties = level.length > 1 ? level : null;
  const electedSeats = seatsWonByAll(elected);
  const winnerName = electedSeats === 1 ? /** @type {{ name: string }} */ (elected[0]).name : electedSeats ? `${electedSeats} elected` : leading?.name || null;
  const leadingPct = leading && shareBase ? round((numberOrZero(leading.firstPrefs) / shareBase) * 100, 2) : null;
  const quota = parseNumber(info['Quota'] ?? raw?.meta?.['quota'] ?? raw?.['quota']);
  const countNumbers = unique(candidates.flatMap((candidate) => (candidate.counts || []).map((count) => count.count))).sort((a, b) => a - b);

  return {
    constituency,
    winnerParty,
    ...(tiedParties ? { tiedParties } : {}),
    winnerName,
    leadingParty: leading?.party || null,
    leadingName: leading?.name || null,
    leadingVotes: leading?.firstPrefs ?? null,
    leadingPct,
    turnoutPct,
    majority,
    majorityPct,
    seatsWon: electedSeats || topElectedParty?.count || null,
    seatsTotal: seatsTotal || null,
    quota: quota || null,
    electorate: electorate || null,
    totalPoll: totalPoll || null,
    spoiled: spoiled || null,
    validPoll: validPoll || totalVotes || null,
    totalVotes: totalVotes || null,
    colour: partyColour(winnerParty || leading?.party),
    leadingColour: partyColour(leading?.party),
    candidates,
    elected,
    countInfo: info,
    countGroup: Array.isArray(source.countGroup) ? withoutHarvestFields(source.countGroup) : [],
    syntheticCountGroup,
    nonTransferable: summarizeNonTransferableRows(rows),
    forum: source.forum || null,
    countNumbers,
    ...(recallPetition ? { recallPetition } : {}),
    // The map panel's count table and animation are of one count's transfers: none here.
    ...(ballots ? { ballots } : {}),
    hasCountDetail: !ballots && (countNumbers.length > 1 || candidates.some((candidate) => (candidate.counts || []).length > 1)),
    animationPayload: ballots ? null : withoutHarvestFields(withShownParties(mainPayload || raw || null, candidates)),
    constituencyId: raw?.['constituencyId'] || raw?.officialDail?.['constituencyId'] || null,
    constituencyNumber: raw?.['constituencyNumber'] || raw?.officialDail?.['constituencyNumber'] || info['Constituency_Number'] || null,
    officialDail: raw?.officialDail || null,
    // A contest file whose sources name only the winners says so in its countInfo
    // (Candidates_Recorded: "winners"); the contest record and its summary row carry it.
    ...(isWinnersOnlyRecord({ countInfo: info }) ? { candidatesRecorded: WINNERS_ONLY } : {}),
    // A seat filed at the Union (Candidates_Recorded: "union", owner decision #5): no poll.
    ...(isUnionRollRecord({ countInfo: info }) ? { candidatesRecorded: UNION_ROLL } : {})
  };
}

/**
 * Whether a contest went to a poll, from its result: 'uncontested' when the winners fill the
 * seats, nobody else stood and no vote is recorded (an unopposed return carries no votes, or, in
 * the presidential records, a placeholder 1; a real count is more than that, so a winners-only
 * record with votes stays contested; no figure (null) compares as no votes); else 'contested'.
 * A contest whose sources name only the winners (countInfo Candidates_Recorded "winners") was
 * polled: it is contested, with no figures, never unopposed. A seat filed at the Union (countInfo
 * Candidates_Recorded "union", owner decision #5) had no poll: it is uncontested. A contest whose
 * countInfo lists its ballots (repeated-ballots.mjs) was voted on, even where one name was put to
 * the ballot and the source gives no figures (the Seanad's seats of 21 February and 28 November
 * 1923 and 4 February 1925): it is contested.
 * With `shortNominationsUnopposed` (the pre-1973 NI councils), a ward with fewer nominations than
 * seats (Keady 1920: four for nine; Lurgan 1939: four for five) returned everyone nominated
 * without a poll; the empty seats were filled by old members or co-option, not by a contest.
 * @param {{ candidates?: unknown, seatsTotal?: unknown, seatsWon?: unknown, candidatesRecorded?: unknown, countInfo?: SourceRow | null } | null | undefined} result
 * @param {{ shortNominationsUnopposed?: boolean }} [options]
 * @returns {'contested' | 'uncontested'}
 */
export function contestStatusForResult(result, { shortNominationsUnopposed = false } = {}) {
  const candidates = /** @type {Array<{ elected?: unknown, firstPrefs?: unknown } | null | undefined>} */ (Array.isArray(result?.candidates) ? result.candidates : []);
  if (!candidates.length) return 'contested';
  if (isWinnersOnlyRecord(result)) return 'contested';
  if (isUnionRollRecord(result)) return 'uncontested';
  if (ballotsOf(result) || ballotsOf(result?.countInfo)) return 'contested';
  const elected = seatsWonByAll(candidates);
  const seatsTotal = parseNumber(result?.seatsTotal) || parseNumber(result?.seatsWon);
  const hasAnyVotes = candidates.some((candidate) => /** @type {number} */ (parseNumber(candidate?.firstPrefs)) > 1);
  if (seatsTotal && elected >= seatsTotal && candidates.length <= seatsTotal && !hasAnyVotes) return 'uncontested';
  if (shortNominationsUnopposed && seatsTotal && elected === candidates.length && elected < seatsTotal && !hasAnyVotes) return 'uncontested';
  return 'contested';
}

/**
 * Seats, candidates and first preferences by party over a set of contest results.
 *
 * A candidate is counted under its party: `partyId` and `partyName` where the election manifest
 * resolved them (packages/registries/src/party-resolver.mjs: one party, however its label was
 * printed), else its label folded by spelling. A row's `labels` are the labels as printed that it
 * counts, so a table can say "as printed" where they differ from the party's name.
 *
 * Seats are the candidates the results mark elected, and nobody else: a contest whose sources
 * name fewer winners than seats is short, never topped up with the best-placed losers. So the
 * seats of the rows always add up to the elected candidacies. A party list (the 1996 Forum)
 * counts the members it returned (seatsWonBy). The Forum's regional top-up pool adds its seats
 * but not its votes or lists: its votes are the constituency votes again.
 * @param {ContestResult[]} [results]
 * @returns {PartySummaryRow[]}
 */
export function buildPartySummary(results = []) {
  /** @type {Map<string, Omit<PartySummaryRow, 'share'>>} */
  const rows = new Map();
  /** @type {Map<Omit<PartySummaryRow, 'share'>, Map<string, number>>} a row's candidates' file colours */
  const fileColours = new Map();
  let totalVotes = 0;
  let sharesKnown = false;
  const rowOf = (/** @type {ResultCandidate} */ candidate) => {
    // A member with no label is counted as such, never as the winning party of the contest.
    const label = candidate.party || NO_LABEL;
    const party = candidate.partyName || label;
    const key = candidate.partyId ? `id:${candidate.partyId}` : (normalizeName(label) || label);
    if (!rows.has(key)) rows.set(key, { party, ...(candidate.partyId ? { partyId: candidate.partyId, labels: [] } : {}), seats: 0, stood: 0, votes: 0, colour: '' });
    const row = /** @type {Omit<PartySummaryRow, 'share'>} */ (rows.get(key));
    if (row.labels && candidate.party && !row.labels.includes(candidate.party)) row.labels.push(candidate.party);
    return row;
  };
  for (const result of results) {
    const regionalPool = isRegionalListPool(result);
    const missing = new Set(missingFirstPrefs(result.candidates || [], result.seatsTotal));
    if (!missing.size) sharesKnown = true;
    let known = 0;
    for (const candidate of result.candidates || []) {
      if (candidate.elected) rowOf(candidate).seats += seatsWonBy(candidate);
      if (candidate.autoReturnedCeannComhairle || regionalPool) continue;
      const row = rowOf(candidate);
      row.stood += 1;
      if (candidate.colour) {
        const seen = fileColours.get(row) || new Map();
        seen.set(String(candidate.colour), (seen.get(String(candidate.colour)) || 0) + 1);
        fileColours.set(row, seen);
      }
      // An unopposed return counts as a seat (above) and a candidate, never as votes.
      if (isUnopposedCandidate(candidate)) {
        if (candidate.elected !== false) row.unopposedSeats = (row.unopposedSeats || 0) + 1;
        continue;
      }
      if (missing.has(candidate)) {
        row.votesNotRecorded = (row.votesNotRecorded || 0) + 1;
        continue;
      }
      const votes = numberOrZero(candidate.firstPrefs ?? candidate.votes);
      row.votes += votes;
      known += votes;
    }
    // The valid poll counts the missing votes too, where the source states it.
    const valid = missing.size ? numberOrZero(result.validPoll) : 0;
    if (valid) sharesKnown = true;
    totalVotes += Math.max(known, valid);
  }
  if (!sharesKnown) totalVotes = 0;
  return [...rows.values()]
    .map((row) => ({ ...row, ...(row.labels ? { labels: [...row.labels].sort() } : {}), colour: summaryPartyColour(row, fileColours.get(row)), share: partyShare(row, totalVotes) }))
    .sort((a, b) => b.seats - a.seats || b.votes - a.votes || a.party.localeCompare(b.party));
}

/**
 * A party's share of the votes polled, or null when none of its candidates went to a poll
 * (every one returned unopposed): 0% there would read as nobody voting for it.
 * @param {Omit<PartySummaryRow, 'share'>} row
 * @param {number} totalVotes
 * @returns {number | null}
 */
function partyShare(row, totalVotes) {
  if (!totalVotes || row.votesNotRecorded) return null;
  if (row.unopposedSeats && row.stood <= row.unopposedSeats && !row.votes) return null;
  return row.votes / totalVotes * 100;
}

/**
 * Every candidate of a set of contest results, with their contest and first-preference share;
 * the elected first, then by first preferences.
 * @param {ContestResult[]} [results]
 */
export function buildCandidateSummary(results = []) {
  /** @type {Array<ResultCandidate & { constituency: string | undefined, firstPrefPct: number | null }>} */
  const rows = [];
  for (const result of results) {
    const missing = new Set(missingFirstPrefs(result.candidates || [], result.seatsTotal));
    for (const candidate of result.candidates || []) {
      rows.push({
        ...candidate,
        constituency: result.constituency,
        firstPrefPct: result.validPoll && !missing.has(candidate) ? numberOrZero(candidate.firstPrefs) / result.validPoll * 100 : null
      });
    }
  }
  return rows.sort((a, b) => Number(Boolean(b.elected)) - Number(Boolean(a.elected)) || numberOrZero(b.firstPrefs) - numberOrZero(a.firstPrefs));
}

/**
 * The parties and candidates of a set of contest results, each with its totals and the
 * contests it appears in.
 * @param {ContestResult[]} [results]
 */
export function buildEntityIndex(results = []) {
  /** @type {Map<string, EntityPartyEntry>} */
  const parties = new Map();
  /** @type {Map<string, EntityCandidateEntry>} */
  const candidates = new Map();
  let totalValid = 0;
  for (const result of results) {
    // The Forum's regional pool repeats the constituencies' ballots: they are counted once.
    if (!isRegionalListPool(result)) totalValid += numberOrZero(result.validPoll);
    for (const candidate of result.candidates || []) {
      // Keyed on the person where the source names one, otherwise on name and party, and
      // never on candidate.id. That id is a per-constituency row index on most contests,
      // so keying on it filed the first-listed candidate of every constituency under one
      // entry: the 2024 "John McGuinness" page listed 43 unrelated people, and 1969 "Tom
      // Nolan" 42. The index carries `id` rather than personId, because a name-and-party
      // key is not a person; `key` is the name|party form the candidate buttons link with.
      const key = `${candidate.name}|${candidate.party}`;
      const id = candidate.sourcePersonId || key;
      if (!candidates.has(id)) {
        candidates.set(id, {
          id,
          key,
          name: candidate.name,
          party: candidate.party,
          colour: resolvePartyColour(candidate.party, candidate.colour),
          firstPrefs: 0,
          finalVotes: 0,
          electedCount: 0,
          constituencies: new Set(),
          appearances: []
        });
      }
      const candidateEntry = /** @type {EntityCandidateEntry} */ (candidates.get(id)); // set above
      candidateEntry.firstPrefs += numberOrZero(candidate.firstPrefs);
      candidateEntry.finalVotes += numberOrZero(candidate.finalVotes);
      if (candidate.elected) candidateEntry.electedCount += 1;
      candidateEntry.constituencies.add(result.constituency);
      candidateEntry.appearances.push({
        constituency: result.constituency,
        firstPref: numberOrZero(candidate.firstPrefs),
        finalVotes: numberOrZero(candidate.finalVotes),
        status: candidate.elected ? 'Elected' : candidate.status || ''
      });

      const party = candidate.party || NO_LABEL;
      const partyKey = normalizeName(party);
      if (!parties.has(partyKey)) {
        parties.set(partyKey, {
          name: party,
          colour: resolvePartyColour(party, candidate.colour),
          firstPrefs: 0,
          finalVotes: 0,
          stood: 0,
          elected: 0,
          constituencies: new Set(),
          candidates: []
        });
      }
      const partyEntry = /** @type {EntityPartyEntry} */ (parties.get(partyKey)); // set above
      if (!candidate.autoReturnedCeannComhairle) {
        partyEntry.firstPrefs += numberOrZero(candidate.firstPrefs);
        partyEntry.finalVotes += numberOrZero(candidate.finalVotes);
        partyEntry.stood += 1;
      }
      if (candidate.elected) partyEntry.elected += 1;
      partyEntry.constituencies.add(result.constituency);
      partyEntry.candidates.push({
        id,
        name: candidate.name,
        constituency: result.constituency,
        firstPref: numberOrZero(candidate.firstPrefs),
        finalVotes: numberOrZero(candidate.finalVotes),
        status: candidate.elected ? 'Elected' : candidate.status || ''
      });
    }
  }
  /**
   * @template {EntityPartyEntry | EntityCandidateEntry} E
   * @param {E} entry
   */
  const finalize = (entry) => ({
    ...entry,
    constituencies: [...entry.constituencies].sort((a, b) => String(a).localeCompare(String(b))),
    shareOfTotal: totalValid ? entry.firstPrefs / totalValid * 100 : null
  });
  return {
    totalValid,
    parties: [...parties.values()].map(finalize).sort((a, b) => b.elected - a.elected || b.firstPrefs - a.firstPrefs),
    candidates: [...candidates.values()].map(finalize).sort((a, b) => b.electedCount - a.electedCount || b.firstPrefs - a.firstPrefs)
  };
}

/**
 * Where each of `total` seats is drawn in a seat diagram: a hemicycle past 12 seats, two
 * rows below that.
 * @param {number} total
 * @param {number} [spacing]
 * @returns {Array<{ x: number, y: number }>}
 */
export function seatPositions(total, spacing = 13) {
  if (total <= 0) return [];
  if (total === 1) return [{ x: 0, y: 0 }];
  if (total === 2) return [{ x: 0, y: 0 }, { x: spacing, y: 0 }];
  if (total === 3) return [{ x: 0, y: 0 }, { x: spacing, y: 0 }, { x: spacing * 2, y: 0 }];
  if (total > 12) {
    const spanRadians = Math.PI;
    const getRowsFromNRows = (/** @type {number} */ rowTotal) => {
      const rowThicc = 1 / ((4 * rowTotal) - 2);
      return Array.from({ length: rowTotal }, (_, rowIndex) => {
        const rowArcRadius = 0.5 + (2 * rowIndex * rowThicc);
        return Math.max(1, Math.floor((spanRadians * rowArcRadius) / (2 * rowThicc)));
      });
    };
    let nRows = 1;
    let capacities = getRowsFromNRows(nRows);
    while (capacities.reduce((sum, value) => sum + value, 0) < total) {
      nRows += 1;
      capacities = getRowsFromNRows(nRows);
    }

    const totalCapacity = capacities.reduce((sum, value) => sum + value, 0);
    const fillRatio = total / totalCapacity;
    const rowCounts = capacities.map((capacity) => Math.max(1, Math.round(capacity * fillRatio)));
    let assigned = rowCounts.reduce((sum, value) => sum + value, 0);
    while (assigned > total) {
      const idx = findLastIndex(rowCounts, (count) => count > 1);
      if (idx < 0) break;
      /** @type {number} a found index */ (rowCounts[idx]) -= 1;
      assigned -= 1;
    }
    while (assigned < total) {
      const target = capacities
        .map((capacity, idx) => ({ idx, deficit: capacity - /** @type {number} one row count per capacity */ (rowCounts[idx]) }))
        .filter((item) => item.deficit > 0)
        .sort((a, b) => b.deficit - a.deficit)[0];
      if (!target) break;
      /** @type {number} */ (rowCounts[target.idx]) += 1;
      assigned += 1;
    }

    const rowThicc = 1 / ((4 * nRows) - 2);
    const desiredCenterSpacing = spacing * 1.02;
    const scale = desiredCenterSpacing / (2 * rowThicc);
    /** @type {Array<{ x: number, y: number }>} */
    const positions = [];

    rowCounts.forEach((countOnRow, rowIndex) => {
      const rowArcRadius = 0.5 + (2 * rowIndex * rowThicc);
      if (countOnRow <= 0) return;
      if (countOnRow === 1) {
        positions.push({ x: scale, y: 0 });
        return;
      }
      const angleMargin = Math.asin(rowThicc / rowArcRadius);
      const angleIncrement = (Math.PI - (2 * angleMargin)) / (countOnRow - 1);
      for (let seat = 0; seat < countOnRow; seat += 1) {
        const angle = angleMargin + (seat * angleIncrement);
        positions.push({
          x: ((rowArcRadius * Math.cos(angle)) + 1) * scale,
          y: (-Math.sin(angle) * rowArcRadius) * scale
        });
      }
    });

    const minX = Math.min(...positions.map((point) => point.x));
    const minY = Math.min(...positions.map((point) => point.y));
    positions.forEach((point) => {
      point.x -= minX;
      point.y -= minY;
    });
    positions.sort((a, b) => a.x - b.x || a.y - b.y);
    return positions;
  }

  const topCount = Math.ceil(total / 2);
  const botCount = total - topCount;
  /** @type {Array<{ x: number, y: number }>} */
  const positions = [];
  const topWidth = (topCount - 1) * spacing;
  const topStartX = -topWidth / 2;
  for (let index = 0; index < topCount; index += 1) {
    positions.push({ x: topStartX + index * spacing, y: 0 });
  }
  const botWidth = (botCount - 1) * spacing;
  const botStartX = -botWidth / 2;
  for (let index = 0; index < botCount; index += 1) {
    positions.push({ x: botStartX + index * spacing, y: spacing });
  }
  const minX = Math.min(...positions.map((point) => point.x));
  const minY = Math.min(...positions.map((point) => point.y));
  positions.forEach((point) => {
    point.x -= minX;
    point.y -= minY;
  });
  return positions;
}

/**
 * @template T
 * @param {T[]} items
 * @param {(item: T, index: number, items: T[]) => boolean} predicate
 * @returns {number}
 */
function findLastIndex(items, predicate) {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (predicate(/** @type {T} index is within the list */ (items[index]), index, items)) return index;
  }
  return -1;
}

/**
 * The values without repeats, nulls or blanks, in first-seen order.
 * @template T
 * @param {T[]} values
 * @returns {T[]}
 */
function unique(values) {
  return [...new Set(values.filter((value) => value !== null && value !== undefined && value !== ''))];
}

/**
 * @param {SourceRow} [row]
 * @param {unknown} [key]
 * @param {string} [name]
 * @param {string} [party]
 * @returns {boolean}
 */
export function isNonTransferableRow(row = {}, key = '', name = '', party = '') {
  return [
    key,
    name,
    party,
    row['Candidate_Id'],
    row['candidateName'],
    row['Party_Name']
  ].some((value) => /non\s*transferable/.test(normalizeName(value)));
}

/**
 * The non-transferable votes of a contest, by count.
 * @param {SourceRow[]} [rows]
 * @returns {CandidateCount[]}
 */
function summarizeNonTransferableRows(rows = []) {
  /** @type {CandidateCount[]} */
  const counts = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const name = candidateDisplayName(row);
    const party = normalizeParty(row['Party_Name'] || row['party'] || row['party_name']);
    const key = row['Candidate_Id'] || row['person_id'] || `${name}|${party}`;
    if (!isNonTransferableRow(row, key, name, party)) continue;
    const count = parseNumber(row['Count_Number'] ?? row['count']);
    if (!count) continue;
    counts.push({
      count,
      total: parseNumber(row['Total_Votes'] ?? row['total']),
      transfers: parseNumber(row['Transfers'] ?? row['transfer'] ?? row['transfers']),
      status: fixText(row['Status'] || row['status'] || '')
    });
  }
  return counts.sort((a, b) => a.count - b.count);
}
