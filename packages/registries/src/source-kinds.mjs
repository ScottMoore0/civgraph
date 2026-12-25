/**
 * The source-kinds registry (data/registries/source-kinds.json): the kinds of source an election
 * result is cited from (a contest file's source.kind, a citation's kind), each with the label a
 * contest's Sources panel shows. Pure.
 */

/** @typedef {import('@civgraph/types').SourceKindsRegistry} SourceKindsRegistry */

/**
 * Checks a schema cannot state: an id given twice.
 * @param {SourceKindsRegistry} registry
 * @returns {string[]}
 */
export function checkSourceKinds(registry) {
  /** @type {string[]} */
  const errors = [];
  const ids = registry.kinds.map((kind) => kind.id);
  for (const id of new Set(ids)) if (ids.filter((v) => v === id).length > 1) errors.push(`kinds: id ${id} is given twice`);
  return errors;
}

/**
 * The kinds' ids: the values a contest file's source.kind may take.
 * @param {SourceKindsRegistry} registry
 * @returns {string[]}
 */
export function sourceKindIds(registry) {
  return registry.kinds.map((kind) => kind.id);
}

/**
 * The browser's slice: kind id -> its label (empty for a kind shown without one), and kind id ->
 * its strength (1 strongest: the order a contest's sources are listed in).
 * @param {SourceKindsRegistry} registry
 * @returns {{ labels: Record<string, string>, strength: Record<string, number> }}
 */
export function browserSourceKinds(registry) {
  return {
    labels: Object.fromEntries(registry.kinds.map((kind) => [kind.id, kind.label])),
    strength: Object.fromEntries(registry.kinds.map((kind) => [kind.id, kind.strength])),
  };
}

// A journal citation gives the article in quotation marks, then the journal, its volume (and issue), the
// year and the pages: "'The 1991 local government elections...', Irish Political Studies 7(1) (1992), pp. 99–104".
const VOLUME_IN_TITLE = /', .*\S (?:\d+|[IVXLCDM]+)(?: ?\([^()]*\))? \((?:[A-Z][a-z]+\.? )?\d{4}\), (?:Appendix, )?pp?\. ?\w/;
// The same where the publisher field carries the journal: "Irish Historical Studies 18 (71), pp. 359-406".
const VOLUME_IN_PUBLISHER = /^\D+ \d+ ?\([^()]*\), pp?\. ?\w/;

/**
 * Whether a citation is of a single journal article, by the form of the citation itself: a volume
 * and pages, or an article in quotation marks followed by the journal the publisher field names
 * ("'The 1981 Irish general election', Parliamentary Affairs (1982)"). A DOI does not say so (books
 * and working papers have them too), and SSRN is a store of working papers, not a journal.
 * @param {{ title?: string | null | undefined, publisher?: string | null | undefined }} citation
 * @returns {boolean}
 */
export function journalArticle({ title, publisher }) {
  const work = title || '';
  const journal = publisher || '';
  if (VOLUME_IN_TITLE.test(work) || VOLUME_IN_PUBLISHER.test(journal)) return true;
  return journal !== '' && !journal.startsWith('SSRN') && work.includes(`', ${journal} (`);
}

/**
 * A citation with its kind as the site names it: one filed as `academic` that is a journal article
 * is an `academic-article` (owner, 25 Dec 2026: "academic article"); every other is left as it is.
 * The two kinds have one strength, so no source moves in a contest's list.
 * @template {{ title?: string | null | undefined, publisher?: string | null | undefined, kind?: string | null | undefined }} C
 * @param {C} citation
 * @returns {C}
 */
export function withArticleKind(citation) {
  return citation.kind === 'academic' && journalArticle(citation) ? { ...citation, kind: 'academic-article' } : citation;
}

/**
 * The kinds a list of citations uses that the registry does not hold, each with how many citations
 * use it (sorted by kind). A citation with no kind (null) is not a kind and is skipped.
 * @param {SourceKindsRegistry} registry
 * @param {Iterable<{ kind?: string | null }>} citations
 * @returns {[string, number][]}
 */
export function unregisteredSourceKinds(registry, citations) {
  const known = new Set(sourceKindIds(registry));
  /** @type {Map<string, number>} */
  const unknown = new Map();
  for (const citation of citations) {
    const kind = citation.kind;
    if (kind == null || known.has(kind)) continue;
    unknown.set(kind, (unknown.get(kind) ?? 0) + 1);
  }
  return [...unknown].sort((a, b) => a[0].localeCompare(b[0]));
}
