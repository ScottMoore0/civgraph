/**
 * The election-bodies registry (data/registries/election-bodies.json): what the site needs to know
 * about a body it files elections under, so that a new body is added as data rather than in each
 * builder and view. Pure: the views take the loaded value, so the browser slice
 * (packages/registries/src/browser/election-bodies.json) is computed by the same functions.
 */

import { firstGroup } from './browser/body-groups.mjs';

/** @typedef {import('@civgraph/types').ElectionBodiesRegistry} ElectionBodiesRegistry */
/** @typedef {import('./browser/body-groups.mjs').GroupMatch} GroupMatch */
/** @typedef {ElectionBodiesRegistry['bodies'][number]} ElectionBody */
/** @typedef {NonNullable<ElectionBody['geography']>[number]} ElectionBodyGeographyRule */
/** @typedef {NonNullable<ElectionBody['areaResults']>} ElectionBodyAreaResults */

/**
 * The body with this slug, or null.
 * @param {ElectionBodiesRegistry} registry
 * @param {unknown} id
 * @returns {ElectionBody | null}
 */
export function electionBody(registry, id) {
  return registry.bodies.find((body) => body.id === String(id ?? '')) || null;
}

/**
 * The geography rule an election of the body is drawn by: the latest whose `from` is on or before
 * its date. null when the body states no geography (the code's own rules then apply) or the
 * election is older than its first rule.
 * @param {ElectionBody | null | undefined} body
 * @param {unknown} date  the election's date (a referendum's carries a suffix; the first ten characters count)
 * @returns {ElectionBodyGeographyRule | null}
 */
export function geographyRuleFor(body, date) {
  const day = String(date ?? '').slice(0, 10);
  const rules = [...(body?.geography || [])].sort((a, b) => b.from.localeCompare(a.from));
  return rules.find((rule) => day >= rule.from) || null;
}

/**
 * A title template with {year} filled in.
 * @param {string | undefined} template
 * @param {unknown} date
 * @returns {string | null}
 */
export function fillYear(template, date) {
  if (!template) return null;
  const year = String(date ?? '').slice(0, 4);
  return /^\d{4}$/.test(year) ? template.replace(/\{year\}/g, year) : null;
}

/**
 * The title of a general election of the body: the one its titlesByDate gives for that date (two
 * general elections in one year), else its title template with {year} filled in; null when the
 * body gives neither.
 * @param {ElectionBody | null | undefined} body
 * @param {unknown} date
 * @returns {string | null}
 */
export function generalElectionTitleOf(body, date) {
  const day = String(date ?? '').slice(0, 10);
  return body?.titlesByDate?.[day] || fillYear(body?.title, date);
}

/**
 * Whether the body held a general election on that day however few its contests (its
 * generalElectionDates: the Free State Seanad's elections had one, the Irish Free State).
 * @param {ElectionBody | null | undefined} body
 * @param {unknown} date
 * @returns {boolean}
 */
export function isGeneralElectionDate(body, date) {
  const day = String(date ?? '').slice(0, 10);
  return Boolean(day && body?.generalElectionDates?.includes(day));
}

/**
 * The voting system a contest of the body is counted by: the first of its contestVotingSystems
 * whose pattern matches the contest's name (and whose dates, where it lists any, include the
 * election's), else the system of the election's date (votingSystemsByDate), else the body's
 * votingSystem; null when the body states none (the code's own rules then apply).
 * @param {ElectionBody | null | undefined} body
 * @param {unknown} contest  the contest's name ('' for the election as a whole)
 * @param {unknown} [date]   the date the election is filed under (YYYY-MM-DD)
 * @returns {ElectionBody['votingSystem'] | null}
 */
export function votingSystemOf(body, contest, date = null) {
  const name = String(contest ?? '');
  const day = String(date ?? '').slice(0, 10);
  const rule = name ? (body?.contestVotingSystems || []).find((entry) => (!entry.dates || entry.dates.includes(day)) && new RegExp(entry.pattern, 'i').test(name)) : null;
  return rule?.votingSystem || (day && body?.votingSystemsByDate?.[day]) || body?.votingSystem || null;
}

/**
 * The title of a by-election of the body, from its byElectionTitle ({contest}: the one contest's
 * name) or, for several on one day, byElectionsTitle; null when the body gives no template.
 * @param {ElectionBody | null | undefined} body
 * @param {unknown} date
 * @param {string[]} contests  the contests held that day
 * @returns {string | null}
 */
export function byElectionTitleOf(body, date, contests) {
  const template = contests.length > 1 ? body?.byElectionsTitle : body?.byElectionTitle;
  const title = fillYear(template, date);
  return title ? title.replace(/\{contest\}/g, contests[0] || '').trim() : null;
}

