// The election manifest build's shared JSDoc types (moved verbatim from build-test2-election-manifest.mjs).
/** @typedef {import('@civgraph/core/election-domain.mjs').SourceRow} SourceRow */
/** @typedef {import('@civgraph/core/election-domain.mjs').SourceConstituency} SourceConstituency */
/** @typedef {import('@civgraph/core/election-domain.mjs').ContestResult} ContestResult */
/** @typedef {import('@civgraph/core/election-domain.mjs').ResultCandidate} ResultCandidate */
/**
 * A contest as a bundle holds it: summarizeResult's result with its classification and map
 * match. Its localBody is null outside the NI district councils, where election-domain's
 * ContestResult has only a string.
 * @typedef {{ [K in keyof ContestResult as K extends 'localBody' ? never : K]: ContestResult[K] } & { localBody?: string | null }} BundleResult
 */
/**
 * A candidate of a scraper payload (a contest file's `candidates[]`, an official Dail record's,
 * a fix's replacement list): the fields this build reads by name; the rest stay unknown.
 * @typedef {SourceRow & {
 *   name?: string,
 *   candidateName?: string,
 *   party?: string,
 *   Party?: string,
 *   counts?: unknown[],
 *   first_pref?: unknown,
 *   firstPrefs?: unknown,
 *   ei_candidate_id?: string,
 *   status?: string,
 *   gender?: string,
 *   sourcePersonId?: string
 * }} ScraperCandidate
 */
/** A seat's own date in an 1832-1880 general election (Walker overlay). @typedef {{ label: string, date?: string | undefined, page?: unknown }} WalkerDateNote */
/**
 * One contest file as read (election-domain's RawResult: a count-group file or a scraper
 * payload), with the fields the overlays below read and set.
 * @typedef {import('@civgraph/core/election-domain.mjs').RawResult & {
 *   candidates?: ScraperCandidate[],
 *   ei_candidates?: Array<{ id?: string, name?: string }>,
 *   officialDail?: (SourceRow & { constituencyNumber?: unknown, constituencyId?: unknown }) | null,
 *   constituency?: string,
 *   cause?: string | undefined,
 *   note?: string,
 *   pollDate?: string,
 *   pollDateKind?: string | undefined,
 *   dateNote?: WalkerDateNote | undefined,
 *   electorateNote?: string,
 *   electorateSource?: string | undefined,
 *   franchise?: string,
 *   boundaryNote?: string,
 *   correctionNote?: string | undefined,
 *   sourceNote?: string | undefined,
 *   alsoGiven?: import('@civgraph/core/also-given.mjs').AlsoGiven[] | undefined,
 *   countSourceNote?: string | undefined,
 *   officialCheck?: import('@civgraph/core/official-check.mjs').OfficialCheck | import('@civgraph/core/official-check.mjs').NoteCheck | undefined
 * }} RawResult
 */
/**
 * One body of the elections index (data/elections-source/data/elections_index.json) and the
 * election dates it holds.
 * @typedef {{
 *   name: string,
 *   slug: string,
 *   bodyType?: string,
 *   partyId?: string,
 *   dates?: Array<{ date: string, constituencies?: string[], totalAreas?: number, contestType?: string, title?: string }>
 * }} ElectionIndexBody
 * @typedef {{ bodies?: ElectionIndexBody[] }} ElectionIndex
 */
/**
 * One election to build: an index body's date, or (the NI district councils) every council's
 * contests of one date grouped under 'local-government'.
 * @typedef {{
 *   body: string,
 *   bodySlug: string,
 *   bodyGroup: string | null,
 *   bodyType?: string,
 *   partyId?: string,
 *   date: string,
 *   bodyIndexes: number[],
 *   constituencies: string[],
 *   totalAreas?: number | null,
 *   contestType?: string,
 *   bodies?: string[],
 *   localBodyByConstituency?: Record<string, string>,
 *   displayTitle?: string,
 *   displayProvider?: string
 * }} ElectionEntry
 */
/**
 * A map layer of render/metadata/maps-test.json, by the fields this build reads.
 * @typedef {{
 *   id: string,
 *   sourceMapId?: string,
 *   aliasOf?: string,
 *   aliasTargetLayerId?: string,
 *   labelProperty?: string,
 *   promoteId?: string,
 *   geometryType?: string,
 *   sourceFile?: string,
 *   featureIndexUrl?: string,
 *   bounds?: unknown
 * }} MapLayer
 */
