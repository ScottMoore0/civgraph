// The council-offices slice as a named export, for the served page that imports it from /pkg/ (the Elections
// app's council control page, site/apps/elections/lib/council-offices.js): a page reaches a package module
// through a site/pkg/ shim, which is `export *` and so carries no default export.
import slice from './council-offices.mjs';

/**
 * One office of a council: its Browse page's id, its name and kind, how many holder records it has and the
 * years they cover (packages/registries/src/council-offices.mjs).
 * @typedef {{ id: string, name: string, kind: string, records: number, first: number, last: number }} CouncilOffice
 */

/** The offices of each council that has any, by council id. @type {Record<string, CouncilOffice[]>} */
export const councilOffices = slice;
