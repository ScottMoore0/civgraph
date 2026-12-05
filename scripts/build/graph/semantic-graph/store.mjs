// The graph being built: its entities, statements and lookup maps, and the functions that add to them.
import path from 'node:path';
import { makeEntityId, shortHash, slugify } from '../../../lib/graph-entity-id.mjs';
import { PROVENANCE_FILE } from '@civgraph/loader/paths.mjs';
import { readProvenance } from '@civgraph/loader/election-provenance.mjs';
import { citationLinkOrder } from '@civgraph/core/link-health.mjs';
import { ROOT_DIR, TYPE, PROP, MONTH_NAMES, ORIGINAL_SOURCE_LIMIT } from './context.mjs';
import { parseDateParts, urlValue, isLikelyUrl, inferFileName, inferFormat, canonicalBody, canonicalOffice, statementSemanticKey, entityValue, stringValue, dateValue, mergeReferences, compactObject, normalizeArray, unique, cleanText, normalizeKey, normalizePersonName, normalizePartyName } from './records.mjs';
/** @typedef {import('./types.mjs').Qualifier} Qualifier */
/** @typedef {import('./types.mjs').GraphReference} GraphReference */
/** @typedef {import('./types.mjs').GraphEntity} GraphEntity */
/** @typedef {import('./types.mjs').EntityInput} EntityInput */
/** @typedef {import('./types.mjs').GraphStatement} GraphStatement */
/** @typedef {import('./types.mjs').StatementInput} StatementInput */
/** @typedef {import('./types.mjs').BrowseKeys} BrowseKeys */
/** @typedef {import('./types.mjs').FileLink} FileLink */
/** @typedef {import('./types.mjs').BrowseReference} BrowseReference */
/** @typedef {import('./types.mjs').ElectionRef} ElectionRef */
/** @typedef {import('./types.mjs').ContestInput} ContestInput */
/** @typedef {import('./types.mjs').Citation} Citation */
/** @typedef {import('./types.mjs').ElectionRecord} ElectionRecord */
/** @typedef {import('./types.mjs').RegisterSourceRef} RegisterSourceRef */

/** @type {Map<string | undefined, GraphEntity>} id -> entity; also asked about a reference's sourceId, which an original-source reference lacks */
export const entities = new Map();
/** @type {Map<string, GraphStatement>} */
export const statements = new Map();
/** @type {Record<string, string>} "<Browse type>:<key>" -> entity id */
export const browseRecordToEntity = {};
/** @type {Map<string, string>} */
export const personByNormalizedName = new Map();
/** @type {Map<string, string>} */
const partyByNormalizedName = new Map();
/** @type {Map<string, string>} */
export const electionByKey = new Map();
/** @type {Map<string, string>} */
const contestByKey = new Map();
/** @type {Map<string, string>} */
export const sourceByRecordKey = new Map();
/** @type {Map<string, string>} */
const providerByName = new Map();
/** @type {Map<string, string>} */
const sourceFileByUrl = new Map();
/** @type {Map<string, string>} */
export const mapLayerByKey = new Map();
// The original sources of each contest's result (data/database/election-provenance.json, by the
// contest file's path) and of each election (its contests' sources, most cited first); a contest
// as a person's candidacy names it (electionKey|constituency) -> its file. QA H5, 11 Nov 2026:
// facts about elections, contests and candidacies cite these first and Civgraph's own Browse
// index only after them, as the place they were compiled.
/** @type {Map<string, Citation[]>} */
const contestSourcesByFile = new Map();
/** @type {Map<string, string>} */
export const contestFileByElectionContest = new Map();
/** @type {Map<string, string>} */
const mapCategoryByName = new Map();
/** @type {Map<string, string>} */
const dateYearByYear = new Map();
/** @type {Map<string, string>} */
const dateMonthByKey = new Map();

