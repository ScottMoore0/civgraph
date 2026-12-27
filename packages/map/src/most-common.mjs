/**
 * The "Most common" statistics maps (a statistic whose `mode` is most-common): each area takes the
 * hue of the category most people or homes in it are in, in a stronger shade the larger its share.
 *
 * The figures are the count of every category (scripts/ingest/census/build_category_maps.py); the
 * category in front, ties and near ties are worked out from them here. The categories' names and
 * hues are the statistic-groupings registry's (data/registries/statistic-groupings.json). A category
 * set `aside` there ("not stated") is part of the total and never the most common.
 *
 * Loaded with the first such map (maplibre-main-adapter.js prepareCensusOverlay). Pure: no DOM.
 */
import groupingData from '../../registries/src/browser/statistic-groupings.mjs';
import { formatNumber, NO_DATA_FILL, rampSample, toNumber } from './census-overlay.mjs';
import { CENSUS_HUES } from './views/colours.mjs';

/** @typedef {import('./census-overlay.mjs').CensusEntry} CensusEntry */
/** @typedef {import('./census-overlay.mjs').CsvRow} CsvRow */
/** @typedef {import('./census-overlay.mjs').JoinedRows} JoinedRows */
/** @typedef {{ id: string, label: string, short?: string, colour?: string, aside?: boolean }} Category */
/** @typedef {{ ordered?: boolean, categories: Category[] }} Grouping */
/** @typedef {{ nearTie: number, shades: number[], groupings: Record<string, Grouping> }} Groupings */
/** An area's categories, largest first; those in front (two or more: a tie), and the next where it is within `nearTie` points. @typedef {{ leaders: Category[], share: number, near: Category | null, nearShare: number }} Standing */
/** Stripes over the areas of a tie or a near tie (the adapter's stripes layer). @typedef {{ keys: string[], pattern: unknown, images: Map<string, string[]> }} Stripes */

const REGISTRY = /** @type {Groupings} */ (/** @type {unknown} */ (groupingData));
/** The column of the Republic's "not stated", which its shares leave out. */
const NOT_STATED = 'NotStated';
/** How much white the shades below the strongest are mixed with, the palest first. */
const PALEST = 0.68;

/** @param {CensusEntry} entry @param {Groupings} [registry] @returns {Grouping} */
export function groupingOf(entry, registry = REGISTRY) {
  const grouping = registry.groupings[entry.grouping || ''];
  if (!grouping) throw new Error(`${entry.id}: no grouping ${entry.grouping} in the statistic-groupings registry`);
  return grouping;
}

/** The categories of a grouping a map has, in the registry's order. @param {CensusEntry} entry @param {Grouping} grouping */
const categoriesOf = (entry, grouping) => grouping.categories.filter((c) => entry.tableColumns?.includes(c.id));

/** @param {CensusEntry} entry @param {CsvRow} row */
const totalOf = (entry, row) => toNumber(row[entry.denominator?.column || 'Total']);

/**
 * Which category is in front in an area. Null where a category has no figure, or nobody was counted:
 * a blank is never nought.
 * @param {CensusEntry} entry @param {CsvRow | null | undefined} row @param {Groupings} [registry]
 * @returns {Standing | null}
 */
export function standingOf(entry, row, registry = REGISTRY) {
  const total = row ? totalOf(entry, row) : NaN;
  if (!row || !(total > 0)) return null;
  const counted = categoriesOf(entry, groupingOf(entry, registry)).map((category) => ({ category, n: toNumber(row[category.id]) }));
  if (!counted.length || counted.some(({ n }) => !Number.isFinite(n))) return null;
  const standing = counted.filter(({ category }) => !category.aside).sort((a, b) => b.n - a.n);
  const most = standing[0]?.n || 0;
  if (!most) return null;
  const leaders = standing.filter(({ n }) => n === most).map(({ category }) => category);
  const next = leaders.length === 1 ? standing[1] : undefined;
  const near = next && next.n > 0 && (100 * (most - next.n)) / total < registry.nearTie ? next : undefined;
  return { leaders, share: (100 * most) / total, near: near?.category || null, nearShare: near ? (100 * near.n) / total : 0 };
}

