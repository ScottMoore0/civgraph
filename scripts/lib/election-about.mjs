/**
 * What an election page says of its election, from the files that hold it:
 *   data/catalogue/descriptions.json          a person's description, shown as written and credited to them;
 *   data/catalogue/election-results-texts.json  the results text the program writes from the records
 *     (scripts/build/build-election-texts.mjs), shown only where no person's description exists;
 *   data/catalogue/election-contexts.json     the Context section Scott Moore or Phelim Birch wrote.
 * The Browse record build and the catalogue build both read it here, so every page agrees.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const DESCRIPTIONS_FILE = 'data/catalogue/descriptions.json';
export const RESULTS_TEXTS_FILE = 'data/catalogue/election-results-texts.json';
export const CONTEXTS_FILE = 'data/catalogue/election-contexts.json';
export const HOLDS_FILE = 'data/catalogue/election-text-holds.json';

/** @typedef {{ label: string, url: string, source?: string }} AboutLink */
/** @typedef {{ text: string[], by: string }} ElectionContext */
/**
 * @typedef {{ text?: string[], links?: AboutLink[], by?: string, credit?: string, context?: ElectionContext }} ElectionAbout
 *   by: the person who wrote `text`; credit: what stands there instead under a text the program wrote
 */
/** @typedef {{ author?: string, elections?: Record<string, { text: string[], links?: AboutLink[], by?: string }> }} Descriptions */
/** @typedef {{ credit: string, elections: Record<string, string> }} ResultsTexts */
/** @typedef {{ authors: string[], elections: Record<string, { text?: string[], by?: string }> }} Contexts */

/** A context with words in it, or undefined: an empty one shows no heading. @param {{ text?: string[], by?: string } | undefined} entry @returns {ElectionContext | undefined} */
export function contextOf(entry) {
  const text = (entry?.text || []).filter((p) => typeof p === 'string' && p.trim());
  return text.length ? { text, by: String(entry?.by || '').trim() } : undefined;
}

/**
 * @param {{ descriptions?: Descriptions, results?: Partial<ResultsTexts>, contexts?: Partial<Contexts> }} files
 * @returns {(key: string | null | undefined) => ElectionAbout | undefined}
 */
export function electionAbouts({ descriptions = {}, results = {}, contexts = {} }) {
  return (key) => {
    if (!key) return undefined;
    const written = descriptions.elections?.[key];
    const generated = results.elections?.[key];
    const context = contextOf(contexts.elections?.[key]);
    /** @type {ElectionAbout} */
    const about = context ? { context } : {};
    if (written?.text?.length) {
      const by = written.by?.trim() || descriptions.author?.trim();
      return { text: written.text, ...(written.links ? { links: written.links } : {}), ...(by ? { by } : {}), ...about };
    }
    if (generated && results.credit) return { text: [generated], credit: results.credit, ...about };
    return context ? about : undefined;
  };
}

/** The same, reading the files under `root`. @param {string} root */
export function readElectionAbouts(root) {
  const read = (/** @type {string} */ rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
  return electionAbouts({ descriptions: read(DESCRIPTIONS_FILE), results: read(RESULTS_TEXTS_FILE), contexts: read(CONTEXTS_FILE) });
}
