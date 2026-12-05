// The semantic graph build's shared JSDoc types (moved verbatim from build-semantic-graph.mjs).
/**
 * The graph this builds (scripts/check/rules/semantic-graph.mjs validates it): entities, and
 * statements about them (subject, property, value, qualifiers, references).
 * @typedef {{ type: 'entity', id: string, label?: string | undefined }} EntityValue  a link to an entity; its own label (a full date) is shown in place of the entity's (the date's month or year)
 * @typedef {{ type: 'string' | 'date' | 'url', value: string, id?: undefined, label?: undefined }} TextValue
 * @typedef {{ type: 'boolean', value: boolean, id?: undefined, label?: undefined }} BooleanValue
 * @typedef {{ type: 'number', value: number, id?: undefined, label?: undefined }} NumberValue
 * @typedef {EntityValue | TextValue | BooleanValue | NumberValue} GraphValue
 * @typedef {{ propertyId: string, value: GraphValue }} Qualifier
 * @typedef {{ id: string, label: string, description?: string, valueType?: string }} RegistryEntry  an entity type or property of data/database/graph-*.json
 */
/**
 * @typedef {object} GraphReference  a statement's citation; compactObject has dropped its empty fields
 * @property {string} [sourceId]  the source entity (an original-source citation has none: it carries its title, kind and URL)
 * @property {string | undefined} [sourceTitle]
 * @property {string | undefined} [sourceKind]
 * @property {string | undefined} [sourceUrl]
 * @property {string} [sourceRecordId]
 * @property {string | undefined} [sourceRowId]
 * @property {string} [date]
 * @property {string} [earliestDeclaration]
 * @property {string} [latestDeclaration]
 * @property {string} [extractionMethod]
 * @property {string} [extractionConfidence]
 * @property {string[] | undefined} [sourceExtractIds]
 * @property {string | number} [sourcePageStart]
 * @property {string | number} [sourcePageEnd]
 */
/**
 * @typedef {object} GraphEntity  compactObject has dropped its empty fields
 * @property {string} id
 * @property {string} label
 * @property {string} [description]
 * @property {string} kind  'entity', or 'entity-type' for the registry's types
 * @property {string} [browseType]
 * @property {string} [browseSlug]
 * @property {string} [browseUrl]
 * @property {string} [sourceUrl]
 * @property {Record<string, unknown>} [attributes]
 * @property {string[]} typeIds
 */
/**
 * @typedef {object} EntityInput  what addEntity is given: a new entity's fields, or more for an existing one
 * @property {string[]} [typeIds]
 * @property {string} [label]
 * @property {string | undefined} [description]
 * @property {string} [kind]
 * @property {string | undefined} [browseType]
 * @property {string | undefined} [browseSlug]
 * @property {string | undefined} [browseUrl]
 * @property {string | undefined} [sourceUrl]
 * @property {Record<string, unknown>} [attributes]
 */
/**
 * @typedef {object} GraphStatement  compactObject has dropped its empty fields
 * @property {string} id  cg:statement:<a hash of subject, property, value and qualifiers>
 * @property {string} subjectId
 * @property {string} propertyId
 * @property {GraphValue} value
 * @property {Qualifier[]} [qualifiers]
 * @property {GraphReference[]} [references]
 * @property {string} rank
 */
/**
 * @typedef {object} StatementInput  what addStatement is given; one without a subject, property or value is not added
 * @property {string | null | undefined} subjectId
 * @property {string} propertyId
 * @property {GraphValue | null} value
 * @property {(Qualifier | null)[]} [qualifiers]
 * @property {(GraphReference | null)[] | undefined} [references]
 * @property {string} [rank]
 */
