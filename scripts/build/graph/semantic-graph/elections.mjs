// Stage: Browse parties and elections -> graph entities and statements.
import { makeEntityId, slugify } from '../../../lib/graph-entity-id.mjs';
import { NOT_A_PARTY, TYPE, PROP } from './context.mjs';
import { entityValue, stringValue, dateValue, numberValue, qualifier, compactObject, normalizeArray, normalizeKey, searchHintList } from './records.mjs';
import { electionByKey, contestFileByElectionContest, addEntity, addStatement, getPartyEntity, getBodyEntity, getContestEntity, contestInputsForElection, contestSourceFile, originalSourceReferences, addDateStatements, browseReference, addPartyAliases, addBrowseMappings } from './store.mjs';
/** @typedef {import('./types.mjs').PartyRecord} PartyRecord */
/** @typedef {import('./types.mjs').ElectionRecord} ElectionRecord */

/** @param {PartyRecord[]} items */
export function buildPartyEntities(items) {
  for (const item of items) {
    const id = makeEntityId('party', item.slug || item.id || item.title);
    addEntity(id, {
      typeIds: [TYPE.party],
      label: item.title || item.canonicalName || item.id || 'Party / label',
      description: item.subtitle || '',
      browseType: 'parties',
      browseSlug: item.slug || slugify(item.title || item.id),
      browseUrl: item.browseUrl,
      attributes: compactObject({
        firstYear: item.firstYear,
        lastYear: item.lastYear,
        occurrenceCount: item.occurrenceCount,
        fileCount: item.fileCount,
        relatedElectionCount: item.relatedElectionCount,
        colour: item.colour
      })
    });
    addBrowseMappings('parties', item, id);
    addPartyAliases(id, [item.title, item.canonicalName, item.id, item.slug, ...(item.observedNames || [])]);
  }
}

/**
 * @param {ElectionRecord[]} items
 * @param {string} browseElectionSource  the Browse election index's source entity
 */
export function buildElectionEntities(items, browseElectionSource) {
  // Each contest's file, so an election can cite its contests' sources and a person's
  // candidacy (electionKey + constituency) the sources of the contest.
  /** @type {Map<string | undefined, string[]>} election key -> its contests' files (asked about an election's key, which a record may lack) */
  const filesByElection = new Map();
  for (const item of items) {
    const file = contestSourceFile(item);
    if (!file || !item.parentElectionKey) continue;
    for (const name of [item.constituency, item.resultName, item.sourceResultName]) {
      if (name) contestFileByElectionContest.set(normalizeKey(`${item.parentElectionKey}|${name}`), file);
    }
    if (!filesByElection.has(item.parentElectionKey)) filesByElection.set(item.parentElectionKey, []);
    /** @type {string[]} */ (filesByElection.get(item.parentElectionKey)).push(file); // set on the line before
  }
  for (const item of items) {
    const key = item.key || item.id || `${item.title || 'election'}:${item.date || ''}`;
    const file = contestSourceFile(item);
    const references = [
      ...(file ? originalSourceReferences([file]) : originalSourceReferences(filesByElection.get(item.key) || [])),
      browseReference(browseElectionSource)
    ];
    const id = makeEntityId('election', key);
    const bodyId = item.body ? getBodyEntity(item.body) : null;
    addEntity(id, {
      typeIds: [TYPE.election],
      label: item.title || item.resultName || item.key || 'Election',
      description: item.subtitle || item.description || '',
      browseType: 'elections',
      browseSlug: item.slug || slugify(item.id || item.key || item.title),
      browseUrl: item.browseUrl,
      attributes: compactObject({
        key: item.key,
        entryKind: item.entryKind,
        body: item.body,
        date: item.date,
        year: item.year,
        category: item.category,
        contestType: item.contestType,
        kind: item.kind,
        votingSystem: item.votingSystem,
        contestStatus: item.contestStatus,
        totalConstituencies: item.totalConstituencies,
        unmatchedCount: item.unmatchedCount,
        searchHints: searchHintList([
          item.body,
          item.category,
          item.constituencies,
          normalizeArray(item.resultEntries).map((entry) => [entry.resultName, entry.title, entry.key])
        ], 100)
      })
    });
    addBrowseMappings('elections', item, id);
    if (item.key) electionByKey.set(normalizeKey(item.key), id);
    if (item.id) electionByKey.set(normalizeKey(item.id), id);
    if (item.title && item.date) electionByKey.set(normalizeKey(`${item.title}|${item.date}`), id);
    if (bodyId) {
      addStatement({
        subjectId: id,
        propertyId: PROP.electedBody,
        value: entityValue(bodyId),
        references
      });
    }
    if (item.date) {
      addDateStatements(id, item.date, references);
    }
    const contestInputs = contestInputsForElection(item);
    for (const contest of contestInputs) {
      const contestId = getContestEntity({ election: item, contest });
      addStatement({
        subjectId: id,
        propertyId: PROP.hasContest,
        value: entityValue(contestId),
        qualifiers: [
          qualifier(PROP.constituency, stringValue(contest.name)),
          qualifier(PROP.date, dateValue(item.date))
        ].filter(Boolean),
        references
      });
      addStatement({
        subjectId: contestId,
        propertyId: PROP.contestInElection,
        value: entityValue(id),
        references
      });
      if (contest.name) addStatement({
        subjectId: contestId,
        propertyId: PROP.constituency,
        value: stringValue(contest.name),
        references
      });
    }
    for (const party of item.partySummary || []) {
      if (NOT_A_PARTY.has(party.party || party.name || party.label)) continue;
      const partyId = getPartyEntity(party.party || party.name || party.label);
      addStatement({
        subjectId: partyId,
        propertyId: PROP.appearedInElection,
        value: entityValue(id),
        qualifiers: [
          qualifier(PROP.date, dateValue(item.date)),
          qualifier(PROP.electedBody, bodyId ? entityValue(bodyId) : null),
          qualifier(PROP.stood, numberValue(party.stood)),
          qualifier(PROP.seats, numberValue(party.seats)),
          qualifier(PROP.votes, numberValue(party.votes)),
          qualifier(PROP.voteShare, numberValue(party.share))
        ].filter(Boolean),
        references
      });
    }
  }
}