export function addNameStatementsForEntities() {
  for (const entity of entities.values()) {
    if (!entity.label) continue;
    addStatement({
      subjectId: entity.id,
      propertyId: PROP.name,
      value: stringValue(entity.label)
    });
  }
}

/**
 * @param {string} id
 * @param {EntityInput} [input]
 */
export function addEntity(id, input = {}) {
  if (!id) throw new Error('Entity id is required.');
  const existing = entities.get(id);
  const typeIds = normalizeArray(input.typeIds).filter(Boolean);
  if (existing) {
    existing.typeIds = unique([...(existing.typeIds || []), ...typeIds]);
    for (const key of /** @type {const} */ (['label', 'description', 'browseType', 'browseSlug', 'browseUrl', 'sourceUrl', 'kind'])) {
      // set: the condition has just tested it
      if (!existing[key] && input[key]) existing[key] = /** @type {string} */ (input[key]);
    }
    existing.attributes = compactObject({ ...(existing.attributes || {}), ...(input.attributes || {}) });
  } else {
    // id, label and kind are never empty, so compactObject keeps them; typeIds is set on the next line
    const entity = /** @type {GraphEntity} */ (compactObject({
      id,
      label: input.label || id,
      description: input.description || '',
      kind: input.kind || 'entity',
      browseType: input.browseType,
      browseSlug: input.browseSlug,
      browseUrl: input.browseUrl,
      sourceUrl: input.sourceUrl,
      attributes: compactObject(input.attributes || {})
    }));
    entity.typeIds = unique(typeIds);
    entities.set(id, entity);
  }
  const entity = entities.get(id);
  for (const typeId of typeIds) {
    addStatement({
      subjectId: id,
      propertyId: PROP.instanceOf,
      value: entityValue(typeId)
    });
  }
  return entity;
}

/**
 * @param {StatementInput} input
 * @returns {GraphStatement | null}
 */
export function addStatement(input) {
  if (!input.subjectId || !input.propertyId || !input.value) return null;
  // the filters dropped the nulls
  const qualifiers = /** @type {Qualifier[]} */ (normalizeArray(input.qualifiers).filter((item) => item?.propertyId && item?.value));
  const references = /** @type {GraphReference[]} */ (normalizeArray(input.references).filter(Boolean));
  const key = statementSemanticKey(input.subjectId, input.propertyId, input.value, qualifiers);
  const id = `cg:statement:${shortHash(key, 20)}`;
  const existing = statements.get(id);
  if (existing) {
    existing.references = mergeReferences(existing.references, references);
    return existing;
  }
  // id, subject, property and value were tested above and rank defaults, so compactObject keeps them
  const statement = /** @type {GraphStatement} */ (compactObject({
    id,
    subjectId: input.subjectId,
    propertyId: input.propertyId,
    value: input.value,
    qualifiers,
    references,
    rank: input.rank || 'normal'
  }));
  statements.set(id, statement);
  return statement;
}

/**
 * @param {unknown} name
 * @param {{ constituency?: string | undefined, partyLabels?: string[] | undefined, body?: string | undefined }} [context]
 */
export function getPersonEntity(name, context = {}) {
  const label = cleanText(name) || 'Unnamed person';
  const normalized = normalizePersonName(label);
  const existingId = normalized ? personByNormalizedName.get(normalized) : null;
  if (existingId) return existingId;
  const id = makeEntityId('person', label);
  addEntity(id, {
    typeIds: [TYPE.person],
    label,
    description: context.body ? `${context.body}${context.constituency ? ` / ${context.constituency}` : ''}` : '',
    attributes: compactObject({
      constituency: context.constituency,
      partyLabels: normalizeArray(context.partyLabels),
      createdFrom: 'register-interest-record'
    })
  });
  if (normalized) personByNormalizedName.set(normalized, id);
  return id;
}

