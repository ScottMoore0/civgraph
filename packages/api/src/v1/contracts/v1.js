/**
 * The response contracts of /api/v1: one JSON Schema per route and variant (REFACTOR-PLAN.md
 * item 5, slice API-2). These schemas ARE the frozen surface of v1.
 *
 * What a schema promises: the fields it names in `required` are there, with the types it gives,
 * in every answer of that variant. Fields it does not name may come and go; a client must
 * ignore fields it does not know. Deep record bodies (an election bundle, a person's record, a
 * layer's style) are promised at their top level only: the frozen surface is the envelope and
 * the identifying fields of each item, not every field of every record.
 *
 * How it is held:
 *   - api-v1-contracts.test.mjs validates real answers of every variant (over
 *     the records build when present, over fixtures otherwise) and every route's error answers;
 *   - the same test compares these schemas with tests/functions/api-v1-contracts.baseline.json
 *     by incompatibilities() (packages/api/src/v1/json-schema.js): a dropped required field, a
 *     widened type or a removed variant fails. Additions pass; to take them into the baseline,
 *     run the test with API_CONTRACT_BASELINE=write and commit the file.
 *   - /api/v1/openapi.json (packages/api/src/v1/openapi.js) publishes them.
 *
 * A variant is chosen by its `when`, the first that matches in table order:
 *   `param: '*'`        the parameter is given, non-empty;
 *   `param: ''`         the parameter is absent or empty;
 *   `param: 'value'`    the parameter equals that value;
 *   `path: 'pattern'`   (catch-all routes) the segments after the route: '' none, '<id>' one,
 *                       '<id>/duplicates' two with that second segment.
 * `errors` is the shape of the route's JSON error answers (4xx and 5xx). Two envelopes exist in
 * v1, `{ error }` and `{ ok: false, error }`; they stay as they are (functions/README.md, "v2
 * candidates").
 */

// ------------------------------------------------------------------ schema helpers

const str = Object.freeze({ type: 'string' });
const num = Object.freeze({ type: 'number' });
const int = Object.freeze({ type: 'integer' });
const bool = Object.freeze({ type: 'boolean' });
const object = Object.freeze({ type: 'object' });
/** @typedef {import('../json-schema.js').JsonSchemaNode} JsonSchemaNode */
/** @typedef {import('../json-schema.js').JsonSchemaObject} JsonSchemaObject */

/** @param {Record<string, JsonSchemaNode>} properties @param {string[]} [required] every property unless given */
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
/** @param {JsonSchemaNode} [items] */
const arr = (items) => (items === undefined ? { type: 'array' } : { type: 'array', items });
/** @param {JsonSchemaNode} values */
const dict = (values) => ({ type: 'object', additionalProperties: values });
/** @param {...string} types */
const either = (...types) => ({ type: types });

const ERROR = obj({ error: str });
const OK_FALSE_ERROR = obj({ ok: { const: false }, error: str });

/** A Browse list page (packages/api/src/handlers/_browse-index.js). */
const page = (/** @type {string} */ key, /** @type {JsonSchemaNode} */ item) => obj({
  [key]: arr(item), total: num, count: num, limit: num, offset: num,
  applied: obj({ filters: arr(), sort: {} }),
});

// The Elections app's person page (14 Nov 2026) reads a candidacy's share and votes, the years and bodies, and relatives.
const PERSON_ELECTION = obj({ key: str, title: str, date: str, constituency: str, party: str, elected: bool, firstPrefs: num, share: num, status: str }, ['key', 'constituency', 'elected']);
const RELATIVE = obj({ relation: str, name: str, slug: str, personId: str, source: str }, ['relation', 'name']);
// A person's portrait (28 Nov 2026): the stored copy of a Wikimedia Commons file and its credit (scripts/lib/person-portraits.mjs).
const PORTRAIT = obj({ file: str, width: num, height: num, listWidth: num, listHeight: num, author: str, licence: str, licenceUrl: str, source: str }, ['file', 'width', 'height', 'licence', 'source']);
const PERSON = obj({ id: str, slug: str, type: str, title: str, name: str, browseUrl: str, parties: arr(), elections: arr(PERSON_ELECTION), notes: arr(obj({ kind: str, text: str })), firstYear: num, lastYear: num, bodies: arr(str), relatives: arr(RELATIVE), portrait: PORTRAIT }, ['id', 'slug', 'type', 'title', 'name', 'browseUrl']);
const PARTY = obj({ id: str, slug: str, type: str, title: str, colour: str, browseUrl: str, knownAliases: arr(str) }, ['id', 'slug', 'type', 'title', 'colour', 'browseUrl']);
// A party another is a subsidiary of, or its subsidiary (16 Dec 2026): its registry id and name, from when (YYYY, YYYY-MM or
// YYYY-MM-DD), until when where it ended, and the sources; slug where it has a page of its own.
const PARTY_RELATION = obj({ partyId: str, slug: str, title: str, from: str, until: str, citations: arr(obj({ title: str, url: str }, ['title'])) }, ['partyId', 'title', 'from', 'citations']);
const SOURCE = obj({ id: str, slug: str, type: str, title: str, browseUrl: str });
const REGISTER_ENTRY = obj({ id: str, slug: str, type: str, title: str, memberName: str });
const VOTES_PERSON = obj({ schemaVersion: num, personId: num, terms: arr(), divisions: arr() });
// A division's further citations (1 Dec 2026, data/database/division-citations.json): a book that gives its figures.
const DIVISION_CITATION = obj({ kind: str, title: str, publisher: str, url: either('string', 'null'), page: str, citation: str, note: str }, ['kind', 'title']);
// A term of a legislature (data/registries/legislature-terms.json): its number, polling day, first meeting, dissolution and opening divisions.
const OPENING_DIVISION = obj({ division: str, date: str, debate: str, question: str, outcome: str, ta: int, nil: int, staon: int, url: str },
  ['division', 'date', 'outcome', 'ta', 'nil', 'staon']);
const TERM = obj({ house: int, name: str, pollingDay: str, election: str, firstMeeting: str, dissolution: either('string', 'null'), dissolutionFrom: str,
  openingDivisions: arr(OPENING_DIVISION), citations: arr(obj({ title: str, url: str }, ['title'])) }, ['house', 'name', 'firstMeeting', 'dissolution', 'citations']);
