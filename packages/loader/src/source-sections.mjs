/**
 * The catalogue's sections, as Browse groups its Books / Tables / Sources list and filters its
 * search by them (Phelim Birch's request; owner approval, 23 Dec 2026).
 *
 * Nothing here names a section of the catalogue: the list comes from the catalogue as it is built
 * (data/catalogue/catalogue.json: its shelves, series and statistics categories) and the
 * catalogue-kinds registry (the sections, in order, and what each calls its shelves), with the
 * election-bodies registry's groups under Elections. Which record goes where is data too
 * (data/catalogue/source-sections.json). Pure: ingest-browse-lists.mjs reads the files and writes
 * the result, and the source-sections unit test holds it.
 *
 * A record's place is a path of ids, 'statistics/census/statistics-census-housing', so a section
 * is a prefix of the headings under it.
 */
import { foldSearchText, slugify } from '@civgraph/core/format.js';
import { GROUP_TERM_PREFIXES } from '@civgraph/core/browse-groups.mjs';

/** A section or a heading: its path, its name and the headings under it. @typedef {{ path: string, name: string, headings: Heading[] }} Heading */
/**
 * What the catalogue is read for.
 * @typedef {{ shelves?: { id: string, name: string }[],
 *   subjects?: { id?: string, categories?: { id: string, name: string, series: string[] }[] }[],
 *   series?: { id: string, name?: string, kind?: string, shelf?: string, members?: { id: string }[], todo?: { id: string }[] }[] }} CatalogueParts
 */
/**
 * A kind of the catalogue-kinds registry (data/registries/catalogue-kinds.json).
 * @typedef {{ id: string, section: string, sectionLabel: string, flat?: boolean, shelfNames?: Record<string, string>,
 *   mergedShelves?: Record<string, { name: string, shelves: string[], before?: string }> }} CatalogueKind
 */
/** A rule's conditions. @typedef {{ type?: string, category?: string, publisher?: string, keyword?: string, title?: string, not?: string }} Conditions */
/** @typedef {Conditions & { to: string, themes?: string }} Rule */
/** Headings Browse alone has, under a heading of the catalogue's (its path), after its own. @typedef {Record<string, { id: string, name: string }[]>} BrowseHeadings */
/** data/catalogue/source-sections.json. @typedef {{ types: { books: Conditions, tables: Conditions }, themes: Record<string, Rule[]>, browseHeadings?: BrowseHeadings, rules: Rule[] }} SectionRules */
/** A record of the sources list. @typedef {{ type?: unknown, category?: unknown, provider?: unknown, keywords?: unknown, title?: unknown }} SourceRecord */

/** The last section: the records none of the catalogue's sections holds. */
export const OTHER = 'other';
/** The election results' section, which the catalogue draws from the elections and not from its series. */
export const ELECTIONS = 'elections';

/** @param {string[]} ids */
const pathOf = (ids) => ids.join('/');

/**
 * Where each series of the catalogue sits: its section, then its headings, as [id, name] pairs.
 * @param {CatalogueParts} catalogue @param {CatalogueKind[]} kinds
 * @returns {Map<string, [string, string][]>}
 */
function seriesPlaces(catalogue, kinds) {
  const kindOf = new Map(kinds.map((kind) => [kind.id, kind]));
  const shelfName = new Map((catalogue.shelves || []).map((shelf) => [shelf.id, shelf.name]));
  const categoryOf = new Map((catalogue.subjects || []).flatMap((subject) => (subject.categories || [])
    .flatMap((category) => category.series.map((id) => /** @type {const} */ ([id, category])))));
  /** @type {Map<string, [string, string][]>} */
  const places = new Map();
  for (const series of catalogue.series || []) {
    const kind = kindOf.get(String(series.kind));
    if (!kind) continue;
    /** @type {[string, string][]} */
    const place = [[kind.section, kind.sectionLabel]];
    const category = categoryOf.get(series.id);
    const shelf = String(series.shelf || '');
    const merged = Object.entries(kind.mergedShelves || {}).find(([, m]) => m.shelves.includes(shelf));
    const name = shelfName.get(shelf);
    // A section listed flat has no headings; the statistics have their categories and, under each,
    // its themes (the category's series); every other section has the shelves.
    if (category) place.push([category.id, category.name], [series.id, series.name || series.id]);
    else if (!kind.flat && merged) place.push([merged[0], merged[1].name]);
    else if (!kind.flat && name) place.push([shelf, kind.shelfNames?.[shelf] || name]);
    places.set(series.id, place);
  }
  return places;
}

