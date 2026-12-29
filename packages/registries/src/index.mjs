/**
 * Registries: the lists the code branches on, kept as data with a schema, a loader and checks
 * (REFACTOR-PLAN.md section 4, REG-0 to REG-5).
 *
 *   loadRegistry(name)       the parsed registry; throws if it fails its schema or checks
 *   registryErrors(name, d)  schema and semantic errors of a registry value, [] when valid
 *   REGISTRIES               name -> { schema, schemas?, load(root), check(data) }
 *
 * | name     | data                                            | views                     |
 * |----------|-------------------------------------------------|---------------------------|
 * | councils | data/registries/councils.json                   | packages/registries/src/councils.mjs   |
 * | parties  | data/registries/parties.json, joined with the   | packages/registries/src/parties.mjs    |
 * |          | party files it names (they stay where they are) |                           |
 * | offices  | data/offices/offices.json + tenures/*.json      | packages/registries/src/offices.mjs    |
 * | layers   | data/registries/layer-types.json                | packages/registries/src/layers.mjs     |
 * | statuses | data/registries/statuses.json                   | packages/registries/src/statuses.mjs,  |
 * |          |                                                 | packages/registries/src/status-machines.mjs |
 * | election-bodies | data/registries/election-bodies.json     | packages/registries/src/election-bodies.mjs |
 * | election-types | data/registries/election-types.json       | packages/registries/src/election-types.mjs |
 * | colours  | data/registries/colours.json                    | packages/registries/src/colours.mjs    |
 * | languages | data/registries/languages.json                 | packages/registries/src/languages.mjs  |
 * | catalogue-kinds | data/registries/catalogue-kinds.json     | packages/registries/src/catalogue-kinds.mjs |
 * | census-dates    | data/registries/census-dates.json        | packages/registries/src/census-dates.mjs    |
 * | source-kinds | data/registries/source-kinds.json           | packages/registries/src/source-kinds.mjs |
 * | jurisdictions | data/registries/jurisdictions.json         | packages/registries/src/jurisdictions.mjs |
 * | providers | data/registries/providers.json                 | packages/registries/src/providers.mjs  |
 * | legislature-terms | data/registries/legislature-terms.json | packages/registries/src/legislature-terms.mjs |
 * | election-context | data/registries/election-context.json   | packages/registries/src/election-context.mjs |
 * | election-text | data/registries/election-text.json         | packages/registries/src/election-text.mjs |
 * | statistic-groupings | data/registries/statistic-groupings.json | packages/registries/src/statistic-groupings.mjs |
 *
 * Node only (reads files). The views modules are pure and take the loaded value, so a Worker or
 * the browser can use them over a generated copy. `node packages/registries/src/check.mjs` validates them all.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { validateAgainstSchema } from './validate.mjs';
import { fileURLToPath } from 'node:url';
import { checkCouncils } from './councils.mjs';
import { assembleParties, checkParties } from './parties.mjs';
import { assembleOffices, checkOffices } from './offices.mjs';
import { checkLayerTypes } from './layers.mjs';
import { checkStatuses } from './statuses.mjs';
import { checkElectionBodies } from './election-bodies.mjs';
import { checkElectionTypes } from './election-types.mjs';
import { checkColours } from './colours.mjs';
import { checkLanguages } from './languages.mjs';
import { checkProviders } from './providers.mjs';
import { checkCatalogueKinds } from './catalogue-kinds.mjs';
import { checkCensusDates } from './census-dates.mjs';
import { checkSourceKinds } from './source-kinds.mjs';
import { checkJurisdictions } from './jurisdictions.mjs';
import { checkLegislatureTerms } from './legislature-terms.mjs';
import { checkElectionContext } from './election-context.mjs';
import { checkElectionText } from './election-text.mjs';
import { checkStatisticGroupings } from './statistic-groupings.mjs';

/** The repository root (this file is packages/registries/src/index.mjs). */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** @typedef {import('@civgraph/types').CouncilsRegistry} CouncilsRegistry */
/** @typedef {import('@civgraph/types').PartiesRegistry} PartiesRegistry */
/** @typedef {import('@civgraph/types').OfficesRegistryRegistry} OfficesRegistry */
/** @typedef {import('@civgraph/types').LayerTypesRegistry} LayerTypesRegistry */
/** @typedef {import('@civgraph/types').StatusesRegistry} StatusesRegistry */
/** @typedef {import('@civgraph/types').ElectionBodiesRegistry} ElectionBodiesRegistry */
/** @typedef {import('@civgraph/types').ElectionTypesRegistry} ElectionTypesRegistry */
/** @typedef {import('@civgraph/types').ColoursRegistry} ColoursRegistry */
/** @typedef {import('@civgraph/types').LanguagesRegistry} LanguagesRegistry */
/** @typedef {import('@civgraph/types').CatalogueKindsRegistry} CatalogueKindsRegistry */
/** @typedef {import('@civgraph/types').CensusDatesRegistry} CensusDatesRegistry */
/** @typedef {import('@civgraph/types').LegislatureTermsRegistry} LegislatureTermsRegistry */
/** @typedef {import('@civgraph/types').SourceKindsRegistry} SourceKindsRegistry */
/** @typedef {import('@civgraph/types').JurisdictionsRegistry} JurisdictionsRegistry */
/** @typedef {import('@civgraph/types').StatisticGroupingsRegistry} StatisticGroupingsRegistry */
/** @typedef {import('@civgraph/types').ProvidersRegistry} ProvidersRegistry */
/** @typedef {import('@civgraph/types').ElectionContextRegistry} ElectionContextRegistry */
/** @typedef {import('@civgraph/types').ElectionTextRegistry} ElectionTextRegistry */
/** @typedef {import('./validate.mjs').Schema} Schema */

