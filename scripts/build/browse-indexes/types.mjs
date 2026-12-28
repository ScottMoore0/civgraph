// The Browse index build's shared JSDoc types (moved verbatim from build-browse-indexes.mjs).
/**
 * compactObject's result. Every field that is null, undefined, '' or an empty array or object is
 * dropped, so a string, array or object field may be missing; a number, a boolean or a non-empty
 * string literal ('map', 'asset') never is.
 * @template T
 * @typedef {[T] extends [number | boolean] ? true : [T] extends [string] ? (string extends T ? false : '' extends T ? false : true) : false} Kept
 */
/**
 * @template T
 * @typedef {{ [K in keyof T as Kept<T[K]> extends true ? K : never]: T[K] }
 *   & { [K in keyof T as Kept<T[K]> extends true ? never : K]?: Exclude<T[K], null | undefined> }} Compacted
 */
/**
 * A reference as Browse writes it (addReference, normalizeReferences).
 * @typedef {{ label?: string, url?: string | null | undefined, originalUrl?: string | null, source?: string | undefined, role?: string, scope?: string, note?: string, accessed?: string, type?: string }} Reference
 * A reference as the source files give it: a string (a label or a url) or an object.
 * @typedef {{ label?: string, title?: string, name?: string, url?: string | null | undefined, href?: string, note?: string, notes?: string, accessed?: string, accessedDate?: string, source?: string | undefined, role?: string, scope?: string, type?: string }} RawReference
 * @typedef {string | RawReference | null | undefined} RawReferenceItem
 * @typedef {RawReferenceItem | RawReferenceItem[]} RawReferences
 * @typedef {{ kind?: string, id?: string, url?: string, smallUrl?: string, alt?: string, label?: string, type?: string }} Thumbnail
 * @typedef {{ kind?: string, url?: string, href?: string, smallUrl?: string, thumbnailUrl?: string, alt?: string }} ExternalThumbnail
 * @typedef {{ short?: string, name?: string, url?: string }} Licence
 */
/**
 * data/database/maps.json and data-entries.json, as far as this build reads them.
 * @typedef {{ id?: string, name?: string, group?: string, description?: string }} RawCategory
 * @typedef {{ id?: string, mapId?: string, slug?: string, name?: string, title?: string, label?: string, hidden?: boolean,
 *   date?: string, year?: string | number, files?: unknown, file?: unknown, sourceFile?: unknown, data?: unknown, url?: string, source?: unknown }} RawMapVariant
 * @typedef {{
 *   id: string, slug?: string, name?: string, title?: string, label?: string, hidden?: boolean, placeholder?: boolean, featured?: boolean,
 *   category?: string, group?: string, scope?: string, description?: string, descriptionBy?: string, dataNote?: string, parentName?: string, cloneOf?: string, labelProperty?: string,
 *   date?: string, year?: string | number, dateAdded?: string, dateEffective?: string, years?: unknown,
 *   geography?: string, region?: string, area?: string, country?: string,
 *   files?: object | null, file?: unknown, sourceFile?: unknown, data?: unknown, url?: string, source?: unknown, tiles?: unknown, pmtiles?: unknown, geojson?: unknown,
 *   variants?: (RawMapVariant | null)[],
 *   references?: RawReferences, sourceReferences?: RawReferences, sources?: RawReferences,
 *   downloads?: unknown, sourceDownload?: unknown, sourceDownloads?: unknown, download?: unknown,
 *   provider?: unknown, providers?: unknown, credits?: unknown, credit?: unknown, sourceCredit?: unknown, keywords?: unknown,
 *   licence?: unknown, license?: unknown, licenceUrl?: unknown, licenseUrl?: unknown, licenceNote?: unknown, licenseNote?: unknown,
 *   attribution?: unknown, sourceCredits?: unknown,
 *   approximateSegments?: { count?: number, totalKm?: number, note?: string }
 * }} RawMap
 * @typedef {{ id: string, name?: string, scope?: string, maps?: string[] }} RawMapClass
 * @typedef {{ maps?: RawMap[], categories?: RawCategory[], classes?: RawMapClass[] }} RawMapsFile
 * @typedef {{ classId: string, className: string, scope: string | null, parentId?: string }} MapClassInfo
 * @typedef {{ id?: string | undefined, mapId?: string, name?: string | undefined, title?: string, label?: string, parentName?: string, date?: string }} MapTitleSource
 * @typedef {{
 *   id?: string, slug?: string, name?: string, title?: string, hidden?: boolean, csv?: string, geography?: string, parts?: { geography: string, csv?: string }[], period?: string, region?: string,
 *   year?: string | number, date?: string, category?: string, categoryName?: string, group?: string, description?: string,
 *   provider?: unknown, providers?: unknown, credits?: unknown, credit?: unknown, keywords?: unknown,
 *   mapId?: string, layerId?: string, sourceMapId?: string,
 *   files?: unknown, file?: unknown, sourceFile?: unknown, downloads?: unknown, download?: unknown, sourceDownload?: unknown,
 *   references?: RawReferences, sources?: RawReferences, source?: RawReference & { licence?: Licence }
 * }} RawDataEntry
 * @typedef {{ dataEntries?: RawDataEntry[], entries?: RawDataEntry[] }} RawDataEntriesFile
 * @typedef {{ id?: string, slug?: string, title?: string, name?: string, category?: string, year?: string | number, date?: string,
 *   publisher?: string, provider?: unknown, description?: string, thumbnailId?: string, references?: RawReferences,
 *   downloads?: unknown, file?: unknown, pdf?: unknown, url?: string, archiveUrl?: string }} RawBook
 * @typedef {{ books?: RawBook[], items?: RawBook[], categories?: RawCategory[] }} RawBooksFile
 */
