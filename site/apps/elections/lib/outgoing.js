/**
 * The sitting members who lost their seats at a general election, and those who did not stand
 * (owner's approval C15, 7 Dec 2026): which election pages have the lists, the words, and which
 * notes go with them. The members themselves are the API's (view=outgoing), worked out from the
 * records by packages/core/src/outgoing-members.mjs.
 *
 * Pure: no DOM, no fetch. unit test elections-app-outgoing.test.mjs.
 */

/** The words of the section (each a line of data/i18n/strings/elections.txt). */
export const OUTGOING_TEXT = Object.freeze({
  heading: 'Sitting members who lost or did not stand',
  lead: 'Sitting members are those elected at the previous general election ({date}) and at bye-elections since. Members recorded as having died or given up the seat before this election are left out.',
  leadOfficial: 'Sitting members are those in office on {on}, shortly before the Assembly was dissolved: the members elected at the previous election ({date}) and those who replaced others since. The party shown is the one a member was elected for or came in for.',
  lost: 'Stood and lost ({n})',
  lostNone: 'No sitting member who stood lost.',
  notStanding: 'Did not stand ({n})',
  notStandingNone: 'Every sitting member stood.',
  meaning: '“Did not stand” means not a candidate anywhere in this election. The records do not say why.',
  stoodIn: 'member for {seat}, stood in {contest}',
  byElection: 'elected at the bye-election of {date}',
  replacement: 'came in between elections',
  vacancies: 'For this body a death or resignation near the end of a term, with no bye-election after it, is not always on file. Some members listed as not standing may have died or left before the election.',
  greatBritain: 'Contests in Great Britain are not on file, so a member who stood there is listed as not standing.',
  unknown: 'Not worked out, because the records do not say who held each seat: {names}.',
  unsure: 'Not listed, because a candidate with a similar name may be the same person: {names}.',
  noCoOptions: 'The sitting members who lost or did not stand are not listed here: members who came in by co-option between elections are not on file.',
  noReplacements: 'The sitting members who lost or did not stand are not listed here: members who replaced others between elections are not on file.',
  noNominees: 'The sitting members who lost or did not stand are not listed here: members who were nominated rather than elected are not on file.',
  failed: 'These lists could not be loaded. Reload the page to try again.',
});

/** @type {Readonly<Record<string, string>>} */
const WHY_NOT = Object.freeze({ 'co-options': OUTGOING_TEXT.noCoOptions, replacements: OUTGOING_TEXT.noReplacements, nominees: OUTGOING_TEXT.noNominees });

/**
 * @typedef {{ body: string, from: string, vacancies: string, elsewhere?: string, except?: readonly string[], membership?: string }} GivenBody
 * @typedef {{ bodies: readonly GivenBody[], notHeld: ReadonlyArray<{ body: string, from: string, reason: string }> }} SittingMembers
 */

/**
 * What an election's page says about its sitting members: the lists (with the notes of its body),
 * one line saying why there are none, or null (nothing to show: a by-election, a referendum, a
 * first election, or a body whose membership is not followed).
 * @param {{ key: string, bodySlug?: string | null, date?: string | null, kind?: string | null, contestType?: string | null }} election
 * @param {SittingMembers} registry  the election-context registry's sittingMembers
 * @returns {{ notes: string[] } | { why: string } | null}
 */
export function outgoingFor(election, registry) {
  const { key, bodySlug, kind, contestType } = election;
  const date = String(election.date || '');
  if (kind !== 'general' || (contestType && contestType !== 'election')) return null;
  const given = registry.bodies.find((b) => b.body === bodySlug && date >= b.from);
  if (given) {
    if (given.except?.includes(key)) return null;
    return { notes: [...(given.elsewhere === 'great-britain' ? [OUTGOING_TEXT.greatBritain] : []), ...(given.vacancies === 'partly' ? [OUTGOING_TEXT.vacancies] : [])] };
  }
  const not = registry.notHeld.find((b) => b.body === bodySlug && date >= b.from);
  const why = not && WHY_NOT[not.reason];
  return why ? { why } : null;
}
