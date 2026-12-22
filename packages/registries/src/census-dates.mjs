/**
 * The census-dates registry (data/registries/census-dates.json): the day each census was taken. Pure.
 */

/** @typedef {import('@civgraph/types').CensusDatesRegistry} CensusDatesRegistry */

/**
 * Checks a schema cannot state: a census given twice, or one whose source is not listed.
 * @param {CensusDatesRegistry} registry
 * @returns {string[]}
 */
export function checkCensusDates(registry) {
  /** @type {string[]} */
  const errors = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const { jurisdiction, date, source } of registry.censuses) {
    const key = `${jurisdiction} ${date.slice(0, 4)}`;
    if (seen.has(key)) errors.push(`censuses: ${key} is given twice`);
    seen.add(key);
    if (!registry.sources[source]) errors.push(`censuses: ${key} names source ${source}, which is not listed`);
  }
  return errors;
}

/**
 * The census day a statistic is of: its name says "Census <year>", the year is its own, and the
 * registry has that census. null for any other statistic (two years, a survey, an all-island map).
 * @param {CensusDatesRegistry} registry
 * @param {{ name?: string | undefined, year?: unknown, jurisdiction?: unknown }} statistic
 * @returns {string | null}
 */
export function censusDateOf(registry, { name = '', year, jurisdiction }) {
  if (!year || !new RegExp(`\\bCensus ${year}\\b`).test(name)) return null;
  return registry.censuses.find((c) => c.jurisdiction === jurisdiction && c.date.startsWith(`${year}-`))?.date || null;
}