/**
 * The election manifest (ELECTION_MANIFEST) and an election's bundle (elections-test2/<key>.json).
 * @typedef {{ id?: string, label?: string, sourceMapId?: string, dataKind?: string, totalConstituencies?: number, matchedCount?: number, numCounts?: number }} GeographyMode
 * @typedef {{
 *   key: string, displayTitle?: string, displaySubtitle?: string, displayProvider?: string,
 *   body?: string, bodySlug?: string, bodyGroup?: string | null, date?: string, year?: number,
 *   contestType?: string, kind?: string, votingSystem?: string, contestStatus?: string,
 *   candidateRowsExpected?: boolean, transferDataExpected?: boolean, votesPerElector?: number,
 *   constituencies?: string[], totalConstituencies?: number, matchedCount?: number, unmatchedCount?: number,
 *   sourceMapId?: string, layerId?: string, labelProperty?: string, geographyModes?: (GeographyMode | null)[],
 *   loadable?: boolean, placeholder?: boolean, resultUrl?: string, anchorUrl?: string, references?: RawReferenceItem[], previousKey?: string
 * }} ManifestEntry
 * @typedef {{ party?: string, name?: string, seats?: number, elected?: number, stood?: number, votes?: number, firstPrefs?: number,
 *   share?: number, unopposedSeats?: number, votesNotRecorded?: number, colour?: string, color?: string, partyId?: string, labels?: string[] }} PartyRow
 * @typedef {{
 *   name?: string, candidate?: string, Candidate?: string, personId?: string | number, person_id?: string | number, personID?: string | number,
 *   sourcePersonId?: string, officialPersonIds?: (string | number)[], name_id?: string,
 *   party?: string | undefined, Party?: string, partyId?: string, constituency?: string | undefined, gender?: string, Gender?: string, genderId?: string, Gender_Id?: string,
 *   elected?: boolean, counted_as_elected?: boolean, outcome?: string, status?: string,
 *   firstPrefs?: number, firstPref?: number, votes?: number,
 *   partyAsPrinted?: string, Party_As_Printed?: string, ballotDescription?: string, Ballot_Description?: string,
 *   partyInferred?: boolean, Party_Inferred?: boolean, partyBasis?: string, Party_Basis?: string,
 *   dailAbbreviation?: string, partyAbbreviation?: string, Dail_Abbreviation?: string, Party_Abbreviation?: string,
 *   officialCandidateId?: string, Official_Candidate_Id?: string, officialStatus?: string, Official_Status?: string,
 *   displayName?: string, nameAsPrinted?: string, nameParts?: import('@civgraph/core/person-name-parts.mjs').NameParts
 * }} Candidate
 * @typedef {{
 *   constituency?: string, featureName?: string, matchName?: string, featureId?: string, matched?: boolean, localBody?: string, party?: string,
 *   contestType?: string, kind?: string, votingSystem?: string, contestStatus?: string,
 *   candidateRowsExpected?: boolean, transferDataExpected?: boolean, votesPerElector?: number,
 *   partySummary?: PartyRow[], summary?: PartyRow[], parties?: PartyRow[], sourceFile?: string,
 *   seatsTotal?: number, validPoll?: number, totalVotes?: number, candidates?: Candidate[],
 *   forum?: { rows?: ({ party?: string, list_candidates?: Candidate[] } | null)[] }
 * }} ContestResult
 * @typedef {{
 *   key?: string, body?: string, bodySlug?: string, bodyGroup?: string | null, date?: string, year?: number | string, type?: string,
 *   displayTitle?: string, displayProvider?: string, displaySubtitle?: string,
 *   kind?: string, contestType?: string, votingSystem?: string, contestStatus?: string,
 *   candidateRowsExpected?: boolean, transferDataExpected?: boolean, votesPerElector?: number,
 *   totalConstituencies?: number, totalAreas?: number | null, matchedCount?: number, unmatchedCount?: number, constituencies?: string[],
 *   availableStyleModes?: unknown, partySummary?: PartyRow[], mainLikePartySummary?: PartyRow[],
 *   mainLikeTotals?: { seats?: number, validPoll?: number }, results?: ContestResult[]
 * }} ElectionDetail
 * What the reference builders read of an election, from its Browse record or its bundle.
 * @typedef {{
 *   key?: string, id?: string, body?: string, bodySlug?: string, bodyGroup?: string | null, date?: string | null, year?: number | string,
 *   title?: string, displayTitle?: string, displayProvider?: string, contestType?: string, type?: string,
 *   constituencies?: (string | null | undefined)[], results?: ContestResult[]
 * }} ElectionLike
 * @typedef {{ url?: string, qid?: string }} ElectionArticle
 * @typedef {import('@civgraph/core/election-view-model.mjs').ElectionRecord} NiElectionRecord
 * @typedef {import('../../lib/election-names.mjs').ElectionNameScope} ElectionNameScope
 * Lookups read once and kept on the function that reads them (its own property).
 * @typedef {{ of?: ReturnType<typeof import('../../lib/election-about.mjs').readElectionAbouts> }} AboutCache
 * @typedef {{ all?: Record<string, ElectionArticle> }} ArticleCache
 * @typedef {{ registry?: import('@civgraph/registries/election-bodies.mjs').ElectionBodiesRegistry }} RegistryCache
 * @typedef {{ labels?: Map<string, string> }} LabelsCache
 */