/**
 * The Browse records this reads (data/browse, from build-browse-indexes.mjs), as far as it reads them.
 * @typedef {{ slug?: string, id?: string, key?: string, title?: string, name?: string }} BrowseKeys  the fields a record's Browse mapping keys come from
 * @typedef {{ label?: string, url?: string, href?: string, path?: string, name?: string, title?: string, type?: string, format?: string }} FileLink  a source file or download
 * @typedef {{ label?: string, title?: string, source?: string, role?: string, url?: string }} BrowseReference  an external reference
 * @typedef {string | { name?: string, title?: string }} NameOrRef
 * @typedef {{ key?: string, id?: string, title?: string, date?: string, body?: string, constituency?: string, party?: string, status?: string, elected?: boolean, firstPrefs?: number }} ElectionRef  an election as a person or feature group names it
 * @typedef {{ key?: string | undefined, name?: string | undefined, title?: string, resultName?: string, resultKind?: string, browseUrl?: string, createdFrom?: string }} ContestInput  a contest of an election (contestInputsForElection)
 * @typedef {{ party?: string, name?: string, label?: string, stood?: number, seats?: number, votes?: number, share?: number }} PartySummaryRow
 * @typedef {{ title?: string, edition?: string, volume?: string, url?: string }} HopPage  a History of Parliament biography page
 * @typedef {{ title?: string, host?: string, url?: string | null, archiveUrl?: string | null, urlDead?: boolean, kind?: string }} Citation  an original source of a contest's result (election-provenance.json; urlDead and archiveUrl from the link review, packages/core/src/link-health.mjs)
 */
/**
 * @typedef {object} SourceRecord  a Browse source, its detail row merged in
 * @property {string} [id]
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string} [subtitle]
 * @property {string} [description]
 * @property {string} [browseUrl]
 * @property {string} [detailUrl]
 * @property {string} [url]
 * @property {string} [category]
 * @property {string | string[]} [provider]
 * @property {string} [publicationStatus]
 * @property {string | number} [date]
 * @property {number} [referenceCount]
 * @property {number} [downloadCount]
 * @property {FileLink[]} [downloads]
 * @property {BrowseReference[]} [references]
 */
/**
 * @typedef {object} MapRecord  a Browse map
 * @property {string} [id]
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string} [subtitle]
 * @property {string} [description]
 * @property {string} [browseUrl]
 * @property {string} [category]
 * @property {string} [categoryId]
 * @property {string} [group]
 * @property {string | number} [date]
 * @property {number[]} [years]
 * @property {string | string[]} [provider]
 * @property {string} [status]
 * @property {boolean} [loadable]
 * @property {string} [labelProperty]
 * @property {string} [sourceMapId]
 * @property {string} [layerId]
 * @property {string} [parentCard]
 * @property {string} [interactiveUrl]
 * @property {FileLink[]} [sourceFiles]
 * @property {FileLink[]} [downloads]
 * @property {BrowseReference[]} [references]
 */
/**
 * @typedef {object} FeatureGroupRecord  a Browse feature group (features.json)
 * @property {string} [id]
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string} [description]
 * @property {string} [browseUrl]
 * @property {string} [category]
 * @property {string} [group]
 * @property {number} [featureCount]
 * @property {string} [sourceMapId]
 * @property {string} [mapId]
 * @property {string} [sourceFile]
 * @property {string} [spatialIndexUrl]
 * @property {number} [relatedElectionCount]
 * @property {ElectionRef[]} [relatedElections]
 * @property {{ name?: string, label?: string, bbox?: number[] }[]} [sampleFeatures]
 */
/**
 * @typedef {object} PartyRecord  a Browse party
 * @property {string} [id]
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string} [canonicalName]
 * @property {string} [subtitle]
 * @property {string} [browseUrl]
 * @property {number} [firstYear]
 * @property {number} [lastYear]
 * @property {number} [occurrenceCount]
 * @property {number} [fileCount]
 * @property {number} [relatedElectionCount]
 * @property {string} [colour]
 * @property {string[]} [observedNames]
 */
/**
 * @typedef {object} ElectionRecord  a Browse election, or one of its contests (entryKind)
 * @property {string} [id]
 * @property {string} [key]
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string} [subtitle]
 * @property {string} [description]
 * @property {string} [browseUrl]
 * @property {string} [entryKind]
 * @property {string} [body]
 * @property {string} [date]
 * @property {number} [year]
 * @property {string} [category]
 * @property {string} [contestType]
 * @property {string} [kind]
 * @property {string} [votingSystem]
 * @property {string} [contestStatus]
 * @property {number} [totalConstituencies]
 * @property {number} [unmatchedCount]
 * @property {string[]} [constituencies]
 * @property {ContestInput[]} [resultEntries]
 * @property {PartySummaryRow[]} [partySummary]
 * @property {string} [parentElectionKey]  a contest's election
 * @property {string} [constituency]
 * @property {string} [resultName]
 * @property {string} [sourceResultName]
 * @property {{ sourceFile?: string }} [resultMetadata]
 * @property {string} [sourceFile]
 */
