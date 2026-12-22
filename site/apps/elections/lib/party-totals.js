// @ts-check
/**
 * The words of an election held as party totals only (packages/core/src/party-totals.mjs; owner,
 * 22 Dec 2026, w62-1901-cork): the Cork Corporation's polls of 1929-1967. The sentences here are
 * DRAFTS until the owner approves each (data/owner-wording.json; npm run check:owner-wording, which
 * the publish runs and which refuses a draft). Keys elections.party_totals.* of
 * data/i18n/strings/elections.txt; the unit test elections-app-party-totals.test.mjs checks each is
 * there. Pure.
 */
import { fill } from './chart-data.js';

/** The page's fixed words. */
export const PARTY_TOTALS_TEXT = Object.freeze({
  notice: 'Only the party totals are on file for this election: the seats each party won, its candidates and its first preferences. Civgraph holds no candidates\' names or contests for it.',
  labelsAsPrinted: "Where our name for a party differs from the source's, the printed label is beside it. Groups in dark grey are not matched to a party.",
  sums: 'The parties\' first preferences add to {sum}; the source prints a valid poll of {printed}.',
  dateProbable: 'The polling day comes from one newspaper group only.',
  dateInSource: 'The source gives the date as {date}.',
  sameDay: 'Held on the polling day of the {round}, and counted with it in the site\'s elections figure.',
  electorate: 'Electorate',
  validPoll: 'Valid poll',
  department: 'Department of Housing',
  seats: 'Seats',
  sources: 'Sources',
  seatsCaption: 'Seats won.',
  shareCaption: 'Share of the first preferences.',
});

/**
 * The notes under the figures, each as plain text with the element's data- name: the sums that do
 * not add up, the date's standing, the round it shares its day with.
 * @param {{ validPoll?: number, partySum?: number, dateStatus?: string, dateInSource?: string, sameDayRound?: string } | undefined} facts
 * @param {{ fmtInt: (n: unknown) => string, fmtDate: (iso: unknown) => string, roundTitle: (key: string) => string }} f
 * @returns {Array<{ id: string, text: string, link?: string }>}
 */
export function partyTotalsNotes(facts, f) {
  if (!facts) return [];
  /** @type {Array<{ id: string, text: string, link?: string }>} */
  const notes = [];
  if (facts.partySum !== undefined && facts.validPoll !== undefined && facts.partySum !== facts.validPoll) {
    notes.push({ id: 'sums', text: fill(PARTY_TOTALS_TEXT.sums, { sum: f.fmtInt(facts.partySum), printed: f.fmtInt(facts.validPoll) }) });
  }
  if (facts.dateStatus === 'probable') notes.push({ id: 'date-probable', text: PARTY_TOTALS_TEXT.dateProbable });
  if (facts.dateInSource) notes.push({ id: 'date-in-source', text: fill(PARTY_TOTALS_TEXT.dateInSource, { date: f.fmtDate(facts.dateInSource) }) });
  if (facts.sameDayRound) notes.push({ id: 'same-day', text: fill(PARTY_TOTALS_TEXT.sameDay, { round: f.roundTitle(facts.sameDayRound) }), link: facts.sameDayRound });
  return notes;
}