/**
 * An election, an overall result or a contest as Browse writes it (elections.json), and the
 * year entries of the pre-1973 Northern Ireland council rounds, and the statistics-only polling
 * days of the Republic's 1934, 1955 and 1960 local elections, and the elections held as party
 * totals only (packages/core/src/party-totals.mjs).
 * @typedef {{
 *   id?: string, key?: string, slug?: string, type?: string, entryKind?: string,
 *   title?: string, body?: string, bodySlug?: string, bodyGroup?: string | null, date?: string | null, year?: number, decade?: string,
 *   subtitle?: string, description?: string, provider?: string, category?: string, geography?: string,
 *   contestType?: string, kind?: string, votingSystem?: string, contestStatus?: string,
 *   candidateRowsExpected?: boolean, transferDataExpected?: boolean, votesPerElector?: number,
 *   constituencies?: (string | undefined)[], totalConstituencies?: number, matchedCount?: number, unmatchedCount?: number,
 *   sourceMapId?: string, layerId?: string, labelProperty?: string,
 *   areaResults?: { modeId?: string, label?: string, sourceMapId?: string, areas?: number, matched?: number, counts?: number, interactiveUrl?: string },
 *   loadable?: boolean, placeholder?: boolean, status?: string, resultUrl?: string, anchorUrl?: string,
 *   references?: Reference[], previousKey?: string, previousSlugs?: string[], thumbnail?: Thumbnail,
 *   interactiveUrl?: string, browseUrl?: string,
 *   availableStyleModes?: unknown[], partySummary?: PartyRow[], totals?: { seats?: number, validPoll?: number, constituencies?: number },
 *   resultEntries?: object[], resultEntryCount?: number,
 *   parentElectionKey?: string, parentTitle?: string, parentBrowseUrl?: string, resultKind?: string, resultName?: string,
 *   sourceResultName?: string, constituency?: string, featureId?: string, featureName?: string, matched?: boolean, localBody?: string,
 *   resultMetadata?: object, gazettePollingDistricts?: unknown, gazetteRulesAndCosts?: unknown[], completenessNote?: string,
 *   localElectoralAreas?: { total: number | null },
 *   councils?: object[], roundKeys?: (string | undefined)[], scopeNote?: string,
 *   roundFigures?: { polls: number, contests: number, unopposed: number, candidacies: number, seats: number },
 *   statisticsOnly?: boolean,
 *   partyTotalsOnly?: boolean, partyTotals?: object, nextKey?: string | null
 * }} BrowseElection
 */
