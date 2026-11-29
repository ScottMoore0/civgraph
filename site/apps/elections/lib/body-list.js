/**
 * The bodies of the Elections app's home page and one body's page (views/home.js): each body's
 * elections are those filed under it and those the election-bodies registry also lists under it
 * (groups.alsoListed: the 1918 election, filed under the Dáil, is on the House of Commons' page
 * too). The record stays one; only the listing repeats it. Pure.
 */

import { TOOL_BODIES } from '../config.js';

/** @typedef {import('./api.js').ElectionRow} ElectionRow */
/**
 * A body's figures for the tools (the extracts' index.json `tools`, model.mjs bodyToolStats).
 * `aldermen`: the body is a council's aldermanic polls (the councils registry's aldermenOf), drawn
 * on the council's own map already.
 * @typedef {{ generalElections: number, votedElections: number, maxContests: number, maxSeats?: number, mapped: boolean, aldermen?: boolean }} ToolStats
 * @typedef {'swing' | 'compare' | 'map'} Tool
 */
/**
 * A body's row: `n` its elections listed, `general` its general elections, `by` its by-elections.
 * @typedef {{ slug: string, name: string, n: number, general: number, by: number, from: string, to: string }} BodySummary
 */
/**
 * A body's by-election counts by the tracker's classifier (the extracts index's `byElections`,
 * scripts/build/elections-app/bodies-model.mjs byElectionCounts): its by-election contests, and
 * its elections of the ordinary kind that are all by-elections (a council's casual vacancies).
 * @typedef {{ byElections: number, filedAsGeneral: number }} ByElectionCount
 */

/**
 * A body's row on the home page: how many elections and by-elections it lists, and their years.
 * With `counts` (review D3) a body's by-elections are the tracker's (one classifier for both
 * pages: council casual vacancies filed under the ordinary kind count, and a by-election of two
 * seats is two), and its general elections leave out the elections of the ordinary kind that are
 * all by-elections.
 * Without them, the election kind decides, as before.
 * @param {readonly ElectionRow[]} all  every election of the index
 * @param {(slug: string) => readonly string[]} alsoFor  the keys also listed under a body
 * @param {Readonly<Record<string, ByElectionCount>> | null} [counts]
 * @returns {Map<string, BodySummary>}
 */
export function bodySummaries(all, alsoFor, counts = null) {
  /** @type {Map<string, BodySummary>} */
  const bodies = new Map();
  /** @param {string} slug @param {string} name @param {ElectionRow} e */
  const count = (slug, name, e) => {
    const b = bodies.get(slug) || { slug, name, n: 0, general: 0, by: 0, from: e.date, to: e.date };
    b.n += 1;
    if (e.kind === 'by-election') b.by += 1;
    if (e.date < b.from) b.from = e.date;
    if (e.date > b.to) b.to = e.date;
    bodies.set(slug, b);
  };
  for (const e of all) count(e.bodySlug, e.body || e.bodySlug, e);
  const byKey = new Map(all.map((e) => [e.key, e]));
  for (const b of [...bodies.values()]) {
    for (const key of alsoFor(b.slug)) {
      const e = byKey.get(key);
      if (e && e.bodySlug !== b.slug) count(b.slug, b.name, e);
    }
  }
  for (const b of bodies.values()) {
    const c = counts?.[b.slug];
    b.general = Math.max(0, b.n - b.by - (c ? c.filedAsGeneral : 0));
    if (c) b.by = c.byElections;
  }
  return bodies;
}

/**
 * The bodies a page must also ask for, each with the keys it lists from them.
 * @param {readonly string[]} keys  election keys (<body>__<date>)
 * @param {string} slug  the page's own body
 * @returns {Map<string, string[]>}
 */
export function alsoListedSources(keys, slug) {
  /** @type {Map<string, string[]>} */
  const sources = new Map();
  for (const key of keys) {
    const body = String(key).split('__')[0];
    if (!body || body === slug) continue;
    sources.set(body, [...(sources.get(body) || []), key]);
  }
  return sources;
}

