/**
 * The one party resolver: a ballot label -> the party it is counted under, its id (the Browse
 * party slug, the address /browse/parties/<id>) and its name. Built from the parties registry
 * alone (data/registries/parties.json and its parts), so the election manifest, the records
 * build and Browse all fold a label the same way (Elections review of 28 Nov 2026, phase 0.1).
 *
 * The folds, in the order they apply (each later one wins over an earlier one):
 *   1. every name a party-ids.json record is known by (canonical, observed, known aliases) and
 *      its registry entity's names, to that record's id;
 *   2. the label folds Browse has always made (partyLabelFolds: the curated folds, the registry
 *      aliases and plain misspellings; only little-used labels);
 *   3. the curated merges (label-folds.json `merges`): a label that is plainly the same party
 *      even though it is used often or is a provisional registry entity (a Wikipedia article
 *      title such as "Labour Party (Ireland)", an abbreviation such as "Ir Lab", the Workers'
 *      Party ruling of 2 Nov 2026);
 *   4. a retired party address (label-folds.json `retiredSlugs`) to the party it now is.
 * A label no record names is its own party, slugged as Browse slugs it. The labels that stand
 * for no party at all (parties.json `noPartyLabels`, in candidacies) get their own id, so every
 * candidacy carries one; a blank label is "No label" (owner rule, 5 Nov 2026).
 *
 * Pure: it is handed the assembled registry (loadRegistry('parties')).
 */

/** @typedef {{ party_id?: string, canonical_name?: string, observed_names?: string[], known_aliases?: string[], occurrence_count?: number }} PartyIdRecord */
/** @typedef {{ target: string, reason: string, label: string, occurrences: number, merge?: boolean }} PartyFold */
/** @typedef {Map<string, PartyFold> & { missing: string[], ambiguous: string[] }} PartyFolds */
/** @typedef {{ id: string, name: string, folded: boolean }} ResolvedParty */
/** @typedef {{ body?: string | null, bodyGroup?: string | null, date?: string | null }} PartyContext  where and when the label was printed */
/**
 * @typedef {object} PartyResolverRegistry
 * @property {{ party_ids: PartyIdRecord[] }} labelIds
 * @property {{ entities: Array<{ id: string, name?: string, shortName?: string, aliases?: Array<string | { string: string, bodies?: string[], from?: string, until?: string }> }> }} entities
 * @property {{ folds: Record<string, { reason: string, labels: string[] }>, neverFold: string[], retiredSlugs?: Record<string, { reason: string, slugs: string[] }>, merges?: Record<string, { reason: string, name?: string, labels: string[] }> }} labelFolds
 * @property {Array<{ label: string, in: string[] }>} [noPartyLabels]
 */

const ESTABLISHED = 50;
/** The label a candidacy with nothing in its party column is shown with (election-domain NO_LABEL). */
export const PARTY_NO_LABEL = 'No label';

/** @param {unknown} value */
const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
/**
 * @template T
 * @param {T | T[] | null | undefined} value
 * @returns {NonNullable<T>[]}
 */
const list = (value) => {
  if (Array.isArray(value)) return /** @type {NonNullable<T>[]} */ (value.filter((item) => item !== null && item !== undefined && item !== ''));
  if (value === null || value === undefined || value === '') return [];
  return [/** @type {NonNullable<T>} */ (value)];
};

/**
 * A label as Browse keys party names (build-browse-indexes normalizeName): no accents, lower case,
 * every run of other characters one space.
 * @param {unknown} value
 */
export function partyNameKey(value) {
  return clean(value).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * A label's address as Browse slugs it (build-browse-indexes slugify).
 * @param {unknown} value
 */
export function partyLabelSlug(value) {
  return clean(value).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'entry';
}

/** @param {unknown} value  a name for the misspelling comparison: no accents, case, punctuation or apostrophes */
const typoKey = (value) => clean(value).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Optimal string alignment distance: insertions, deletions, substitutions and swaps of two neighbours.
 * @param {string} a
 * @param {string} b
 */
function alignmentDistance(a, b) {
  /** @type {number[][]} */
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j += 1) /** @type {number[]} */ (rows[0])[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    const row = /** @type {number[]} */ (rows[i]);
    const above = /** @type {number[]} */ (rows[i - 1]);
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(/** @type {number} */ (above[j]) + 1, /** @type {number} */ (row[j - 1]) + 1, /** @type {number} */ (above[j - 1]) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(/** @type {number} */ (row[j]), /** @type {number} */ (/** @type {number[]} */ (rows[i - 2])[j - 2]) + 1);
    }
  }
  return /** @type {number} */ (/** @type {number[]} */ (rows[a.length])[b.length]);
}

