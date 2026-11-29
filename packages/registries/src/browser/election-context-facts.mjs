// The Elections app's facts beside the results (data/registries/election-context.json, through its browser
// slice): named, so a served page reaches each part at /pkg/ (packages/served.json). Pure; no imports
// but the slice.
import electionContext from './election-context.mjs';

/**
 * @typedef {{ body: string, from: string, blocks: Array<{ id: string, label: string }>, parties: Record<string, string>, basis: string, citations: Array<{ kind: string, title: string, url?: string | null, publisher?: string | null, accessed?: string, note?: string }> }} Designation
 * @typedef {{ body: string, name: string, appointed: string, head: string, headOffice: string, deputy?: string, deputyOffice?: string, parties: string[], minority?: boolean, note?: string, citations: Designation['citations'] }} Government
 * @typedef {{ title: string, publisher: string, url: string }} ResultVolume
 * @typedef {{ election: string, contest: string, candidate: string, personId: string | null, archive: string, title: string, url: string }} LiteratureLink
 */

/** @type {Designation[]} */
export const designations = electionContext.designations;
/** @type {Government[]} */
export const governments = electionContext.governments;
/** @type {Record<string, ResultVolume>} */
export const resultVolumes = electionContext.resultVolumes;
/** @type {LiteratureLink[]} */
export const literature = electionContext.literature;
