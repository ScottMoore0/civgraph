/**
 * Person ids retired because the "person" was never a person: the party lists of the 1996
 * Northern Ireland Forum election ("UUP list", "Independent (Alan Chambers) list"), which the
 * person registry had minted from the Forum's list rows (owner, 4 Dec 2026: these are list
 * entries, not people). A Forum list row is now a candidacy of kind "party-list"
 * (packages/core/src/election-domain.mjs PARTY_LIST_CANDIDACY) and never gets a person id, so
 * no person page exists for it.
 *
 * Each id had a published page, so each keeps its addresses: the Browse page Function
 * (packages/api/src/pages/browse-page.js) answers /browse/persons/<any of them> with a 301 to the list's
 * party page, or, for a list with no party page (an independent's), to the Forum election. The
 * published-address ledgers accept a retired id or key as answered (scripts/lib/
 * person-address-ledger.mjs, graph-id-ledger.mjs, whose graph alias is the Forum election). A
 * retired id is never issued again (the registry's idHighWater). This module is the only copy
 * of the list (tests/unit/retired-person-ids.test.mjs).
 *
 * Each entry is [person id, the name the page had, the addresses it was published at (its slug,
 * then its name keys), the page it answers with now (<type>/<slug> under /browse/)].
 */

/** @typedef {readonly [string, string, readonly string[], string]} RetiredPerson */

/** @type {readonly RetiredPerson[]} */
export const RETIRED_PERSON_IDS = Object.freeze([
  ["100074", "Alliance list", ["alliance-list-100074", "alliance-list", "name-alliance-list"], "parties/alliance"],
  ["100084", "UUP list", ["uup-list-100084", "name-uup-list", "uup-list"], "parties/uup"],
  ["100108", "Green list", ["green-list-100108", "green-list", "name-green-list"], "parties/green"],
  ["100109", "Independent (Alan Chambers) list", ["independent-alan-chambers-list-100109", "independent-alan-chambers-list", "name-independent-alan-chambers-list"], "elections/northern-ireland-forum-for-political-dialogue-1996-05-30"],
  ["100130", "Ulster Democratic Party list", ["ulster-democratic-party-list-100130", "name-ulster-democratic-party-list", "ulster-democratic-party-list"], "parties/ulster-democratic-party"],
  ["100157", "NI Women's Coalition list", ["ni-women-s-coalition-list-100157", "name-ni-women-s-coalition-list", "ni-women-s-coalition-list"], "parties/ni-womens-coalition"],
  ["100187", "UKUP list", ["ukup-list-100187", "name-ukup-list", "ukup-list"], "parties/ukup"],
  ["100344", "DUP list", ["dup-list-100344", "dup-list", "name-dup-list"], "parties/dup"],
  ["100345", "Democratic Left list", ["democratic-left-list-100345", "democratic-left-list", "name-democratic-left-list"], "parties/democratic-left"],
  ["100346", "Natural Law list", ["natural-law-list-100346", "name-natural-law-list", "natural-law-list"], "parties/natural-law"],
  ["100421", "Ulster Independence Movement list", ["ulster-independence-movement-list-100421", "name-ulster-independence-movement-list", "ulster-independence-movement-list"], "parties/ulster-independence-movement"],
  ["100535", "PUP list", ["pup-list-100535", "name-pup-list", "pup-list"], "parties/pup"],
  ["100537", "SDLP list", ["sdlp-list-100537", "name-sdlp-list", "sdlp-list"], "parties/sdlp"],
  ["100539", "Sinn Féin list", ["sinn-fein-list-100539", "name-sinn-fein-list", "sinn-fein-list"], "parties/sinn-fein"],
  ["100799", "Workers' Party list", ["workers-party-list-100799", "name-workers-party-list", "workers-party-list"], "parties/workers-party"],
  ["100809", "Conservative list", ["conservative-list-100809", "conservative-list", "name-conservative-list"], "parties/conservative"],
  ["100813", "Democratic Partnership list", ["democratic-partnership-list-100813", "democratic-partnership-list", "name-democratic-partnership-list"], "parties/democratic-partnership"],
  ["100818", "Labour Coalition list", ["labour-coalition-list-100818", "labour-coalition-list", "name-labour-coalition-list"], "parties/labour-coalition"],
  ["102157", "Independent (Thomas O'Brien) list", ["independent-thomas-o-brien-list-102157", "independent-thomas-o-brien-list", "name-independent-thomas-o-brien-list"], "elections/northern-ireland-forum-for-political-dialogue-1996-05-30"],
  ["102158", "Ulster's Independent Voice list", ["ulster-s-independent-voice-list-102158", "name-ulster-s-independent-voice-list", "ulster-s-independent-voice-list"], "parties/ulster-s-independent-voice"],
  ["102405", "Independent (Oliver McMullan) list", ["independent-oliver-mcmuilan-list-102405", "independent-oliver-mcmuilan-list", "independent-oliver-mcmullan-list", "name-independent-oliver-mcmuilan-list", "name-independent-oliver-mcmullan-list"], "elections/northern-ireland-forum-for-political-dialogue-1996-05-30"],
  ["106321", "Communist Party of Ireland list", ["communist-party-of-ireland-list-106321", "communist-party-of-ireland-list", "name-communist-party-of-ireland-list"], "parties/communist-party-of-ireland"],
  ["106332", "Independent (Arthur Templeton) list", ["independent-arthur-templeton-list-106332", "independent-arthur-templeton-list", "name-independent-arthur-templeton-list"], "elections/northern-ireland-forum-for-political-dialogue-1996-05-30"],
  ["108579", "Ulster Christian Democratic Party list", ["ulster-christian-democratic-party-list-108579", "name-ulster-christian-democratic-party-list", "ulster-christian-democratic-party-list"], "parties/ulster-christian-democratic-party"],
]);

/** The election every retired list belongs to, which its graph entity answers with. */
export const RETIRED_PERSON_GRAPH_ELECTION = 'northern-ireland-forum-for-political-dialogue-1996-05-30';

const BY_ID = new Map(RETIRED_PERSON_IDS.map((entry) => [entry[0], entry]));
const BY_KEY = new Map(RETIRED_PERSON_IDS.flatMap((entry) => entry[2].map((key) => /** @type {[string, RetiredPerson]} */ ([key, entry]))));

/**
 * The retired person a /browse/persons/ address names, or null: one of its published slugs or
 * name keys, its bare id, or any slug ending in its id (ids are never reissued).
 * @param {unknown} slug
 * @returns {RetiredPerson | null}
 */
export function retiredPerson(slug) {
  const wanted = String(slug ?? '').toLowerCase().replace(/\/+$/, '');
  const hit = BY_KEY.get(wanted);
  if (hit) return hit;
  const id = /^(?:[a-z0-9-]+-)?(\d+)$/.exec(wanted)?.[1];
  return (id && BY_ID.get(id)) || null;
}

/**
 * The /browse/ path a retired person's address answers with, or null for any other address.
 * @param {unknown} slug
 * @returns {string | null}  "<type>/<slug>", e.g. "parties/uup"
 */
export function retiredPersonTarget(slug) {
  return retiredPerson(slug)?.[3] ?? null;
}

/** Whether a person id is retired. @param {unknown} id */
export const isRetiredPersonId = (id) => BY_ID.has(String(id ?? ''));