/**
 * A plain typing error: the same number of words, one or two of them differing by at most one edit
 * (two for words of eight letters or more), with the same first letter, five letters or more, and
 * not itself a word of another party's name.
 * @param {string[]} words
 * @param {string[]} targetWords
 * @param {Set<string>} vocabulary
 */
function isTypo(words, targetWords, vocabulary) {
  if (words.length !== targetWords.length) return false;
  let differing = 0;
  for (let i = 0; i < words.length; i += 1) {
    const word = /** @type {string} */ (words[i]);
    const target = /** @type {string} */ (targetWords[i]);
    if (word === target) continue;
    if (word.length < 5 || target.length < 5 || word[0] !== target[0] || vocabulary.has(word)) return false;
    if (alignmentDistance(word, target) > (Math.min(word.length, target.length) >= 8 ? 2 : 1)) return false;
    differing += 1;
  }
  return differing > 0 && differing <= 2;
}

/** @param {PartyIdRecord} party */
const recordId = (party) => party.party_id || `party:${partyLabelSlug(party.canonical_name)}`;

/**
 * Which party-ids.json labels are another party under a different spelling: Browse's folds (moved
 * here from build-browse-indexes.mjs unchanged), then the curated merges, which may fold any label.
 *
 * Browse's folds, each auditable: (1) the curated `folds` (misspellings, the party's other name, a
 * leader's name or an occupation in the party field); (2) a label that is exactly a registry
 * party's alias; (3) plain typing errors. Only a little-used label (fewer than 50 appearances, and
 * not a registry party) is folded, never one on `neverFold`. A label matching two parties is not.
 * @param {PartyResolverRegistry} registry
 * @returns {PartyFolds}
 */
export function partyLabelFolds(registry) {
  const parties = registry.labelIds.party_ids || [];
  const entities = new Map(registry.entities.entities.map((e) => [e.id, e]));
  const aliasesOf = (/** @type {{ aliases?: Array<string | { string: string }> } | undefined} */ entry) => list(entry?.aliases)
    .map((alias) => (typeof alias === 'string' ? alias : alias?.string)).filter(Boolean);
  const curated = registry.labelFolds;
  const ids = new Set(parties.map(recordId));
  const byLabel = new Map(parties.map((party) => [clean(party.canonical_name), party]));
  const never = new Set(list(curated.neverFold).map(clean));
  const isEstablished = (/** @type {PartyIdRecord} */ party) => entities.has(recordId(party).replace(/^party:/, '')) || Number(party.occurrence_count) >= ESTABLISHED;
  /** @type {string[]} */
  const missing = [];
  /** @type {string[]} */
  const ambiguous = [];
  /** @type {PartyFolds} */
  const folds = Object.assign(new Map(), { missing, ambiguous });
  const add = (/** @type {PartyIdRecord} */ party, /** @type {string} */ target, /** @type {string} */ reason) => {
    const sourceId = recordId(party);
    if (sourceId === target || !ids.has(target) || folds.has(sourceId)) return;
    if (isEstablished(party) || never.has(clean(party.canonical_name))) return;
    folds.set(sourceId, { target, reason, label: clean(party.canonical_name), occurrences: Number(party.occurrence_count) || 0 });
  };

  for (const [targetSlug, group] of Object.entries(curated.folds || {})) {
    for (const label of list(group.labels)) {
      const party = byLabel.get(clean(label));
      if (!party) missing.push(label);
      else add(party, `party:${targetSlug}`, `curated: ${group.reason}`);
    }
  }

  /** @type {Map<string, string>} */
  const aliasTarget = new Map();
  for (const [id, entry] of entities) {
    if (!ids.has(`party:${id}`)) continue;
    for (const alias of [entry.name, entry.shortName, ...aliasesOf(entry)]) if (alias) aliasTarget.set(typoKey(alias), `party:${id}`);
  }
  for (const party of parties) {
    const target = aliasTarget.get(typoKey(party.canonical_name));
    if (target) add(party, target, 'a name of this party in the party registry');
  }

  /** @type {Array<{ id: string, name: string, words: string[] }>} */
  const targets = [];
  /** @type {Set<string>} */
  const vocabulary = new Set();
  for (const party of parties) {
    if (!isEstablished(party)) continue;
    const entry = entities.get(recordId(party).replace(/^party:/, ''));
    for (const name of [party.canonical_name, entry?.name, ...list(party.known_aliases)]) {
      const key = typoKey(name);
      if (key.length < 10) continue;
      const words = key.split(' ');
      targets.push({ id: recordId(party), name: clean(name), words });
      for (const word of words) vocabulary.add(word);
    }
  }
  for (const party of parties) {
    if (folds.has(recordId(party)) || isEstablished(party)) continue;
    const key = typoKey(party.canonical_name);
    if (key.length < 10) continue;
    const words = key.split(' ');
    /** @type {Map<string, string>} */
    const matched = new Map();
    for (const target of targets) if (isTypo(words, target.words, vocabulary)) matched.set(target.id, target.name);
    if (matched.size === 1) {
      const [[target, name]] = /** @type {[[string, string]]} */ ([...matched]);
      add(party, target, `misspelling of "${name}"`);
    } else if (matched.size > 1) {
      ambiguous.push(`${party.canonical_name} (${[...matched.keys()].join(', ')})`);
    }
  }

  // The curated merges: reviewed, so neither use nor a provisional registry entry stops them.
  for (const [targetSlug, group] of Object.entries(curated.merges || {})) {
    for (const label of list(group.labels)) {
      const party = byLabel.get(clean(label));
      if (!party) continue;   // a label only the results carry: resolved by name below
      const sourceId = recordId(party);
      if (sourceId === `party:${targetSlug}`) continue;
      folds.set(sourceId, { target: `party:${targetSlug}`, reason: `merged: ${group.reason}`, label: clean(party.canonical_name), occurrences: Number(party.occurrence_count) || 0, merge: true });
    }
  }
  return folds;
}

