// Stage: Browse persons (with History of Parliament and Wikidata links) -> graph entities and statements.
import { makeEntityId, slugify } from '../../../lib/graph-entity-id.mjs';
import { wikidataUrl } from '../../../lib/wikidata-persons.mjs';
import { NOT_A_PARTY, TYPE, PROP } from './context.mjs';
import { urlValue, entityValue, stringValue, dateValue, booleanValue, numberValue, qualifier, compactObject, normalizeArray, normalizeKey, normalizePersonName, searchHintList } from './records.mjs';
import { entities, personByNormalizedName, contestFileByElectionContest, addEntity, addStatement, getPartyEntity, getElectionEntity, getContestEntity, originalSourceReferences, getGenericSourceEntity, addDateStatements, browseReference, addBrowseMappings } from './store.mjs';
/** @typedef {import('./types.mjs').PersonRecord} PersonRecord */

/**
 * A member's History of Parliament biography, and the birth and death dates it gives, each
 * referenced to that page. The volume is the source entity; the page is the reference's URL.
 * @param {string} id
 * @param {PersonRecord} item
 */
function addHistoryOfParliament(id, item) {
  const pages = normalizeArray(item.historyOfParliament);
  if (!pages.length) return;
  const refs = pages.map((page) => {
    const sourceId = getGenericSourceEntity({
      label: [page.title, page.edition].filter(Boolean).join(', '),
      url: `https://www.historyofparliamentonline.org/volume/${page.volume}`
    }, { sourceKind: 'history-of-parliament' });
    return compactObject({ sourceId, sourceTitle: entities.get(sourceId)?.label, sourceUrl: page.url });
  });
  pages.forEach((page, i) => addStatement({
    subjectId: id,
    propertyId: PROP.historyOfParliament,
    value: urlValue(page.url),
    references: [/** @type {(typeof refs)[number]} */ (refs[i])]
  }));
  // The seats he held and when, each referenced to the page that lists it.
  for (const seat of normalizeArray(item.seatsHeld)) {
    const ref = refs[pages.findIndex((page) => page.url === seat.source)] || /** @type {(typeof refs)[number]} */ (refs[0]);
    addStatement({
      subjectId: id,
      propertyId: PROP.seatHeld,
      value: stringValue(`${seat.constituency}, ${seat.dates}`),
      references: [ref]
    });
  }
  // Every page that gives the date is cited for it, not only the most precise.
  for (const [prop, key] of /** @type {const} */ ([[PROP.dateOfBirth, 'born'], [PROP.dateOfDeath, 'died']])) {
    if (item[key]) addStatement({ subjectId: id, propertyId: prop, value: dateValue(item[key]), references: refs });
  }
}

// The person's own Wikidata item (the record's `wikidata`: from its official ids, or the Wikidata
// crosswalk data/elections/persons/wikidata-persons.json), as an exact-match link, cited to Wikidata.
/**
 * @param {string} id
 * @param {PersonRecord} item
 */
function addWikidataSameAs(id, item) {
  const url = wikidataUrl(item.wikidata);
  if (!url) return;
  const sourceId = getGenericSourceEntity({ label: 'Wikidata', url: 'https://www.wikidata.org/' }, { sourceKind: 'wikidata' });
  addStatement({
    subjectId: id,
    propertyId: PROP.sameAs,
    value: urlValue(url),
    references: [compactObject({ sourceId, sourceTitle: entities.get(sourceId)?.label, sourceUrl: url })]
  });
}

/**
 * @param {PersonRecord[]} items
 * @param {string} browsePersonSource  the Browse person index's source entity
 */