/** @param {unknown} label */
export function getPartyEntity(label) {
  const partyLabel = cleanText(label) || 'Unknown party / label';
  const normalized = normalizePartyName(partyLabel);
  const existingId = normalized ? partyByNormalizedName.get(normalized) : null;
  if (existingId) return existingId;
  const id = makeEntityId('party', partyLabel);
  addEntity(id, {
    typeIds: [TYPE.party],
    label: partyLabel,
    attributes: {
      createdFrom: 'observed-party-label'
    }
  });
  addPartyAliases(id, [partyLabel]);
  return id;
}

/** @param {unknown} label */
export function getBodyEntity(label) {
  const body = canonicalBody(label);
  const id = makeEntityId('body', body.slug);
  addEntity(id, {
    typeIds: [TYPE.body],
    label: body.label,
    description: body.description,
    attributes: compactObject({
      jurisdiction: body.jurisdiction
    })
  });
  if (body.jurisdiction) addStatement({
    subjectId: id,
    propertyId: PROP.jurisdiction,
    value: stringValue(body.jurisdiction)
  });
  return id;
}

/** @param {unknown} label */
export function getOfficeEntity(label) {
  const raw = cleanText(label);
  const office = canonicalOffice(raw);
  const id = makeEntityId('office', office.slug);
  addEntity(id, {
    typeIds: [TYPE.office],
    label: office.label,
    description: office.description,
    attributes: compactObject({
      shortLabel: office.shortLabel
    })
  });
  return id;
}

/** @param {ElectionRef} election */
export function getElectionEntity(election) {
  const candidates = [
    election?.key,
    election?.id,
    election?.title && election?.date ? `${election.title}|${election.date}` : null
  ].filter(Boolean).map(normalizeKey);
  for (const key of candidates) {
    const existingId = electionByKey.get(key);
    if (existingId) return existingId;
  }
  const id = makeEntityId('election', election?.key || `${election?.title || 'election'}:${election?.date || ''}`);
  addEntity(id, {
    typeIds: [TYPE.election],
    label: election?.title || election?.key || 'Election',
    description: election?.date || '',
    browseType: 'elections',
    browseSlug: slugify(election?.key || election?.title || id),
    attributes: compactObject({
      key: election?.key,
      date: election?.date,
      createdFrom: 'person-election-appearance'
    })
  });
  if (election?.key) electionByKey.set(normalizeKey(election.key), id);
  return id;
}

/** @param {{ election: ElectionRef, contest: ContestInput }} input */
export function getContestEntity({ election, contest }) {
  const electionKey = election?.key || election?.id || election?.title || 'election';
  const contestName = cleanText(contest?.resultName || contest?.name || contest?.title || contest?.key || 'contest');
  const contestKey = normalizeKey(`${electionKey}::${contest?.key || contestName}`);
  const existingId = contestByKey.get(contestKey);
  if (existingId) return existingId;
  const id = makeEntityId('contest', `${electionKey}::${contest?.key || contestName}`);
  addEntity(id, {
    typeIds: [TYPE.contest],
    label: contestName || 'Election contest',
    description: election?.title ? `${contestName} - ${election.title}` : '',
    browseType: contest?.browseUrl ? 'elections' : undefined,
    browseSlug: contest?.browseUrl ? (String(contest.browseUrl).split('/').pop() || undefined) : undefined,
    browseUrl: contest?.browseUrl,
    attributes: compactObject({
      electionKey,
      electionTitle: election?.title,
      date: election?.date,
      resultKind: contest?.resultKind,
      constituency: contestName,
      createdFrom: contest?.createdFrom || 'election-result-entry'
    })
  });
  contestByKey.set(contestKey, id);
  if (election?.key) contestByKey.set(normalizeKey(`${election.key}::${contestName}`), id);
  if (election?.title && election?.date) contestByKey.set(normalizeKey(`${election.title}|${election.date}::${contestName}`), id);
  return id;
}

