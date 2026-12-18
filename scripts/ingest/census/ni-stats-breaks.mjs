// Class limits for the Northern Ireland census maps: one set for a topic at a size of area (the 1993
// and 2014 districts, the Small Areas, Output Areas and Data Zones ...), fitted to every census's
// figures together, so that the same colour means the same figure on the 2001, 2011 and 2021 maps.
//   python -P scripts/ingest/census/build_ni_stats.py --values tmp/ni-values.json
//   node scripts/ingest/census/ni-stats-breaks.mjs tmp/ni-values.json    writes ni-stats-breaks.json
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fittedLimits } from '@civgraph/map/statistic-classes.mjs';

// Given, not fitted: people and households by settlement run from a hamlet of 50 people to Belfast. Fitted,
// every town over 2,000 people shared the top colour; one 1-2-5 ladder of ten classes gives the cities theirs
// (50,000 people and over, 20,000 households and over: Belfast, Derry, Craigavon, Newtownabbey, Bangor,
// Castlereagh and, in 2021, Lisburn). The strip writes them as 1k ... 50k, so ten fit a phone.
/** @type {Record<string, number[]>} */
const GIVEN = {
  'population|Settlement 2015': [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000],
  'households|Settlement 2015': [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000],
};

/** @type {Record<string, { unit: string, values: number[] }>} */
const pools = JSON.parse(readFileSync(String(process.argv[2]), 'utf8'));
const lines = Object.keys(pools).sort().map((key) => {
  const { unit, values } = /** @type {{ unit: string, values: number[] }} */ (pools[key]);
  const rising = [...values].sort((a, b) => a - b);
  let limits = GIVEN[key] || fittedLimits(rising, { whole: unit === 'count' || unit === 'years', skewed: unit === 'density' });
  // A change always has a limit at zero: rises and falls never share a colour.
  if (unit === 'change' && !limits.includes(0)) limits = [...limits, 0].sort((a, b) => a - b);
  return `${JSON.stringify(key)}: ${JSON.stringify(limits)}`;
});
writeFileSync(fileURLToPath(new URL('ni-stats-breaks.json', import.meta.url)), `{\n${lines.join(',\n')}\n}\n`);
console.log(`${lines.length} sets of class limits`);