const STATEMENT = obj({ id: str, propertyId: str, propertyLabel: str, valueType: str });
// retiredId (12 Nov 2026): the id asked for, when it was retired and the answer is the entity it became.
const ENTITY = obj({ entityId: str, summary: either('object', 'null'), statements: arr(STATEMENT), total: num, retiredId: str }, ['entityId', 'summary', 'statements', 'total']);
const MAP = obj({ id: str, name: str, slug: str, category: str });
// Browse's search and lists (28 Nov 2026): a record found by /_api/find, a row of /_api/lists.
const FIND_ITEM = obj({ type: str, slug: str, label: str, detail: either('string', 'null'), yearFrom: either('number', 'null'), yearTo: either('number', 'null') });
// A section of the catalogue, or a heading under it, whose own headings have the same fields (23 Dec 2026).
const BROWSE_SECTION = obj({ path: str, name: str, counts: dict(num), headings: arr() });
const LIST_ITEM = obj({ slug: str, title: str }, ['slug', 'title']);
const LAYER = obj({ id: str, sourceMapId: str, name: str, category: str, renderer: str, geometryType: str });
// The party fields' meanings (owner, 13 Dec 2026), in the published schemas and OpenAPI document.
const PARTY_FIELD_NOTES = Object.freeze({
  winnerParty: 'The winning party: the party with the most seats (in a one-seat contest, the party of the candidate elected). One party always: where parties are level on seats, the one whose elected had the most votes (first preferences under STV), then the first by name where no votes are held; tiedParties lists them all.',
  leadingParty: 'The leading party: the party with the most votes (first-preference votes under STV).',
  tiedParties: 'The parties level on most seats (a tie), most votes first; null when there is no tie. Added 13 Dec 2026.',
});
/** @param {'winnerParty' | 'leadingParty' | 'tiedParties'} field @param {JsonSchemaObject} schema */
const noted = (field, schema) => ({ ...schema, description: PARTY_FIELD_NOTES[field] });
const tiedParties = noted('tiedParties', { type: ['array', 'null'], items: { type: 'string' } });

const CONTEST = obj({
  // The contest's result (its fields come and go, as a record does); its party fields described
  // (13 Dec 2026), tiedParties among them.
  constituency: { ...object, description: `The contest's result. winnerParty: ${PARTY_FIELD_NOTES.winnerParty} leadingParty: ${PARTY_FIELD_NOTES.leadingParty} tiedParties: ${PARTY_FIELD_NOTES.tiedParties} ballotPapers: rejected ballot papers by reason, and postal and proxy votes, at the Northern Ireland contests the Electoral Office's booklets give them for.` },
  feature: either('object', 'null'), candidates: arr(), counts: arr(), animationPayload: either('object', 'null'),
});

// The Elections app's reads (11 Nov 2026 arch audit P5): the fields it relies on are promised.
const strOrNull = either('string', 'null');
// A place of the place lookup (owner O-B, 29 Nov 2026): its id, name, kind and where it is.
const LOOKUP_PLACE = obj({ id: str, name: str, kind: str, county: str, ed: str, district: str });
// The electoral areas of the name asked for (6 Dec 2026, w47-elections-bugs): given when no one place is shown.
const LOOKUP_AREA = obj({ slug: str, name: str, contests: num, bodies: num, body: str, firstYear: num, lastYear: num }, ['slug', 'name', 'contests']);
const LOOKUP = obj({ schemaVersion: num, query: str, matches: arr(LOOKUP_PLACE), areas: arr(LOOKUP_AREA), place: { anyOf: [LOOKUP_PLACE, { type: 'null' }] }, contests: arr(obj({ key: str, slug: strOrNull, title: str, body: str, bodySlug: str, date: str, seq: num, contest: str, contestSlug: strOrNull, share: num, winners: arr(obj({ name: str, party: strOrNull, personSlug: strOrNull })) }, ['key', 'title', 'body', 'date', 'seq', 'contest', 'share', 'winners'])) }, ['schemaVersion', 'query', 'matches', 'place', 'contests']);
const numOrNull = either('number', 'null');
/** One row of the elections index (a body's, or all): the election columns of the records. */
const ELECTION_ROW = obj({
  key: str, body: str, bodySlug: str, displayTitle: str, date: str, year: num,
  kind: strOrNull, contestType: strOrNull, votingSystem: strOrNull, contestStatus: strOrNull, layerId: strOrNull,
  // Added 23 Dec 2026 (w62-1901-cork): an election held as party totals only (the Cork
  // Corporation's polls of 1929-1967) is listed with partyTotalsOnly 1 and countedWith, the round
  // of the Irish local elections held the same day (null on a day of its own).
  partyTotalsOnly: num, countedWith: strOrNull,
}, ['key', 'body', 'bodySlug', 'displayTitle', 'date', 'year']);
/** A party's seats and votes in an election (buildPartySummary): share is absent, or null, where no vote was cast. */
// localGroup added 22 Dec 2026 (w62-1901-cork): a party-totals row whose label is kept as printed, matched to no party.
const PARTY_SUMMARY_ROW = obj({ party: str, seats: num, stood: num, votes: num, colour: str, share: numOrNull, unopposedSeats: num, votesNotRecorded: num, partyId: str, labels: arr(str), localGroup: bool }, ['party', 'seats', 'stood', 'votes', 'colour']);
/** A council's row of the Department of Housing's statistics (packages/core/src/council-statistics.mjs CouncilRow). */
const COUNCIL_ROW = obj({
  name: str, electorate: numOrNull, votesCast: numOrNull, poll: numOrNull, turnoutPct: numOrNull,
  noElection: bool, printedPercent: numOrNull, misprint: bool, note: strOrNull,
});
/** A local election's table of councils (CouncilStatistics): who gives the figures, and the rows by kind of council. */
const COUNCIL_STATISTICS = obj({
  year: num, publisher: str, title: str, where: strOrNull, url: str, licence: str, licenceUrl: str,
  pollBasis: { enum: ['valid-poll', 'as-given'] }, turnoutBasis: { enum: ['votes-cast', 'valid-poll', 'as-given'] }, votesCast: bool,
  groups: arr(obj({ kind: { enum: ['county', 'county-borough', 'borough-or-urban-district'] }, rows: arr(COUNCIL_ROW) })),
  totals: arr(obj({ what: str, electorate: numOrNull, votesCast: numOrNull, poll: numOrNull })),
  notes: arr(str),
  // Added 10 Dec 2026 (w52-local-stat-dates): a polling day of 1934, 1955 or 1960, whose councils
  // polled on different days: the sources that date it, the year's other days, the councils with
  // no election that year and those whose day is not filed.
  pollDay: obj({
    date: str,
    sources: arr(obj({ cite: str, url: strOrNull })),
    otherDays: arr(obj({ key: str, date: str })),
    noElection: arr(str),
    unfiled: arr(str),
    // Added 10 Dec 2026: a council held back for a stated reason (Dublin county borough, 1934).
    held: arr(obj({ council: str, note: str })),
  }),
}, ['year', 'publisher', 'title', 'where', 'url', 'licence', 'licenceUrl', 'pollBasis', 'turnoutBasis', 'votesCast', 'groups', 'totals', 'notes']);
/** @param {object} schema */
const orNull = (schema) => ({ anyOf: [schema, { type: 'null' }] });
/** A source line of the ballot paper statistics; searchExtract: the page was read in a newspaper archive's search extract only. */
const STATISTICS_SOURCE = obj({ title: str, publisher: str, url: strOrNull, archiveUrl: strOrNull, date: strOrNull, page: strOrNull, searchExtract: bool });
const REJECTED_FIGURES = { officialMark: num, moreThanOne: num, identifiable: num, uncertain: num, total: num };
const POSTAL_FIGURES = {
  issued: numOrNull, replacements: numOrNull, returnedTooLateToReplace: numOrNull, receivedInTime: numOrNull, receivedLate: numOrNull,
  undelivered: numOrNull, notReceived: numOrNull, counted: numOrNull, envelopesRejected: numOrNull, proxies: numOrNull,
};
const TURNOUT_FIGURES = { electorate: num, votesCast: num, turnoutPct: num };
/** A Northern Ireland election's rejected ballot papers, postal and proxy votes (BallotPaperStatistics), as its source prints them. */
const BALLOT_PAPER_STATISTICS = obj({
  source: STATISTICS_SOURCE, alsoIn: arr(STATISTICS_SOURCE), electorateNote: strOrNull, licence: orNull(obj({ name: str, url: str })),
  rejected: orNull(obj({ page: str, of: { enum: ['candidate', 'question'] }, rows: arr(obj({ name: str, ...REJECTED_FIGURES })), total: obj(REJECTED_FIGURES) })),
  postal: orNull(obj({ page: str, pageOfPdf: bool, regulation: strOrNull, columns: arr(str), proxies: bool, proxyPage: strOrNull, rows: arr(obj({ name: str, ...POSTAL_FIGURES }, ['name'])), total: obj(POSTAL_FIGURES, []) })),
  turnout: orNull(obj({ page: str, rows: arr(obj({ name: str, ...TURNOUT_FIGURES })), total: obj(TURNOUT_FIGURES) })),
});
/** An election's Browse detail item, at the fields its pages read. */
const ELECTION_DETAIL = obj({
  key: str, slug: str, title: str, body: str, bodySlug: str, date: str, year: num, contestType: str,
  kind: str, votingSystem: str, contestStatus: str, previousKey: str, layerId: str, sourceMapId: str, interactiveUrl: str,
  partySummary: arr(PARTY_SUMMARY_ROW),
  totals: obj({ seats: num, validPoll: num, constituencies: num }),
  resultEntries: arr(obj({ key: str, title: str, resultName: str, resultKind: str })),
  references: arr(obj({ label: str, url: str, note: str }, ['label'])),
  // Added 6 Dec 2026 (w46-elections-ready): a pre-1973 Northern Ireland council round's
  // completeness line (data/elections/round-completeness.json), and for the Republic's local
  // elections how many local electoral areas voted (null where that is not on file).
  completenessNote: str, localElectoralAreas: obj({ total: either('number', 'null') }),
  // Added 6 Dec 2026 (w47-elections-bugs): the areas a nationwide vote was counted in, where the
  // election breaks one contest down by them (the President).
  areaResults: object,
  // Added 10 Dec 2026 (w52-local-stat-rounds): the Republic's local elections of 1942, 1950 and
  // 1967, each council's electorate, poll and turnout as the Department of Housing gives them
  // (packages/core/src/council-statistics.mjs).
  councilStatistics: COUNCIL_STATISTICS,
  // Added 10 Dec 2026 (w52-local-stat-dates): a polling day held as council statistics only, with
  // no contests, candidates or seats on file.
  statisticsOnly: bool,
  // Added 23 Dec 2026 (w63-figures): rejected ballot papers by reason, postal and proxy votes, and
  // the 1998 referendum's electorate and poll by constituency (packages/core/src/ballot-paper-statistics.mjs).
  ballotPaperStatistics: BALLOT_PAPER_STATISTICS,
  // Added 23 Dec 2026 (w64-papers): the academic articles whose figures for the whole election
  // agree with the sum of its contests (packages/core/src/article-agreements.mjs).
  agreeingArticles: arr(obj({ label: str, url: str, note: str })),
  // Added 22 Dec 2026 (w62-1901-cork): an election held as party totals only (the Cork
  // Corporation's polls of 1929-1967; packages/core/src/party-totals.mjs): the party rows are its
  // partySummary; no contests or candidates are on file. partyTotals gives the figures as printed,
  // how the date stands, the source's own date where it differs, the Irish local elections round
  // of the same day, and the Department of Housing's figures where it has them. nextKey: the
  // body's next election.
  partyTotalsOnly: bool,
  partyTotals: obj({
    electorate: num, validPoll: num, partySum: num, seats: num, dateStatus: { enum: ['settled', 'probable'] },
    dateInSource: str, sameDayRound: str, page: num, department: obj({ electorate: num, poll: num, validPoll: num }, []),
  }, ['electorate', 'validPoll', 'partySum', 'seats', 'dateStatus']),
  nextKey: str,
}, ['key', 'slug', 'title', 'body', 'bodySlug', 'date', 'year', 'contestType']);
/**
 * One contest of an election as a Browse item (its map feature where matched). The fields are
 * typed where present but only body and bodySlug are required: the records fixture
 * (tests/records/fixtures/build-records-mini.mjs) keeps 5 keys of an item this large, and the
 * contract holds over the fixture too.
 */
