/**
 * The jurisdictions registry (data/registries/jurisdictions.json): the jurisdictions a map, a
 * statistic or an election covers, in the order the site lists them, with their names. Pure.
 */

/** @typedef {import('@civgraph/types').JurisdictionsRegistry} JurisdictionsRegistry */

/**
 * Checks a schema cannot state: an id, a name, an election-bodies name or an icon given twice.
 * @param {JurisdictionsRegistry} registry
 * @returns {string[]}
 */
export function checkJurisdictions(registry) {
  /** @type {string[]} */
  const errors = [];
  for (const field of /** @type {const} */ (['id', 'name', 'body', 'icon'])) {
    const values = registry.jurisdictions.map((jurisdiction) => jurisdiction[field]);
    for (const value of new Set(values)) if (values.filter((v) => v === value).length > 1) errors.push(`jurisdictions: ${field} ${value} is given twice`);
  }
  return errors;
}

/**
 * The browser's slice: the jurisdictions in order, with what the map app and Browse show.
 * @param {JurisdictionsRegistry} registry
 */
export function browserJurisdictions(registry) {
  return {
    jurisdictions: registry.jurisdictions.map(({ name, filter, electionFilter, choice, icon }) => ({ name, filter, electionFilter, choice, icon })),
  };
}
