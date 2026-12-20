/**
 * The election text registry (data/registries/election-text.json): the sentences, names and
 * settings of the results texts of Northern Ireland elections, which packages/core/src/election-text/
 * fills from the records. Pure.
 */

/** @typedef {import('@civgraph/types').ElectionTextRegistry} ElectionTextRegistry */

/**
 * Checks a schema cannot state: a label that is both a party and not one, a list that names one
 * that has no name, and one kind of council for the slugs no other matches.
 * @param {ElectionTextRegistry} registry
 * @returns {string[]}
 */
export function checkElectionText(registry) {
  /** @type {string[]} */
  const errors = [];
  const named = (/** @type {string} */ id) => id in registry.parties || id in registry.independents;
  for (const id of Object.keys(registry.independents)) if (id in registry.parties) errors.push(`independents: ${id} is in parties too`);
  for (const [list, ids] of /** @type {[string, string[]][]} */ ([
    ['blocs.unionist', registry.blocs.unionist], ['blocs.nationalist', registry.blocs.nationalist],
    ['notNewParties', registry.notNewParties], ['ballotLabels', registry.ballotLabels.labels.map((l) => l.use)]
  ])) for (const id of ids) if (!named(id)) errors.push(`${list}: ${id} has no name in parties or independents`);
  for (const id of registry.blocs.unionist) if (registry.blocs.nationalist.includes(id)) errors.push(`blocs: ${id} is in both`);
  if (registry.councils.kinds.filter((k) => !k.suffix).length !== 1) errors.push('councils.kinds: exactly one kind has an empty suffix');
  for (const key of Object.keys(registry.referendums.areaWord)) if (!registry.referendums.polls[key]) errors.push(`referendums.areaWord: ${key} is not in referendums.polls`);
  return errors;
}
