// The Elections app's facts beside the results (data/registries/election-context.json, through its browser
// slice): named, so a served page reaches each part at /pkg/ (packages/served.json). Pure; no imports
// but the slice.
import electionContext from './election-context.mjs';

/**
 * @typedef {{ body: string, from: string, blocks: Array<{ id: string, label: string }>, parties: Record<string, string>, basis: string, citations: Array<{ kind: string, title: string, url?: string | null, publisher?: string | null, accessed?: string, note?: string }> }} Designation
 * @typedef {{ body: string, name: string, appointed: string, head: string, headOffice: string, deputy?: string, deputyOffice?: string, parties: string[], minority?: boolean, note?: string, citations: Designation['citations'] }} Government
 * @typedef {{ title: string, publisher: string, url: string }} ResultVolume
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