/** The shade a share takes: 0 the palest, shades.length the strongest. @param {number} share @param {number[]} shades */
export const shadeOf = (share, shades) => shades.filter((limit) => share >= limit).length;

/** @param {string} hex @param {number} white 0 to 1 */
export function paler(hex, white) {
  const n = parseInt(hex.slice(1), 16);
  return `#${[16, 8, 0].map((at) => { const x = (n >> at) & 255; return Math.round(x + (255 - x) * white).toString(16).padStart(2, '0'); }).join('')}`;
}

/** @param {string} hue @param {number} shade @param {number} shades how many limits there are */
const shaded = (hue, shade, shades) => paler(hue, PALEST * (1 - shade / shades));

/**
 * A category's colour at a share: its hue in that share's shade; in an ordered set its place in the ramp.
 * @param {Grouping} grouping @param {Category} category @param {number} share @param {Groupings} registry
 */
function colourOf(grouping, category, share, registry) {
  if (grouping.ordered) return String(rampSample('viridis', grouping.categories.indexOf(category) / (grouping.categories.length - 1)));
  const hue = CENSUS_HUES[category.colour || ''];
  return hue ? shaded(hue, shadeOf(share, registry.shades), registry.shades.length) : '';
}

/** @param {Category} category */
const nameOf = (category) => category.short || category.label;

/**
 * What the map draws and its key says: the fill of each area, stripes in the colours of a tie (equal)
 * or of a near tie (the runner-up's thin), and how many areas each category leads in.
 * @param {CensusEntry} entry
 * @param {JoinedRows[]} joins one a boundary map
 * @param {Groupings} [registry]
 */
export function mostCommonOverlay(entry, joins, registry = REGISTRY) {
  const grouping = groupingOf(entry, registry);
  /** @type {Map<Category, number>} */
  const counts = new Map();
  let ties = 0;
  let nearTies = 0;
  /** @type {Map<CsvRow, { colour: string, stripes: string[] }>} */
  const drawn = new Map();
  for (const row of new Set(joins.flatMap((joined) => [...joined.byTileValue.values()]))) {
    const standing = standingOf(entry, row, registry);
    if (!standing) continue;
    const { leaders, share, near, nearShare } = standing;
    for (const leader of leaders) counts.set(leader, (counts.get(leader) || 0) + 1);
    const colours = leaders.map((leader) => colourOf(grouping, leader, share, registry)).filter(Boolean);
    const [colour = ''] = colours;
    if (leaders.length > 1) ties += 1;
    else if (near) nearTies += 1;
    const second = near ? colourOf(grouping, near, nearShare, registry) : '';
    drawn.set(row, { colour, stripes: colours.length > 1 ? colours : second && second !== colour ? [colour, colour, colour, second] : [] });
  }
  return {
    parts: joins.map((joined) => ({ fillColor: fillOf(joined, drawn), stripes: stripesOf(joined, drawn) })),
    areaCount: drawn.size,
    key: {
      categories: grouping.categories.filter((c) => counts.has(c)).map((c) => ({ colour: colourOf(grouping, c, 100, registry), label: c.label, name: nameOf(c), count: counts.get(c) || 0 })),
      shades: grouping.ordered ? [] : shadeKey(registry.shades),
      ties,
      nearTies,
      nearTie: registry.nearTie,
    },
  };
}

/** The shades, in grey, as classes: their limits and colours. @param {number[]} shades */
function shadeKey(shades) {
  const grey = String(CENSUS_HUES['slate']);
  return [NaN, ...shades].map((from, i) => {
    const next = shades[i];
    const label = Number.isNaN(from) ? `Under ${next}%` : next === undefined ? `${from}% or more` : `${from}% to under ${next}%`;
    return { colour: shaded(grey, i, shades.length), label, from: Number.isNaN(from) ? '' : String(from) };
  });
}