/**
 * The resolver. `resolve(label)` -> { id, name, folded } for any label (blank included);
 * `aliasToId` is the name-key -> 'party:<id>' map Browse links party names with; `folds` the folds.
 * @param {PartyResolverRegistry} registry
 */
export function createPartyResolver(registry) {
  const parties = registry.labelIds.party_ids || [];
  const entities = new Map(registry.entities.entities.map((e) => [e.id, e]));
  const folds = partyLabelFolds(registry);
  /** @type {Map<string, string>} name key -> 'party:<slug>' */
  const aliasToId = new Map();
  /** @type {Map<string, string>} 'party:<slug>' -> its name */
  const nameOf = new Map();
  const aliasesOf = (/** @type {{ aliases?: Array<string | { string: string }> } | undefined} */ entry) => list(entry?.aliases)
    .map((alias) => (typeof alias === 'string' ? alias : alias?.string)).filter(Boolean);
  for (const party of parties) {
    const id = recordId(party);
    if (folds.has(id)) continue;
    const entry = entities.get(id.replace(/^party:/, ''));
    const fullName = clean(entry?.name || '');
    const shortName = clean(party.canonical_name || id);
    nameOf.set(id, fullName || shortName);
    const names = [shortName, ...list(party.observed_names), ...list(party.known_aliases), ...aliasesOf(entry),
      ...(fullName ? [fullName] : []), ...(entry?.shortName ? [entry.shortName] : [])];
    for (const name of names) if (name) aliasToId.set(partyNameKey(name), id);
  }
  // A record's own name is that record, whatever other party lists it as an alias ("Unionist",
  // which neverFold keeps apart, is not the Irish Unionist Alliance; "Conservative Unionist" is not
  // the Conservatives): as Browse linked names before the resolver.
  for (const party of parties) {
    const id = recordId(party);
    if (!folds.has(id) && party.canonical_name) aliasToId.set(partyNameKey(party.canonical_name), id);
  }
  for (const party of parties) {
    const fold = folds.get(recordId(party));
    if (!fold) continue;
    for (const name of [party.canonical_name, ...list(party.observed_names), ...list(party.known_aliases)]) {
      if (name) aliasToId.set(partyNameKey(name), fold.target);
    }
  }
  // Merged labels that are no party-ids record (only the results carry them).
  /** @type {Map<string, string[]>} 'party:<slug>' -> the merged labels' own slugs, kept as old addresses */
  const mergedSlugs = new Map();
  for (const [targetSlug, group] of Object.entries(registry.labelFolds.merges || {})) {
    if (group.name && !nameOf.has(`party:${targetSlug}`)) nameOf.set(`party:${targetSlug}`, clean(group.name));
    for (const label of list(group.labels)) {
      const key = partyNameKey(label);
      const before = aliasToId.get(key) || `party:${partyLabelSlug(label)}`;
      aliasToId.set(key, `party:${targetSlug}`);
      const old = before.replace(/^party:/, '');
      if (old !== targetSlug && !nameOf.has(before)) mergedSlugs.set(`party:${targetSlug}`, [...(mergedSlugs.get(`party:${targetSlug}`) || []), old]);
    }
  }
  // Aliases narrowed to bodies and a half-open date window (party_registry.json aliasResolution):
  // "Republican" is Sinn Féin in the Dáil of 1923-27, not a party of its own. Only for an entity
  // that is itself a party here.
  /** @type {Map<string, Array<{ id: string, bodies: string[], from: string, until: string }>>} */
  const scoped = new Map();
  for (const entity of registry.entities.entities) {
    if (!nameOf.has(`party:${entity.id}`)) continue;
    for (const alias of entity.aliases || []) {
      if (typeof alias === 'string' || !(alias.bodies || alias.from || alias.until)) continue;
      const key = partyNameKey(alias.string);
      scoped.set(key, [...(scoped.get(key) || []), { id: entity.id, bodies: alias.bodies || [], from: alias.from || '', until: alias.until || '' }]);
    }
  }
  /** @type {Map<string, string>} retired slug -> the slug it now is */
  const retired = new Map();
  for (const [slug, entry] of Object.entries(registry.labelFolds.retiredSlugs || {})) for (const old of entry.slugs) retired.set(old, slug);
  /** @type {Map<string, string>} name key of a no-party label -> that label */
  const noParty = new Map((registry.noPartyLabels || []).filter((row) => row.in.includes('candidacies')).map((row) => [partyNameKey(row.label), row.label]));
  if (!noParty.has(partyNameKey(PARTY_NO_LABEL))) noParty.set(partyNameKey(PARTY_NO_LABEL), PARTY_NO_LABEL);

  /** @type {Map<string, ResolvedParty>} */
  const cache = new Map();
  /**
   * @param {unknown} label  a candidacy's party label as the results carry it
   * @param {PartyContext} [context]  the election, for the registry's narrowed aliases
   * @returns {ResolvedParty}
   */
  const resolve = (label, context) => {
    const text = clean(label);
    const key = partyNameKey(text);
    const narrowed = context && scoped.get(key)?.find((rule) => (!rule.bodies.length || rule.bodies.includes(String(context.body || '')) || rule.bodies.includes(String(context.bodyGroup || '')))
      && (!rule.from || String(context.date || '') >= rule.from) && (!rule.until || String(context.date || '') < rule.until));
    if (narrowed) {
      const slug = retired.get(narrowed.id) || narrowed.id;
      return { id: slug, name: /** @type {string} */ (nameOf.get(`party:${slug}`)), folded: true };
    }
    const hit = cache.get(text);
    if (hit) return hit;
    /** @type {ResolvedParty} */
    let out;
    if (!key || noParty.has(key)) {
      const name = noParty.get(key) || PARTY_NO_LABEL;
      out = { id: partyLabelSlug(name), name, folded: false };
    } else {
      const known = aliasToId.get(key);
      let slug = (known || `party:${partyLabelSlug(text)}`).replace(/^party:/, '');
      slug = retired.get(slug) || slug;
      const name = nameOf.get(`party:${slug}`) || text;
      out = { id: slug, name, folded: partyNameKey(name) !== key };
    }
    cache.set(text, out);
    return out;
  };
  /** @param {string} id  a resolved id: is it the absence of a party? */
  const isNoParty = (id) => [...noParty.values()].some((label) => partyLabelSlug(label) === id);
  return {
    resolve,
    isNoParty,
    /** @param {unknown} label  does the party it names depend on the election (a narrowed alias)? */
    isContextual: (label) => scoped.has(partyNameKey(clean(label))),
    aliasToId,
    folds,
    /** @param {string} id  a party id: its name, or null for one the registry does not name */
    nameOf: (id) => nameOf.get(`party:${id}`) ?? null,
    /** @param {string} id */
    mergedSlugsOf: (id) => [...new Set(mergedSlugs.get(`party:${id}`) || [])],
  };
}

