/**
 * The catalogue pane's document (data/catalogue/catalogue.json, scripts/build/catalogue/build-catalogue.mjs)
 * in the two halves /maps/ reads: the core it draws from on first load, and what it asks for later:
 * the contest index, for search (constituency names to the elections they were contested in), and
 * the elections' results texts, for the reader who opens one (scripts/build/build-election-texts.mjs).
 *
 *   /_api/catalogue?view=pane-core   the document without contestIndex and electionTexts
 *   /_api/catalogue?view=contests    { schemaVersion, contestIndex, electionTexts }
 *
 * ?view=pane keeps answering the whole document. The halves are written as the build writes the
 * whole (JSON.stringify(doc) + "\n"), so the core is the whole's text with the two keys left out, in
 * the same key order. Pure: the records load (packages/loader/src/ingest-maps.mjs) and the
 * tests call it.
 */

/** The document names the halves are stored under (document_parts), beside 'catalogue/catalogue.json'. */
export const PANE_CORE_DOCUMENT = 'catalogue/catalogue-core.json';
export const PANE_CONTESTS_DOCUMENT = 'catalogue/contests.json';

/**
 * The pane document's text split into its core and the part read later, each as document text.
 * @param {string} text  the whole pane document, as built
 * @returns {{ core: string, contests: string }}
 */
export function splitCataloguePane(text) {
  const doc = /** @type {Record<string, unknown>} */ (JSON.parse(text));
  const { contestIndex, electionTexts, ...core } = doc;
  const contests = { schemaVersion: doc['schemaVersion'] ?? 1, contestIndex: contestIndex ?? {}, electionTexts: electionTexts ?? {} };
  return { core: `${JSON.stringify(core)}\n`, contests: `${JSON.stringify(contests)}\n` };
}
