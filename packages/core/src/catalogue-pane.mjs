/**
 * The catalogue pane's document (data/catalogue/catalogue.json, scripts/build/catalogue/build-catalogue.mjs)
 * in the parts /maps/ reads: the core it draws from on first load, and what it asks for later:
 * the contest index, for search (constituency names to the elections they were contested in), with
 * the elections' results texts, for the reader who opens one (scripts/build/build-election-texts.mjs),
 * and the maps' notes that only an opened row shows (what changed since the edition before).
 *
 *   /_api/catalogue?view=pane-core   the document without contestIndex, electionTexts and the maps' notes
 *   /_api/catalogue?view=contests    { schemaVersion, contestIndex, electionTexts }
 *   /_api/catalogue?view=map-notes   { schemaVersion, notes }: map id to its note
 *
 * ?view=pane keeps answering the whole document. The parts are written as the build writes the
 * whole (JSON.stringify(doc) + "\n"), so the core is the whole's text with those left out, in
 * the same key order. Pure: the records load (packages/loader/src/ingest-maps.mjs) and the
 * tests call it.
 */

/** The document names the halves are stored under (document_parts), beside 'catalogue/catalogue.json'. */
export const PANE_CORE_DOCUMENT = 'catalogue/catalogue-core.json';
export const PANE_CONTESTS_DOCUMENT = 'catalogue/contests.json';
export const PANE_NOTES_DOCUMENT = 'catalogue/map-notes.json';

/**
 * The pane document's text split into its core, its contest index with the election texts, and its
 * maps' notes, each as document text.
 * @param {string} text  the whole pane document, as built
 * @returns {{ core: string, contests: string, notes: string }}
 */
export function splitCataloguePane(text) {
  const doc = /** @type {Record<string, unknown>} */ (JSON.parse(text));
  const { contestIndex, electionTexts, ...core } = doc;
  const schemaVersion = doc['schemaVersion'] ?? 1;
  const contests = { schemaVersion, contestIndex: contestIndex ?? {}, electionTexts: electionTexts ?? {} };
  /** @type {Record<string, unknown>} */
  const notes = {};
  if (core['maps']) {
    core['maps'] = Object.fromEntries(Object.entries(/** @type {Record<string, Record<string, unknown>>} */ (core['maps'])).map(([id, map]) => {
      if (!('note' in map)) return [id, map];
      const { note, ...rest } = map;
      notes[id] = note;
      return [id, rest];
    }));
  }
  return { core: `${JSON.stringify(core)}\n`, contests: `${JSON.stringify(contests)}\n`, notes: `${JSON.stringify({ schemaVersion, notes })}\n` };
}
