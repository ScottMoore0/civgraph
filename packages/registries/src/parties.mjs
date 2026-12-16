/**
 * The parties registry: data/registries/parties.json (the abbreviations, and the names of the
 * party files) joined with those files by loadRegistry('parties'). The joined value:
 *
 *   { schemaVersion, description, parts, abbreviations, notParties, noPartyLabels,
 *     entities, lifespans, lineage, events, wikidata, wikidataOverrides,
 *     labelIds, labelFolds, labelInterpretations, colourReviewOverrides, palettes }
 *
 * each of the last eleven the parsed file of that role (palettes: the party colour palettes the
 * election domain and the map app draw with, data/registries/parties/palettes.json). Pure (no I/O) apart from assembleParties,
 * which is handed a reader.
 */

import { compareDatePrefix } from './dates.mjs';

/** @typedef {import('@civgraph/types').PartiesRegistry} PartiesRegistry */
/** @typedef {import('@civgraph/types').PartiesRegistryTypes.Entity} PartyEntity */
/** @typedef {{ abbreviation: string, fullName: string }} PartyAbbreviation */

/**
 * The registry with each part read through `readJson(relPath)`; loadRegistry checks the result
 * against the schema.
 * @param {(rel: string) => unknown} readJson
 * @param {{ [field: string]: unknown, parts?: { [role: string]: string } }} manifest data/registries/parties.json
 * @returns {{ [field: string]: unknown }}
 */
export function assembleParties(readJson, manifest) {
  /** @type {{ [field: string]: unknown }} */
  const out = { ...manifest };
  for (const [role, rel] of Object.entries(manifest.parts || {})) out[role] = readJson(rel);
  return out;
}

/**
 * A label folded for matching, exactly as packages/core/src/party-names.mjs keys its spellings: accents,
 * a trailing ballot-paper "Lozenge", "&", full stops and apostrophes, dashes, slashes and commas.
 * @param {unknown} value
 * @returns {string}
 */