/**
 * Each registry's value, by name, as loadRegistry returns it.
 * @typedef {{
 *   councils: CouncilsRegistry,
 *   parties: PartiesRegistry,
 *   offices: OfficesRegistry,
 *   layers: LayerTypesRegistry,
 *   statuses: StatusesRegistry,
 *   'election-bodies': ElectionBodiesRegistry,
 *   'election-types': ElectionTypesRegistry,
 *   colours: ColoursRegistry,
 *   languages: LanguagesRegistry,
 *   'catalogue-kinds': CatalogueKindsRegistry,
 *   'census-dates': CensusDatesRegistry,
 *   'source-kinds': SourceKindsRegistry,
 *   'statistic-groupings': StatisticGroupingsRegistry,
 *   jurisdictions: JurisdictionsRegistry,
 *   providers: ProvidersRegistry,
 *   'legislature-terms': LegislatureTermsRegistry,
 *   'election-context': ElectionContextRegistry,
 *   'election-text': ElectionTextRegistry
 * }} Registries
 */
/** @typedef {keyof Registries} RegistryName */

/**
 * A registry: its schema file (and the other schema files its $refs name), how to read it under
 * a root, and the checks a schema cannot state, run on a value the schema accepts.
 * @typedef {{ schema: string, schemas?: string[], load: (root: string) => unknown, check: (data: unknown) => string[] }} RegistryDefinition
 */

/** @type {(root: string, rel: string) => unknown} */
const readJson = (root, rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));

