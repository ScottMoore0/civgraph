/**
 * What an election page says of its election, from the files that hold it:
 *   data/catalogue/descriptions.json          a person's description, shown as written and credited to them;
 *   data/catalogue/election-results-texts.json  the results text the program writes from the records
 *     (scripts/build/build-election-texts.mjs), shown only where no person's description exists;
 *   data/catalogue/election-contexts.json     the Context section Scott Moore or Phelim Birch wrote;
 *   data/catalogue/election-context-quotations.json  the quotations shown there, each with its source
 *     and licence (owner, 25 December 2026), after that text where there is one.
 * The Browse record build and the catalogue build both read it here, so every page agrees.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const DESCRIPTIONS_FILE = 'data/catalogue/descriptions.json';
export const RESULTS_TEXTS_FILE = 'data/catalogue/election-results-texts.json';
export const CONTEXTS_FILE = 'data/catalogue/election-contexts.json';
export const QUOTATIONS_FILE = 'data/catalogue/election-context-quotations.json';
export const HOLDS_FILE = 'data/catalogue/election-text-holds.json';

/** @typedef {{ label: string, url: string, source?: string }} AboutLink */
/** @typedef {import('@civgraph/ui/templates/components/index.js').Quotation} Quotation */
/** @typedef {{ text?: string[], by?: string, quotations?: Quotation[] }} ElectionContext  a person's text with their name, quotations, or both */
/** @typedef {Omit<Quotation, 'licence'> & { licence: string, retrieved?: string, speechId?: string, side?: string, covers?: string, called?: boolean }} QuotationEntry  as the file holds one: licence is a key of its licences; side, covers and called are for the check only */
/** @typedef {{ licences: Record<string, { name: string, url?: string }>, elections: Record<string, QuotationEntry[]>, none: Record<string, string> }} Quotations */
/**
 * @typedef {{ text?: string[], links?: AboutLink[], by?: string, credit?: string, context?: ElectionContext }} ElectionAbout
 *   by: the person who wrote `text`; credit: what stands there instead under a text the program wrote
 */
/** @typedef {{ author?: string, elections?: Record<string, { text: string[], links?: AboutLink[], by?: string }> }} Descriptions */
/** @typedef {{ credit: string, elections: Record<string, string> }} ResultsTexts */
/** @typedef {{ authors: string[], elections: Record<string, { text?: string[], by?: string }> }} Contexts */

/** A context with words in it, or undefined: an empty one shows no heading. @param {{ text?: string[], by?: string } | undefined} entry @returns {{ text: string[], by: string } | undefined} */
export function contextOf(entry) {
  const text = (entry?.text || []).filter((p) => typeof p === 'string' && p.trim());
  return text.length ? { text, by: String(entry?.by || '').trim() } : undefined;
}

/**
 * An election's quotations as its page and the public service get them: each with its licence's name
 * and address in place of the key, so that a copy of one quotation still says what it is under.
 * @param {Partial<Quotations>} file
 * @param {string} key
 * @returns {Quotation[]}
 */
export function quotationsOf({ licences = {}, elections = {} }, key) {
  return (elections[key] || []).map(({ licence, retrieved: _retrieved, speechId: _speechId, side: _side, covers: _covers, called: _called, ...shown }) => {
    const terms = licences[licence];
    if (!terms) throw new Error(`${QUOTATIONS_FILE}: ${key}: no licence "${licence}"`);
    return { ...shown, licence: terms };
  });
}

/**
 * @param {{ descriptions?: Descriptions, results?: Partial<ResultsTexts>, contexts?: Partial<Contexts>, quotations?: Partial<Quotations> }} files
 * @returns {(key: string | null | undefined) => ElectionAbout | undefined}
 */
export function electionAbouts({ descriptions = {}, results = {}, contexts = {}, quotations = {} }) {
  return (key) => {
    if (!key) return undefined;
    const written = descriptions.elections?.[key];
    const generated = results.elections?.[key];
    const quoted = quotationsOf(quotations, key);
    const own = contextOf(contexts.elections?.[key]);
    /** @type {ElectionContext | undefined} */
    const context = own || quoted.length ? { ...own, ...(quoted.length ? { quotations: quoted } : {}) } : undefined;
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
  return electionAbouts({ descriptions: read(DESCRIPTIONS_FILE), results: read(RESULTS_TEXTS_FILE), contexts: read(CONTEXTS_FILE), quotations: read(QUOTATIONS_FILE) });
}
