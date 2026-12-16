// The jurisdictions slice as a named export, for the served page that imports it from /pkg/
// (site/browse/list-render.js): a page reaches a package module through a site/pkg/ shim, which is
// `export *` and so carries no default export (the served-pkg unit test holds this).
import slice from './jurisdictions.mjs';

/** A jurisdiction: its name, its button among the maps' and the elections' Where buttons, its name among a statistic's places, and its small map. @typedef {{ name: string, filter: string, electionFilter: string, choice: string, icon: string }} Jurisdiction */

/** The jurisdictions, in the order the site lists them. @type {readonly Jurisdiction[]} */
export const jurisdictions = slice.jurisdictions;
