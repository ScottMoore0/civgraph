/**
 * Browse's search index and its Elections and Maps lists (Browse review phase 1, owner-approved
 * 28 Nov 2026), built from the cards the ingests before it wrote:
 *
 *   browse_search        one row a Browse record of any type: its label, a short line of facts,
 *                        its years and how prominent it is (/_api/find)
 *   browse_search_terms  the words of each row's label and aliases (searchTerms), one row a word,
 *                        so a search reads the records that have its words, not the whole table
 *   browse_list_rows     the Elections and Maps lists, a row an entry, with the columns their
 *                        filters, facets and sorts read (/_api/lists)
 *
 * A map, an election and a source also have a term for the catalogue section they come under, and a
 * source one for its kind (Books, Tables, Sources): '#s/statistics/census/...', '#k/books/'
 * (source-sections.mjs; owner approval, 23 Dec 2026). They are terms because a section is found as
 * a word is, by its prefix: /_api/find and /_api/sources filter on them. The sections themselves,
 * with how many records of each type they hold, are one row of browse_search with no terms
 * (SECTIONS_DOC_ID), so no search finds it.
 *
 * The search index also holds the types of browse_entities (constituencies, bodies, publishers,
 * places; ingest-browse-entities.mjs, which runs first), from their cards.
 *
 * Nothing here is written for a reader: the labels are the records' own, and `detail` joins
 * facts (body, parties, institution, category), never a sentence (the owner's rule).
 *
 * Where an election was held is the election-bodies registry's (electionScope); its group of
 * bodies is the registry's electionsHome groups. A map's shelf and where it applies come from the
 * catalogue (data/catalogue/catalogue.json): its series' shelf and scope.
 */
import path from 'node:path';
import { foldSearchText, searchTerms } from '@civgraph/core/format.js';
import { electionScope } from '@civgraph/registries/election-bodies.mjs';
import { groupLabel } from '@civgraph/registries/browser/body-groups.mjs';
import { electionKindLabels } from '@civgraph/registries/browser/election-type-names.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { TableWriter, readJson, transaction } from './db.mjs';
import { SECTIONS_DOC_ID, SOURCE_KINDS } from '@civgraph/core/browse-groups.mjs';
import { searchText } from './browse-columns.mjs';
import { allPaths, catalogueSections, commonPath, electionPath, groupTerms, OTHER, sourcePlacer } from './source-sections.mjs';
import { REPO_ROOT } from './paths.mjs';

/** @typedef {import('@civgraph/storage/node').SqliteHandle} SqliteHandle */
/** A value of a parsed card: open JSON, read field by field. @typedef {ReturnType<JSON['parse']>} Json */
/** A card of a Browse table, parsed. @typedef {Record<string, Json>} Card */
/**
 * One search document before it is written.
 * @typedef {{ type: string, slug: string, label: string, aliases: unknown[], detail: string,
 *   yearFrom: number | null, yearTo: number | null, boost: number, section?: string, group?: string }} SearchDoc
 */

/** The parts of the catalogue this reads. @typedef {{ shelves?: { id: string, name: string }[], subjects?: { name: string, shelf?: string }[], series?: { id: string, shelf?: string, scope?: string, members?: { id: string }[], todo?: { id: string }[] }[] } & import('./source-sections.mjs').CatalogueParts} Catalogue */

const parse = (/** @type {unknown} */ text) => {
  try { return /** @type {Card} */ (JSON.parse(String(text))); } catch { return null; }
};
const year = (/** @type {unknown} */ v) => {
  const m = /^(\d{4})/.exec(String(v ?? ''));
  return m ? Number(m[1]) : null;
};
/** @param {unknown} v */
const names = (v) => (Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? x.name || x.title || x.label : x)).filter(Boolean).map(String) : []);
/** A count on a log scale, so a party's 16,000 candidacies and a person's 15 contests compare. @param {number} n */
const scaled = (n) => Math.round(Math.log2(1 + Math.max(0, n)) * 10);
/** @param {unknown[]} parts */
const facts = (parts) => parts.map((p) => String(p ?? '').trim()).filter(Boolean).join(' · ');

