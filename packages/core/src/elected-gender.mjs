// @ts-check
/**
 * How many of those elected at a general election are women and men (owner's approval of 7 Dec 2026):
 * counted only where every one of them has a sourced gender, so an election gains or loses the
 * figures with the records. The gender is the person record's (scripts/lib/person-gender.mjs:
 * sources only, never a name); this counts it.
 *
 * Not counted: an election women were barred from by law, one with a seat whose member is not on
 * file, and one that elected a single person (an office, not a body of members).
 */

/**
 * @typedef {{ electionKey: string, electionTitle?: string, notTitle?: string, before: string }} Statute
 *   a rule of data/facts/gender-rules.json: women could not be elected at the elections it covers
 * @typedef {{ personId: string | null, contest: number, gender: string | null, source: string | null }} Elected
 * @typedef {{ members: number, counts: Array<{ gender: string, members: number }>, sources: string[] }} ElectedGender
 */

/** Whether a law barred women from an election. @param {Statute} rule @param {{ key: string, title?: string | null | undefined, date?: string | null | undefined }} election */
export function statuteCovers(rule, election) {
  const title = election.title || '';
  return Boolean(election.date && election.date < rule.before) && new RegExp(rule.electionKey).test(election.key)
    && (!rule.electionTitle || new RegExp(rule.electionTitle, 'i').test(title)) && !(rule.notTitle && new RegExp(rule.notTitle, 'i').test(title));
}

/** Each kind of source, in the order they are named, with the words its citation starts with. */
export const GENDER_SOURCES = Object.freeze([
  ['ukparliament', 'UK Parliament Members API'],
  ['niassembly', 'Northern Ireland Assembly member list'],
  ['official-results', 'Official results:'],
  ['democracyclub', 'Democracy Club candidates'],
  ['wikidata', 'Wikidata,'],
  ['printed-title', 'Printed as'],
  ['statute', 'Women could not be elected'],
]);

/**
 * @param {{ seats: ReadonlyArray<{ seq: number, seats: number | null }>, elected: readonly Elected[], barred: boolean }} input
 * @returns {ElectedGender | null} null where the figures are not given
 */
export function electedGender({ seats, elected, barred }) {
  if (barred || !seats.length || seats.some((s) => !s.seats || elected.filter((m) => m.contest === s.seq).length !== s.seats)) return null;
  /** @type {Map<string, Elected>} a person elected for two seats is one person */
  const people = new Map();
  for (const m of elected) {
    if (!m.personId || !m.gender || !m.source) return null;
    people.set(m.personId, m);
  }
  if (people.size < 2) return null;
  const all = [...people.values()];
  const values = ['F', 'M', ...[...new Set(all.map((m) => String(m.gender)))].filter((g) => g !== 'F' && g !== 'M').sort()];
  return {
    members: people.size,
    counts: values.map((gender) => ({ gender, members: all.filter((m) => m.gender === gender).length })),
    sources: GENDER_SOURCES.filter(([, starts]) => all.some((m) => String(m.source).includes(String(starts)))).map(([id]) => String(id)),
  };
}