const ELECTION_CONTEST_ITEM = obj({
  key: str, slug: str, title: str, entryKind: str, resultKind: str, resultName: str, body: str, bodySlug: str, date: str,
  contestType: str, votingSystem: str, contestStatus: str, resultMetadata: object,
  constituency: str, matched: bool, featureName: str, layerId: str,
}, ['body', 'bodySlug']);
/** One contest's row of an election summary (the summaries write 0, not null, for "no poll"). */
const SUMMARY_ROW = obj({
  constituency: str, seatsTotal: numOrNull, seatsWon: numOrNull, validPoll: numOrNull, quota: numOrNull,
  winnerParty: noted('winnerParty', strOrNull), winnerName: strOrNull, leadingParty: noted('leadingParty', strOrNull), leadingName: strOrNull, leadingVotes: numOrNull,
  turnoutPct: numOrNull, majority: numOrNull, candidateCount: num, featureName: strOrNull,
  // Added 14 Nov 2026 (el-fixes): a multi-member contest's seats by party (party -> seats, so a
  // tie at the top shows), and the electorate and total poll where recorded.
  seatsByParty: either('object', 'null'), electorate: numOrNull, totalPoll: numOrNull,
  // Added 6 Dec 2026 (w46-elections-ready): for a polled contest with more candidates than seats,
  // whether its count is on record stage by stage (core stv-stages.mjs stagesRecorded).
  stagesRecorded: { type: 'string', enum: ['recorded', 'first-count', 'missing'] },
  // Added 13 Dec 2026 (w53-display-fixes, owner): the parties level on most seats, null when none.
  tiedParties,
  // Added 28 Dec 2026 (w79-repeated-ballot): how many ballots decided it, where the voters voted afresh each time.
  ballots: num,
}, ['constituency', 'candidateCount']);
/** One original source of a contest's results (QA H5): what it is, and what it was checked for. */
/** One place of the area index: a contest slug within a body (elections only). */
const AREA_ROW = obj({ slug: str, name: str, bodySlug: str, body: str, contests: num, firstYear: num, lastYear: num }, ['slug', 'name', 'bodySlug', 'contests']);
/** One candidacy of an area's history. */
const AREA_CANDIDATE = obj({
  name: str, party: strOrNull, personId: strOrNull, personSlug: strOrNull, firstPrefs: numOrNull, elected: bool,
  unopposed: numOrNull, status: strOrNull, colour: strOrNull,
  // The party the label is counted under (the records' party resolver): its id and the registry's name.
  partyId: strOrNull, partyName: strOrNull,
  // Added 29 Nov 2026 (Elections plan 2.7): a party list's seats (the 1996 Forum's rows are lists).
  seats: numOrNull,
}, ['name', 'elected']);
/** One contest of an area's history: its election, the contest, its boundary map and candidates. */
const AREA_CONTEST = obj({
  electionKey: str, electionSlug: str, displayTitle: str, body: str, bodySlug: str, date: str, year: num,
  kind: strOrNull, contestType: strOrNull, votingSystem: strOrNull, contestStatus: strOrNull,
  layerId: strOrNull, mapId: strOrNull, mapName: strOrNull,
  seq: num, name: str, contestSlug: str, seatsTotal: numOrNull, electorate: numOrNull, turnoutPct: numOrNull,
  quota: numOrNull, majority: numOrNull, matched: bool, candidates: arr(AREA_CANDIDATE),
}, ['electionKey', 'electionSlug', 'body', 'bodySlug', 'date', 'seq', 'name', 'contestSlug', 'matched', 'candidates']);
const CITATION = obj({
  title: strOrNull, publisher: strOrNull, url: strOrNull, archiveUrl: strOrNull, host: strOrNull, kind: strOrNull,
  basis: strOrNull, checked: numOrNull, scope: strOrNull, match: strOrNull, checkNote: strOrNull,
  // The day Civgraph fetched the source and compared it figure by figure (YYYY-MM-DD), where held.
  accessed: strOrNull,
  // 1 when the link review found url dead (data/database/dead-links.json): show archiveUrl first.
  urlDead: numOrNull,
});
// Election literature (w40-leaflets, 4 Dec 2026): a link to an item an archive holds, with the candidates of the contest it is for.
const LITERATURE = obj({ title: str, url: str, published: strOrNull, kind: strOrNull, archive: str, candidates: arr(obj({ name: str, personId: strOrNull })) }, ['title', 'url', 'candidates']);

