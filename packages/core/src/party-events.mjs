/**
 * A party's timeline as dated facts (Browse phase 2; owner, 29 Nov 2026): each event is a date,
 * one fixed label for its kind, what it links to (the election, the other parties) and its
 * references. No event's text is shown: not the build's stock sentences ("Founded.", "First
 * contest in Civgraph's records: …"), and not the accounts the lineage research stored with its
 * events (the 1970 Sinn Féin split, a founding's circumstances, a rename's details), which are
 * text, not facts. An event that is only text (a note, or a kind with no label) has no fact to
 * show and is left out (partyTimelineFacts). A rename keeps the party's id (the party registry's
 * rule), so its fact is the names: the name it took (`name`) and the one it had (`formerName`),
 * as the event records them with its references.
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
});

/** The build's sentence for an election event, whose title the fact links. */
const RECORDS_EVENT_TEXT = /^(?:First|Latest) contest in Civgraph['’]s records: (.+?)\.?$/;

/**
 * @typedef {{ kind?: string, date?: string, text?: string, electionKey?: string, name?: string, formerName?: string,
 *   related?: { slug?: string, title?: string, relation?: string }[], citations?: unknown[] }} PartyEvent
 * @typedef {{ label: string, election: { key: string, title: string } | null, related: { slug?: string, title: string }[],
 *   name: { from: string | null, to: string } | null }} PartyEventFact
 *   (name: a rename's names, the old one when recorded)
 */

/**
 * One party timeline event as facts: its label, the election it names and the parties it links.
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
    ? { key: String(event.electionKey), title: RECORDS_EVENT_TEXT.exec(text)?.[1] || text || String(event.electionKey) }
    : null;
  return {
    label,
    election,
    related: (event?.related || []).filter((r) => r && r.title).map((r) => ({ ...(r.slug ? { slug: r.slug } : {}), title: String(r.title) })),
    name: event?.kind === 'renamed' && String(event.name || '').trim()
      ? { from: String(event.formerName || '').trim() || null, to: String(event.name).trim() }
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