/** @param {ElectionRecord} item */
export function contestInputsForElection(item) {
  const rows = [];
  for (const entry of item.resultEntries || []) {
    rows.push({
      key: entry.key,
      name: entry.resultName || entry.title || entry.key,
      title: entry.title,
      resultKind: entry.resultKind,
      browseUrl: entry.browseUrl
    });
  }
  if (!rows.length) {
    for (const name of normalizeArray(item.constituencies)) {
      rows.push({
        key: name,
        name,
        resultKind: 'constituency-result',
        createdFrom: 'election-constituency-list'
      });
    }
  }
  const byName = new Map();
  for (const row of rows) {
    const key = normalizeKey(row.key || row.name);
    if (key && !byName.has(key)) byName.set(key, row);
  }
  return [...byName.values()];
}

/**
 * The contest file a Browse contest item was built from, relative to data/elections-source/data/
 * elections/ as the provenance file names it; '' for anything else.
 * @param {ElectionRecord} item
 */
export function contestSourceFile(item) {
  const file = String(item?.resultMetadata?.sourceFile || item?.sourceFile || '');
  return file.replace(/^data\/elections-source\/data\/elections\//, '');
}

/** The election provenance's contests (packages/loader/src/election-provenance.mjs), by file: each contest's citations. */
export async function loadContestProvenance() {
  let doc = null;
  try { doc = readProvenance(); } catch { /* unreadable: as if not built */ }
  if (!doc) {
    console.warn(`  ${path.relative(ROOT_DIR, PROVENANCE_FILE)} not found: election facts cite only the Browse index.`);
    return;
  }
  for (const contest of normalizeArray(doc?.contests)) {
    // A contest's file is its path and its sources' fields are strings (election-provenance.json).
    if (contest?.['file'] && normalizeArray(contest.sources).length) contestSourcesByFile.set(/** @type {string} */ (contest['file']), /** @type {Citation[]} */ (normalizeArray(contest.sources)));
  }
}

/**
 * References to the original sources of some contests' results: each distinct citation once,
 * the most cited first, at most ORIGINAL_SOURCE_LIMIT. A citation is not made a source entity
 * (there are tens of thousands of distinct newspaper pages): the reference carries its title,
 * kind and URL itself.
 * @param {string[]} files
 */
export function originalSourceReferences(files) {
  /** @type {Map<string, { citation: Citation, title: string, n: number }>} */
  const counts = new Map();
  for (const file of files) {
    for (const citation of contestSourcesByFile.get(file) || []) {
      const title = cleanText(citation.title || '') || cleanText(citation.host || '') || cleanText(citation.url || '');
      if (!title) continue;
      const key = `${title}|${citation.url || ''}`;
      const row = counts.get(key) || { citation, title, n: 0 };
      row.n += 1;
      counts.set(key, row);
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.n - a.n || a.title.localeCompare(b.title))
    .slice(0, ORIGINAL_SOURCE_LIMIT)
    .map(({ citation, title }) => compactObject({
      sourceTitle: title,
      sourceKind: citation.kind || 'election-result-source',
      // A dead original links its archived copy (Civgraph's mirror or an Internet Archive
      // capture) and, with none, no address at all: the pages' rule (citationLinkOrder).
      sourceUrl: citationLinkOrder(citation).main || undefined
    }));
}

/**
 * @param {string} key
 * @param {string} title
 * @param {string} sourceKind
 */
export function addSyntheticSource(key, title, sourceKind) {
  const id = makeEntityId('source', key);
  addEntity(id, {
    typeIds: [TYPE.source],
    label: title,
    attributes: {
      sourceKind,
      generated: true
    }
  });
  addStatement({
    subjectId: id,
    propertyId: PROP.sourceKind,
    value: stringValue(sourceKind)
  });
  sourceByRecordKey.set(normalizeKey(key), id);
  return id;
}

/**
 * @param {RegisterSourceRef | null | undefined} sourceRef
 * @param {{ rowLevel?: boolean }} [options]  rowLevel: false leaves out the row's own ids
 */
export function registerReference(sourceRef, options = {}) {
  if (!sourceRef) return null;
  const rowLevel = options.rowLevel !== false;
  const sourceId = getSourceEntityFromReference(sourceRef);
  return compactObject({
    sourceId,
    sourceTitle: sourceRef.sourceTitle,
    sourceKind: sourceRef.sourceKind,
    sourceRecordId: sourceRef.sourceRecordId,
    sourceRowId: rowLevel ? sourceRef.sourceRowId : undefined,
    sourceUrl: sourceRef.sourceUrl,
    date: sourceRef.date || sourceRef.editionDate,
    earliestDeclaration: sourceRef.earliestDeclaration,
    latestDeclaration: sourceRef.latestDeclaration,
    extractionMethod: sourceRef.extractionMethod,
    extractionConfidence: sourceRef.extractionConfidence,
    sourceExtractIds: rowLevel ? sourceRef.sourceExtractIds : undefined
  });
}

/** @param {RegisterSourceRef} ref */
function getSourceEntityFromReference(ref) {
  const sourceKey = ref.sourceTitle || ref.sourceKind || ref.sourceUrl || ref.sourceRecordId || 'unknown-register-source';
  const keys = [
    ref.sourceTitle,
    ref.sourceKind,
    ref.sourceUrl,
    sourceKey
  ].filter(Boolean).map(normalizeKey);
  for (const key of keys) {
    const existingId = sourceByRecordKey.get(key);
    if (existingId) return existingId;
  }
  const id = makeEntityId('source', sourceKey);
  addEntity(id, {
    typeIds: [TYPE.source],
    label: ref.sourceTitle || ref.sourceKind || ref.sourceRecordId || 'Register source',
    sourceUrl: ref.sourceUrl,
    attributes: compactObject({
      sourceKind: ref.sourceKind,
      sourceRecordId: ref.sourceRecordId,
      createdFrom: 'register-interest-reference'
    })
  });
  if (ref.sourceKind) addStatement({
    subjectId: id,
    propertyId: PROP.sourceKind,
    value: stringValue(ref.sourceKind)
  });
  for (const key of keys) sourceByRecordKey.set(key, id);
  return id;
}

/**
 * @param {BrowseReference} reference
 * @param {{ sourceKind?: string }} [options]
 */
export function getGenericSourceEntity(reference, options = {}) {
  const label = cleanText(reference.label || reference.title || reference.source || reference.url || 'External source');
  const sourceKey = reference.url || label;
  const existingId = sourceByRecordKey.get(normalizeKey(sourceKey));
  if (existingId) return existingId;
  const id = makeEntityId('source', `${label}-${shortHash(sourceKey, 12)}`);
  addEntity(id, {
    typeIds: [TYPE.source],
    label,
    sourceUrl: reference.url,
    attributes: compactObject({
      sourceKind: options.sourceKind || reference.role || reference.source,
      role: reference.role,
      createdFrom: 'external-reference'
    })
  });
  if (reference.url) addStatement({
    subjectId: id,
    propertyId: PROP.url,
    value: urlValue(reference.url)
  });
  if (options.sourceKind || reference.role || reference.source) addStatement({
    subjectId: id,
    propertyId: PROP.sourceKind,
    value: stringValue(options.sourceKind || reference.role || reference.source)
  });
  sourceByRecordKey.set(normalizeKey(sourceKey), id);
  sourceByRecordKey.set(normalizeKey(label), id);
  return id;
}

/** @param {unknown} value */
export function getProviderEntity(value) {
  const label = cleanText(value);
  if (!label) return makeEntityId('provider', 'unknown-provider');
  const normalized = normalizeKey(label);
  const existingId = providerByName.get(normalized);
  if (existingId) return existingId;
  const id = makeEntityId('provider', label);
  addEntity(id, {
    typeIds: [TYPE.provider],
    label,
    attributes: {
      createdFrom: 'provider-label'
    }
  });
  providerByName.set(normalized, id);
  return id;
}

/** @param {unknown} value */
export function getMapCategoryEntity(value) {
  const label = cleanText(value);
  if (!label) return null;
  const normalized = normalizeKey(label);
  const existingId = mapCategoryByName.get(normalized);
  if (existingId) return existingId;
  const id = makeEntityId('map-category', label);
  addEntity(id, {
    typeIds: [TYPE.mapCategory],
    label,
    description: `Map category: ${label}`,
    attributes: { createdFrom: 'map-category-label' }
  });
  mapCategoryByName.set(normalized, id);
  return id;
}

/** @param {string} year */
function getDateYearEntity(year) {
  if (!year) return null;
  const existingId = dateYearByYear.get(year);
  if (existingId) return existingId;
  const id = makeEntityId('date-year', year);
  addEntity(id, {
    typeIds: [TYPE.dateYear],
    label: year,
    description: `Entities dated ${year}`,
    attributes: { createdFrom: 'date-year', year }
  });
  dateYearByYear.set(year, id);
  return id;
}

/**
 * @param {string} year
 * @param {string} month
 */
function getDateMonthEntity(year, month) {
  if (!year || !month) return null;
  const key = `${year}-${month}`;
  const existingId = dateMonthByKey.get(key);
  if (existingId) return existingId;
  const id = makeEntityId('date-month', key);
  const label = `${MONTH_NAMES[Number(month)] || month} ${year}`;
  addEntity(id, {
    typeIds: [TYPE.dateMonth],
    label,
    description: `Entities dated ${label}`,
    attributes: { createdFrom: 'date-month', year, month }
  });
  dateMonthByKey.set(key, id);
  return id;
}

// Emit date statements that display the original date but link to a bucket
// entity at the date's precision: a month bucket when the date has a month
// (clicking lists everything in that month), otherwise the year bucket. When a
// month is present, also add a `year` statement so the year bucket still
// gathers every entity dated within that year.
/**
 * @param {string} subjectId
 * @param {unknown} dateText
 * @param {(GraphReference | null)[]} [references]
 */
export function addDateStatements(subjectId, dateText, references) {
  const { year, month } = parseDateParts(dateText);
  if (!year) {
    addStatement({ subjectId, propertyId: PROP.date, value: dateValue(dateText), references });
    return;
  }
  const label = cleanText(dateText) || year;
  // Both ids are set: year (and month) are, so neither getter returns null.
  if (month) {
    addStatement({ subjectId, propertyId: PROP.date, value: { type: 'entity', id: /** @type {string} */ (getDateMonthEntity(year, month)), label }, references });
    addStatement({ subjectId, propertyId: PROP.year, value: entityValue(getDateYearEntity(year)), references });
  } else {
    addStatement({ subjectId, propertyId: PROP.date, value: { type: 'entity', id: /** @type {string} */ (getDateYearEntity(year)), label }, references });
  }
}

/** @param {unknown} value */
export function getMapLayerEntityId(value) {
  const key = normalizeKey(value);
  if (!key) return null;
  const existingId = mapLayerByKey.get(key);
  if (existingId) return existingId;
  const id = makeEntityId('map-layer', value);
  addEntity(id, {
    typeIds: [TYPE.mapLayer],
    label: cleanText(value) || 'Map layer',
    attributes: {
      createdFrom: 'feature-source-map-reference'
    }
  });
  mapLayerByKey.set(key, id);
  return id;
}

/**
 * @param {FileLink} file
 * @param {{ parentLabel?: string | undefined, relationship?: string }} [context]
 */
export function getSourceFileEntity(file, context = {}) {
  const url = cleanText(file.url || file.href || file.path || '');
  const label = cleanText(file.label || file.name || file.title || inferFileName(url) || context.parentLabel || 'Source file');
  const key = url || `${context.parentLabel || ''}|${label}|${file.type || ''}`;
  const normalized = normalizeKey(key);
  const existingId = sourceFileByUrl.get(normalized);
  if (existingId) return existingId;
  const id = makeEntityId('source-file', `${label}-${shortHash(key, 12)}`);
  const format = file.type || file.format || inferFormat(url || label);
  addEntity(id, {
    typeIds: [TYPE.sourceFile],
    label,
    description: context.parentLabel ? `${label} for ${context.parentLabel}` : '',
    sourceUrl: url,
    attributes: compactObject({
      url,
      format,
      relationship: context.relationship,
      parentLabel: context.parentLabel
    })
  });
  if (url) addStatement({
    subjectId: id,
    propertyId: PROP.url,
    value: urlValue(url)
  });
  if (format) addStatement({
    subjectId: id,
    propertyId: PROP.fileFormat,
    value: stringValue(format)
  });
  sourceFileByUrl.set(normalized, id);
  if (url) sourceFileByUrl.set(normalizeKey(url), id);
  return id;
}

/** @param {FileLink | FileLink[] | null | undefined} downloads */
export function normalizeDownloadLinks(downloads) {
  const rows = normalizeArray(downloads);
  const links = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] || {};
    const next = rows[index + 1] || {};
    if (String(row.label || '').toLowerCase() === 'label' && String(next.label || '').toLowerCase() === 'file' && isLikelyUrl(next.url)) {
      links.push({
        label: cleanText(row.url || next.label || inferFileName(next.url) || next.url),
        url: next.url,
        type: inferFormat(row.url || next.url)
      });
      index += 1;
      continue;
    }
    if (isLikelyUrl(row.url)) {
      links.push({
        label: cleanText(row.label || row.name || inferFileName(row.url) || row.url),
        url: row.url,
        type: row.type || row.format || inferFormat(row.url)
      });
    }
  }
  const byUrl = new Map();
  for (const link of links) {
    const key = normalizeKey(link.url || link.label);
    if (key && !byUrl.has(key)) byUrl.set(key, link);
  }
  return [...byUrl.values()];
}