const PRONI_CHILD = obj({ ref: str, slug: str, title: str, level: str, dates: str, hasChildren: bool });
const PRONI_ROW = obj({ ref: str, slug: str, title: str, level: str, dates: str, parent: str, hasChildren: bool, fond: str, description: str, descTruncated: bool, exact: bool, url: str });
// The Independent QUB Catalogue (27 Nov 2026; QUB_DB bound in production, owner approval of 27 Nov 2026).
// The Lawmakers app's speech search (28 Nov 2026): every answer carries the publisher's attribution statement and licence.
const SPEECH_CREDIT = { credit: str, licence: str, licenceUrl: str };
const SPEECH_ROW = obj({ id: str, date: str, title: str, speaker: str, speakerKey: str, personId: either('string', 'null'),
  personUrl: either('string', 'null'), party: str, constituency: str, lang: str, words: int, snippet: str, marks: arr(arr(int)), url: str, sourceUrl: str });
const SPEECH_TEXT = obj({ id: str, speaker: str, speakerKey: str, personId: either('string', 'null'), personUrl: either('string', 'null'),
  party: str, constituency: str, role: str, lang: str, words: int, text: str, url: str });
const QUB_ROW = obj({ mmsId: str, title: str, author: str, imprint: str, year: either('integer', 'null'), format: str, inScope: bool, tags: arr(str), url: str, qubUrl: str });
const QUB_ITEM = obj({
  mmsId: str, title: str, author: str, imprint: str, year: either('integer', 'null'), dateText: str, format: str, language: str, shelfMark: str,
  subjects: arr(str), inScope: bool, tags: arr(str), scopeReason: str, scopeMethod: str, responsibility: str, uniformTitle: str,
  variantTitles: arr(str), edition: str, extent: str, series: arr(str), notes: arr(str), contents: str, summary: str,
  contributors: arr(obj({ name: str, role: str })), isbn: arr(str), issn: arr(str), oclc: arr(str), catalogingSource: str,
  lcClass: str, dewey: str, govDocNumber: str, places: arr(str),
  holdings: arr(obj({ library: str, location: str, callNumber: str, availability: str })), online: arr(obj({ label: str, url: str })),
});

// The combined Irish university libraries catalogue (28 Nov 2026; LIBRARY_DB not bound until the owner approves it).
// A record is QUB_ITEM's shape: one library's record as it catalogued it.
const LIB_HOLDER = obj({ library: str, mmsId: str, url: str, holdingUrl: str });
const LIB_ROW = obj({ workKey: str, library: str, mmsId: str, title: str, author: str, imprint: str, year: either('integer', 'null'), format: str,
  tags: arr(str), url: str, holdingUrl: str, heldBy: arr(LIB_HOLDER) });
const LIB_LIBRARY = { id: str, name: str, short: str, library: str, catalogueUrl: str, snapshot: str };

/**
 * @typedef {object} Variant
 * @property {string} name
 * @property {Record<string, string>} when
 * @property {string} summary
 * @property {JsonSchemaObject | undefined} [schema] the JSON answer's schema (absent for a non-JSON answer)
 * @property {string} [contentType]  when the answer is not JSON
 *
 * @typedef {object} Contract
 * @property {JsonSchemaObject | null} errors the JSON error answers' schema (null: errors are text)
 * @property {Variant[]} variants
 */

/** @param {string} name @param {Record<string, string>} when @param {string} summary @param {JsonSchemaObject | undefined} schema @returns {Variant} */
const v = (name, when, summary, schema) => ({ name, when, summary, schema });

const OUTGOING_FIELDS = { name: str, personId: strOrNull, personSlug: strOrNull, party: strOrNull, partyId: strOrNull, colour: strOrNull, contest: str, contestSlug: str, byElection: strOrNull, replacement: bool };
/** A sitting member of view=outgoing: contest is the seat held, byElection the date of the by-election they came in at, replacement whether they came in between elections without one. */
const OUTGOING_MEMBER = obj(OUTGOING_FIELDS);
/** One who stood and lost: stoodIn is where. */
const OUTGOING_LOST = obj({ ...OUTGOING_FIELDS, stoodIn: obj({ contest: str, slug: str }) });