/**
 * One body's elections, newest first: its own, then those listed under it from other bodies.
 * @param {readonly ElectionRow[]} own  the body's own elections
 * @param {readonly ElectionRow[]} others  elections of other bodies (only the listed keys are kept)
 * @param {readonly string[]} keys  the keys also listed under the body
 * @returns {ElectionRow[]}
 */
export function bodyListing(own, others, keys) {
  const seen = new Set(own.map((e) => e.key));
  const also = others.filter((e) => keys.includes(e.key) && !seen.has(e.key));
  return [...own, ...also].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/**
 * Whether a body's figures suit a tool (config.js TOOL_BODIES; review D1): both want general
 * elections with votes; the swingometer more than one contest to swing and a body drawn on a map
 * layer (elected by territorial constituencies), Compare more than one seat to share out (not a
 * leadership vote, a nomination, the presidency or a mayoralty); the map a map layer and more than
 * one area to draw (not the presidency, a mayoralty or a single all-NI poll). Neither the
 * swingometer nor the map lists a council's aldermanic polls (benchmark of 29 Nov 2026, fix 9).
 * @param {Tool} tool @param {ToolStats} stats
 * @param {{ minVotedElections: number, minContests: number, minSeats: number }} [limits]
 */
export function fitsTool(tool, stats, limits = TOOL_BODIES) {
  const voted = stats.votedElections >= limits.minVotedElections;
  if (tool === 'swing') return voted && stats.maxContests >= limits.minContests && stats.mapped && !stats.aldermen;
  if (tool === 'compare') return voted && (stats.maxSeats ?? stats.maxContests) >= limits.minSeats;
  return stats.mapped && stats.maxContests >= limits.minContests && !stats.aldermen;
}

/**
 * The body slugs a tool's picker lists, from the extracts index's bodies; null when the index has
 * no tool figures (older extracts, or none), so the picker lists every body as before.
 * @param {Tool} tool
 * @param {ReadonlyArray<{ slug: string, tools?: ToolStats }> | null | undefined} bodies
 * @returns {Set<string> | null}
 */
export function toolBodySlugs(tool, bodies) {
  const withStats = (bodies || []).filter((b) => b && b.tools);
  if (!withStats.length) return null;
  return new Set(withStats.filter((b) => fitsTool(tool, /** @type {ToolStats} */ (b.tools))).map((b) => b.slug));
}

/**
 * A picker's bodies ([slug, name], by name) from the elections it can show, kept to `allowed`
 * when given, the current body always in.
 * @param {readonly ElectionRow[]} index @param {Set<string> | null} allowed @param {string} current
 * @returns {Array<[string, string]>}
 */
export function pickerBodies(index, allowed, current) {
  const all = [...new Map(index.map((e) => [e.bodySlug, e.body])).entries()];
  return /** @type {Array<[string, string]>} */ (all.filter(([s]) => !allowed || allowed.has(s) || s === current)
    .sort((x, y) => String(x[1]).localeCompare(String(y[1]))));
}

/**
 * The home page's latest elections: the newest general election of each body in `groups` (the
 * parliaments, assemblies and offices, and local government), one card a body, newest first. The
 * list was the twelve newest general elections of any body, so the Seanad's panels, a mayor and
 * a president filled it (D2 of the review of 28 Nov 2026; benchmark of 29 Nov 2026, fix 8).
 * @param {readonly ElectionRow[]} all
 * @param {(slug: string) => string} groupOf  a body's home-page group
 * @param {readonly string[]} groups  the groups listed
 * @param {number} [n]
 * @returns {ElectionRow[]}
 */
export function latestPerBody(all, groupOf, groups, n = 12) {
  /** @type {Map<string, ElectionRow>} */
  const latest = new Map();
  for (const e of all) {
    if (e.kind === 'by-election' || e.contestType !== 'election' || !groups.includes(groupOf(String(e.bodySlug)))) continue;
    const have = latest.get(String(e.bodySlug));
    if (!have || String(e.date) > String(have.date)) latest.set(String(e.bodySlug), e);
  }
  return [...latest.values()].sort((a, b) => (String(a.date) < String(b.date) ? 1 : String(a.date) > String(b.date) ? -1 : 0)).slice(0, n);
}