export function buildPersonEntities(items, browsePersonSource) {
  for (const item of items) {
    const id = makeEntityId('person', item.slug || item.id || item.name || item.title);
    addEntity(id, {
      typeIds: [TYPE.person],
      label: item.name || item.title || item.id || 'Person',
      description: item.subtitle || '',
      browseType: 'persons',
      browseSlug: item.slug || slugify(item.name || item.title || item.id),
      browseUrl: item.browseUrl,
      attributes: compactObject({
        firstYear: item.firstYear,
        lastYear: item.lastYear,
        relatedElectionCount: item.relatedElectionCount,
        contestsStood: item.totals?.stood,
        contestsElected: item.totals?.elected,
        firstPreferenceVotes: item.totals?.firstPrefs,
        searchHints: searchHintList([
          item.parties,
          item.constituencies,
          normalizeArray(item.elections).map((election) => [election.constituency, election.party, election.title])
        ], 80)
      })
    });
    addBrowseMappings('persons', item, id);
    addHistoryOfParliament(id, item);
    addWikidataSameAs(id, item);
    const nameKey = normalizePersonName(item.name || item.title || item.id);
    if (nameKey && !personByNormalizedName.has(nameKey)) personByNormalizedName.set(nameKey, id);

    for (const party of item.parties || []) {
      // "No party recorded" (before 1832) is the absence of a party, not membership of one.
      if (NOT_A_PARTY.has(party.name || party.title || party)) continue;
      const partyId = getPartyEntity(party.name || party.title || party);
      addStatement({
        subjectId: id,
        propertyId: PROP.memberOfPoliticalParty,
        value: entityValue(partyId),
        qualifiers: [
          qualifier(PROP.sourceKind, stringValue('Browse person party summary'))
        ],
        references: [browseReference(browsePersonSource)]
      });
    }

    for (const election of item.elections || []) {
      const electionId = getElectionEntity(election);
      const contestId = getContestEntity({
        election,
        contest: {
          key: election.constituency,
          name: election.constituency,
          resultKind: 'constituency-result'
        }
      });
      const partyId = election.party && !NOT_A_PARTY.has(election.party) ? getPartyEntity(election.party) : null;
      // The contest's own sources first; the person index is where the row was compiled.
      const contestFile = contestFileByElectionContest.get(normalizeKey(`${election.key}|${election.constituency}`));
      const references = [...(contestFile ? originalSourceReferences([contestFile]) : []), browseReference(browsePersonSource)];
      const candidatureId = makeEntityId('candidature', `${id}|${contestId}|${partyId || election.party || ''}|${election.status || ''}`);
      addEntity(candidatureId, {
        typeIds: [TYPE.candidature],
        label: `${item.name || item.title || item.id} - ${election.constituency || election.title || election.key}`,
        description: [election.title, election.party, election.status].filter(Boolean).join(' / '),
        attributes: compactObject({
          personId: id,
          electionId,
          contestId,
          partyId,
          electionKey: election.key,
          date: election.date,
          constituency: election.constituency,
          status: election.status,
          elected: election.elected,
          firstPreferenceVotes: election.firstPrefs,
          createdFrom: 'person-election-appearance'
        })
      });
      const qualifiers = [
        qualifier(PROP.date, dateValue(election.date)),
        qualifier(PROP.constituency, stringValue(election.constituency)),
        qualifier(PROP.candidatureStatus, stringValue(election.status)),
        qualifier(PROP.elected, booleanValue(election.elected)),
        qualifier(PROP.firstPreferenceVotes, numberValue(election.firstPrefs))
      ].filter(Boolean);
      if (partyId) qualifiers.push(qualifier(PROP.memberOfPoliticalParty, entityValue(partyId)));
      addStatement({
        subjectId: id,
        propertyId: PROP.stoodInElection,
        value: entityValue(electionId),
        qualifiers,
        references
      });
      addStatement({
        subjectId: id,
        propertyId: PROP.hasCandidature,
        value: entityValue(candidatureId),
        qualifiers,
        references
      });
      addStatement({
        subjectId: candidatureId,
        propertyId: PROP.candidate,
        value: entityValue(id),
        references
      });
      addStatement({
        subjectId: candidatureId,
        propertyId: PROP.contest,
        value: entityValue(contestId),
        references
      });
      addStatement({
        subjectId: candidatureId,
        propertyId: PROP.stoodInElection,
        value: entityValue(electionId),
        references
      });
      if (partyId) addStatement({
        subjectId: candidatureId,
        propertyId: PROP.memberOfPoliticalParty,
        value: entityValue(partyId),
        references
      });
      if (election.status) addStatement({
        subjectId: candidatureId,
        propertyId: PROP.candidatureStatus,
        value: stringValue(election.status),
        references
      });
      addStatement({
        subjectId: candidatureId,
        propertyId: PROP.elected,
        value: booleanValue(election.elected),
        references
      });
      if (election.firstPrefs !== undefined) addStatement({
        subjectId: candidatureId,
        propertyId: PROP.firstPreferenceVotes,
        value: numberValue(election.firstPrefs),
        references
      });
      if (election.date) addDateStatements(candidatureId, election.date, references);
    }
  }
}