/** @type {Readonly<Record<string, Contract>>} */
export const CONTRACTS = Object.freeze({
  elections: {
    errors: ERROR,
    variants: [
      v('record', { view: 'record' }, 'One Browse election record: an election\'s detail item or a contest\'s', obj({ item: object })),
      v('manifest', { view: 'manifest' }, 'Every election the map app can show',
        obj({ schemaVersion: num, generatedAt: str, totals: obj({ elections: num, loadable: num }), elections: arr(obj({ key: str, body: str, date: str, displayTitle: str, loadable: bool })) })),
      v('summary', { view: 'summary' }, 'One election\'s summary', obj({ key: str, body: str, date: str, displayTitle: str, results: arr(SUMMARY_ROW) })),
      v('provenance', { view: 'provenance' }, 'Where each contest\'s figures came from', obj({ schemaVersion: num, key: str, contests: dict(object) })),
      v('areas', { view: 'areas' }, 'A national contest\'s results by area (the presidential elections by Dáil constituency): per area, each candidate\'s figure at every count, the candidates named by their one national candidacy; areas is empty when the election has none',
        obj({ key: str, title: either('string', 'null'), areaLabel: either('string', 'null'), areas: arr(obj({ name: str, slug: str, matched: bool, validPoll: either('number', 'null'), candidates: arr(obj({ id: str, firstPrefs: either('number', 'null'), counts: arr() })) })) })),
      v('outgoing', { view: 'outgoing' }, 'A general election\'s sitting members who lost their seats, and those who did not stand anywhere in it, worked out from the previous general election, the by-elections since and the recorded departures. held is false, and the lists empty, where the membership is not on file. unknown: seats whose members cannot be worked out; unsure: members whom the records cannot tell from a candidate of the same name',
        obj({ key: str, held: bool, previous: either('string', 'null'), membershipOn: either('string', 'null'), sitting: num, lost: arr(OUTGOING_LOST), notStanding: arr(OUTGOING_MEMBER), unknown: arr(obj({ contest: str })), unsure: arr(str) })),
      v('elected-gender', { view: 'elected-gender' }, 'How many of those elected at a general election are women (F), men (M) or of another value a source gives, with the kinds of source. Given only where every person elected has a sourced gender, and not for elections women were barred from; held is false for any other',
        obj({ key: str, held: bool, members: num, counts: arr(obj({ gender: str, members: num })), sources: arr(str) })),
      v('list', { view: 'list' }, 'The Browse list of elections, or a page of it',
        obj({ schemaVersion: num, total: num, items: arr(obj({ slug: str, title: str, date: str, body: str, kind: str, interactiveUrl: str }, ['slug', 'title'])) })),
      v('detail', { view: 'detail' }, 'One election\'s Browse detail', obj({ schemaVersion: num, item: ELECTION_DETAIL })),
      v('contests', { view: 'contests' }, 'One election\'s contests as Browse items', obj({ schemaVersion: num, items: arr(ELECTION_CONTEST_ITEM) })),
      v('citations-person', { view: 'citations', person: '*' }, 'The original sources of every contest a person stood in',
        obj({ person: str, candidacies: arr(obj({ electionKey: str, seq: num, constituency: str, citations: arr(CITATION) })),
          literature: arr(obj({ electionKey: str, seq: num, constituency: str, literature: arr(LITERATURE) })) }, ['person', 'candidacies'])),
      v('citations-contest', { view: 'citations', constituency: '*' }, 'One contest\'s original sources (key null: no such election)',
        obj({ key: strOrNull, seq: num, citations: arr(CITATION), literature: arr(LITERATURE) }, ['key', 'citations'])),
      v('citations-contest-by-name', { view: 'citations', constituencyName: '*' }, 'One contest\'s original sources, the contest found by its name',
        obj({ key: strOrNull, seq: num, constituency: str, citations: arr(CITATION), literature: arr(LITERATURE) }, ['key', 'citations'])),
      v('citations', { view: 'citations' }, 'An election\'s distinct original sources, with how many of its contests cite each (key null: no such election)',
        obj({ key: strOrNull, contests: num, sources: arr(obj({ title: strOrNull, publisher: strOrNull, url: strOrNull, host: strOrNull, kind: strOrNull, contests: num, archiveUrl: strOrNull, urlDead: numOrNull })), literature: arr(LITERATURE) }, ['key'])),
      v('area-index', { view: 'area-index' }, 'Every place contests were held: a contest slug within a body, with its name, how many contests and their first and last years',
        obj({ schemaVersion: num, areas: arr(AREA_ROW) })),
      v('area-history', { view: 'area-history' }, 'Every contest held under one contest slug (slug=), any body, oldest first: its election, boundary map and candidates. A slug is a name, not a fixed area: bodies and redrawn boundaries can share one',
        obj({ schemaVersion: num, slug: str, name: str, contests: arr(AREA_CONTEST) })),
      // The open data release (owner decision O-A, 29 Nov 2026): CC BY 4.0, on the public bucket;
      // contests resting only on share-alike sources, taken from the Department of Housing portal or with Wikipedia's counts, in separate CC BY-SA 4.0 files (owner, 1 Dec 2026).
      v('open-data-election', { view: 'open-data', key: '*' }, 'One election of the CC BY 4.0 open data release: its contests with their sources, candidacies and counts (the JSON download of the election), the contests left out, and where its share-alike (CC BY-SA 4.0) contests are, when it has any',
        obj({ schemaVersion: num, licence: obj({ id: str, url: str, credit: str }), election: obj({ key: str, title: str, body: str, date: str }, ['key', 'title', 'date']), withheld: arr(obj({ contest: str, reason: str })), shareAlike: obj({ licence: str, contests: num, json: str, url: str }, ['licence', 'contests', 'json']), contests: arr(obj({ contest: str, contest_seq: num, sources: arr(), candidates: arr() }, ['contest', 'contest_seq', 'candidates'])) }, ['schemaVersion', 'licence', 'election', 'withheld', 'contests'])),
      v('open-data', { view: 'open-data' }, 'The open data release: the CC BY 4.0 files\' licence, attribution, the sources left out, totals, the bulk files; the share-alike (CC BY-SA 4.0) files\' licence, credits, sources and bulk files; and every election with its file names in both sets (relative to baseUrl)',
        obj({ schemaVersion: num, licence: obj({ id: str, name: str, url: str, credit: str }), attribution: obj({ credits: arr(str), statements: arr(str) }), excludedSources: arr(obj({ name: str, licence: strOrNull, why: str }, ['name', 'why'])), baseUrl: str, totals: dict(num), bulk: arr(obj({ path: str, bytes: num, sha256: str, licence: str, rows: num }, ['path', 'bytes', 'sha256'])),
          shareAlike: obj({ licence: obj({ id: str, name: str, url: str, credit: str }), attribution: obj({ credits: arr(str), statements: arr(str) }), sources: arr(obj({ name: str, licence: strOrNull }, ['name'])), bulk: arr(obj({ path: str, bytes: num, sha256: str, licence: str, rows: num }, ['path', 'bytes', 'sha256'])) }),
          elections: arr(obj({ key: str, slug: strOrNull, title: str, body: str, bodySlug: str, date: str, contests: num, shareAlike: num, withheld: num, candidacies: num, files: dict(str) }, ['key', 'title', 'body', 'bodySlug', 'date', 'contests', 'shareAlike', 'withheld', 'files'])) })),
      // The place lookup (owner decision O-B, 29 Nov 2026).
      v('lookup-place', { view: 'lookup', place: '*' }, 'The place lookup for one place by its id (place=, as the matches give it): every election contest held on a boundary it lies in, oldest first, with the share of the place there and the members elected',
        LOOKUP),
      v('lookup', { view: 'lookup' }, 'The place lookup: the places a Northern Ireland postcode district or sector, or a Republic townland or electoral division name finds (q=), and for one place (the only match) every election contest held on a boundary it lies in, oldest first, with the share of the place there and the members elected',
        LOOKUP),
      v('index-of-body', { key: '', body: '*' }, 'One body\'s elections, by date then key', obj({ elections: arr(ELECTION_ROW), count: num })),
      v('index', { key: '' }, 'Every election, by date then key', obj({ elections: arr(ELECTION_ROW), count: num })),
      v('contest-by-slug', { key: '*', contest: '*' }, 'One contest found by its Browse slug: candidates and counts', CONTEST),
      v('contest-by-name', { key: '*', constituencyName: '*' }, 'One contest found by its name', CONTEST),
      v('contest', { key: '*', constituency: '*' }, 'One contest by its sequence number', CONTEST),
      v('bundle', { key: '*', format: 'bundle' }, 'The election bundle (the static file\'s shape); lite=1 leaves out the counts',
        obj({ schemaVersion: num, key: str, body: str, date: str, displayTitle: str, loadable: bool, results: arr() }, ['schemaVersion', 'key', 'body', 'date', 'displayTitle', 'loadable'])),
      v('election', { key: '*' }, 'One election with its constituencies',
        obj({ election: obj({ key: str, body: str, date: str, displayTitle: str }), constituencies: arr(obj({ seq: num, name: str })), matchedCount: num, unmatchedCount: num })),
    ],
  },
  persons: {
    errors: ERROR,
    variants: [
      { name: 'csv', when: { format: 'csv' }, summary: 'The filtered, sorted list of people as CSV (at most 5,000 rows), each row with its address', contentType: 'text/csv' },
      v('facets', { facets: '1' }, 'The People filter options', obj({ facets: obj({ body: arr(), decade: arr(), elected: arr(), party: arr() }) })),
      v('candidacies', { slug: '*', view: 'candidacies' }, 'Every candidacy of one person, in date order',
        obj({ slug: str, personId: str, total: num, candidacies: arr(obj({ electionKey: str, electionSlug: str, date: str, contest: str, name: str, elected: bool,
          electionTitle: str, body: str, contestSeq: num, contestSlug: str, nameAsPrinted: strOrNull, party: strOrNull, firstPrefs: numOrNull, status: strOrNull, unopposed: bool, colour: strOrNull,
          partyAsPrinted: strOrNull, partyId: strOrNull, partyName: strOrNull }, ['electionKey', 'electionSlug', 'date', 'contest', 'name', 'elected'])) })),
      v('votes', { slug: '*', view: 'votes' }, 'One person\'s parliamentary votes', VOTES_PERSON),
      v('record', { slug: '*' }, 'One person', obj({ person: PERSON, record: PERSON })),
      v('list', {}, 'A page of people, searched (q), filtered and sorted', page('persons', PERSON)),
    ],
  },
  parties: {
    errors: ERROR,
    variants: [
      v('names', { view: 'names' }, 'Ballot label -> party slug', obj({ schemaVersion: num, items: dict(str) })),
      v('folds', { view: 'folds' }, 'The curated ballot-label folds', obj({ schemaVersion: num, total: num, folds: arr() })),
      v('profile', { slug: '*', view: 'profile' }, 'One party\'s profile', obj({ schemaVersion: num, slug: str, title: str, subsidiaryOf: arr(PARTY_RELATION), subsidiaries: arr(PARTY_RELATION) }, ['schemaVersion', 'slug', 'title'])),
      v('members', { slug: '*', view: 'members' }, 'The people who stood for one party, a page at a time (limit, offset), each with the fields of their election rows the party page reads',
        obj({ schemaVersion: num, slug: str, names: arr(str), total: num, count: num, limit: num, offset: num, columns: arr(str),
          dictionaries: obj({ key: arr(str), constituency: arr(str), party: arr(str), status: arr(str) }), members: arr(arr()) })),
      v('record', { slug: '*' }, 'One party', obj({ schemaVersion: num, item: PARTY })),
      v('list', {}, 'Every party, in source order', obj({ schemaVersion: num, total: num, items: arr(PARTY) })),
    ],
  },
  sources: {
    errors: ERROR,
    variants: [
      { name: 'csv', when: { format: 'csv' }, summary: 'The filtered, sorted list of sources as CSV (at most 5,000 rows), each row with its address', contentType: 'text/csv' },
      v('detail', { slug: '*', view: 'detail' }, 'One source\'s full record', obj({ schemaVersion: num, item: object })),
      v('record', { slug: '*' }, 'One source', obj({ source: SOURCE, record: SOURCE })),
      v('list', {}, 'A page of sources, searched, filtered (provider, category, license, publicationStatus; section, a section of the catalogue as find?view=sections gives them; kind, books, tables or sources) and sorted', page('sources', SOURCE)),
    ],
  },
  'register-interests': {
    errors: ERROR,
    variants: [
      { name: 'csv', when: { format: 'csv' }, summary: 'The filtered, sorted list of register entries as CSV (at most 5,000 rows), each row with its address', contentType: 'text/csv' },
      v('record', { slug: '*' }, 'One register entry', obj({ 'register-interest': REGISTER_ENTRY, record: REGISTER_ENTRY })),
      v('list', {}, 'A page of register entries, searched, filtered and sorted', page('register-interests', REGISTER_ENTRY)),
    ],
  },
  votes: {
    errors: ERROR,
    variants: [
      v('list', { view: 'list' }, 'A page of one body’s divisions, newest first, with the total and the divisions per year', obj({
        body: str, year: either('integer', 'null'), offset: int, limit: int, total: int,
        divisions: arr(obj({ id: str, date: str, number: str, title: str, question: str, result: str, ayes: int, noes: int, citations: arr(DIVISION_CITATION) },
          ['id', 'date', 'number', 'title', 'question', 'result', 'ayes', 'noes'])),
        years: arr(obj({ year: int, divisions: int })),
      })),
      v('terms', { view: 'terms' }, 'One body’s terms, oldest first: number, polling day, first meeting, dissolution and the divisions on choosing the head of government at the opening', obj({
        body: str, name: str, terms: arr(TERM),
      })),
      v('index', { view: 'index' }, 'What the votes data holds', obj({ schemaVersion: num, shards: num, bodies: dict(object), persons: num, parties: num })),
      v('division', { division: '*' }, 'One division with its votes (and any further citations)',
        obj({ id: str, body: str, date: str, title: str, votes: arr(), citations: arr(DIVISION_CITATION) }, ['id', 'body', 'date', 'title', 'votes'])),
      v('shard', { shard: '*' }, 'One shard of divisions', obj({ schemaVersion: num, shard: num, divisions: dict(object) })),
      v('person', { person: '*' }, 'One member\'s votes', VOTES_PERSON),
      v('party', { party: '*' }, 'One party\'s cohesion', obj({ schemaVersion: num, slug: str, labels: arr(str), terms: arr() })),
    ],
  },
  graph: {
    errors: ERROR,
    variants: [
      v('manifest', { view: 'manifest' }, 'The graph manifest, its exports pointing at downloads',
        obj({ schemaVersion: num, entities: obj({ total: num }), statements: obj({ total: num }), exports: dict(str), api: str, downloads: str })),
      v('search', { q: '*' }, 'Entities by name', obj({ items: arr(obj({ entityId: str, slug: str, label: str, types: arr() }, ['entityId', 'label', 'types'])) })),
      v('entity', { entity: '*' }, 'One entity\'s statements (related=1 adds reverse and source statements)', ENTITY),
      v('slug', { slug: '*' }, 'The same, by the entity\'s readable slug', ENTITY),
      v('browse', { browse: '*' }, 'The same, by a Browse record key (type:key)', ENTITY),
    ],
  },
  stats: {
    errors: ERROR,
    variants: [
      v('counts', {}, 'Headline counts', obj({
        elections: num, electionContests: num, candidacies: num, people: num, cataloguedSources: num,
        parties: num, registerEntries: num, divisions: num, graphEntities: num, version: str,
        // Added 13 Dec 2026: the elections as the site counts them, each year's pre-1973 council polls once.
        countedElections: num,
        // Added 13 Dec 2026 (w53-display-fixes): countedElections split by type, as the About page
        // states it. generalElections counts a pre-1973 council round (a calendar year's polls) once.
        generalElections: num,
        // Added 13 Dec 2026 (w53-display-fixes): the by-elections, a pre-1973 council by-election included.
        byElections: num,
        // Added 13 Dec 2026 (w53-display-fixes): the recall petitions (North Antrim 2018), apart from by-elections.
        recallPetitions: num,
      })),
    ],
  },
  catalogue: {
    errors: OK_FALSE_ERROR,
    variants: [
      v('pane', { view: 'pane' }, 'The catalogue pane', obj({ schemaVersion: num, shelves: arr(), maps: dict(object) })),
      v('pane-core', { view: 'pane-core' }, 'The catalogue pane without its contest index, election texts and maps\' notes (the first load of /maps/)', obj({ schemaVersion: num, shelves: arr(), maps: dict(object) })),
      v('contests', { view: 'contests' }, 'What the catalogue pane reads after its first load: the contest index (each constituency name and the elections it was contested in) and the results texts of elections, by key', obj({ schemaVersion: num, contestIndex: dict(arr(str)), electionTexts: dict(object) }, ['schemaVersion', 'contestIndex'])),
      // Added 21 Dec 2026 (w60-combined): the notes left the first load, which only an opened row shows.
      v('map-notes', { view: 'map-notes' }, 'The notes of the catalogue pane\'s maps, by map id: what changed since the edition before', obj({ schemaVersion: num, notes: dict(str) })),
      v('map-about', { view: 'map-about' }, "The maps' own descriptions and sources and the rows' source lists (read when a map's Details page opens)", obj({ schemaVersion: num, maps: dict(object), rows: dict(arr()) })),
      v('places', { view: 'places' }, 'The catalogue\'s places', obj({ schemaVersion: num, maps: arr(), places: arr() })),
      v('people', { view: 'people' }, 'The catalogue\'s people', obj({ schemaVersion: num, parties: arr(), constituencies: arr(), people: arr() })),
      v('agent', { view: 'agent' }, 'The slim agent index of maps', obj({ count: num, maps: arr(), dataOverlays: arr() })),
      v('record-by-id', { id: '*' }, 'One map record', MAP),
      v('record-by-slug', { slug: '*' }, 'One map record, by slug', MAP),
      v('category', { category: '*' }, 'The maps of one category', obj({ maps: arr(MAP) })),
      v('document', {}, 'The whole catalogue (visible=1: without hidden maps)', obj({ categories: arr(), timeSeriesChains: arr(), maps: arr(MAP) })),
    ],
  },
  layers: {
    errors: ERROR,
    variants: [
      v('index', { path: '', view: 'index' }, 'The map app\'s startup index', obj({ schemaVersion: num, capabilities: object, categories: arr(), layers: arr(LAYER) })),
      v('document', { path: '' }, 'The full render metadata', obj({ schemaVersion: num, categories: arr(), layers: arr(LAYER) })),
      v('duplicates', { path: '<id>/duplicates' }, 'One layer\'s duplicate-feature-id sidecar',
        obj({ layerId: str, sourceMapId: str, featureCount: num, duplicateFeatureIds: arr() })),
      v('layer', { path: '<id>' }, 'One layer\'s full record', obj({ ...LAYER.properties, minzoom: num, maxzoom: num }, [...LAYER.required, 'minzoom', 'maxzoom'])),
    ],
  },
  find: {
    errors: ERROR,
    variants: [
      v('sections', { view: 'sections' }, 'The sections of the catalogue with their headings, each with how many maps, elections and sources it holds; the kinds of source; and the section and kind each old category of the sources list went to',
        obj({ schemaVersion: num, sections: arr(BROWSE_SECTION), kinds: arr(obj({ id: str, name: str, count: num })), categories: dict(obj({ section: str, kind: str })) })),
      v('suggest', { view: 'suggest' }, 'Browse typeahead: the first 24 records of any type whose label or aliases have every word (by prefix), with the count of each type',
        obj({ q: str, total: num, counts: dict(num), limit: num, offset: num, items: arr(FIND_ITEM) })),
      v('results', {}, 'Browse search: a page of records whose label or aliases have every word (by prefix), of one type (type) or all, of one section of the catalogue (section) or all, of one kind of source (type=sources with kind=books, tables or sources), with the count of each type',
        obj({ q: str, total: num, counts: dict(num), type: either('string', 'null'), section: str, kind: str, limit: num, offset: num, items: arr(FIND_ITEM) }, ['q', 'total', 'counts', 'type', 'limit', 'offset', 'items'])),
    ],
  },
  lists: {
    errors: ERROR,
    variants: [
      { name: 'csv', when: { format: 'csv' }, summary: 'The filtered Elections or Maps list as CSV (at most 30,000 rows)', contentType: 'text/csv' },
      v('page', { type: '*' }, 'A page of the Elections or Maps list, searched (q), filtered (scope, group, body or category, kind, provider, show, from, to) and sorted; facets=1 adds each filter\'s options counted under the other filters, and the years',
        obj({ type: str, total: num, limit: num, offset: num, items: arr(LIST_ITEM), applied: obj({ filters: arr(str), sort: either('string', 'null') }),
          facets: dict(arr(obj({ value: str, label: str, count: num }))), years: obj({ min: either('number', 'null'), max: either('number', 'null') }) },
        ['type', 'total', 'limit', 'offset', 'items', 'applied'])),
    ],
  },
  search: {
    errors: ERROR,
    variants: [v('results', {}, 'Map features whose name contains q, best first', obj({ results: arr(obj({ score: int })) }))],
  },
  spatial: {
    errors: ERROR,
    variants: [
      v('features', { mapId: '*' }, 'One map\'s features in the bounding box', obj({ features: arr() })),
      v('batch', { mapIds: '*' }, 'Several maps\' features at once (mapIds=a,b,c, up to 40), keyed by map id, each as the features variant answers', obj({ maps: dict(arr()) })),
    ],
  },
  'data-index': {
    errors: OK_FALSE_ERROR,
    variants: [
      v('listing', {}, 'One level of the published files under a prefix (the approved prefixes at the root)', obj({
        ok: { const: true }, scope: str, prefix: str, folders: arr(obj({ prefix: str, name: str })), files: arr(obj({ key: str, name: str, size: num, url: str, note: str, corrected: str }, ['key', 'name', 'size', 'url'])), truncated: bool, cursor: either('string', 'null'),
      })),
    ],
  },
  'proni/node': {
    errors: ERROR,
    variants: [
      v('node', { ref: '*' }, 'One catalogue node with its ancestors and children', obj({
        item: obj({ ref: str, slug: str, title: str, level: str, dates: str, description: str, access: str, hasChildren: bool, fond: str, extractedDates: either('object', 'null') }),
        ancestors: arr(obj({ ref: str, slug: str, title: str })),
        children: arr(PRONI_CHILD),
      })),
      v('roots', {}, 'The top-level fonds', obj({ roots: arr(PRONI_CHILD), count: int })),
    ],
  },
  'proni/search': {
    errors: ERROR,
    variants: [v('results', {}, 'A page of matches (one more than limit, to show there is a next page)', obj({ query: str, results: arr(PRONI_ROW), count: int }))],
  },
  'proni/count': {
    errors: ERROR,
    variants: [v('count', {}, 'How many records match (exact when known)', obj({ count: either('integer', 'null'), exact: bool }))],
  },
  'proni/export': {
    errors: null,
    variants: [{ name: 'csv', when: {}, summary: 'Every match as CSV, streamed', contentType: 'text/csv' }],
  },
  'qub/search': {
    errors: ERROR,
    variants: [v('results', {}, 'A page of QUB catalogue matches (one more than limit), with the capped total on the first page', obj({
      query: str, scope: str, tags: arr(str), results: arr(QUB_ROW), count: int, total: either('integer', 'null'), totalCapped: bool,
    }, ['query', 'scope', 'tags', 'results', 'count']))],
  },
  'qub/record': {
    errors: ERROR,
    variants: [
      v('record', { id: '*' }, 'One QUB catalogue record, its Civgraph scope label, its QUB catalogue link and the credit', obj({ item: QUB_ITEM, qubUrl: str, credit: str, sharedSource: bool })),
      v('stats', {}, 'The catalogue figures and the scope topics', obj({ total: int, inScope: int, outOfScope: int, tags: arr(obj({ tag: str, name: str, count: int })), credit: str })),
    ],
  },
  'libraries/search': {
    errors: ERROR,
    variants: [v('results', {}, 'A page of matching works (one more than limit), each with its Held by list, and on the first page the capped total and the count for each library', obj({
      query: str, tags: arr(str), libraries: arr(str), results: arr(LIB_ROW), count: int, total: either('integer', 'null'), totalCapped: bool,
      libraryCounts: arr(obj({ library: str, n: int, capped: bool })),
    }, ['query', 'tags', 'libraries', 'results', 'count', 'libraryCounts']))],
  },
  'libraries/record': {
    errors: ERROR,
    variants: [
      v('record', { id: '*' }, 'One library record as that library catalogued it, its Civgraph scope label, its link to the library’s own record, the credit, and every library holding the same work', obj({
        item: QUB_ITEM, library: obj(LIB_LIBRARY), holdingUrl: str, credit: str, sharedSource: bool,
        heldBy: arr(obj({ library: str, short: str, name: str, mmsId: str, title: str, imprint: str, url: str, holdingUrl: str })),
      })),
      v('stats', {}, 'The figures, the libraries with their credits and counts, and the scope topics', obj({
        records: int, works: int, multiHeld: int,
        libraries: arr(obj({ ...LIB_LIBRARY, credit: str, records: int, catalogueTotal: either('integer', 'null'), works: int })),
        tags: arr(obj({ tag: str, name: str, count: int })),
      })),
    ],
  },
  'libraries/export': {
    errors: null,
    variants: [{ name: 'csv', when: {}, summary: 'The matching works’ records as CSV (at most 50,000 rows), streamed', contentType: 'text/csv' }],
  },
  'speeches/search': {
    errors: ERROR,
    variants: [v('results', {}, 'A page of matching speeches (one more than limit) with snippets, the capped total on the first page, and the credit', obj({
      body: str, query: str, results: arr(SPEECH_ROW), count: int, total: either('integer', 'null'), totalCapped: bool, limit: int, offset: int, ...SPEECH_CREDIT,
    }, ['body', 'query', 'results', 'count', 'limit', 'offset', 'credit', 'licence', 'licenceUrl']))],
  },
  'speeches/speech': {
    errors: ERROR,
    variants: [v('speech', { id: '*' }, 'One speech and every speech of its debate section, in order, with the credit', obj({
      id: str, body: str, date: str, title: str, sourceUrl: str, speech: SPEECH_TEXT, section: arr(SPEECH_TEXT), truncated: bool, ...SPEECH_CREDIT,
    }))],
  },
  'speeches/meta': {
    errors: ERROR,
    variants: [
      v('meta', { body: '*' }, 'A chamber’s speech figures, speakers, party labels and years, with the credit', obj({
        body: str, first: str, last: str, speeches: int, words: int, built: str,
        speakers: arr(obj({ key: str, name: str, personId: either('string', 'null'), personUrl: either('string', 'null'), party: str, speeches: int, words: int, first: str, last: str })),
        parties: arr(obj({ party: str, speeches: int, words: int, first: str, last: str })),
        years: arr(obj({ year: int, speeches: int, words: int })), ...SPEECH_CREDIT,
      })),
      v('bodies', {}, 'Which chambers have a speech database here', obj({ bodies: arr(obj({ body: str, loaded: bool })) })),
    ],
  },
  'qub/export': {
    errors: null,
    variants: [{ name: 'csv', when: {}, summary: 'The matches as CSV (at most 50,000 rows), streamed', contentType: 'text/csv' }],
  },
});

/** Does one `path` pattern match the segments after a catch-all route? */
function pathMatches(/** @type {string} */ pattern, /** @type {string[]} */ rest) {
  const want = pattern ? pattern.split('/') : [];
  return want.length === rest.length && want.every((w, i) => (/^<.+>$/.test(w) ? rest[i] !== '' : w === rest[i]));
}

/**
 * The variant of a route that answers a request: the first whose `when` matches.
 * @param {string} route        a v1 route key
 * @param {URL|string} url      the request URL (its query is what matters)
 * @param {string[]} [rest]     a catch-all route's segments after it
 * @returns {Variant|null}
 */
export function variantFor(route, url, rest = []) {
  const contract = CONTRACTS[route];
  if (!contract) return null;
  const params = new URL(String(url), 'https://civgraph.net').searchParams;
  return contract.variants.find(({ when }) => Object.entries(when).every(([key, want]) => {
    if (key === 'path') return pathMatches(want, rest);
    const got = (params.get(key) || '').trim();
    if (want === '*') return got !== '';
    return got === want;
  })) || null;
}
