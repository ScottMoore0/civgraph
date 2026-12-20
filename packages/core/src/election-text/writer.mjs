/**
 * What the rules of the election results texts share: the sentences filled in, and the names of
 * parties, people and offices. Pure.
 */
import { NOT_RECORDED, ranked } from './facts.mjs';
import { joined, small } from './words.mjs';

/** @typedef {import('./facts.mjs').Facts} Facts */
/** @typedef {import('./facts.mjs').Words} Words */
/** @typedef {import('./facts.mjs').Tallied} Tallied */
/** @typedef {import('./facts.mjs').Candidate} Candidate */
/** @typedef {import('./facts.mjs').Tenure} Tenure */

/** A party the words have no name for: the text is left out and the check names it. */
export class UnnamedPartyError extends Error {
  /** @param {string} party */
  constructor(party) {
    super(`no name for the party "${party}" in data/registries/election-text.json: add it under parties`);
    this.party = party;
  }
}

/** Whether a tenure certainly covers the day: a day inside its first or last month or year is not certain. @param {Tenure} t @param {string} date */
const certainOn = (t, date) => Boolean(t.start && t.start < date.slice(0, t.start.length) && t.end && t.end > date.slice(0, t.end.length));
/** Whether it may cover the day, as far as its dates go. @param {Tenure} t @param {string} date */
const possibleOn = (t, date) => Boolean(t.start && t.start <= date && (!t.end || t.end >= date.slice(0, t.end.length)));

/**
 * @param {Facts} facts
 * @param {Tallied[]} elections
 * @param {Words} words
 * @param {string[]} notes  what a person should know, added to as the texts are written
 */
export function writer(facts, elections, words, notes) {
  /** @param {string} p */
  const isParty = (p) => !(p in words.independents) && !NOT_RECORDED.includes(p);
  /** A setting's value. @param {keyof Words['settings']} name */
  const setting = (name) => words.settings[name].value;

  /**
   * One sentence of the words, filled in. A sentence or a value it names that is missing stops the program.
   * @param {string} id
   * @param {Record<string, string | number>} [values]
   */
  const say = (id, values = {}) => {
    const sentence = words.sentences[id];
    if (!sentence) throw new Error(`no sentence "${id}" in data/registries/election-text.json`);
    return fill(sentence.text, values, id);
  };

  /** @param {string} p */
  const party = (p) => {
    const name = words.parties[p];
    if (!name) throw new UnnamedPartyError(p);
    return name;
  };
  /** The words for people without a party. @param {string} p */
  const independent = (p) => /** @type {{ one: string, many: string }} isParty is false only for these */ (words.independents[p]);
  /** "an independent". @param {string} p */
  const aMember = (p) => `${/^[aeiou]/i.test(independent(p).one) ? 'an' : 'a'} ${independent(p).one}`;

  /** "Naomi Long of Alliance"; "Gerry Fitt, an independent,"; the name alone where no party is recorded. @param {Candidate} who */
  const person = (who) => {
    if (NOT_RECORDED.includes(who.party)) return who.name;
    return isParty(who.party) ? `${who.name} of ${party(who.party)}` : `${who.name}, ${aMember(who.party)},`;
  };

  /** "Sinn Féin 7, the Democratic Unionist Party 5 and one independent". @param {Tallied} e */
  const seatList = (e) => {
    /** @type {Map<string, { n: number, text: (n: number) => string }>} */
    const merged = new Map();
    for (const [p, n] of ranked(e, isParty)) {
      const key = isParty(p) ? party(p) : independent(p).one;
      const text = isParty(p) ? (/** @type {number} */ total) => `${key} ${total}` : (/** @type {number} */ total) => `${small(total)} ${total === 1 ? independent(p).one : independent(p).many}`;
      merged.set(key, { text, n: (merged.get(key)?.n || 0) + n });
    }
    return joined([...merged.values()].map((row) => row.text(row.n)));
  };

  /**
   * An office a member certainly held on polling day, as a clause: "the First Minister", "the
   * leader of the Ulster Unionist Party"; and whether it names the member's own party.
   * @param {Candidate} who
   * @param {string} date
   * @returns {{ text: string, namesParty: boolean } | null}
   */
  const officeOf = (who, date) => {
    const before = facts.governments.filter((g) => g.appointed < date).at(-1);
    const after = facts.governments.find((g) => g.appointed >= date);
    if (before && after && before.head === who.name && after.head === who.name) return { text: words.offices.firstMinister, namesParty: false };
    if (facts.primeMinisters.some((t) => t.person === who.person && certainOn(t, date))) return { text: words.offices.primeMinister, namesParty: false };
    const held = facts.partyOffices.filter((t) => t.person === who.person && possibleOn(t, date));
    const sure = held.find((t) => certainOn(t, date));
    if (!sure) {
      for (const t of held) notes.push(`${who.name}, ${date}: ${t.office} from ${t.start} to ${t.end || '(no end recorded)'}; not certain on polling day, so not mentioned`);
      return null;
    }
    return { text: say(sure.kind === 'party-president' ? 'extra.president-office' : 'extra.leader-office', { party: party(sure.party) }), namesParty: sure.party === who.party };
  };

  return { facts, elections, words, notes, fill, isParty, setting, say, party, independent, aMember, person, seatList, officeOf };
}
/** @typedef {ReturnType<typeof writer>} Writer */

/**
 * The text with each {name} replaced by its value.
 * @param {string} text
 * @param {Record<string, string | number>} values
 * @param {string} id  for the message
 */
export function fill(text, values, id) {
  return text.replace(/\{(\w+)\}/g, (_, name) => {
    if (!(name in values)) throw new Error(`the sentence "${id}" names {${name}}, which the program does not give`);
    return String(values[name]);
  });
}