/**
 * Errors the schema cannot state: a repeated id, two geography rules from one date, a shelf or
 * chart named twice, a body on a shelf that does not exist, a group list whose display order is
 * not its groups and fallback, an election also listed under its own body, a shelfless body or
 * the same body twice.
 * @param {ElectionBodiesRegistry} registry
 * @returns {string[]}
 */
export function checkElectionBodies(registry) {
  /** @type {string[]} */
  const errors = [];
  const seen = new Set();
  for (const body of registry.bodies) {
    if (seen.has(body.id)) errors.push(`bodies: ${body.id} is listed twice`);
    seen.add(body.id);
    const froms = (body.geography || []).map((rule) => rule.from);
    if (new Set(froms).size !== froms.length) errors.push(`${body.id}: two geography rules start on one date`);
  }
  // One short name a body: a described body carries its own shortLabel, never a shortLabels row too.
  for (const id of Object.keys(registry.shortLabels?.labels || {})) {
    if (seen.has(id)) errors.push(`shortLabels: ${id} is a described body; give it a shortLabel there`);
  }
  const { groups } = registry;
  const shelfIds = groups.catalogueShelves.map((shelf) => shelf.id);
  if (new Set(shelfIds).size !== shelfIds.length) errors.push('groups.catalogueShelves: a shelf id is listed twice');
  for (const body of registry.bodies) if (body.shelf && !shelfIds.includes(body.shelf)) errors.push(`${body.id}: shelf ${body.shelf} is not one of groups.catalogueShelves`);
  const chartIds = partyCharts(registry).map((chart) => chart.id);
  if (new Set(chartIds).size !== chartIds.length) errors.push('groups.partyCharts: a chart id is given twice (a body\'s partyGroup repeats one)');
  for (const name of /** @type {const} */ (['electionsHome', 'entityHistory'])) {
    const list = groups[name];
    const labels = [...list.groups.map((group) => group.label), list.fallback];
    if (new Set(labels).size !== labels.length || JSON.stringify([...labels].sort()) !== JSON.stringify([...list.order].sort())) {
      errors.push(`groups.${name}: order must list each group and the fallback once`);
    }
  }
  for (const shelf of groups.catalogueShelves) {
    for (const id of shelf.bodies) if (groups.catalogueShelves.some((other) => other !== shelf && other.bodies.includes(id))) errors.push(`groups.catalogueShelves: ${id} is on two shelves`);
  }
  // An election is also listed under a body other than its own, one that has a shelf, once.
  const shelved = new Set([...groups.catalogueShelves.flatMap((shelf) => shelf.bodies), ...registry.bodies.filter((body) => body.shelf).map((body) => body.id)]);
  const listed = new Set();
  for (const { election, body, filedUnder } of groups.alsoListed || []) {
    if (filedUnder && !shelved.has(filedUnder)) errors.push(`groups.alsoListed: ${filedUnder}, which files ${election}, is on no catalogue shelf`);
    if ((filedUnder || election.split('__')[0]) === body) errors.push(`groups.alsoListed: ${election} is filed under ${body} already`);
    if (!shelved.has(body)) errors.push(`groups.alsoListed: ${body} (for ${election}) is on no catalogue shelf`);
    if (listed.has(`${election} ${body}`)) errors.push(`groups.alsoListed: ${election} is listed under ${body} twice`);
    listed.add(`${election} ${body}`);
  }
  // A grouped entry stands for two or more elections, each in no other entry, under an id no other
  // entry has (packages/map/src/election-groups.mjs). That each member exists is the elections
  // index's to say (election-groups.test.mjs), not this registry's.
  const groupIds = new Set();
  /** @type {Map<string, string>} */
  const groupOf = new Map();
  for (const group of groups.groupedElections || []) {
    if (groupIds.has(group.id)) errors.push(`groups.groupedElections: ${group.id} is listed twice`);
    groupIds.add(group.id);
    const labels = group.members.map((member) => member.label);
    if (new Set(labels).size !== labels.length) errors.push(`groups.groupedElections: ${group.id} gives two members one label`);
    for (const { election } of group.members) {
      const other = groupOf.get(election);
      if (other) errors.push(`groups.groupedElections: ${election} is in ${other === group.id ? `${group.id} twice` : `${other} and ${group.id}`}`);
      groupOf.set(election, group.id);
    }
  }
  return errors;
}

/**
 * The catalogue's Elections shelves, each with every body on it: its own list, the councils with
 * its `councilFlag` (`councilBodies(flag)`, from the councils registry), then the bodies above whose
 * `shelf` names it, in registry order.
 * @param {ElectionBodiesRegistry} registry
 * @param {(flag: string) => string[]} councilBodies
 * @returns {{ id: string, label: string, bodies: string[], icon: string }[]}
 */
