/**
 * Notes on electorates that are right as printed but mislead (owner approval of 23 Dec 2026, item
 * 4): the official electorates of Ireland's constituencies from 1833 to 1849 count people who had
 * died or gone, because a voter's certificate lasted eight years. data/elections/electorate-notes.json
 * holds the words, the period, the body and the constituencies whose real number the source gives.
 * The election manifest adds the note to each contest it covers that has an electorate.
 *
 * Pure (no I/O): unit test electorate-notes.test.mjs.
 */

/**
 * @typedef {{ constituency: string, year: number, nominal: number, real: number }} NotePlace
 * @typedef {{ id: string, body: string, from: string, to: string, text: string, placeText: string, source: string, places: NotePlace[] }} ElectorateNote
 * @typedef {{ notes: ElectorateNote[] }} ElectorateNotes
 */

/**
 * The note for a contest, as its contestNotes line, or null: the contest's body and date are in a
 * note's period and it has an electorate. The line names its note (`note`: its id here), so a page that
 * shows these notes and no other contest notes can find it (the Elections app's contest page).
 * @param {ElectorateNotes} doc
 * @param {{ bodySlug?: string | null, date?: unknown, constituency: string, electorate: unknown }} contest
 * @param {(n: number) => string} [number] a number as the notes print it
 * @returns {{ label: string, text: string, note: string } | null}
 */
export function electorateNote(doc, contest, number = (n) => String(n)) {
  if (!(Number(contest.electorate) > 0)) return null;
  const date = String(contest.date || '');
  const note = (doc.notes || []).find((n) => n.body === contest.bodySlug && date >= n.from && date <= n.to);
  if (!note) return null;
  const place = note.places.find((p) => p.constituency === contest.constituency);
  const words = [note.text];
  if (place) {
    words.push(note.placeText
      .replace('{year}', String(place.year))
      .replace('{nominal}', number(place.nominal))
      .replace('{real}', number(place.real)));
  }
  return { label: 'Electorate', text: `${words.join(' ')} (${note.source})`, note: note.id };
}
