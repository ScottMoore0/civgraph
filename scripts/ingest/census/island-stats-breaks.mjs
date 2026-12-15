// Class limits for the all-island census maps: one set for a topic at a size of area, fitted to the
// figures of both countries and both years together, so that a colour means one thing across the
// border and between the censuses.
//   python -P scripts/ingest/census/build_island_stats.py --values tmp/island-values.json
//   node scripts/ingest/census/island-stats-breaks.mjs tmp/island-values.json    writes island-stats-breaks.json
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fittedLimits } from '@civgraph/map/statistic-classes.mjs';

/** @type {Record<string, { unit: string, values: number[] }>} */
const pools = JSON.parse(readFileSync(String(process.argv[2]), 'utf8'));
/** Limits set by hand, where the fitted ones are uneven or (density) lump all the countryside together.
 * @type {{ topics: { key: string, limits?: Record<string, number[]> }[] }} */
const { topics } = JSON.parse(readFileSync(new URL('island-stats-topics.json', import.meta.url), 'utf8'));
const lines = Object.entries(pools).map(([key, { unit, values }]) => {
  const [topic, size] = key.split('|');
  const limits = topics.find((t) => t.key === topic)?.limits?.[String(size)] || fittedLimits(values.sort((a, b) => a - b), { whole: unit === 'count' || unit === 'density', skewed: unit === 'density' });
  return `${JSON.stringify(key)}: ${JSON.stringify(limits)}`;
});
writeFileSync(fileURLToPath(new URL('island-stats-breaks.json', import.meta.url)), `{\n${lines.join(',\n')}\n}\n`);
console.log(`${lines.length} sets of class limits`);