export function partyLabelKey(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+lozenge$/i, '')
    .replace(/&/g, ' and ')
    .replace(/[.'’`]/g, '')
    .replace(/[–—\-_/,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * key -> { abbreviation, fullName }: the first row naming a spelling wins (packages/core/src/party-names.mjs BY_KEY).
 * @param {Pick<PartiesRegistry, 'abbreviations'>} registry
 * @returns {Map<string, PartyAbbreviation>}
 */
export function abbreviationIndex(registry) {
  /** @type {Map<string, PartyAbbreviation>} */
  const byKey = new Map();
  for (const { abbreviation, fullName, spellings = [] } of registry.abbreviations) {
    for (const spelling of [abbreviation, fullName, ...spellings]) {
      const k = partyLabelKey(spelling);
      if (k && !byKey.has(k)) byKey.set(k, { abbreviation, fullName });
    }
  }
  return byKey;
}

/**
 * { abbreviation, fullName } for a label as spelled in the data, or null (packages/core/src/party-names.mjs partyInfo).
 * @param {Map<string, PartyAbbreviation>} index from abbreviationIndex
 * @param {unknown} value
 * @returns {PartyAbbreviation | null}
 */
export function partyInfoFrom(index, value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  return index.get(partyLabelKey(text)) || index.get(partyLabelKey(text.replace(/\s*\([^)]*\)\s*$/, ''))) || null;
}

/**
 * id -> entity of party_registry.json.
 * @param {Pick<PartiesRegistry, 'entities'>} registry
 * @returns {Map<string, PartyEntity>}
 */
export function partiesById(registry) {
  return new Map(registry.entities.entities.map((e) => [e.id, e]));
}

/**
 * One party another is a subsidiary of: from when and, where it ended, until when, cited.
 * @typedef {NonNullable<PartyEntity['subsidiaryOf']>[number]} SubsidiaryOf
 */

/** @param {SubsidiaryOf} a @param {SubsidiaryOf} b */
const earliestFirst = (a, b) => a.from.localeCompare(b.from) || a.party.localeCompare(b.party);

/**
 * The parties a party is or was a subsidiary of, as its own entry states them, earliest first.
 * @param {Pick<PartiesRegistry, 'entities'>} registry
 * @param {string} id
 * @returns {SubsidiaryOf[]}
 */
export function parentPartiesOf(registry, id) {
  return [...(registry.entities.entities.find((e) => e.id === id)?.subsidiaryOf || [])].sort(earliestFirst);
}

/**
 * The inverse, derived and stored nowhere: the parties that are or were subsidiaries of a party, each
 * with the dates and citations its own entry gives, earliest first.
 * @param {Pick<PartiesRegistry, 'entities'>} registry
 * @param {string} id
 * @returns {SubsidiaryOf[]}  `party` is the subsidiary's id
 */
export function subsidiariesOf(registry, id) {
  return registry.entities.entities
    .flatMap((e) => (e.subsidiaryOf || []).filter((s) => s.party === id).map((s) => ({ ...s, party: e.id })))
    .sort(earliestFirst);
}

/**
 * A party's founding and end as far as their precision goes; a window that only matches candidacies
 * (matchingWindowOnly) is neither.
 * @param {PartyEntity} e
 */
function partyLife(e) {
  const cut = (/** @type {string | null | undefined} */ date, /** @type {string | null | undefined} */ precision) =>
    (date && !e.matchingWindowOnly ? date.slice(0, precision === 'year' ? 4 : precision === 'month' ? 7 : 10) : null);
  return { from: cut(e.founded, e.foundedPrecision), until: cut(e.dissolved, e.dissolvedPrecision) };
}

/**
 * Whether the parents of a party lead back to it.
 * @param {Map<string, PartyEntity>} byId
 * @param {string} id
 */
function isOwnAncestor(byId, id) {
  const parents = (/** @type {string} */ p) => (byId.get(p)?.subsidiaryOf || []).map((s) => s.party);
  const seen = new Set();
  const queue = parents(id).filter((p) => p !== id); // a self-link is an error of its own
  for (let p = queue.shift(); p !== undefined; p = queue.shift()) {
    if (p === id) return true;
    if (!seen.has(p)) { seen.add(p); queue.push(...parents(p)); }
  }
  return false;
}

/**
 * The rules on `subsidiaryOf`: both are parties the registry holds, none is its own subsidiary nor,
 * through others, its own parent; a relation ends no earlier than it begins, falls within both
 * parties' lives where the registry dates them, is given once for one time, and is cited.
 * @param {Pick<PartiesRegistry, 'entities'>} registry
 * @returns {string[]} errors
 */
export function subsidiaryErrors(registry) {
  /** @type {string[]} */
  const errors = [];
  const byId = partiesById(registry);
  for (const e of registry.entities.entities) {
    const relations = e.subsidiaryOf || [];
    relations.forEach((s, i) => {
      const at = `entities: ${e.id}.subsidiaryOf ${s.party} from ${s.from}`;
      const parent = byId.get(s.party);
      if (!parent) errors.push(`${at} names unknown entity ${s.party}`);
      if (parent === e) { errors.push(`${at}: a party is not its own subsidiary`); return; }
      if (!s.citations?.length) errors.push(`${at} has no citation`);
      if (s.until && compareDatePrefix(s.until, s.from) < 0) errors.push(`${at} ends before it begins (${s.until})`);
      for (const p of parent ? [e, parent] : [e]) {
        const life = partyLife(p);
        if (p.type !== 'party') errors.push(`${at}: ${p.id} is of type ${p.type}, not a party`);
        if (life.from && compareDatePrefix(s.from, life.from) < 0) errors.push(`${at} begins before ${p.id} was founded (${life.from})`);
        if (life.until && compareDatePrefix(s.until || s.from, life.until) > 0) errors.push(`${at} outlasts ${p.id} (${life.until})`);
      }
      for (const o of relations.slice(i + 1)) {
        const apart = (s.until && compareDatePrefix(o.from, s.until) >= 0) || (o.until && compareDatePrefix(s.from, o.until) >= 0);
        if (o.party === s.party && !apart) errors.push(`${at} overlaps the same relation from ${o.from}`);
      }
    });
    if (isOwnAncestor(byId, e.id)) errors.push(`entities: ${e.id}.subsidiaryOf is a cycle: its parents lead back to it`);
  }
  return errors;
}

/**
 * Every alias string of an entity (corrupted spellings included).
 * @param {Pick<PartyEntity, 'aliases'>} entity
 * @returns {string[]}
 */
export function entityAliasStrings(entity) {
  return (entity.aliases || []).map((a) => (typeof a === 'string' ? a : a.string));
}

/**
 * Ballot label -> the Browse party slug it is listed under (data/registries/parties/label-folds.json).
 * @param {Pick<PartiesRegistry, 'labelFolds'>} registry
 * @returns {Map<string, string>}
 */
export function labelFoldIndex(registry) {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const [slug, fold] of Object.entries(registry.labelFolds.folds)) for (const label of fold.labels) out.set(label, slug);
  return out;
}

/**
 * Retired Browse party slug -> the slug it now redirects to.
 * @param {Pick<PartiesRegistry, 'labelFolds'>} registry
 * @returns {Map<string, string>}
 */
export function retiredPartySlugs(registry) {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const [slug, entry] of Object.entries(registry.labelFolds.retiredSlugs || {})) for (const old of entry.slugs) out.set(old, slug);
  return out;
}

/**
 * The rules document createPartyLabelInterpreter (scripts/lib/party-label-interpretations.mjs) takes.
 * @param {Pick<PartiesRegistry, 'labelInterpretations'>} registry
 * @returns {PartiesRegistry['labelInterpretations']}
 */
export function labelInterpretationRules(registry) {
  return registry.labelInterpretations;
}

/**
 * Checks across the party files that no one file's schema can state.
 * @param {PartiesRegistry} registry
 * @returns {string[]} errors
 */
export function checkParties(registry) {
  /** @type {string[]} */
  const errors = [];
  const entities = registry.entities.entities;
  /** @type {Set<string>} */
  const ids = new Set();
  for (const e of entities) {
    if (ids.has(e.id)) errors.push(`entities: duplicate id ${e.id}`);
    ids.add(e.id);
    if (!(e.type in registry.entities.types)) errors.push(`entities: ${e.id} has undeclared type ${e.type}`);
  }
  for (const e of entities) {
    for (const f of /** @type {const} */ (['splitFrom', 'successor', 'predecessor'])) {
      if (e[f] && !ids.has(e[f])) errors.push(`entities: ${e.id}.${f} names unknown entity ${e[f]}`);
    }
    for (const old of e.formerIds || []) if (ids.has(old)) errors.push(`entities: ${e.id}.formerIds ${old} is still a live id`);
  }
  errors.push(...subsidiaryErrors(registry));
  const byId = partiesById(registry);
  for (const p of registry.lifespans.parties) {
    const e = byId.get(p.id);
    if (!e) { errors.push(`lifespans: ${p.id} is not an entity`); continue; }
    for (const f of /** @type {const} */ (['name', 'founded', 'foundedPrecision', 'dissolved', 'status'])) {
      if ((e[f] ?? null) !== (p[f] ?? null)) errors.push(`lifespans: ${p.id}.${f} is ${JSON.stringify(p[f])}, the entity says ${JSON.stringify(e[f])}`);
    }
  }
  const labelIds = new Set(registry.labelIds.party_ids.map((p) => p.party_id));
  const canonical = new Set(registry.labelIds.party_ids.map((p) => p.canonical_name));
  if (labelIds.size !== registry.labelIds.party_ids.length) errors.push('labelIds: duplicate party_id');
  for (const [alias, id] of Object.entries(registry.labelIds.aliases)) if (!labelIds.has(id)) errors.push(`labelIds: alias ${JSON.stringify(alias)} -> unknown ${id}`);
  const neverFold = new Set(registry.labelFolds.neverFold);
  /** @type {Map<string, string>} */
  const folded = new Map();
  for (const [slug, fold] of Object.entries(registry.labelFolds.folds)) {
    for (const label of fold.labels) {
      if (!canonical.has(label)) errors.push(`labelFolds: ${slug} label ${JSON.stringify(label)} is not a canonical_name of party-ids.json`);
      if (neverFold.has(label)) errors.push(`labelFolds: ${JSON.stringify(label)} is both folded and neverFold`);
      if (folded.has(label)) errors.push(`labelFolds: ${JSON.stringify(label)} folds into ${folded.get(label)} and ${slug}`);
      folded.set(label, slug);
    }
  }
  for (const label of neverFold) if (!canonical.has(label)) errors.push(`labelFolds: neverFold ${JSON.stringify(label)} is not a canonical_name`);
  const retired = retiredPartySlugs(registry);
  for (const old of retired.keys()) if (old in registry.labelFolds.folds) errors.push(`labelFolds: retired slug ${old} still folds labels`);
  /** @type {PartiesRegistry['labelInterpretations']['regions']} */
  const regions = registry.labelInterpretations.regions || {};
  registry.labelInterpretations.rules.forEach((rule, i) => {
    if (rule.region && !regions[rule.region]) errors.push(`labelInterpretations: rules[${i}] names unknown region ${rule.region}`);
    if (!rule.printed && !rule.whenParty) errors.push(`labelInterpretations: rules[${i}] matches nothing (no printed, no whenParty)`);
  });
  /** @type {Map<string, string>} */
  const regionOf = new Map();
  for (const [name, region] of Object.entries(regions)) {
    for (const body of region.bodies) {
      if (regionOf.has(body)) errors.push(`labelInterpretations: body ${body} is in regions ${regionOf.get(body)} and ${name}`);
      regionOf.set(body, name);
    }
  }
  /** @type {Set<string>} */
  const abbreviations = new Set();
  for (const row of registry.abbreviations) {
    if (abbreviations.has(row.abbreviation)) errors.push(`abbreviations: ${row.abbreviation} is listed twice`);
    abbreviations.add(row.abbreviation);
  }
  const index = abbreviationIndex(registry);
  for (const label of registry.notParties) if (index.has(partyLabelKey(label))) errors.push(`notParties: ${label} also has an abbreviation`);
  const noParty = registry.noPartyLabels.map((row) => row.label);
  for (const label of new Set(noParty)) if (noParty.filter((l) => l === label).length > 1) errors.push(`noPartyLabels: ${label} is listed twice`);
  for (const label of noParty) if (index.has(partyLabelKey(label))) errors.push(`noPartyLabels: ${label} also has an abbreviation`);
  for (const id of Object.keys(registry.wikidataOverrides).filter((k) => !k.startsWith('_'))) {
    if (registry.wikidataOverrides[id] !== null && !/^Q\d+$/.test(/** @type {string} */ (registry.wikidataOverrides[id]))) errors.push(`wikidataOverrides: ${id} is not a Q id or null`);
  }
  return errors;
}