// `check` runs only on a value its schema accepted (registryErrors), so it takes the registry's type.
/** @type {{ [name in RegistryName]: RegistryDefinition }} */
export const REGISTRIES = {
  councils: {
    schema: 'packages/registries/schemas/councils.schema.json',
    load: (root) => readJson(root, 'data/registries/councils.json'),
    check: (data) => checkCouncils(/** @type {CouncilsRegistry} */ (data))
  },
  parties: {
    schema: 'packages/registries/schemas/parties.schema.json',
    schemas: ['data/schemas/citation.schema.json'],
    load: (root) => assembleParties((rel) => readJson(root, rel), /** @type {{ [field: string]: unknown }} */ (readJson(root, 'data/registries/parties.json'))),
    check: (data) => checkParties(/** @type {PartiesRegistry} */ (data))
  },
  offices: {
    schema: 'packages/registries/schemas/offices-registry.schema.json',
    // The data's own schemas (check:facts reads the same files), by the name a $ref uses.
    schemas: ['data/schemas/offices.schema.json', 'data/schemas/tenures.schema.json', 'data/schemas/citation.schema.json'],
    load: (root) => assembleOffices(root),
    check: (data) => checkOffices(/** @type {OfficesRegistry} */ (data))
  },
  layers: {
    schema: 'packages/registries/schemas/layer-types.schema.json',
    load: (root) => readJson(root, 'data/registries/layer-types.json'),
    check: (data) => checkLayerTypes(/** @type {LayerTypesRegistry} */ (data))
  },
  statuses: {
    schema: 'packages/registries/schemas/statuses.schema.json',
    load: (root) => readJson(root, 'data/registries/statuses.json'),
    check: (data) => checkStatuses(/** @type {StatusesRegistry} */ (data))
  },
  'election-bodies': {
    schema: 'packages/registries/schemas/election-bodies.schema.json',
    load: (root) => readJson(root, 'data/registries/election-bodies.json'),
    check: (data) => checkElectionBodies(/** @type {ElectionBodiesRegistry} */ (data))
  },
  'election-types': {
    schema: 'packages/registries/schemas/election-types.schema.json',
    load: (root) => readJson(root, 'data/registries/election-types.json'),
    check: (data) => checkElectionTypes(/** @type {ElectionTypesRegistry} */ (data))
  },
  colours: {
    schema: 'packages/registries/schemas/colours.schema.json',
    load: (root) => readJson(root, 'data/registries/colours.json'),
    check: (data) => checkColours(/** @type {ColoursRegistry} */ (data))
  },
  languages: {
    schema: 'packages/registries/schemas/languages.schema.json',
    load: (root) => readJson(root, 'data/registries/languages.json'),
    check: (data) => checkLanguages(/** @type {LanguagesRegistry} */ (data))
  },
  'catalogue-kinds': {
    schema: 'packages/registries/schemas/catalogue-kinds.schema.json',
    load: (root) => readJson(root, 'data/registries/catalogue-kinds.json'),
    check: (data) => checkCatalogueKinds(/** @type {CatalogueKindsRegistry} */ (data))
  },
  'census-dates': {
    schema: 'packages/registries/schemas/census-dates.schema.json',
    load: (root) => readJson(root, 'data/registries/census-dates.json'),
    check: (data) => checkCensusDates(/** @type {CensusDatesRegistry} */ (data))
  },
  'source-kinds': {
    schema: 'packages/registries/schemas/source-kinds.schema.json',
    load: (root) => readJson(root, 'data/registries/source-kinds.json'),
    check: (data) => checkSourceKinds(/** @type {SourceKindsRegistry} */ (data))
  },
  'statistic-groupings': {
    schema: 'packages/registries/schemas/statistic-groupings.schema.json',
    load: (root) => readJson(root, 'data/registries/statistic-groupings.json'),
    check: (data) => checkStatisticGroupings(/** @type {StatisticGroupingsRegistry} */ (data))
  },
  jurisdictions: {
    schema: 'packages/registries/schemas/jurisdictions.schema.json',
    load: (root) => readJson(root, 'data/registries/jurisdictions.json'),
    check: (data) => checkJurisdictions(/** @type {JurisdictionsRegistry} */ (data))
  },
  providers: {
    schema: 'packages/registries/schemas/providers.schema.json',
    load: (root) => readJson(root, 'data/registries/providers.json'),
    check: (data) => checkProviders(/** @type {ProvidersRegistry} */ (data))
  },
  'legislature-terms': {
    schema: 'packages/registries/schemas/legislature-terms.schema.json',
    schemas: ['data/schemas/citation.schema.json'],
    load: (root) => readJson(root, 'data/registries/legislature-terms.json'),
    check: (data) => checkLegislatureTerms(/** @type {LegislatureTermsRegistry} */ (data))
  },
  'election-context': {
    schema: 'packages/registries/schemas/election-context.schema.json',
    schemas: ['data/schemas/citation.schema.json'],
    load: (root) => readJson(root, 'data/registries/election-context.json'),
    check: (data) => checkElectionContext(/** @type {ElectionContextRegistry} */ (data))
  },
  'election-text': {
    schema: 'packages/registries/schemas/election-text.schema.json',
    load: (root) => readJson(root, 'data/registries/election-text.json'),
    check: (data) => checkElectionText(/** @type {ElectionTextRegistry} */ (data))
  }
};

export const REGISTRY_NAMES = /** @type {RegistryName[]} */ (Object.keys(REGISTRIES));

/**
 * @param {string} name
 * @returns {RegistryDefinition}
 */
function definition(name) {
  const def = /** @type {{ [name: string]: RegistryDefinition | undefined }} */ (REGISTRIES)[name];
  if (!def) throw new Error(`Unknown registry ${name}; known: ${REGISTRY_NAMES.join(', ')}`);
  return def;
}

/**
 * Schema and semantic errors of `data` as registry `name`; [] when it is valid.
 * @param {string} name one of REGISTRY_NAMES
 * @param {unknown} data
 * @param {{ root?: string }} [options]
 * @returns {string[]}
 */
export function registryErrors(name, data, { root = REPO_ROOT } = {}) {
  const def = definition(name);
  const schema = /** @type {Schema} */ (readJson(root, def.schema));
  const schemas = Object.fromEntries((def.schemas || []).map((rel) => [path.basename(rel), /** @type {Schema} */ (readJson(root, rel))]));
  const errors = validateAgainstSchema(data, schema, schema, '$', { schemas });
  return errors.length ? errors : def.check(data);
}

/**
 * The registry `name`, read from `root` (the repository by default) and validated.
 * @template {string} N
 * @param {N} name one of REGISTRY_NAMES
 * @param {{ root?: string, validate?: boolean }} [options]
 * @returns {N extends RegistryName ? Registries[N] : unknown} the registry's type once it has passed its schema and checks
 */
export function loadRegistry(name, { root = REPO_ROOT, validate = true } = {}) {
  const data = definition(name).load(root);
  if (validate) {
    const errors = registryErrors(name, data, { root });
    if (errors.length) {
      throw new Error(`Registry ${name} is invalid:\n  ${errors.slice(0, 25).join('\n  ')}${errors.length > 25 ? `\n  ... ${errors.length - 25} more` : ''}`);
    }
  }
  return /** @type {N extends RegistryName ? Registries[N] : unknown} */ (data);
}
