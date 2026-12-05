// Stage: registers of interests -> graph entities and statements.
import { makeEntityId, slugify } from '../../../lib/graph-entity-id.mjs';
import { TYPE, PROP } from './context.mjs';
import { entityValue, stringValue, dateValue, booleanValue, numberValue, qualifier, compactObject, normalizeArray, firstArrayName } from './records.mjs';
import { addEntity, addStatement, getPersonEntity, getPartyEntity, getBodyEntity, getOfficeEntity, registerReference, addDateStatements, summarizeRegisterReferences, addBrowseMappings } from './store.mjs';
/** @typedef {import('./types.mjs').RegisterRecord} RegisterRecord */

/** @param {RegisterRecord[]} records */
export function buildRegisterInterestEntities(records) {
  for (const record of records) {
    const recordId = makeEntityId('register-record', record.id || `${record.memberName}|${record.electedBody}|${record.date}`);
    const bodyId = getBodyEntity(record.electedBody || record.chamber);
    const officeId = getOfficeEntity(record.memberType);
    const personId = getPersonEntity(record.memberName, {
      constituency: record.constituency,
      partyLabels: record.parties,
      body: record.electedBody
    });
    const sourceRefs = normalizeArray(record.sourceRefs);
    const recordReferences = summarizeRegisterReferences(sourceRefs);

    addEntity(recordId, {
      typeIds: [TYPE.registerRecord],
      label: record.title || `${record.memberName || 'Politician'} - ${record.electedBody || 'Body'} - ${record.date || 'undated'}`,
      description: record.interestSummary || record.description || '',
      browseType: 'register-interests',
      browseSlug: record.slug || slugify(record.id || record.title),
      browseUrl: record.browseUrl,
      attributes: compactObject({
        recordKind: record.recordKind,
        memberName: record.memberName,
        electedBody: record.electedBody,
        chamber: record.chamber,
        memberType: record.memberType,
        jurisdiction: record.jurisdiction,
        constituency: record.constituency,
        date: record.date,
        dateStart: record.dateStart,
        dateEnd: record.dateEnd,
        interestCount: record.interestCount,
        nonNilInterestCount: record.nonNilInterestCount,
        sourceCount: record.sourceCount,
        sourceKinds: record.sourceKinds
      })
    });
    addBrowseMappings('register-interests', record, recordId);

    addStatement({
      subjectId: personId,
      propertyId: PROP.registerRecord,
      value: entityValue(recordId),
      qualifiers: [
        qualifier(PROP.date, dateValue(record.date)),
        qualifier(PROP.electedBody, entityValue(bodyId)),
        qualifier(PROP.politicalOffice, entityValue(officeId)),
        qualifier(PROP.constituency, stringValue(record.constituency || firstArrayName(record.constituencies))),
        qualifier(PROP.sourceRowCount, numberValue(record.sourceCount))
      ].filter(Boolean),
      references: recordReferences
    });
    addStatement({
      subjectId: recordId,
      propertyId: PROP.electedBody,
      value: entityValue(bodyId),
      references: recordReferences
    });
    addStatement({
      subjectId: recordId,
      propertyId: PROP.politicalOffice,
      value: entityValue(officeId),
      references: recordReferences
    });
    if (record.date) addDateStatements(recordId, record.date, recordReferences);
    if (record.constituency || firstArrayName(record.constituencies)) addStatement({
      subjectId: recordId,
      propertyId: PROP.constituency,
      value: stringValue(record.constituency || firstArrayName(record.constituencies)),
      references: recordReferences
    });
    if (record.jurisdiction) addStatement({
      subjectId: recordId,
      propertyId: PROP.jurisdiction,
      value: stringValue(record.jurisdiction),
      references: recordReferences
    });

    for (const sourceRef of sourceRefs) {
      const ref = registerReference(sourceRef, { rowLevel: false });
      if (!ref?.sourceId) continue;
      addStatement({
        subjectId: recordId,
        propertyId: PROP.source,
        value: entityValue(ref.sourceId),
        qualifiers: [
          qualifier(PROP.sourceKind, stringValue(ref.sourceKind)),
          qualifier(PROP.date, dateValue(ref.date))
        ].filter(Boolean),
        references: [ref]
      });
    }

    for (const partyLabel of normalizeArray(record.parties)) {
      const partyId = getPartyEntity(partyLabel);
      addStatement({
        subjectId: personId,
        propertyId: PROP.memberOfPoliticalParty,
        value: entityValue(partyId),
        qualifiers: [
          qualifier(PROP.date, dateValue(record.date)),
          qualifier(PROP.electedBody, entityValue(bodyId))
        ].filter(Boolean),
        references: recordReferences
      });
    }

    addStatement({
      subjectId: personId,
      propertyId: PROP.electedBody,
      value: entityValue(bodyId),
      qualifiers: [
        qualifier(PROP.date, dateValue(record.date)),
        qualifier(PROP.politicalOffice, entityValue(officeId)),
        qualifier(PROP.constituency, stringValue(record.constituency || firstArrayName(record.constituencies)))
      ].filter(Boolean),
      references: recordReferences
    });

    for (const interest of normalizeArray(record.interests)) {
      const interestId = makeEntityId('register-interest', interest.id || `${recordId}|${interest.category}|${interest.interestText || ''}`);
      const interestReferences = normalizeArray(interest.sourceRefs).map((sourceRef) => registerReference(sourceRef, { rowLevel: true })).filter(Boolean);
      const refs = interestReferences.length ? interestReferences : recordReferences;
      addEntity(interestId, {
        typeIds: [TYPE.registerInterest],
        label: interest.category || 'Register interest',
        description: interest.interestText || interest.interestSummary || '',
        attributes: compactObject({
          parentRegisterRecordId: recordId,
          category: interest.category,
          interestText: interest.interestText,
          isNone: interest.isNone,
          sourceCount: interest.sourceCount,
          duplicateSourceRowCount: interest.duplicateSourceRowCount,
          extractionConfidence: interest.extractionConfidence
        })
      });
      addStatement({
        subjectId: recordId,
        propertyId: PROP.declaredInterest,
        value: entityValue(interestId),
        qualifiers: [
          qualifier(PROP.interestCategory, stringValue(interest.category)),
          qualifier(PROP.date, dateValue(record.date)),
          qualifier(PROP.nilReturn, booleanValue(interest.isNone)),
          qualifier(PROP.extractionConfidence, stringValue(interest.extractionConfidence)),
          qualifier(PROP.sourceRowCount, numberValue(interest.sourceCount))
        ].filter(Boolean),
        references: refs
      });
      if (interest.category) addStatement({
        subjectId: interestId,
        propertyId: PROP.interestCategory,
        value: stringValue(interest.category),
        references: refs
      });
      if (interest.interestText || interest.interestSummary) addStatement({
        subjectId: interestId,
        propertyId: PROP.interestText,
        value: stringValue(interest.interestText || interest.interestSummary),
        references: refs
      });
      addStatement({
        subjectId: interestId,
        propertyId: PROP.nilReturn,
        value: booleanValue(Boolean(interest.isNone)),
        references: refs
      });
    }
  }
}