/**
 * The source records (Books / Tables / Sources).
 * @typedef {{ title?: string, itemId?: string, type?: string, itemPage?: string, serviceUrl?: string }} SiblingItem
 * @typedef {{
 *   arcgisItemId?: string, arcgisItemPage?: string, serviceUrl?: string, modified?: string | number, access?: string,
 *   licenseNote?: string, licenseTitle?: string, licenseUrl?: string, provider?: string, providerDatasetUrl?: string, relationship?: string,
 *   title?: string, formats?: string[], geometryTypes?: string[], capabilities?: string[], serviceLayerCount?: number,
 *   auditRowNumber?: number, siblingItems?: (SiblingItem | null)[]
 * }} SourceItem
 * @typedef {{
 *   sourceTargetId?: string, sourceItems?: SourceItem[], targetEntityKind?: string, targetEntityId?: string, targetTitle?: string,
 *   targetBrowseUrl?: string, sourceRecordBrowseUrl?: string, sourceItemCount?: number, confidence?: unknown,
 *   safetyClasses?: unknown, formats?: string[], providers?: string[], categories?: string[], enrichmentTypes?: string[], evidence?: unknown
 * }} EnrichmentTarget
 * @typedef {{ targets?: EnrichmentTarget[], reviewRows?: unknown[] } | null | undefined} EnrichmentInput
 * @typedef {{ recommendedAction?: string, stagingId?: string, confidence?: unknown, sourceType?: string, provider?: string }} Approval
 * @typedef {{ status?: string, supportedViewportTypes?: unknown, canonicalDatasetUrl?: string, internetArchiveUrl?: string, waybackUrl?: string }} Viewport
 * @typedef {{
 *   id?: string, slug?: string, type?: string, title?: string, name?: string, subtitle?: string, category?: string,
 *   date?: string, year?: string | number, provider?: unknown, providers?: unknown, source?: RawReferences, description?: string,
 *   url?: string, references?: RawReferences, sourceReferences?: RawReferences, downloads?: unknown, links?: unknown, downloadUrl?: unknown,
 *   thumbnail?: string | ExternalThumbnail | null, keywords?: unknown, sourceItems?: SourceItem[], status?: string, statusChips?: string[],
 *   sourceHierarchy?: unknown, viewport?: Viewport | null, shortCitation?: string, fullCitation?: string, relatedRecords?: unknown,
 *   duplicateCount?: number, license?: unknown, approval?: Approval | null, publicationStatus?: string, proposedBrowsePath?: string,
 *   variantOf?: { id?: string } | null, parentId?: string, parentTitle?: string, relationship?: string,
 *   availability?: unknown, parentSlug?: string, dateDisplay?: string, temporalCoverage?: string, archiveItemUrl?: string,
 *   facts?: { label: string, value: string }[], permission?: string | null,
 *   civgraphMap?: { held: 'yes' | 'unsure' | 'no', by?: string, maps?: string[] }
 * }} RawExternalSource
 * @typedef {{
 *   id?: string, slug?: string, key?: string, type?: string, title?: string, subtitle?: string, category?: string, date?: unknown,
 *   provider?: unknown[], description?: string | undefined, url?: string, originalUrl?: string | null, thumbnail?: Thumbnail | null, references?: Reference[],
 *   downloads?: import('../../lib/browse-links.mjs').BrowseLink[],
 *   keywords?: unknown[], sourceItems?: SourceItem[], status?: string, statusChips?: unknown[], sourceHierarchy?: unknown[],
 *   viewport?: Viewport | null, shortCitation?: string, fullCitation?: string, relatedRecords?: unknown[], duplicateCount?: number,
 *   license?: unknown, approval?: Approval | null, publicationStatus?: string, proposedBrowsePath?: string, variantOf?: { id?: string } | null,
 *   parentId?: string, parentTitle?: string, relationship?: string, sourceMapId?: string, interactiveUrl?: string, browseUrl?: string,
 *   previousSlugs?: unknown[], alreadyOnSiteEnrichments?: unknown[], mergedFrom?: object[], parentSlug?: string, dateDisplay?: string,
 *   temporalCoverage?: string, archiveItemUrl?: string, facts?: unknown[], permission?: string
 * }} SourceRecord
 */
