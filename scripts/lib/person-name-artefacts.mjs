/**
 * Which candidate names are not people, decided in one place.
 *
 * WHY THIS IS SHARED
 *
 * Three things need this answer and must not disagree about it: buildPersons, which
 * should not mint a person from a name that is not one; the review audit, which reports
 * what is left; and anything later that walks the persons index. The same rule written
 * out twice is how "how many maps" once produced three different answers in this repo.
 *
 * WHAT IT CATCHES
 *
 * Something upstream of Civgraph split a "Name, Party" string in the wrong place and put
 * the TAIL OF THE PARTY into the candidate name field, in the Northern Ireland local
 * government bundles for 2014, 2019 and 2023:
 *
 *     name="Party"    party="SDLP"        <- ...Social Democratic and Labour PARTY
 *     name="Voice"    party="TUV"         <- Traditional Unionist VOICE
 *     name="Ireland"  party="Alliance"    <- Alliance Party of Northern IRELAND
 *     name="Féin"     party="Sinn Féin"   <- Sinn FÉIN
 *
 * The defect is in the vendored source, not in this repo's ingest: the source rows carry
 * `"Firstname": ""` with the fragment already sitting in `Surname`, so the real name is
 * absent rather than mangled. The 67 rows are listed in data/elections/persons/
 * unnamed-candidacies.csv, and all have since been named from the result sheets and ARK
 * (source-checked fixes; the last, Downpatrick 2023, on 26 Dec 2026). Should another be
 * imported, its row stays and only the PERSON is suppressed: the votes are genuine.
 *
 * scripts/check/rules/candidate-name-party.mjs guards the candidate rows themselves and
 * stops new fragments appearing. This governs the separate question of whether a name
 * earns an entry in the persons index.
 *
 * WHY THE RULE IS SHAPED THIS WAY
 *
 * A name is only a fragment if it is a SINGLE WORD and that word is the LAST of a MULTI-WORD
 * party name. The last, since the fault leaves the tail: any word of any party took a Labour
 * candidate printed "King" (Drogheda, 1974) for the "Reverend Juan King All Night Party", and
 * his name linked to a page that was not there. The rest is load-bearing too, and the reason is Denis Ireland, a real
 * Northern Ireland senator, alongside Boyd Ireland. A rule matching any name CONTAINING
 * a party word deletes them both. A rule rejecting single-word names deletes the bare
 * surnames that are common in older sources. The names it was made for are Party, Ireland,
 * Voice and Féin.
 *
 * Two kinds are deliberately NOT treated as non-people, because they are real entities
 * with unresolved modelling questions rather than junk:
 *
 *   candidate-list          "Independent (Alan Chambers) list" stood in real elections.
 *                           It wants an entity type of its own, not deletion.
 *   wikipedia-disambiguator "Frederick Thompson (Northern Irish politician)" IS a person.
 *                           The qualifier exists because more than one of him does, so
 *                           stripping it needs a collision check first.
 *
 * See docs/review/PERSON-NAME-ARTEFACTS.md.
 */

/** Rules whose subjects are not people and must not enter the persons index. */
/** @type {Set<string | null>} */
export const NOT_A_PERSON = new Set([
  'party-name-fragment',
  'bare-disambiguator',
  'name-is-a-party',
]);

/** Rules whose subjects are real entities that still need a modelling decision. */
export const NEEDS_DECISION = new Set([
  'candidate-list',
  'wikipedia-disambiguator',
]);

export const RULE_NOTES = {
  'party-name-fragment': 'a single word that ends a multi-word party name',
  'bare-disambiguator': 'the whole name is a parenthesised qualifier',
  'name-is-a-party': 'the name is exactly a known party name',
  'candidate-list': 'this is a list name, not a person',
  'wikipedia-disambiguator': 'a real person whose name kept a Wikipedia qualifier',
};

/**
 * A party-shaped record (parties registry entry, Browse party): the name fields read here.
 * @typedef {{ title?: string, canonicalName?: string, name?: string, observedNames?: string[] }} PartyLike
 * @typedef {{ partyNames: Set<string>, partyTails: Set<string> }} PartyVocabulary
 */

/**
 * Party vocabulary, derived from the data rather than a hardcoded list that would rot.
 *
 * `records` is anything iterable of party-shaped objects; title, canonicalName and
 * observedNames are all read where present.
 * @param {Iterable<PartyLike | null | undefined> | null | undefined} records
 * @returns {PartyVocabulary}
 */
export function buildPartyVocabulary(records) {
  /** @type {Set<string>} */
  const partyNames = new Set();
  for (const party of records || []) {
    const values = [party?.title, party?.canonicalName, party?.name, ...(party?.observedNames || [])];
    for (const value of values) {
      if (value) partyNames.add(String(value).toLowerCase().trim());
    }
  }
  // Only the last word of MULTI-word party names, and only longer ones: a short token would
  // match far too much, and a single-word party name is handled by the exact-match rule instead.
  /** @type {Set<string>} */
  const partyTails = new Set();
  for (const name of partyNames) {
    const words = name.split(/\s+/);
    const tail = words.at(-1) || '';
    if (words.length > 1 && tail.length > 3) partyTails.add(tail);
  }
  return { partyNames, partyTails };
}

/**
 * Returns the rule a name breaks, or null when it looks like a person.
 * Order matters: the exact-party check runs before the fragment check so a single-word
 * party name is reported as what it is.
 * @param {string | null | undefined} rawName
 * @param {PartyVocabulary | null | undefined} vocabulary
 */
export function classifyPersonName(rawName, vocabulary) {
  const name = String(rawName || '').trim();
  if (!name) return null;
  const lower = name.toLowerCase();
  const partyNames = vocabulary?.partyNames || new Set();
  const partyTails = vocabulary?.partyTails || new Set();

  if (partyNames.has(lower)) return 'name-is-a-party';
  if (!name.includes(' ') && partyTails.has(lower)) return 'party-name-fragment';
  if (/^\(.*\)$/.test(name)) return 'bare-disambiguator';
  if (/\(.*\)/.test(name) && /\blist\b/i.test(name)) return 'candidate-list';
  if (/\((politician|Northern Irish politician|Northern Ireland politician)\)/i.test(name)) {
    return 'wikipedia-disambiguator';
  }
  return null;
}

/**
 * Removes a Wikipedia disambiguator from a display name.
 *
 * "Frederick Thompson (Northern Irish politician)" is an article title; the qualifier is
 * scaffolding from the source, not part of anyone's name. It is stripped for display
 * only, leaving the candidate rows saying what the source said.
 *
 * Safe to do now and not before. The qualifier existed precisely because more than one
 * Frederick Thompson does, so removing it used to risk presenting two people as one.
 * Identity now rides on the registry id, which is in the slug, and the three ids that
 * were really one man were merged as WIKI-DISAMBIGUATED first.
 * @param {string | null | undefined} rawName
 */
export function stripWikipediaQualifier(rawName) {
  const name = String(rawName || '').trim();
  if (classifyPersonName(name, null) !== 'wikipedia-disambiguator') return name;
  return name.replace(/\s*\([^)]*\bpolitician\b[^)]*\)\s*$/i, '').trim() || name;
}

/**
 * True when the name must not become an entry in the persons index.
 * @param {string | null | undefined} rawName
 * @param {PartyVocabulary | null | undefined} vocabulary
 */
export function isNotAPerson(rawName, vocabulary) {
  return NOT_A_PERSON.has(classifyPersonName(rawName, vocabulary));
}
