// The Elections app's page of an election held as party totals only (site/apps/elections/lib/
// party-totals.js; w62-1901-cork, owner 22 Dec 2026): its words are keyed, and the notes say what
// the figures show.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PARTY_TOTALS_TEXT, partyTotalsNotes } from '../../site/apps/elections/lib/party-totals.js';

const f = { fmtInt: (/** @type {unknown} */ n) => Number(n).toLocaleString('en-GB'), fmtDate: (/** @type {unknown} */ d) => String(d), roundTitle: (/** @type {string} */ k) => `round ${k}` };

test('every fixed word is in the translation sources', () => {
  const strings = readFileSync(new URL('../../data/i18n/strings/elections.txt', import.meta.url), 'utf8');
  for (const value of Object.values(PARTY_TOTALS_TEXT)) assert.ok(strings.includes(` ${value} ¦`), value);
});

test('the notes: sums that do not add up, a probable day, the source\'s own date, the same-day round', () => {
  assert.deepEqual(partyTotalsNotes({ validPoll: 13981, partySum: 13981, dateStatus: 'settled' }, f), []);
  assert.deepEqual(partyTotalsNotes({ validPoll: 16185, partySum: 15962, dateStatus: 'probable', dateInSource: '1930-06-28', sameDayRound: 'ireland-local__1942-08-19' }, f), [
    { id: 'sums', text: 'The parties\' first preferences add to 15,962; the source prints a valid poll of 16,185.' },
    { id: 'date-probable', text: 'The polling day is from one newspaper house only.' },
    { id: 'date-in-source', text: 'The source of the figures dates it 1930-06-28.' },
    { id: 'same-day', text: 'Held on the polling day of the round ireland-local__1942-08-19, and counted with it in the site\'s elections figure.', link: 'ireland-local__1942-08-19' },
  ]);
  assert.deepEqual(partyTotalsNotes(undefined, f), []);
});
