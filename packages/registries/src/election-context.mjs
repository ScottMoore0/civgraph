/**
 * The election-context registry (data/registries/election-context.json): the facts the Elections
 * app shows beside the results (Elections benchmark improvements, approved 29 Nov 2026): the blocks
 * members designate into, the governments formed, the official result volumes and the sections of
 * books the site gives in full. (Candidates'
 * leaflets moved to the records, by contest, on 4 Dec 2026: data/elections/election-literature.json.) Pure.
 */

/** @typedef {import('@civgraph/types').ElectionContextRegistry} ElectionContextRegistry */

/**
 * Checks a schema cannot state: a designation naming a block it does not list, governments of a
 * body out of date order, an election with two result volumes.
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
  const texts = registry.sourceTexts.flatMap((t) => [t.id, t.path]);
  for (const name of new Set(texts)) if (texts.filter((t) => t === name).length > 1) errors.push(`sourceTexts: ${name} is given twice`);
  for (const d of registry.sittingMembers.departures) {
    const twice = registry.sittingMembers.departures.filter((x) => x.body === d.body && x.personId === d.personId && x.left === d.left).length > 1;
    if (twice) errors.push(`sittingMembers.departures: ${d.name} (${d.personId}) leaves ${d.body} twice on ${d.left}`);
  }
  const replaced = registry.sittingMembers.replacements.map((r) => r.election);
  for (const key of new Set(replaced)) if (replaced.filter((r) => r === key).length > 1) errors.push(`sittingMembers.replacements: election ${key} is given twice`);
  return errors;
}

/**
 * The browser's slice: everything but the registry's own description (it is small, and the pages
 * cite each fact's sources).
 * @param {ElectionContextRegistry} registry
 */
export function browserElectionContext(registry) {
  return {
    sameNameComparison: [...registry.sameNameComparison],
    sittingMembers: { bodies: structuredClone(registry.sittingMembers.bodies), notHeld: structuredClone(registry.sittingMembers.notHeld) },
    designations: structuredClone(registry.designations),
    governments: structuredClone(registry.governments),
    resultVolumes: Object.fromEntries(registry.resultVolumes.map(({ election, title, publisher, url }) => [election, { title, publisher, url }])),
    sourceTexts: registry.sourceTexts.map(({ id, path, title, pages, links }) => ({ id, path, title, pages, links: structuredClone(links) })),
  };
}

/**
 * What the elections API works the sitting members out from (view=outgoing): the bodies it is given
 * for, each body's departures as [person id, date], and by election the members who left and came in
 * between elections without a by-election. Apart from the page's slice, which does not
 * need them.
 * @param {ElectionContextRegistry} registry
 */
export function browserSittingMembers(registry) {
  const { bodies, departures, replacements } = registry.sittingMembers;
  return {
    bodies: structuredClone(bodies),
    departures: Object.fromEntries([...new Set(departures.map((d) => d.body))].map((body) => [body, departures.filter((d) => d.body === body).map((d) => [d.personId, d.left])])),
    replacements: Object.fromEntries(replacements.map((r) => [r.election, { asOf: r.asOf, left: r.left.map((m) => m.personId), joined: structuredClone(r.joined) }])),
  };
}
