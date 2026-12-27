// The Elections app's facts beside the results (data/registries/election-context.json, through its browser
// slice): named, so a served page reaches each part at /pkg/ (packages/served.json). Pure; no imports
// but the slices.
import councils from './councils.mjs';
import electionContext from './election-context.mjs';

/**
 * @typedef {{ body: string, from: string, blocks: Array<{ id: string, label: string }>, parties: Record<string, string>, basis: string, citations: Array<{ kind: string, title: string, url?: string | null, publisher?: string | null, accessed?: string, note?: string }> }} Designation
 * @typedef {{ body: string, name: string, appointed: string, head: string, headOffice: string, deputy?: string, deputyOffice?: string, parties: string[], minority?: boolean, note?: string, citations: Designation['citations'] }} Government
 * @typedef {{ title: string, publisher: string, url: string }} ResultVolume
 * @typedef {{ body?: string, councils?: string, from: string, to: string }} SourceTextLink
 * @typedef {{ id: string, path: string, title: string, pages: string, links: SourceTextLink[] }} SourceText  a section of a book the site gives in full
 */

/** Bodies whose constituencies are compared by name when the boundaries changed. @type {string[]} */
export const sameNameComparison = electionContext.sameNameComparison;
/**
 * Where the sitting members who lost or did not stand are given, and where the page says why not.
 * @type {{ bodies: Array<{ body: string, from: string, vacancies: string, elsewhere?: string, except?: string[] }>, notHeld: Array<{ body: string, from: string, reason: string }> }}
 */
export const sittingMembers = electionContext.sittingMembers;
/** @type {Designation[]} */
export const designations = electionContext.designations;
/** @type {Government[]} */
export const governments = electionContext.governments;
/** @type {Record<string, ResultVolume>} */
export const resultVolumes = electionContext.resultVolumes;
/** @type {SourceText[]} */
export const sourceTexts = electionContext.sourceTexts;

const NI_COUNCILS_BEFORE_1973 = new Set(/** @type {string[]} */ (councils.niLocalGroupSlugs));
const dayFrom = (/** @type {unknown} */ d) => (/^\d{4}$/.test(String(d)) ? `${d}-01-01` : String(d ?? ''));
const dayTo = (/** @type {unknown} */ d) => (/^\d{4}$/.test(String(d)) ? `${d}-12-31` : String(d ?? ''));

/**
 * The texts that describe a body between two dates (an election: its day twice; a body: its first
 * and last years), in the registry's order.
 * @param {{ bodySlug: unknown, from: unknown, to: unknown }} subject  dates as YYYY-MM-DD or a year
 * @param {readonly SourceText[]} [texts]
 * @returns {SourceText[]}
 */
export function sourceTextsFor({ bodySlug, from, to }, texts = sourceTexts) {
  const slug = String(bodySlug ?? '');
  const [first, last] = [dayFrom(from), dayTo(to)];
  if (!slug || !first || !last) return [];
  return texts.filter((t) => t.links.some((l) => (l.body ? l.body === slug : NI_COUNCILS_BEFORE_1973.has(slug)) && first <= l.to && last >= l.from));
}
