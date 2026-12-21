/**
 * What the party modes of an election map are based on (owner, 13 Dec 2026), for the hover and
 * the screen-reader text of their labels; the labels themselves stay "Winner" and "Leading
 * party", with no words added. Keys of data/i18n/strings/app.txt. The mode picker
 * (election/pane-methods.js), the key's heading (party-strip-view.mjs), the map image's key
 * (app/map-image-export.js) and the area pages' "Leading" column (ui/entity-pages.js) read them.
 */

/** @type {Readonly<Record<string, string>>} */
export const MODE_HINTS = Object.freeze({
  winner: 'The party with the most seats; ties are striped. In a one-seat contest, the party of the candidate elected.',
  topVotes: 'The party with the most votes, all its candidates\' votes added up; under STV, first-preference votes. Ties are striped.',
  leadingParty: 'The party with the most votes; under STV, first-preference votes.',
});
