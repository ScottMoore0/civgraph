/**
 * A party's timeline as dated facts (Browse phase 2; owner, 29 Nov 2026): each event is a date,
 * one fixed label for its kind, what it links to (the election, the other parties) and its
 * references. No event's text is shown: not the build's stock sentences ("Founded.", "First
 * contest in Civgraph's records: …"), and not the accounts the lineage research stored with its
 * events (the 1970 Sinn Féin split, a founding's circumstances, a rename's details), which are
 * text, not facts. An event that is only text (a note, or a kind with no label) has no fact to
 * show and is left out (partyTimelineFacts). A rename keeps the party's id (the party registry's
 * rule), so its fact is the names: the name it took (`name`) and the one it had (`formerName`),
 * as the event records them with its references; so is a founding's (the name it was founded
 * under) or a convention's (the body it was of). A founding or end date says what its source
 * records (partyDateQualifier: "launched", "voluntarily deregistered", "as Independent Unionist
 * Group").
 *
 * Pure, no imports: the server-rendered party page (packages/ui) and Browse's client page (served
 * at /pkg/core/src/) both use it.
 */

/**
 * The label of each kind of party event (keyed for translation in data/i18n/strings/browse.txt).
 * @type {Readonly<Record<string, string>>}
 */
export const PARTY_EVENT_LABELS = Object.freeze({
  founded: 'Founded',
  'first-contest': 'First contest on record',
  'last-contest': 'Latest contest on record',
  split: 'Split',
  'split-from': 'Formed by a split',
  renamed: 'Renamed',
  'merged-into': 'Merged into another party',
  're-formed': 'Re-formed',
  'began-organising-in-ni': 'Began organising in Northern Ireland',
  dissolved: 'Dissolved',
  // Exactly the event a source records (owner, 29 Nov 2026), not "founded" or "dissolved".
  registered: 'Registered',
  launched: 'Launched',
  convention: 'Convention',
  congress: 'Congress',
  meeting: 'Meeting',
  'reported-defunct': 'Reported defunct',
  reunited: 'Reunited by a merger',
  'earlier-founding': 'Earlier founding',
  'named-in-legislation': 'Named in legislation',
  'deregistered-voluntarily': 'Voluntarily deregistered',
  'deregistered-statutorily': 'Statutorily deregistered',
  'struck-off': 'Struck off the Register of Political Parties',
});

/**
 * What a founding or end date is, where its source records more than "founded" or "dissolved":
 * the words after the date on the party's page, "7 December 2007 (launched)". A founding or
 * renaming that gives the party's name then adds it: "1978 (as Independent Unionist Group)".
 * @type {Readonly<Record<string, string>>}
 */
export const PARTY_DATE_QUALIFIERS = Object.freeze({
  'split-from': 'formed by a split',
  launched: 'launched',
  convention: 'convention',
  reunited: 'reunited by a merger',
  'merged-into': 'merged into another party',
  'reported-defunct': 'reported defunct',
  'deregistered-voluntarily': 'voluntarily deregistered',
  'deregistered-statutorily': 'statutorily deregistered',
  'struck-off': 'struck off the Register of Political Parties',
});

/**
 * A founding or end date as far as its precision goes: "1977-01-01" of precision year is "1977".
 * @param {{ date?: string | null, precision?: string | null } | null | undefined} d
 * @returns {string}  the ISO date, cut to its precision ('' without a date)
 */
export function partyDateValue(d) {
  const date = String(d?.date || '');
  return date ? date.slice(0, d?.precision === 'year' ? 4 : d?.precision === 'month' ? 7 : 10) : '';
}

/**
 * The words for what a party's founding or end date is: '' for a plain founding or dissolution,
 * else "launched", "as Independent Unionist Group", "convention of the National Council",
 * "formed by a split, as Official Sinn Féin" (patterns keyed in patterns.txt).
 * @param {{ kind?: string | null, name?: string | null } | null | undefined} d
 * @returns {string}
 */
export function partyDateQualifier(d) {
  const kind = String(d?.kind || '');
  const name = String(d?.name || '').trim();
  if (kind === 'convention') return name ? `convention of the ${name}` : 'convention';
  const words = PARTY_DATE_QUALIFIERS[kind] || '';
  if (!name) return words;
  return words ? `${words}, as ${name}` : `as ${name}`;
}

/**
 * When one party was another's subsidiary, in words: "from 2006", "from 2006 to May 2010" (patterns
 * keyed in patterns.txt).
 * @param {{ from?: string, until?: string }} relation
 * @param {(date: string) => string} dateWords  the page's date format
 * @returns {string}
 */
export function partyPeriodText({ from, until }, dateWords) {
  if (!from) return '';
  return until ? `from ${dateWords(from)} to ${dateWords(until)}` : `from ${dateWords(from)}`;
}

/** The build's sentence for an election event, whose title the fact links. */
const RECORDS_EVENT_TEXT = /^(?:First|Latest) contest in Civgraph['’]s records: (.+?)\.?$/;

/**
 * An event of a party profile's timeline. `text` is only in profiles built before 29 Nov 2026
 * (the build now writes `electionTitle` and no text).
 * @typedef {{ kind?: string, date?: string, name?: string, formerName?: string, text?: string, electionKey?: string, electionTitle?: string,
 *   related?: { slug?: string, title?: string, relation?: string }[], citations?: unknown[] }} PartyEvent
 * @typedef {{ label: string, election: { key: string, title: string } | null, related: { slug?: string, title: string }[],
 *   name: { from: string | null, to: string } | null }} PartyEventFact
 *   (name: the name the event gives, a rename's with the old one when recorded)
 */

/**
 * One party timeline event as facts: its label, the name it gives, the election it names and the
 * parties it links.
 * null when the event has no fact to show: its kind has no label (a note), or it has no date.
 * @param {PartyEvent | null | undefined} event
 * @returns {PartyEventFact | null}
 */
export function partyEventFacts(event) {
  const label = PARTY_EVENT_LABELS[String(event?.kind || '')];
  if (!label || !String(event?.date || '').trim()) return null;
  const text = String(event?.text || '').trim();
  // An election's event names the election: the title in the build's sentence, or the text
  // itself (then the election's title), else its key.
  const election = event?.electionKey
    ? { key: String(event.electionKey), title: String(event.electionTitle || '').trim() || RECORDS_EVENT_TEXT.exec(text)?.[1] || text || String(event.electionKey) }
    : null;
  return {
    label,
    election,
    related: (event?.related || []).filter((r) => r && r.title).map((r) => ({ ...(r.slug ? { slug: r.slug } : {}), title: String(r.title) })),
    // The name the event gives: a rename's (and the one it had, when recorded), the name a party
    // was founded under, the body a convention was of.
    name: String(event?.name || '').trim()
      ? { from: event?.kind === 'renamed' ? String(event?.formerName || '').trim() || null : null, to: String(event?.name).trim() }
      : null,
  };
}

/**
 * A party's timeline, the events that are facts, each with its facts beside it, in the
 * timeline's order.
 * @template {PartyEvent} E
 * @param {readonly E[] | null | undefined} timeline
 * @returns {{ event: E, fact: PartyEventFact }[]}
 */
export function partyTimelineFacts(timeline) {
  /** @type {{ event: E, fact: PartyEventFact }[]} */
  const out = [];
  for (const event of timeline || []) {
    const fact = partyEventFacts(event);
    if (fact) out.push({ event, fact });
  }
  return out;
}
