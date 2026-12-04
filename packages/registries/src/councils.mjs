/**
 * The councils registry (data/registries/councils.json): every council the site files elections,
 * offices or boundaries under, one entry each, and the views the code used to keep as literals.
 *
 * Pure (no I/O): pass it the parsed registry, from loadRegistry('councils') in Node or the
 * generated browser module. Each view below names the literal it replaces; the parity tests
 * (tests/unit/registries-councils.test.mjs) hold each view equal to that literal until the
 * literal is gone.
 */

/** @typedef {import('@civgraph/types').CouncilsRegistry} CouncilsRegistry */
/** @typedef {import('@civgraph/types').Council} Council */
/** @typedef {keyof NonNullable<Council['flags']>} CouncilFlag */

/**
 * Lower-case ASCII words, as scripts/lib/election-names.mjs normalises a body name.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeCouncilName(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const list = (/** @type {CouncilsRegistry} */ registry) => registry.councils;
const flagged = (/** @type {CouncilsRegistry} */ registry, /** @type {CouncilFlag} */ flag) => list(registry).filter((c) => c.flags?.[flag]);

/**
 * id -> council.
 * @param {CouncilsRegistry} registry
 * @returns {Map<string, Council>}
 */
export function councilsById(registry) {
  return new Map(list(registry).map((c) => [c.id, c]));
}

/**
 * Councils filed under an elections body slug (one per pre-1973 council; many for local-government).
 * @param {CouncilsRegistry} registry
 * @param {string} bodySlug
 * @returns {Council[]}
 */
export function councilsByBodySlug(registry, bodySlug) {
  return list(registry).filter((c) => c.bodySlug === bodySlug);
}

/**
 * The council a body slug names (pre-1973 councils, whose body is the council), or null.
 * @param {CouncilsRegistry} registry
 * @param {string} bodySlug
 * @returns {Council | null}
 */
export function councilForBodySlug(registry, bodySlug) {
  const found = councilsByBodySlug(registry, bodySlug);
  return found.length === 1 ? /** @type {Council} */ (found[0]) : null;
}

/**
 * Body slugs of the councils carrying `flag`, in registry order.
 * @param {CouncilsRegistry} registry
 * @param {CouncilFlag} flag
 * @returns {string[]}
 */
export function bodySlugsWithFlag(registry, flag) {
  return flagged(registry, flag).map((c) => c.bodySlug);
}

/**
 * Body slugs of the NI councils 1923-67 intake: NI_COUNCILS_1923_67_BODY_SLUGS of
 * scripts/build/build-test2-election-manifest.mjs (an array there, only ever spread into sets).
 * @param {CouncilsRegistry} registry
 * @returns {Set<string>}
 */
export function niCouncils1923to67BodySlugs(registry) {
  return new Set(bodySlugsWithFlag(registry, 'niCouncils1923_67'));
}

/**
 * The manifest builder's council sets (scripts/build/build-test2-election-manifest.mjs):
 * PRE1973_COUNCIL_BODY_SLUGS, NI_COUNCILS_1923_67_RESULTS_ONLY_BODY_SLUGS,
 * PR1920_ONLY_COUNCIL_BODY_SLUGS, ARMAGH_PILOT_RESULTS_ONLY_BODY_SLUGS and LOCAL_GOVERNMENT_BODIES
 * (the last by elections-index name, as the builder matches it).
 * @param {CouncilsRegistry} registry
 */
export function manifestCouncilSets(registry) {
  return {
    pre1973: new Set(bodySlugsWithFlag(registry, 'pre1973Council')),
    resultsOnly1923to67: new Set(bodySlugsWithFlag(registry, 'resultsOnly1923_67')),
    pr1920Only: new Set(bodySlugsWithFlag(registry, 'pr1920Only')),
    armaghPilot: new Set(bodySlugsWithFlag(registry, 'armaghPilot')),
    localGovernmentBodies: new Set(flagged(registry, 'localGovernmentGroup').map((c) => c.indexName))
  };
}

/**
 * NI_COUNCIL_SLUGS of src/ni-local-groups.mjs: the councils of 1921-72 a year groups.
 * @param {CouncilsRegistry} registry
 * @returns {Set<string>}
 */
export function niLocalGroupSlugs(registry) {
  return new Set(bodySlugsWithFlag(registry, 'niLocalGroup'));
}

/**
 * A council's name on a date (YYYY, YYYY-MM or YYYY-MM-DD). `names` is ascending; an entry
 * applies from `from` and, if it has one, until `until` (inclusive), each compared at its own
 * precision; the entry with neither is the name otherwise. Without `names`, the council's name.
 * @param {Council} council
 * @param {unknown} date
 * @returns {string | null}
 */