/**
 * The search document of each browse_entities type, from its card: other names it is found by,
 * its line of facts, and how prominent the type is (a body before its constituencies, a
 * constituency before a publisher, a place last: there are thousands of same-named places).
 * A place is found by its own name only: its feature index's other names can be the areas it
 * lies in (a county, a barony).
 * @type {Record<string, { boost: number, aliases: (item: Card) => unknown[], detail: (item: Card) => unknown[] }>}
 */
const ENTITY_SEARCH = {
  bodies: { boost: 80, aliases: (item) => [item['officialName']], detail: (item) => [item['jurisdiction']] },
  constituencies: { boost: 45, aliases: (item) => (Array.isArray(item['names']) ? item['names'] : []), detail: (item) => [item['body']] },
  publishers: { boost: 35, aliases: (item) => [item['short'], ...(Array.isArray(item['aliases']) ? item['aliases'] : [])], detail: (item) => [item['short'] !== item['title'] ? item['short'] : '', item['jurisdiction']] },
  places: { boost: 10, aliases: () => [], detail: (item) => [item['kind']] },
};

/** An election list entry's kind, as Browse (site/browse/) reads it. @param {Card} item @param {Set<string>} kinds */
function electionKind(item, kinds) {
  if (item['kind'] && kinds.has(String(item['kind']))) return String(item['kind']);
  return /referendum/i.test(`${item['body'] || ''} ${item['title'] || ''}`) ? 'referendum' : 'other';
}

/** An old category gives way to a group at most this many times its size. */
const NEAR_GROUP = 10;
/** A section as /_api/find?view=sections gives it: how many records of each type it and its headings hold. @typedef {{ path: string, name: string, counts: Record<string, number>, headings: CountedSection[] }} CountedSection */

/**
 * The sections document: every section and heading that holds a record, with its counts by type; the
 * sources' kinds with theirs; and, for each category the sources list was filtered by before, the
 * group that took its place: Books and Tables became kinds; another category's is the section and
 * kind that hold all its records, where one section does and it is not many times the category's size.
 * A category with none still filters the list (an old address then opens the same records).
 * @param {import('./source-sections.mjs').Heading[]} sections
 * @param {Map<string, { paths: Set<string>, kinds: Set<string>, n: number }>} byCategory
 */
function sectionTally(sections, byCategory) {
  /** @type {Map<string, Record<string, number>>} */
  const counts = new Map(allPaths(sections).map((path_) => [path_, {}]));
  /** @type {Record<string, number>} */
  const kinds = {};
  /** How many sources a section or heading holds of a kind. @type {Record<string, number>} */
  const ofKind = {};
  /** @param {[string, { paths: Set<string>, kinds: Set<string>, n: number }]} entry @returns {[string, { section: string, kind: string }] | null} */
  const placeOf = ([category, went]) => {
    const named = SOURCE_KINDS.find(([, name]) => name === category);
    if (named) return [category, { section: '', kind: named[0] }];
    const section = commonPath(went.paths);
    const kind = went.kinds.size === 1 ? /** @type {string} */ ([...went.kinds][0]) : '';
    const size = (kind ? ofKind[`${section} ${kind}`] : counts.get(section)?.['sources']) || 0;
    return section && size <= went.n * NEAR_GROUP ? [category, { section, kind }] : null;
  };
  /** @param {import('./source-sections.mjs').Heading} heading @returns {CountedSection} */
  const counted = (heading) => ({ path: heading.path, name: heading.name, counts: counts.get(heading.path) || {}, headings: heading.headings.map(counted).filter((h) => Object.keys(h.counts).length) });
  return {
    /** @param {string} type @param {string} section @param {string} [kind] */
    add(type, section, kind) {
      const ids = section.split('/');
      ids.forEach((_id, i) => {
        const at = counts.get(ids.slice(0, i + 1).join('/'));
        if (!at) throw new Error(`browse sections: ${section} is not a section of the catalogue`);
        at[type] = (at[type] || 0) + 1;
        if (kind) { const of = `${ids.slice(0, i + 1).join('/')} ${kind}`; ofKind[of] = (ofKind[of] || 0) + 1; }
      });
      if (kind) kinds[kind] = (kinds[kind] || 0) + 1;
    },
    document: () => ({
      schemaVersion: 1,
      sections: sections.map(counted).filter((s) => Object.keys(s.counts).length),
      kinds: SOURCE_KINDS.filter(([id]) => kinds[id]).map(([id, name]) => ({ id, name, count: kinds[id] })),
      categories: Object.fromEntries([...byCategory].map(placeOf).filter((entry) => entry !== null).sort(([a], [b]) => a.localeCompare(b))),
    }),
  };
}