/**
 * The register of interests (data/database/ni-register-interests.json and its shards).
 * @typedef {{ category?: string, interestText?: string, isNone?: boolean }} RegisterInterestEntry
 * @typedef {{ sourceUrl?: string, sourceTitle?: string, sourceKind?: string }} RegisterSourceRef
 * @typedef {{
 *   id?: string, slug?: string, previousSlugs?: string[], title?: string, recordKind?: string, memberName?: string, memberType?: string, electedBody?: string,
 *   chamber?: string, jurisdiction?: string, constituency?: string, constituencies?: string[], parties?: string[],
 *   date?: string, latestDeclaration?: string, earliestDeclaration?: string, editionDate?: string, startDate?: string,
 *   dateStart?: string, dateEnd?: string, category?: string, categories?: string[], categoryCount?: number,
 *   interests?: RegisterInterestEntry[], interestCount?: number, nonNilInterestCount?: number, hasNilInterests?: boolean, isNone?: boolean,
 *   interestSummary?: string, interestText?: string, description?: string, provider?: unknown, keywords?: unknown,
 *   sourceRefs?: RegisterSourceRef[], sourceUrls?: string[], sourceTitles?: string[], sourceKinds?: string[],
 *   sourceUrl?: string, sourceTitle?: string, sourceKind?: string, sourceCount?: number, duplicateSourceRowCount?: number,
 *   sourceRecordId?: string, publicWhipId?: string, references?: RawReferences,
 *   extractionMethod?: string, extractionConfidence?: unknown, detailUrl?: string
 * }} RawRegisterInterest
 * @typedef {{ path?: string, url?: string }} RegisterShard
 * @typedef {{ interests?: RawRegisterInterest[], items?: RawRegisterInterest[], browseShards?: RegisterShard[], canonicalShards?: RegisterShard[], shards?: RegisterShard[] }} RegisterInterestsFile
 */
/**
 * Parties (data/elections-source/data/party-ids.json, the curated registry and the folds).
 * @typedef {{ party_id?: string, canonical_name?: string, observed_names?: string[], known_aliases?: string[],
 *   occurrence_count?: number, file_count?: number, colour?: string, color?: string }} PartyIdRecord
 * @typedef {{ party_ids?: PartyIdRecord[], aliases?: Record<string, string> }} PartyIdsFile
 * @typedef {{ id: string, name?: string, shortName?: string, aliases?: (string | { string?: string } | null)[] }} RegistryParty
 * @typedef {import('@civgraph/registries/party-resolver.mjs').PartyFold} PartyFold
 * @typedef {import('@civgraph/registries/party-resolver.mjs').PartyFolds} PartyFolds
 */
/**
 * The History of Parliament page a person's record cites (loadHopPages).
 * @typedef {{ url?: string, volume?: string, title?: string, edition?: string, heading?: string, member?: string,
 *   born?: string, died?: string, seats?: { constituency: string, dates?: unknown, key: string }[] }} HopPage
 * @typedef {{ volume: string, url: string, heading: string, path: string, born?: string, died?: string,
 *   seats?: { constituency: string, dates?: unknown, from?: string }[] }} HopMember
 * @typedef {{ v: { title?: string, editor?: string, publisher?: string, year?: string | number },
 *   r: { body: string, from: string, to: string, section: string } }} BibliographyRule
 * @typedef {{ slug?: string, id?: unknown, key?: unknown, title?: unknown }} Keyed
 */
/**
 * The records the builders below return.
 * @typedef {ReturnType<typeof import('./maps.mjs').buildMaps>[number]} MapRecord
 * @typedef {ReturnType<typeof import('./parties.mjs').buildParties>['parties'][number]} PartyItem
 * @typedef {ReturnType<typeof import('./persons.mjs').buildPersons>['persons'][number]} PersonItem
 * @typedef {ReturnType<typeof import('./register-interests.mjs').buildRegisterInterests>[number] & { personSlug?: string }} RegisterInterestRecord
 */

export {};