/** @typedef {[number, number]} LonLat */
/** @typedef {{ west: number, south: number, east: number, north: number }} Bounds */
/**
 * Where a contest's label or seat circle goes.
 * @typedef {{ center: unknown, bounds?: Bounds | null, method: string, area: number | null }} Anchor
 */
/**
 * A feature of a layer's feature index (render/metadata/feature-indexes/<layer>.json).
 * @typedef {{ id?: string | number | null, name: string, aliases?: string[], center?: unknown, bounds?: Partial<Bounds> | null, anchor?: Anchor }} FeatureItem
 * @typedef {{ items?: FeatureItem[] }} FeatureIndex
 */
/**
 * Feature lookup by every name key, with the features themselves for pinned matches.
 * @typedef {Map<string, FeatureItem> & { items?: FeatureItem[] }} FeatureLookup
 */
/**
 * A layer's anchor index (render/metadata/election-anchors-test2/<layer>.json, plus a lookup
 * by name key).
 * @typedef {{ id: unknown, name: string, aliases: string[], anchor: Anchor, center: unknown, area: number | null, bounds?: Partial<Bounds> | null }} AnchorItem
 * @typedef {{
 *   schemaVersion: number,
 *   layerId: string,
 *   sourceMapId: string | null,
 *   generatedFrom: string | null,
 *   generatedFromSourceGeometry: boolean,
 *   url: string,
 *   items: AnchorItem[],
 *   byName: Map<string, AnchorItem>
 * }} AnchorIndex
 */
/**
 * The map an election is drawn on (resolveElectionGeography).
 * @typedef {{
 *   sourceMapId: string | null,
 *   singleConstituency?: boolean,
 *   featureNamePrefix?: string,
 *   featureOverrides?: Record<string, string>,
 *   areas?: Record<string, ListedArea[]>
 * }} Geography
 */
/**
 * An area of a contest in data/elections/election-areas.json: the map's own name for it, with its county
 * where the map has that name twice.
 * @typedef {string | { name: string, county: string }} ListedArea
 */
/** A matched feature as a result records it. @typedef {{ id: string | number | null, name: string, aliases: string[] }} FeatureMatch */
/**
 * A result with no polygon of its own (a university seat, the Forum's regional list), placed
 * off the north-east of the map.
 * @typedef {{ id: string, name: string, aliases: string[], syntheticRegion: string, syntheticNonGeographic: true, anchor: Anchor }} SyntheticRegion
 */
/**
 * The election-level classification (classifyElection, classifyElectionResult).
 * @typedef {{
 *   contestType: string,
 *   kind: string | null,
 *   votingSystem: string | null,
 *   contestStatus: string,
 *   candidateRowsExpected: boolean,
 *   transferDataExpected: boolean,
 *   votesPerElector: number | null
 * }} ElectionMetadata
 */
/**
 * One Dail contest of the official results (data/elections/dail-official-results.json).
 * @typedef {{
 *   constituency?: string,
 *   constituencyId?: string,
 *   constituencyNumber?: unknown,
 *   constituencyIrish?: unknown,
 *   sourceFiles?: unknown[],
 *   electorate?: unknown,
 *   totalPoll?: unknown,
 *   spoiled?: unknown,
 *   validPoll?: unknown,
 *   turnoutPct?: unknown,
 *   seats?: unknown,
 *   quota?: unknown,
 *   countCount?: unknown,
 *   candidateCount?: unknown,
 *   candidates?: Record<string, OfficialDailCandidate>
 * }} OfficialDailRecord
 * @typedef {{
 *   candidateId?: string | number | null,
 *   name?: string,
 *   party?: string,
 *   firstPref?: unknown,
 *   gender?: unknown,
 *   dailAbbreviation?: unknown,
 *   officialStatus?: unknown
 * }} OfficialDailCandidate
 */
/**
 * An approved alias of a Dail candidate's name (data/elections/dail-approved-candidate-aliases.json).
 * @typedef {{
 *   electionDate?: string,
 *   electionId?: string,
 *   sourceCandidateName?: string,
 *   canonicalCandidateName?: string,
 *   canonicalCandidateId?: string | number | null,
 *   sourceConstituency?: string,
 *   canonicalConstituency?: string,
 *   canonicalConstituencyId?: string
 * }} DailCandidateAlias
 * @typedef {DailCandidateAlias & { sourceNameKeys: Set<string>, canonicalNameKeys: Set<string>, constituencyKeys: Set<string> }} IndexedDailCandidateAlias
 */