/** @param {JoinedRows} joined */
const tileKeyOf = (joined) => ['to-string', ['get', joined.tileKey]];

/** One MapLibre fill-color expression: a tie's areas are clear, for its stripes. @param {JoinedRows} joined @param {Map<CsvRow, { colour: string, stripes: string[] }>} drawn */
function fillOf(joined, drawn) {
  /** @type {Map<string, string[]>} */
  const groups = new Map();
  for (const [tile, row] of joined.byTileValue) {
    const area = drawn.get(row);
    if (!area?.colour || area.stripes.length) continue;
    const tiles = groups.get(area.colour);
    if (tiles) tiles.push(tile); else groups.set(area.colour, [tile]);
  }
  return groups.size ? ['match', tileKeyOf(joined), ...[...groups].flatMap(([colour, tiles]) => [tiles, colour]), NO_DATA_FILL] : NO_DATA_FILL;
}

/** @param {JoinedRows} joined @param {Map<CsvRow, { colour: string, stripes: string[] }>} drawn @returns {Stripes | null} */
function stripesOf(joined, drawn) {
  /** @type {Map<string, string[]>} */
  const images = new Map();
  /** @type {Map<string, string[]>} */
  const tiles = new Map();
  for (const [tile, row] of joined.byTileValue) {
    const stripes = drawn.get(row)?.stripes || [];
    if (!stripes.length) continue;
    const name = `civgraph-most-common-${stripes.join('')}`;
    images.set(name, stripes);
    const same = tiles.get(name);
    if (same) same.push(tile); else tiles.set(name, [tile]);
  }
  const [first] = images.keys();
  if (!first) return null;
  const key = tileKeyOf(joined);
  return { keys: [...tiles.values()].flat(), images, pattern: ['match', key, ...[...tiles].flatMap(([name, list]) => [list, name]), first] };
}

/** The areas a stripes layer draws on. @param {JoinedRows} joined @param {Stripes} stripes */
export const stripesFilter = (joined, stripes) => ['match', tileKeyOf(joined), stripes.keys, true, false];

/** @param {number} n @param {number} total */
const percent = (n, total) => formatNumber((100 * n) / total, { decimals: 1, percent: true });

/**
 * What a click on an area says: the category in front, a tie or a near tie, then every category with
 * its count and share, the largest first; the Republic's "not stated" last, outside the shares.
 * @param {CensusEntry} entry @param {CsvRow} row @param {Groupings} [registry]
 */
export function mostCommonFacts(entry, row, registry = REGISTRY) {
  const standing = standingOf(entry, row, registry);
  if (!standing) return null;
  const grouping = groupingOf(entry, registry);
  const total = totalOf(entry, row);
  const { leaders, share, near, nearShare } = standing;
  const breakdown = categoriesOf(entry, grouping)
    .map((c) => ({ label: c.label, n: toNumber(row[c.id]), colour: colourOf(grouping, c, 100, registry), aside: c.aside }))
    .sort((a, b) => Number(Boolean(a.aside)) - Number(Boolean(b.aside)) || b.n - a.n)
    .map(({ label, n, colour }) => ({ label, count: formatNumber(n), share: percent(n, total), colour }));
  const away = toNumber(row[NOT_STATED]);
  return {
    valueLabel: leaders.length > 1 ? 'Tie' : 'Most common',
    valueText: `${leaders.map(nameOf).join(', ')} ${formatNumber(share, { decimals: 1, percent: true })}`,
    near: near ? { label: `Within ${registry.nearTie} points`, text: `${nameOf(near)} ${formatNumber(nearShare, { decimals: 1, percent: true })}` } : null,
    breakdown: [...breakdown, ...(Number.isFinite(away) ? [{ label: 'Not stated', count: formatNumber(away), share: '', colour: '' }] : [])],
    summary: `${formatNumber(total)} ${entry.denominator?.label || ''}`.trim(),
  };
}