/** @param {RegisterSourceRef[]} sourceRefs */
export function summarizeRegisterReferences(sourceRefs) {
  const byKey = new Map();
  for (const sourceRef of normalizeArray(sourceRefs)) {
    const ref = registerReference(sourceRef, { rowLevel: false });
    if (!ref) continue;
    const key = JSON.stringify([
      ref.sourceId,
      ref.sourceTitle,
      ref.sourceKind,
      ref.date,
      ref.extractionMethod,
      ref.extractionConfidence
    ]);
    if (!byKey.has(key)) byKey.set(key, ref);
  }
  return [...byKey.values()].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), 'en')).slice(0, 25);
}

/** @param {string} sourceId */
export function browseReference(sourceId) {
  const entity = entities.get(sourceId);
  return compactObject({
    sourceId,
    sourceTitle: entity?.label,
    // a string: the sources this is given are addSyntheticSource's, whose attributes carry it
    sourceKind: /** @type {string | undefined} */ (entity?.attributes?.['sourceKind'])
  });
}

/**
 * @param {string} id
 * @param {unknown[]} aliases
 */
export function addPartyAliases(id, aliases) {
  for (const alias of normalizeArray(aliases)) {
    const normalized = normalizePartyName(alias);
    if (normalized && !partyByNormalizedName.has(normalized)) partyByNormalizedName.set(normalized, id);
  }
}

/**
 * @param {string} type
 * @param {BrowseKeys} item
 * @param {string} entityId
 */
export function addBrowseMappings(type, item, entityId) {
  const keys = type === 'register-interests'
    ? [item.slug, item.id].filter(Boolean)
    : [
        item.slug,
        item.id,
        item.key,
        item.title,
        item.name
      ].filter(Boolean);
  for (const key of keys) {
    browseRecordToEntity[`${type}:${key}`] = entityId;
    browseRecordToEntity[`${type}:${slugify(key)}`] = entityId;
  }
}