/**
 * The sections with their headings in the catalogue's order, then Elections with its groups of
 * bodies, then Other; and the place of every map the catalogue holds. Browse's own headings
 * (source-sections.json browseHeadings; owner, 23 Dec 2026, item 1i) follow the catalogue's under
 * the heading they name; one under a heading the catalogue no longer has is left out, and the
 * source-sections test fails on it.
 * @param {CatalogueParts} catalogue
 * @param {CatalogueKind[]} kinds
 * @param {string[]} electionGroups  the groups' names, in order
 * @param {BrowseHeadings} [browseHeadings]
 * @returns {{ sections: Heading[], ofMap: Map<string, string> }}
 */
export function catalogueSections(catalogue, kinds, electionGroups, browseHeadings = {}) {
  const places = seriesPlaces(catalogue, kinds);
  /** @type {Heading[]} */
  const sections = kinds.map((kind) => ({ path: kind.section, name: kind.sectionLabel, headings: [] }));
  // The shelves' order, a merged shelf where its first part stands; the categories' own order.
  const shelfAt = new Map((catalogue.shelves || []).map((shelf, i) => [shelf.id, i]));
  for (const kind of kinds) for (const [id, m] of Object.entries(kind.mergedShelves || {})) shelfAt.set(id, m.before ? (shelfAt.get(m.before) ?? 0) - 0.5 : Math.min(...m.shelves.map((s) => shelfAt.get(s) ?? Infinity)));
  const categorySeries = (catalogue.subjects || []).flatMap((subject) => (subject.categories || []).flatMap((category) => category.series));
  const at = (/** @type {string} */ series, /** @type {[string, string][]} */ place) => [shelfAt.get(place[1]?.[0] || '') ?? -1, categorySeries.indexOf(series)];
  const ordered = [...places].map(([series, place]) => ({ place, key: at(series, place) }))
    .sort((a, b) => (/** @type {number} */ (a.key[0]) - /** @type {number} */ (b.key[0])) || (/** @type {number} */ (a.key[1]) - /** @type {number} */ (b.key[1])));
  for (const { place } of ordered) {
    let level = sections;
    place.forEach(([, name], i) => {
      const path = pathOf(place.slice(0, i + 1).map(([id]) => id));
      let heading = level.find((h) => h.path === path);
      if (!heading) {
        heading = { path, name, headings: [] };
        level.push(heading);
      }
      level = heading.headings;
    });
  }
  for (const [under, added] of Object.entries(browseHeadings)) {
    const heading = findHeading(sections, under);
    for (const { id, name } of heading ? added : []) {
      const path = pathOf([under, id]);
      if (!heading?.headings.some((h) => h.path === path)) heading?.headings.push({ path, name, headings: [] });
    }
  }
  sections.push({ path: ELECTIONS, name: 'Elections', headings: electionGroups.map((name) => ({ path: electionPath(name), name, headings: [] })) });
  sections.push({ path: OTHER, name: 'Other', headings: [] });
  /** @type {Map<string, string>} */
  const ofMap = new Map();
  for (const series of catalogue.series || []) {
    const place = places.get(series.id);
    if (!place) continue;
    for (const member of [...(series.members || []), ...(series.todo || [])]) if (!ofMap.has(member.id)) ofMap.set(member.id, pathOf(place.map(([id]) => id)));
  }
  return { sections, ofMap };
}

/** The heading of a path among `sections`, at any depth. @param {Heading[]} sections @param {string} path @returns {Heading | undefined} */
export function findHeading(sections, path) {
  for (const s of sections) {
    if (s.path === path) return s;
    const under = path.startsWith(`${s.path}/`) ? findHeading(s.headings, path) : undefined;
    if (under) return under;
  }
  return undefined;
}

/** The path of a group of election bodies (Elections itself without one). @param {string | null | undefined} group */
export const electionPath = (group) => (group ? pathOf([ELECTIONS, slugify(group)]) : ELECTIONS);

