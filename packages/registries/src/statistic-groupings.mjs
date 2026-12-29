/**
 * The statistic-groupings registry (data/registries/statistic-groupings.json): the sets of census
 * categories the statistics maps' "Most common" mode shows, with what each category is called and
 * the hue it is drawn in. Read by packages/map/src/most-common.mjs and
 * scripts/ingest/census/build_category_maps.py. Pure.
 */

/** @typedef {import('@civgraph/types').StatisticGroupingsRegistry} StatisticGroupingsRegistry */

/** @param {string[]} values */
const repeated = (values) => [...new Set(values.filter((value, i) => values.indexOf(value) !== i))];

/**
 * Checks a schema cannot state: an id or a name given twice, shades that do not rise, a hue in a
 * set drawn in one ramp.
 * @param {StatisticGroupingsRegistry} registry
 * @returns {string[]}
 */
export function checkStatisticGroupings(registry) {
  const { shades, groupings } = registry;
  const errors = repeated(groupings.map((g) => g.id)).map((id) => `groupings: ${id} is given twice`);
  if (shades.some((limit, i) => i > 0 && limit <= Number(shades[i - 1]))) errors.push('shades must rise');
  for (const { id, ordered, categories } of groupings) {
    for (const twice of repeated(categories.map((c) => c.id))) errors.push(`${id}: ${twice} is given twice`);
    for (const { id: category, colour, aside } of categories) {
      if (colour && (ordered || aside)) errors.push(`${id}: ${category} takes no hue`);
    }
  }
  return errors;
}

/**
 * The browser's slice: the groupings by id, without what only the builder reads.
 * @param {StatisticGroupingsRegistry} registry
 */
export function browserStatisticGroupings({ nearTie, shades, groupings }) {
  return { nearTie, shades, groupings: Object.fromEntries(groupings.map(({ id, ordered, categories }) => [id, { ...(ordered ? { ordered } : {}), categories }])) };
}