/**
 * What each Walker (and Wikipedia, Elliott, Gallagher) overlay field holds.
 * @typedef {{
 *   electorate: unknown,
 *   electorateSource: string,
 *   electorateNote: string,
 *   poll: { totalPoll: number, spoilt: number },
 *   cause: string,
 *   seats: unknown,
 *   dateNote: WalkerDateNote,
 *   party: Array<{ candidate?: string | undefined, party: unknown }>,
 *   votes: Array<{ candidate?: string | undefined, votes: unknown }>,
 *   pollDateKind: string
 * }} WalkerValues
 * @typedef {{ [K in keyof WalkerValues]?: { value: WalkerValues[K], onlyIfEmpty: boolean } }} WalkerCorrection
 */
/**
 * A record of the overlay files, by the fields the readers below use.
 * @typedef {{
 *   sourceFile: string,
 *   status?: string,
 *   field?: string,
 *   proposedValue?: unknown,
 *   electorate?: unknown,
 *   totalPoll?: number,
 *   spoilt?: number,
 *   gallagher?: { electorate?: unknown },
 *   decision?: string,
 *   source?: { title?: string },
 *   alsoIn?: { title?: string, url?: string, figure?: string },
 *   differsFrom?: { title?: string, url?: string, figure?: string },
 *   cause?: string,
 *   dateKind?: string,
 *   contested?: boolean,
 *   date?: string,
 *   page?: unknown,
 *   table?: string,
 *   confidence?: string,
 *   candidate?: string,
 *   replaces?: number,
 *   electorateNote?: string,
 *   alsoPrintedIn?: Array<{ volume: string, page: number, cite: string, reads?: string }>
 * }} WalkerRecord
 */
/**
 * One operation of a source-checked fix (the list above): `op` names it, and it carries the
 * fields that operation uses.
 * @typedef {{
 *   op: string,
 *   totalsOnly?: boolean,
 *   path?: string,
 *   value?: unknown,
 *   name?: string,
 *   votes?: number,
 *   set?: SourceRow,
 *   count?: unknown,
 *   candidateId?: unknown,
 *   row?: SourceRow,
 *   rows?: SourceRow[],
 *   stages?: Array<{ count: string, transfer: string, total: string }>,
 *   candidates?: ScraperCandidate[]
 * }} SourceCheckedFixOp
 * @typedef {{
 *   sourceFile: string,
 *   operations?: SourceCheckedFixOp[],
 *   source?: { publisher?: string, title?: string, gives?: string, kind?: string },
 *   reason?: string,
 *   sourceNote?: string,
 *   additionalSources?: Array<{ publisher?: string, title?: string, gives?: string, kind?: string }>,
 *   officialResults?: Omit<import('@civgraph/core/official-check.mjs').OfficialCheck, 'validPoll' | 'seats' | 'book'>
 * }} SourceCheckedFix
 */
/**
 * A geography mode of an election (geographyModes): the main results, or a second geography
 * (turnout by constituency, area results) with its own results.
 * @typedef {{ id: string, results?: unknown[], mainLikeTotals?: unknown, [field: string]: unknown }} GeographyMode
 */
/**
 * An election bundle as written (ELECTION_BUNDLE_DIR/<key>.json): buildElectionBundle's object,
 * and the geography modes main adds.
 * @typedef {Awaited<ReturnType<typeof import('./bundle.mjs').buildElectionBundle>> & { geographyModes?: GeographyMode[] }} ElectionBundle
 */
/**
 * A count sidecar (data/elections/dail-wikipedia-counts, president-counts, roi-local-counts, europe-counts):
 * every candidate's running total at each count.
 * @typedef {{ id?: unknown, name?: string, party?: string, counts?: unknown[], electedAt?: unknown, lastCount?: unknown }} SidecarCandidate
 * @typedef {{
 *   candidates: SidecarCandidate[],
 *   numCounts?: unknown,
 *   note?: string,
 *   constituency?: string,
 *   pageTitle?: string,
 *   pageUrl?: string,
 *   sectionTitle?: string,
 *   importedAt?: string,
 *   meta?: SourceRow,
 *   metadata?: SourceRow
 * }} CountSidecar
 */
/** @typedef {{ election: string, constituency: string, name?: string, candidateId?: string, system: string, id: string }} OfficialIdLink */
/** @typedef {{ sourcePersonId?: string, sourcePersonIdRejected?: unknown }} LifespanCandidate */
/** @typedef {{ cache?: Map<string, string> }} NameMemo */

export {};