/**
 * @param {SqliteHandle} db
 * @param {{ root?: string }} [options]
 * @returns {{ counts: Record<string, number> }}
 */
export function ingestBrowseLists(db, { root = REPO_ROOT } = {}) {
  const registry = loadRegistry('election-bodies', { root });
  const kinds = new Set(Object.keys(electionKindLabels));
  const homeGroups = /** @type {import('@civgraph/registries/browser/body-groups.mjs').LabelledGroups} */ (/** @type {{ groups: { electionsHome: unknown } }} */ (/** @type {unknown} */ (registry)).groups.electionsHome);
  const catalogue = /** @type {Catalogue} */ (readJson(path.join(root, 'data', 'catalogue', 'catalogue.json')));
  const shelfName = new Map((catalogue.shelves || []).map((s) => [s.id, s.name]));
  /** @type {Map<string, { shelf: string, scope: string }>} */
  const mapPlace = new Map();
  for (const series of catalogue.series || []) {
    // A map waiting in a series' "to be added" row belongs to it as much as a listed one.
    for (const member of [...(series.members || []), ...(series.todo || [])]) {
      if (!mapPlace.has(member.id)) mapPlace.set(member.id, { shelf: shelfName.get(String(series.shelf)) || '', scope: series.scope || '' });
    }
  }

  // The catalogue's sections, which a source is grouped by and a search is filtered by.
  const kindsRegistry = /** @type {{ kinds: import('./source-sections.mjs').CatalogueKind[] }} */ (/** @type {unknown} */ (loadRegistry('catalogue-kinds', { root })));
  const sectionRules = /** @type {import('./source-sections.mjs').SectionRules} */ (readJson(path.join(root, 'data', 'catalogue', 'source-sections.json')));
  const { sections, ofMap } = catalogueSections(catalogue, kindsRegistry.kinds, homeGroups.order, sectionRules.browseHeadings);
  const placer = sourcePlacer(sectionRules);
  /** An election's group by its slug, for its source. @type {Map<string, string | null>} */
  const electionGroup = new Map();
  /** Where each category's sources went: its paths, kinds and how many. @type {Map<string, { paths: Set<string>, kinds: Set<string>, n: number }>} */
  const byCategory = new Map();

  // A map in no series is shelved by its category, where a subject of that name has a shelf.
  const subjectShelf = new Map((catalogue.subjects || []).map((subject) => [foldSearchText(subject.name), shelfName.get(String(subject.shelf)) || '']));
  /**
   * A source's section and kind: its election's group, its map's section, else by the rules.
   * @param {string} slug @param {Card} item
   */
  const placeSource = (slug, item) => {
    const election = /^election-source-(.+)$/.exec(slug);
    const section = election && item['type'] === 'election-source' ? electionPath(electionGroup.get(/** @type {string} */ (election[1])))
      : ofMap.get(String(item['sourceMapId'] || '')) || placer.section(item);
    return { path: section, kind: placer.kind(item) };
  };
  /** @type {SearchDoc[]} */
  const docs = [];
  const list = new TableWriter(db, 'browse_list_rows');
  const counts = { browse_list_rows: 0, browse_search: 0, browse_search_terms: 0 };

  transaction(db, () => {
    // ---- the elections list, in the order /_api/elections?view=list gives it: an entry's `of`
    // and `grp` are places in that order (its election; the year's entry of a grouped council round)
    const rows = /** @type {{ slug: string, entry_kind: string, body: string | null, body_slug: string | null, search_norm: string | null, list_card: string }[]} */ (
      db.prepare('SELECT slug, entry_kind, body, body_slug, search_norm, list_card FROM election_cards WHERE list_card IS NOT NULL ORDER BY ord, slug').all());
    const items = rows.map((row) => parse(row.list_card) || {});
    let ord = 0;
    rows.forEach((row, index) => {
      const item = /** @type {Card} */ (items[index]);
      // A council round grouped under its year's entry is listed there, not on its own.
      if (Number.isInteger(item['grp'])) return;
      const parent = Number.isInteger(item['of']) ? items[item['of']] : null;
      const group = parent && Number.isInteger(parent['grp']) ? items[parent['grp']] : null;
      const own = /** @type {Card} */ ({ ...item });
      if (parent) for (const key of ['date', 'decade', 'body', 'kind', 'interactiveUrl']) if (own[key] === undefined && parent[key] !== undefined) own[key] = parent[key];
      if (group?.['body'] && item['body'] === undefined) own['body'] = group['body'];
      const bodySlug = row.body_slug || '';
      const date = String(own['date'] || '');
      const kind = electionKind(own, kinds);
      const scope = electionScope(registry, bodySlug, date);
      electionGroup.set(row.slug, groupLabel(homeGroups, bodySlug));
      const card = {
        slug: row.slug,
        title: own['title'],
        date: own['date'],
        body: own['body'],
        kind,
        entry: parent ? (item['result'] === 'overall' ? 'overall' : item['result'] === 'regional-list' ? 'regional-list' : 'constituency') : 'election',
        constituencies: parent ? undefined : own['totalConstituencies'],
        constituency: parent ? item['constituency'] : undefined,
        election: parent ? { slug: parent['slug'], title: parent['title'] } : undefined,
        scope,
        interactiveUrl: own['interactiveUrl'],
      };
      list.add({
        row_id: `elections:${row.slug}`, type: 'elections', slug: row.slug, title: String(own['title'] || row.slug),
        search_norm: row.search_norm || foldSearchText(own['title']), entry: parent ? 'result' : 'election', kind,
        body: own['body'] || row.body || null, body_slug: bodySlug || null, grouping: groupLabel(homeGroups, bodySlug),
        scope, provider: null, date: date || null,
        year_from: year(date), year_to: year(date), ord: ord++, card: JSON.stringify(card),
      });
      docs.push({
        type: 'elections', slug: row.slug, label: String(own['title'] || row.slug), aliases: parent ? [item['constituency']] : [],
        detail: facts([own['body']]), yearFrom: year(date), yearTo: year(date),
        // An election before its results: the 22,500 constituency results share its words.
        boost: parent ? 5 : (kind === 'general' ? 70 : 50), section: electionPath(electionGroup.get(row.slug)),
      });
    });

    // ---- the maps list, in the Browse order
    ord = 0;
    for (const row of /** @type {{ slug: string, card: string }[]} */ (db.prepare('SELECT slug, card FROM map_cards ORDER BY ord, slug').all())) {
      const item = parse(row.card);
      if (!item) continue;
      const years = (Array.isArray(item['years']) ? item['years'] : [item['date']]).map(year).filter((y) => y !== null);
      const from = years.length ? Math.min(...years) : null;
      const to = years.length ? Math.max(...years) : null;
      const place = mapPlace.get(String(item['id'] || row.slug)) || mapPlace.get(row.slug) || null;
      const providers = names(item['provider']);
      const card = {
        slug: row.slug, title: item['title'], subtitle: item['subtitle'], category: item['category'], years: from === null ? undefined : [from, to],
        provider: providers.slice(0, 2), statistic: item['type'] === 'data-entry' || undefined, scope: place?.scope || undefined,
        interactiveUrl: item['interactiveUrl'],
      };
      list.add({
        row_id: `maps:${row.slug}`, type: 'maps', slug: row.slug, title: String(item['title'] || row.slug), search_norm: searchText(item),
        entry: item['type'] === 'data-entry' ? 'statistic' : 'map', kind: item['categoryId'] || null, body: item['category'] || null, body_slug: null,
        grouping: place?.shelf || subjectShelf.get(foldSearchText(item['category'])) || item['group'] || null, scope: place?.scope || null, provider: providers[0] || null,
        date: from === null ? null : String(from), year_from: from, year_to: to, ord: ord++, card: JSON.stringify(card),
      });
      docs.push({
        type: 'maps', slug: row.slug, label: String(item['title'] || row.slug), aliases: [item['subtitle']], detail: facts([item['category']]),
        yearFrom: from, yearTo: to, boost: item['featured'] ? 60 : 40, section: ofMap.get(String(item['id'] || row.slug)) || ofMap.get(row.slug) || OTHER,
      });
    }
    counts.browse_list_rows = list.finish();

    // ---- the other record types: search documents only (their lists are paged already)
    for (const row of /** @type {{ slug: string, card: string }[]} */ (db.prepare('SELECT slug, card FROM person_cards ORDER BY ord, slug').all())) {
      const item = parse(row.card);
      if (!item) continue;
      const elected = Number(item['totals']?.elected) || 0;
      const stood = Number(item['totals']?.stood) || 0;
      docs.push({
        type: 'persons', slug: row.slug, label: String(item['name'] || item['title'] || row.slug),
        aliases: [...new Set([...names(item['names']), ...names(item['formalNames']), ...names(item['knownAliases'])])],
        detail: facts([names(item['parties']).slice(0, 2).join(', ')]),
        yearFrom: year(item['firstYear']), yearTo: year(item['lastYear']), boost: scaled(elected * 10 + stood),
      });
    }
    for (const row of /** @type {{ slug: string, card: string, occurrences: number | null }[]} */ (db.prepare('SELECT slug, card, occurrences FROM party_cards ORDER BY ord, slug').all())) {
      const item = parse(row.card);
      if (!item) continue;
      docs.push({
        type: 'parties', slug: row.slug, label: String(item['title'] || row.slug),
        aliases: [item['shortName'], item['canonicalName'], ...(Array.isArray(item['knownAliases']) ? item['knownAliases'].slice(0, 12) : [])],
        detail: facts([item['ballotLabel'] ? 'Ballot-paper label' : item['shortName']]),
        yearFrom: year(item['firstYear']), yearTo: year(item['lastYear']), boost: scaled(Number(row.occurrences ?? item['occurrenceCount']) || 0),
      });
    }
    for (const row of /** @type {{ slug: string, card: string }[]} */ (db.prepare('SELECT slug, card FROM office_cards ORDER BY ord, slug').all())) {
      const item = parse(row.card);
      if (!item) continue;
      docs.push({
        type: 'offices', slug: row.slug, label: String(item['title'] || row.slug), aliases: [],
        detail: facts([item['institution']]), yearFrom: year(item['firstYear']), yearTo: year(item['lastYear']),
        boost: 30 + scaled(Number(item['holderCount']) || 0),
      });
    }
    for (const row of /** @type {{ card: string }[]} */ (db.prepare('SELECT card FROM feature_groups ORDER BY ord').all())) {
      const item = parse(row.card);
      if (!item?.['id']) continue;
      docs.push({
        type: 'features', slug: String(item['mapSlug'] || item['id']), label: String(item['title'] || item['id']), aliases: [],
        detail: facts([item['category']]), yearFrom: null, yearTo: null, boost: 15,
      });
    }
    for (const row of /** @type {{ slug: string, card: string }[]} */ (db.prepare('SELECT slug, card FROM sources ORDER BY ord, slug').all())) {
      const item = parse(row.card);
      if (!item) continue;
      const { path: section, kind } = placeSource(row.slug, item);
      const went = byCategory.get(String(item['category'] || '')) || { paths: new Set(), kinds: new Set(), n: 0 };
      went.n += 1;
      went.paths.add(section);
      went.kinds.add(kind);
      byCategory.set(String(item['category'] || ''), went);
      docs.push({
        type: 'sources', slug: row.slug, label: String(item['title'] || row.slug).replace(/^[:\s]+/, ''), aliases: [],
        detail: facts([item['category'], names(item['provider'])[0]]), yearFrom: year(item['date']), yearTo: year(item['date']), boost: 2, section, group: kind,
      });
    }
    for (const row of /** @type {{ slug: string, card: string }[]} */ (db.prepare('SELECT slug, card FROM register_entries ORDER BY ord, slug').all())) {
      const item = parse(row.card);
      if (!item) continue;
      docs.push({
        type: 'register-interests', slug: row.slug, label: String(item['title'] || row.slug), aliases: [item['memberName']],
        detail: facts([item['constituency']]), yearFrom: year(item['date']), yearTo: year(item['date']), boost: 1,
      });
    }

    // ---- the entity types (ingest-browse-entities.mjs), where the database has them
    const hasEntities = db.prepare("SELECT 1 AS one FROM sqlite_master WHERE type = 'table' AND name = 'browse_entities'").get();
    const entityRows = /** @type {{ type: string, slug: string, title: string, year_from: number | null, year_to: number | null, card: string }[]} */ (
      hasEntities ? db.prepare('SELECT type, slug, title, year_from, year_to, card FROM browse_entities ORDER BY type, ord, slug').all() : []);
    for (const row of entityRows) {
      const item = parse(row.card) || {};
      const shape = ENTITY_SEARCH[row.type];
      if (!shape) continue;
      docs.push({
        type: row.type, slug: row.slug, label: row.title, aliases: shape.aliases(item), detail: facts(shape.detail(item)),
        yearFrom: row.year_from, yearTo: row.year_to, boost: shape.boost,
      });
    }

    const search = new TableWriter(db, 'browse_search');
    const terms = new TableWriter(db, 'browse_search_terms');
    const seen = new Set();
    const tally = sectionTally(sections, byCategory);
    ord = 0;
    for (const doc of docs) {
      const docId = `${doc.type}:${doc.slug}`;
      if (seen.has(docId)) continue;
      seen.add(docId);
      search.add({
        doc_id: docId, type: doc.type, slug: doc.slug, label: doc.label, label_norm: foldSearchText(doc.label).replace(/\s+/g, ' ').trim(),
        detail: doc.detail || null, year_from: doc.yearFrom, year_to: doc.yearTo, boost: doc.boost, ord: ord++,
      });
      for (const term of new Set([doc.label, ...doc.aliases].flatMap((text) => (text ? searchTerms(text) : [])))) terms.add({ term, doc_id: docId });
      if (doc.section) {
        for (const term of groupTerms(doc.section, doc.group)) terms.add({ term, doc_id: docId });
        tally.add(doc.type, doc.section, doc.group);
      }
    }
    search.add({
      doc_id: SECTIONS_DOC_ID, type: 'sections', slug: 'all', label: 'Sections', label_norm: '', detail: JSON.stringify(tally.document()),
      year_from: null, year_to: null, boost: 0, ord: ord++,
    });
    counts.browse_search = search.finish();
    counts.browse_search_terms = terms.finish();
  });
  return { counts };
}