export function councilNameOn(council, date) {
  const names = council.names || [];
  if (!names.length) return council.name;
  const day = String(date || '');
  const fallback = names.find((n) => n.from == null && n.until == null);
  /** @type {NonNullable<Council['names']>[number] | null} */
  let found = null;
  for (const n of names) {
    if (n === fallback) continue;
    if (n.from != null && day.slice(0, n.from.length) < n.from) continue;
    if (n.until != null && day.slice(0, n.until.length) > n.until) continue;
    found = n;
  }
  return /** @type {NonNullable<Council['names']>[number]} a council has at least one name */ (found || fallback || names[0]).name;
}

/**
 * NI_COUNCIL_ERA_TITLES of scripts/lib/election-names.mjs: normalised body name ->
 * [[from, name], ...] newest first, '' for the earliest. Only the councils whose eras are
 * dated to the day (`names[].basis` "date").
 * @param {CouncilsRegistry} registry
 * @returns {Map<string, Array<[string, string]>>}
 */
export function eraTitles(registry) {
  /** @type {Map<string, Array<[string, string]>>} */
  const out = new Map();
  for (const c of list(registry)) {
    if (!c.names || c.names.some((n) => n.basis !== 'date')) continue;
    out.set(normalizeCouncilName(c.indexName || c.name), [...c.names].reverse().map((n) => /** @type {[string, string]} */ ([n.from || '', n.name])));
  }
  return out;
}

/**
 * NI_COUNCILS_1923_67_PLAIN_TITLES of scripts/lib/election-names.mjs (only ever tested with
 * includes): the 1923-67 councils titled by their one name, i.e. without era names and not an
 * aldermanic body.
 * @param {CouncilsRegistry} registry
 * @returns {Set<string>}
 */
export function plainTitleBodies(registry) {
  return new Set(flagged(registry, 'niCouncils1923_67')
    .filter((c) => !c.names && !c.aldermenOf)
    .map((c) => normalizeCouncilName(c.indexName)));
}

/**
 * PRE1973_COUNCIL_BODIES of scripts/lib/election-names.mjs: normalised index names.
 * @param {CouncilsRegistry} registry
 * @returns {Set<string>}
 */
export function pre1973CouncilBodyNames(registry) {
  return new Set(flagged(registry, 'pre1973Council').map((c) => normalizeCouncilName(c.indexName)));
}

/**
 * The names src/catalogue/search.js gives a local election's councils, by generation.
 * @param {CouncilsRegistry} registry
 * @param {{ generation: Council['generation'], jurisdiction?: Council['jurisdiction'] }} options
 * @returns {string[]}
 */
export function catalogueCouncilNames(registry, { generation, jurisdiction = 'northern-ireland' }) {
  return list(registry)
    .filter((c) => c.generation === generation && c.jurisdiction === jurisdiction && c.searchName)
    .map((c) => /** @type {string} */ (c.searchName)); // kept above only where set
}

/**
 * BODY_ALIASES of src/catalogue/search.js, for the councils (body slug -> words).
 * @param {CouncilsRegistry} registry
 * @returns {{ [bodySlug: string]: string }}
 */
export function catalogueBodyAliases(registry) {
  return Object.fromEntries(list(registry).filter((c) => c.searchAliases && c.bodySlug).map((c) => [c.bodySlug, /** @type {string} */ (c.searchAliases)])); // kept above only where set
}

/**
 * The type of council a body slug names (NI_LOCAL_TIERS key), or null.
 * @param {CouncilsRegistry} registry
 * @param {string} bodySlug
 * @returns {string | null}
 */
export function councilType(registry, bodySlug) {
  return councilForBodySlug(registry, bodySlug)?.type ?? null;
}

/**
 * @typedef {object} BoundaryChange
 * @property {string} date the day the change took effect (YYYY-MM-DD)
 * @property {string} text the change as the source states it
 * @property {string[]} sources
 * @property {string[]} councils ids of the councils whose findings record it, in registry order
 */

/**
 * The register of boundary changes: every 'boundary' finding, one entry per change (a change
 * recorded on several councils, with the same date, text and sources, is one entry), by date.
 * @param {CouncilsRegistry} registry
 * @returns {BoundaryChange[]}
 */
export function boundaryChanges(registry) {
  /** @type {Map<string, BoundaryChange>} */
  const byKey = new Map();
  for (const c of list(registry)) {
    for (const f of c.findings || []) {
      if (f.about !== 'boundary' || !f.date) continue;
      const key = JSON.stringify([f.date, f.text, f.sources]);
      const entry = byKey.get(key);
      if (entry) entry.councils.push(c.id);
      else byKey.set(key, { date: f.date, text: f.text, sources: [...f.sources], councils: [c.id] });
    }
  }
  return [...byKey.values()].sort((a, b) => a.date.localeCompare(b.date) || a.text.localeCompare(b.text));
}