/**
 * @typedef {{ bodies?: string[], from?: string, until?: string, colour: string, note?: string }} PartyColourWhen  another colour of the same id, for some bodies or a half-open date window
 * @typedef {{ party: string, colour: string, note?: string, when?: PartyColourWhen[] }} PartyColourRow  a party's colour by its id: the one authority
 * @typedef {{ party: string, id?: string, body?: string, colour?: string, fileWins?: true, note?: string }} PartyNameRow  a name a reader looks a party up by: the party's id, or a colour of its own
 * @typedef {{ elections: PartyNameRow[], electionsById: PartyColourRow[], mapLocal: PartyNameRow[], mapRoi: PartyNameRow[], mapFill?: PartyColourRow[], viewer: PartyNameRow[] }} PartyPalettes
 */

/**
 * The colour of a party by its id, from the palettes' `electionsById` (the one authority: the
 * owner's rule of 20 Dec 2026 is in that file's description). The context picks a row's `when`:
 * the Greens of the two jurisdictions are one id and two colours; without one, the row's own.
 * @param {{ palettes: Pick<PartyPalettes, 'electionsById'> }} registry
 * @returns {(partyId: unknown, context?: PartyContext) => string} '' for a party with no colour
 */
export function createPartyColours(registry) {
  const byId = new Map(registry.palettes.electionsById.map((row) => [row.party, row]));
  return (partyId, context) => {
    const row = byId.get(String(partyId ?? ''));
    if (!row) return '';
    const date = String(context?.date || '');
    const when = context && (row.when || []).find((rule) => (!rule.bodies || rule.bodies.includes(String(context.body || '')) || rule.bodies.includes(String(context.bodyGroup || '')))
      && (!rule.from || date >= rule.from) && (!rule.until || (date !== '' && date < rule.until)));
    return (when || row).colour.toLowerCase();
  };
}

