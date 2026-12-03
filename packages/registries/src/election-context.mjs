/**
 * The election-context registry (data/registries/election-context.json): the facts the Elections
 * app shows beside the results (Elections benchmark improvements, approved 29 Nov 2026): the blocks
 * members designate into, the governments formed, the official result volumes, and the archives
 * that hold candidates' leaflets (linked, never copied). Pure.
 */

/** @typedef {import('@civgraph/types').ElectionContextRegistry} ElectionContextRegistry */

/**
 * Checks a schema cannot state: a designation naming a block it does not list, governments of a
 * body out of date order, an election with two result volumes, a leaflet from an archive not listed.
 * @param {ElectionContextRegistry} registry
 * @returns {string[]}
 */
export function checkElectionContext(registry) {
  /** @type {string[]} */
  const errors = [];
  for (const d of registry.designations) {
    const blocks = new Set(d.blocks.map((b) => b.id));
    for (const [party, block] of Object.entries(d.parties)) {
      if (!blocks.has(block)) errors.push(`designations ${d.body}: party ${party} is in block ${block}, which is not listed`);
    }
  }
  /** @type {Map<string, string>} */
  const lastDate = new Map();
  for (const g of registry.governments) {
    const before = lastDate.get(g.body);
    if (before && g.appointed < before) errors.push(`governments ${g.body}: ${g.name} (${g.appointed}) is listed after one appointed ${before}`);
    lastDate.set(g.body, g.appointed);
    if (Boolean(g.deputy) !== Boolean(g.deputyOffice)) errors.push(`governments ${g.body}: ${g.name} has a deputy without an office, or an office without a deputy`);
  }
  const volumes = registry.resultVolumes.map((v) => v.election);
  for (const key of new Set(volumes)) if (volumes.filter((v) => v === key).length > 1) errors.push(`resultVolumes: election ${key} is given twice`);
  const archives = new Set(registry.literatureArchives.map((a) => a.id));
  for (const l of registry.literature) if (!archives.has(l.archive)) errors.push(`literature: archive ${l.archive} is not listed`);
  return errors;
}

/**
 * The browser's slice: everything but the registry's own description (it is small, and the pages
 * cite each fact's sources).
 * @param {ElectionContextRegistry} registry
 */
export function browserElectionContext(registry) {
  const archives = new Map(registry.literatureArchives.map((a) => [a.id, a]));
  return {
    designations: structuredClone(registry.designations),
    governments: structuredClone(registry.governments),
    resultVolumes: Object.fromEntries(registry.resultVolumes.map(({ election, title, publisher, url }) => [election, { title, publisher, url }])),
    literature: registry.literature.map(({ election, contest, candidate, personId, archive, title, url }) => ({
      election, contest, candidate, personId: personId ?? null, archive: archives.get(archive)?.name ?? archive, title, url,
    })),
  };
}