/**
 * @typedef {object} PersonRecord  a Browse person
 * @property {string} [id]
 * @property {string} [slug]
 * @property {string} [name]
 * @property {string} [title]
 * @property {string} [subtitle]
 * @property {string} [browseUrl]
 * @property {number} [firstYear]
 * @property {number} [lastYear]
 * @property {number} [relatedElectionCount]
 * @property {{ stood?: number, elected?: number, firstPrefs?: number }} [totals]
 * @property {{ name?: string, title?: string }[]} [parties]
 * @property {{ name?: string }[]} [constituencies]
 * @property {ElectionRef[]} [elections]
 * @property {HopPage[]} [historyOfParliament]
 * @property {{ constituency?: string, dates?: string, source?: string }[]} [seatsHeld]
 * @property {string} [born]
 * @property {string} [died]
 * @property {string} [wikidata]
 */
/**
 * @typedef {object} RegisterSourceRef  a register-of-interests row's source
 * @property {string} [sourceTitle]
 * @property {string} [sourceKind]
 * @property {string} [sourceRecordId]
 * @property {string} [sourceRowId]
 * @property {string} [sourceUrl]
 * @property {string} [date]
 * @property {string} [editionDate]
 * @property {string} [earliestDeclaration]
 * @property {string} [latestDeclaration]
 * @property {string} [extractionMethod]
 * @property {string} [extractionConfidence]
 * @property {string[]} [sourceExtractIds]
 */
/**
 * @typedef {object} RegisterInterest  one declared interest of a register record
 * @property {string} [id]
 * @property {string} [category]
 * @property {string} [interestText]
 * @property {string} [interestSummary]
 * @property {boolean} [isNone]
 * @property {number} [sourceCount]
 * @property {number} [duplicateSourceRowCount]
 * @property {string} [extractionConfidence]
 * @property {RegisterSourceRef[]} [sourceRefs]
 */
/**
 * @typedef {object} RegisterRecord  a Browse register-of-interests record, its detail row merged in
 * @property {string} [id]
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string} [description]
 * @property {string} [browseUrl]
 * @property {string} [detailUrl]
 * @property {string} [recordKind]
 * @property {string} [memberName]
 * @property {string} [memberType]
 * @property {string} [electedBody]
 * @property {string} [chamber]
 * @property {string} [jurisdiction]
 * @property {string} [constituency]
 * @property {NameOrRef[]} [constituencies]
 * @property {string[]} [parties]
 * @property {string} [date]
 * @property {string} [dateStart]
 * @property {string} [dateEnd]
 * @property {number} [interestCount]
 * @property {number} [nonNilInterestCount]
 * @property {number} [sourceCount]
 * @property {string[]} [sourceKinds]
 * @property {string} [interestSummary]
 * @property {RegisterSourceRef[]} [sourceRefs]
 * @property {RegisterInterest[]} [interests]
 */
/**
 * The indexes this writes.
 * @typedef {{ name: string, url: string, count: number, bytes: number, uncompressedBytes?: number }} ShardRef  one shard file of a sharded list
 * @typedef {{ slug: string, label?: string, typeIds?: string[], typeLabels?: string[], browseType?: string, browseSlug?: string, browseUrl?: string }} SlugSummary  an entity's entry in the slug index
 * @typedef {SlugSummary & { entityId: string, description?: string, searchHints?: string[] }} EntitySummary
 * @typedef {{ entityId: string, slug?: string, label?: string, types?: string[], browseType?: string, browseSlug?: string, searchHints?: string[] }} SearchEntry
 * @typedef {{ statementId?: string, subjectId?: string, subjectSlug?: string, subjectLabel?: string, subjectTypeLabels?: string[], propertyId?: string, propertyLabel?: string, sourceKind?: string | undefined, sourceRowId?: string | undefined, date?: string }} Relation  a statement pointing at an entity (as its value, or citing it)
 * @typedef {Awaited<ReturnType<typeof import('./indexes.mjs').writeRelatedIndex>>} RelatedIndex
 */

export {};