export function catalogueShelves(registry, councilBodies) {
  return registry.groups.catalogueShelves.map((shelf) => {
    const own = [...shelf.bodies, ...(shelf.councilFlag ? councilBodies(shelf.councilFlag) : [])];
    const joined = registry.bodies.filter((body) => body.shelf === shelf.id && !own.includes(body.id)).map((body) => body.id);
    return { id: shelf.id, label: shelf.label, bodies: [...own, ...joined], icon: shelf.icon };
  });
}

/**
 * The bodies a party profile charts, in order: the registry's partyCharts, then a chart for each
 * body above with a partyGroup (the Mayor of Limerick).
 * @param {ElectionBodiesRegistry} registry
 * @returns {{ id: string, label: string, match: GroupMatch, note?: string }[]}
 */
export function partyCharts(registry) {
  return [
    ...registry.groups.partyCharts,
    ...registry.bodies.flatMap((body) => (body.partyGroup ? [{ id: body.partyGroup.id, label: body.partyGroup.label, match: { bodies: [body.id] } }] : []))
  ];
}

/**
 * The party profile chart an election key's body is charted in, or null.
 * @param {ElectionBodiesRegistry} registry
 * @param {string} bodyPrefix  the body part of an election key (before `__`)
 */
export function partyChartOf(registry, bodyPrefix) {
  return firstGroup(partyCharts(registry), bodyPrefix);
}

/**
 * Every body's short name, by the body slug of its election keys: a described body's shortLabel,
 * then the registry's shortLabels for the bodies it does not describe yet (no slug is in both:
 * registries-election-bodies.test.mjs). The catalogue's Elections rows and the person pages'
 * electoral career tables read it (the body-short-labels browser slice).
 * @param {ElectionBodiesRegistry} registry
 * @returns {Record<string, string>}
 */
export function bodyShortLabels(registry) {
  return {
    ...Object.fromEntries(registry.bodies.filter((body) => body.shortLabel).map((body) => [body.id, /** @type {string} */ (body.shortLabel)])),
    ...(registry.shortLabels?.labels || {}),
  };
}

/**
 * The browser's slice: the facts the catalogue and the map app read, by body id.
 * @param {ElectionBodiesRegistry} registry
 */
export function browserElectionBodies(registry) {
  return Object.fromEntries(registry.bodies.map((body) => [body.id, Object.fromEntries(Object.entries({
    name: body.name,
    jurisdiction: body.jurisdiction,
    typeLabel: body.typeLabel,
    shortLabel: body.shortLabel,
    shelf: body.shelf,
    searchTerms: body.searchTerms,
  }).filter(([, value]) => value !== undefined))]));
}

/** How the site names each jurisdiction where it says where an election was held. */
export const JURISDICTION_LABELS = Object.freeze({ ireland: 'Republic of Ireland', 'northern-ireland': 'Northern Ireland', island: 'Ireland' });

/**
 * Where a body's elections were held, as the catalogue and Browse say it, or null.
 * @param {ElectionBody | null | undefined} body
 * @returns {string | null}
 */
export function jurisdictionLabel(body) {
  return body ? JURISDICTION_LABELS[body.jurisdiction] || null : null;
}

/** The day partition took effect (3 May 1921): an election before it was held across the island. */
export const PARTITION_DATE = '1921-05-03';

/**
 * Where an election was held, as the catalogue and Browse name it ('Northern Ireland', 'Republic
 * of Ireland' or 'Ireland'): the island before partition for the Dáil's first election, the
 * Westminster elections and the pre-partition local rounds; else the jurisdiction the registry
 * gives the body; else the Republic for the Irish state's bodies ("ireland-..."), and Northern
 * Ireland for the rest (Westminster's Northern Ireland seats, Stormont, the Assembly, the
 * councils). The Browse elections list filters by it (Browse review E3); it follows the rule
 * scripts/build/catalogue/build-catalogue.mjs applies to the catalogue's rows.
 * @param {ElectionBodiesRegistry} registry
 * @param {unknown} bodySlug
 * @param {unknown} date
 * @returns {string}
 */
export function electionScope(registry, bodySlug, date) {
  const slug = String(bodySlug ?? '');
  const day = String(date ?? '').slice(0, 10);
  if (slug === 'irish-local-elections') return 'Ireland';
  if (day && day < PARTITION_DATE && (slug === 'dail-eireann' || slug === 'house-of-commons-of-the-united-kingdom')) return 'Ireland';
  return jurisdictionLabel(electionBody(registry, slug)) || (slug.startsWith('ireland-') ? 'Republic of Ireland' : 'Northern Ireland');
}