/** Every path of a list of sections. @param {Heading[]} sections @returns {string[]} */
export const allPaths = (sections) => sections.flatMap((s) => [s.path, ...allPaths(s.headings)]);

/** The words of a field, folded; a title kept as a file name ("Annual%20Report_2019") reads as words. @param {unknown} value */
function foldedWords(value) {
  const list = (Array.isArray(value) ? value : [value]).map((v) => (v && typeof v === 'object' ? /** @type {{ name?: unknown }} */ (v).name : v));
  return foldSearchText(list.filter(Boolean).map((v) => String(v).replace(/%[0-9a-f]{2}/gi, ' ').replace(/_/g, ' ')).join('|')).replace(/ +/g, ' ').trim();
}

const FIELDS = /** @type {const} */ (['type', 'category', 'publisher', 'keyword', 'title']);
/** @typedef {{ tests: [string, RegExp][], not: RegExp | null }} Tests */
/** @param {Conditions} rule @returns {Tests} */
const testsOf = (rule) => ({
  tests: FIELDS.flatMap((field) => (rule[field] ? [/** @type {[string, RegExp]} */ ([field, new RegExp(/** @type {string} */ (rule[field]), 'i')])] : [])),
  not: rule.not ? new RegExp(rule.not, 'i') : null,
});

/**
 * Where a source record goes by the rules: its path, and whether it is a book, a table or another source.
 * @param {SectionRules} rules
 */
export function sourcePlacer(rules) {
  const compiled = rules.rules.map((rule) => ({ to: rule.to, themes: rule.themes || '', ...testsOf(rule) }));
  const themes = new Map(Object.entries(rules.themes).map(([name, list]) => [name, list.map((theme) => ({ to: theme.to, ...testsOf(theme) }))]));
  const books = testsOf(rules.types.books);
  const tables = testsOf(rules.types.tables);
  /** @param {SourceRecord} record @returns {Record<string, string>} */
  const fieldsOf = (record) => ({
    type: String(record.type || ''), category: foldedWords(record.category), publisher: foldedWords(record.provider), keyword: foldedWords(record.keywords), title: foldedWords(record.title),
  });
  const meets = (/** @type {Tests} */ { tests, not }, /** @type {Record<string, string>} */ fields) => tests.every(([field, re]) => re.test(fields[field] || '')) && !not?.test(fields['title'] || '');
  const meetsOne = (/** @type {Tests} */ { tests }, /** @type {Record<string, string>} */ fields) => tests.some(([field, re]) => re.test(fields[field] || ''));
  return {
    /** @param {SourceRecord} record @returns {string} */
    section(record) {
      const fields = fieldsOf(record);
      const rule = compiled.find((r) => meets(r, fields));
      if (!rule) return OTHER;
      const theme = themes.get(rule.themes)?.find((t) => meets(t, fields));
      return theme ? pathOf([rule.to, theme.to]) : rule.to;
    },
    /** @param {SourceRecord} record @returns {'books' | 'tables' | 'sources'} */
    kind(record) {
      const fields = fieldsOf(record);
      return meetsOne(books, fields) ? 'books' : meetsOne(tables, fields) ? 'tables' : 'sources';
    },
  };
}

/** Every path the rules name, for the check that the catalogue still has it. @param {SectionRules} rules @returns {string[]} */
export function rulePaths(rules) {
  return [...new Set(rules.rules.flatMap((rule) => [rule.to, ...(rules.themes[rule.themes || ''] || []).map((theme) => pathOf([rule.to, theme.to]))]))];
}

/**
 * The longest path every one of `paths` starts with ('' when they share no section): where all of
 * an old category's records went.
 * @param {Iterable<string>} paths
 */
export function commonPath(paths) {
  /** @type {string[] | null} */
  let common = null;
  for (const path of new Set(paths)) {
    const ids = path.split('/');
    if (common === null) { common = ids; continue; }
    const differs = common.findIndex((id, i) => ids[i] !== id);
    if (differs >= 0) common = common.slice(0, differs);
  }
  return pathOf(common || []);
}

/** The search terms of a record's section and kind (packages/core/src/browse-groups.mjs). @param {string} path @param {string} [kind] */
export const groupTerms = (path, kind) => [`${GROUP_TERM_PREFIXES.section}${path}/`, ...(kind ? [`${GROUP_TERM_PREFIXES.kind}${kind}/`] : [])];
