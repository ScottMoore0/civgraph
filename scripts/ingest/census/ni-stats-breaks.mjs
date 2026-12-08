// Class limits for the Northern Ireland census maps: one set for a topic at a size of area (the 1993
// and 2014 districts, the Small Areas, Output Areas and Data Zones ...), fitted to every census's
// figures together, so that the same colour means the same figure on the 2001, 2011 and 2021 maps.
//   python -P scripts/ingest/census/build_ni_stats.py --values tmp/ni-values.json
//   node scripts/ingest/census/ni-stats-breaks.mjs tmp/ni-values.json    writes ni-stats-breaks.json
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fittedLimits } from '@civgraph/map/statistic-classes.mjs';

/** @type {Record<string, { unit: string, values: number[] }>} */
const pools = JSON.parse(readFileSync(String(process.argv[2]), 'utf8'));
const lines = Object.keys(pools).sort().map((key) => {
  const { unit, values } = /** @type {{ unit: string, values: number[] }} */ (pools[key]);
  const rising = [...values].sort((a, b) => a - b);
  let limits = fittedLimits(rising, { whole: unit === 'count' || unit === 'years', skewed: unit === 'density' });
  // A change always has a limit at zero: rises and falls never share a colour.
  if (unit === 'change' && !limits.includes(0)) limits = [...limits, 0].sort((a, b) => a - b);
  return `${JSON.stringify(key)}: ${JSON.stringify(limits)}`;
});
writeFileSync(fileURLToPath(new URL('ni-stats-breaks.json', import.meta.url)), `{\n${lines.join(',\n')}\n}\n`);
console.log(`${lines.length} sets of class limits`);