/**
 * A name-keyed palette as [name, colour]: each row in the colour of the party it names.
 * @param {{ palettes: PartyPalettes }} registry
 * @param {'elections' | 'mapLocal' | 'mapRoi' | 'viewer'} palette
 * @returns {Array<[string, string]>}
 */
export function paletteColours(registry, palette) {
  const colourOf = createPartyColours(registry);
  return (registry.palettes[palette] || []).map(({ party, id, body, colour }) => [party, colour || colourOf(id, body ? { body } : undefined)]);
}

/**
 * The colours by party id, for a reader with no election to hand: [party id, colour], sorted by id.
 * @param {{ palettes: Pick<PartyPalettes, 'electionsById'> }} registry
 * @returns {Array<[string, string]>}
 */
export function electionColoursById(registry) {
  return registry.palettes.electionsById.map(({ party, colour }) => /** @type {[string, string]} */ ([party, colour.toLowerCase()]))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * The names the registry knows parties by, each with the party it resolves to with no election to
 * hand: the names of the ids given; every record's own name, short name and spellings; then every
 * label the results print and every label folded or merged into a party ("Communist
 * (Marxist-Leninist)").
 * @param {PartyResolverRegistry} registry
 * @param {Iterable<string>} ids
 * @returns {Array<{ name: string, id: string }>}
 */
function registryNames(registry, ids) {
  const { resolve, nameOf } = createPartyResolver(registry);
  /** @type {Set<string>} */
  const labels = new Set();
  const add = (/** @type {unknown} */ value) => { const name = clean(value); if (name) labels.add(name); };
  for (const id of ids) if (resolve(nameOf(id)).id === id) add(nameOf(id));
  // Every record of the registry, one folded into another party too ("Irish Independence Party" into iip).
  for (const { name, shortName, aliases } of registry.entities.entities) {
    for (const value of [name, shortName, ...(aliases || []).map((alias) => (typeof alias === 'string' ? alias : alias.string))]) add(value);
  }
  for (const record of registry.labelIds.party_ids || []) add(record.canonical_name);
  for (const { labels: folded } of [...Object.values(registry.labelFolds.folds), ...Object.values(registry.labelFolds.merges || {})]) folded.forEach(add);
  return [...labels].map((name) => ({ name, id: resolve(name).id }));
}

/**
 * The colours some parties take where they fill an area on a map (the palettes' `mapFill`, by party
 * id), for a reader with a name and a colour: by every name of those parties that settles the party
 * alone (none with brackets), and by the party's own colour where no other party has it (so a label that depends on the
 * election, which the build stamped with the party's colour, is filled too).
 * @param {PartyResolverRegistry & { palettes: PartyPalettes }} registry
 * @returns {{ names: Array<[string, string]>, byColour: Array<[string, string]> }}
 */
export function mapFillColours(registry) {
  const { isContextual } = createPartyResolver(registry);
  const colourOf = createPartyColours(registry);
  const fills = new Map((registry.palettes.mapFill || []).map((row) => [row.party, row.colour.toLowerCase()]));
  // A name with brackets is left to the colour: a reader that folds them away would read another party's name.
  const names = registryNames(registry, fills.keys()).filter(({ name, id }) => fills.has(id) && !isContextual(name) && !name.includes('('));
  /** @type {Map<string, Set<string>>} a colour -> the parties drawn in it */
  const owners = new Map();
  for (const { party, colour } of registry.palettes.electionsById) {
    const key = colour.toLowerCase();
    owners.set(key, (owners.get(key) || new Set()).add(party));
  }
  /** @type {Array<[string, string]>} */
  const byColour = [];
  for (const [id, fill] of fills) {
    const own = colourOf(id);
    const sharers = [...(owners.get(own) || [])];
    if (own && sharers.every((party) => fills.get(party) === fill) && !byColour.some(([colour]) => colour === own)) byColour.push([own, fill]);
  }
  return { names: names.map(({ name, id }) => /** @type {[string, string]} */ ([name, /** @type {string} */ (fills.get(id))])), byColour };
}

/**
 * A name as a reader without brackets folds it (election-domain.mjs normalizeName drops them).
 * @param {string} name
 */
const unbracketedKey = (name) => partyNameKey(name.replace(/\([^)]*\)/g, ' '));

/**
 * The election palette by name, for a reader that has only a label: the names the registry gives
 * each coloured party (its own, its short name, its spellings), then the palette's `elections`
 * rows. `fileWins` are the names that do not settle the colour alone: a label two parties share
 * ("National Party"), a party with a `when`, and the rows marked so (Yes and No). For those the
 * colour the build stamped on the candidacy stands. `bracketed` are the labels that only their
 * brackets tell from another party's ("Communist Party of Ireland (Marxist-Leninist)"), as printed:
 * a reader that folds brackets away looks there first.
 * @param {PartyResolverRegistry & { palettes: PartyPalettes }} registry
 * @returns {{ colours: Array<[string, string]>, fileWins: string[], bracketed: Array<[string, string]> }}
 */
export function electionNameColours(registry) {
  const { isContextual } = createPartyResolver(registry);
  const colourOf = createPartyColours(registry);
  const varies = new Set(registry.palettes.electionsById.filter((row) => row.when).map((row) => row.party));
  /** @type {Map<string, { name: string, colour: string, fileWins: boolean }>} the name as a reader folds it -> its colour */
  const out = new Map();
  const coloured = registryNames(registry, registry.palettes.electionsById.map((row) => row.party)).filter(({ id }) => colourOf(id));
  // The names without brackets first: theirs is the colour the folded name has.
  for (const { name, id } of coloured.toSorted((a, b) => Number(a.name.includes('(')) - Number(b.name.includes('(')))) {
    const key = unbracketedKey(name);
    if (key && !out.has(key)) out.set(key, { name, colour: colourOf(id), fileWins: varies.has(id) || isContextual(name) });
  }
  for (const { party, id, body, colour, fileWins } of registry.palettes.elections) {
    out.set(unbracketedKey(party), { name: party, colour: colour || colourOf(id, body ? { body } : undefined), fileWins: Boolean(fileWins) || varies.has(String(id)) || isContextual(party) });
  }
  return {
    colours: [...out.values()].map((row) => [row.name, row.colour]),
    fileWins: [...out.values()].filter((row) => row.fileWins).map((row) => row.name),
    bracketed: coloured.filter(({ name, id }) => name.includes('(') && out.get(unbracketedKey(name))?.colour !== colourOf(id)).map(({ name, id }) => [name, colourOf(id)])
  };
}