/**
 * Checks beyond the schema: unique ids and body slugs, every reference resolves, relations are
 * symmetric, types are declared, a flag's companion data is present, and a finding has a date
 * exactly when it is about a boundary change.
 * @param {CouncilsRegistry} registry
 * @returns {string[]} errors
 */
export function checkCouncils(registry) {
  /** @type {string[]} */
  const errors = [];
  const byId = councilsById(registry);
  if (byId.size !== list(registry).length) {
    /** @type {Set<string>} */
    const seen = new Set();
    for (const c of list(registry)) { if (seen.has(c.id)) errors.push(`duplicate id ${c.id}`); seen.add(c.id); }
  }
  /** @type {Map<string, string>} */
  const slugs = new Map();
  for (const c of list(registry)) {
    if (c.bodySlug && c.generation === 'pre-1973') {
      if (slugs.has(c.bodySlug)) errors.push(`${c.id}: body slug ${c.bodySlug} also on ${slugs.get(c.bodySlug)}`);
      slugs.set(c.bodySlug, c.id);
    }
    if (!registry.types[c.type]) errors.push(`${c.id}: type ${c.type} is not declared in types`);
    if (c.aldermenOf && !byId.has(c.aldermenOf)) errors.push(`${c.id}: aldermenOf ${c.aldermenOf} is not a council`);
    if (c.names) {
      const fallbacks = c.names.filter((n) => n.from == null && n.until == null);
      if (fallbacks.length !== 1) errors.push(`${c.id}: names needs exactly one entry without from/until`);
      const dated = c.names.filter((n) => n.from != null).map((n) => n.from);
      if (dated.join() !== [...dated].sort().join()) errors.push(`${c.id}: names are not in ascending order`);
    }
    for (const [side, other] of /** @type {const} */ ([['predecessors', 'successors'], ['successors', 'predecessors']])) {
      for (const rel of c[side] || []) {
        const target = byId.get(rel.id);
        if (!target) { errors.push(`${c.id}: ${side} names unknown council ${rel.id}`); continue; }
        const back = (target[other] || []).find((r) => r.id === c.id);
        if (!back) errors.push(`${c.id}: ${side} ${rel.id} does not list it among its ${other}`);
        else if (JSON.stringify(back.basis) !== JSON.stringify(rel.basis)) errors.push(`${c.id}: ${side} ${rel.id} cites a different basis on each side`);
      }
    }
    if (c.flags?.pr1920Only && !c.flags?.pre1973Council) errors.push(`${c.id}: pr1920Only without pre1973Council`);
    for (const f of c.findings || []) {
      if (f.about === 'boundary' && !f.date) errors.push(`${c.id}: a boundary finding needs its date`);
      if (f.about !== 'boundary' && f.date) errors.push(`${c.id}: only a boundary finding carries a date`);
    }
  }
  // Published sources: every cite:<id> resolves, and every citation is cited.
  const citations = registry.citations || {};
  /** @type {Set<string>} */
  const cited = new Set();
  for (const c of list(registry)) {
    const sources = [
      ...[...(c.predecessors || []), ...(c.successors || [])].flatMap((r) => r.basis.map((b) => b.source)),
      ...(c.events || []).map((e) => e.source),
      ...(c.findings || []).flatMap((f) => f.sources)
    ];
    for (const source of sources) {
      if (!source.startsWith('cite:')) continue;
      const id = source.slice('cite:'.length);
      if (!citations[id]) errors.push(`${c.id}: cites unknown source ${id}`);
      cited.add(id);
    }
  }
  for (const id of Object.keys(citations)) if (!cited.has(id)) errors.push(`citation ${id} is not cited`);
  // An offices institution stands for one council, or for councils the registry relates as one
  // succession (Belfast's county borough council and the district councils of 1973 and 2015).
  /** @type {Map<string, Council[]>} */
  const byInstitution = new Map();
  for (const c of list(registry)) {
    if (!c.officesInstitution) continue;
    if (!byInstitution.has(c.officesInstitution)) byInstitution.set(c.officesInstitution, []);
    /** @type {Council[]} */ (byInstitution.get(c.officesInstitution)).push(c); // set above
  }
  for (const [institution, councils] of byInstitution) {
    if (councils.length < 2) continue;
    const ids = new Set(councils.map((c) => c.id));
    const reached = new Set([/** @type {Council} two or more here */ (councils[0]).id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const id of [...reached]) {
        const c = /** @type {Council} */ (byId.get(id)); // reached holds ids of councils only
        for (const r of [...(c.predecessors || []), ...(c.successors || [])]) {
          if (ids.has(r.id) && !reached.has(r.id)) { reached.add(r.id); grew = true; }
        }
      }
    }
    if (reached.size !== ids.size) errors.push(`${institution}: linked to ${[...ids].join(', ')}, which are not one succession`);
  }
  return errors;
}
