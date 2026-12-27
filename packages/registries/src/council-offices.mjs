// @ts-check
/**
 * The browser's view of the council offices (data/offices: the heads of the councils, their deputies,
 * chief executives and committees; owner's approval of 23 Dec 2026, w64-yearbooks): what a council's
 * control page in the Elections app links to in Browse, and nothing else. A council is found through
 * its offices institution (councils registry, officesInstitution); an institution that stands for a
 * succession of councils (Belfast) gives each council the offices held in its own years. Pure: unit
 * test elections-app-council-offices.test.mjs.
 */
import { councilsForInstitution, tenureDates } from './offices.mjs';

/**
 * @typedef {import('./offices.mjs').OfficesRegistry} OfficesRegistry
 * @typedef {import('./offices.mjs').CouncilsRegistry} CouncilsRegistry
 * @typedef {import('./browser/council-offices-facts.mjs').CouncilOffice} CouncilOffice
 */

/** The kinds of office shown, in this order; a council seat is not one of them. */
export const COUNCIL_OFFICE_KINDS = Object.freeze(['mayor', 'council-chair', 'deputy-mayor', 'council-vice-chair', 'high-sheriff', 'council-chief-executive', 'council-committee']);

/** The years a council of a generation sat (councils registry `generation`): from, up to but not including. @type {Readonly<Record<string, [number, number]>>} */
const GENERATION_YEARS = Object.freeze({ 'pre-1973': [0, 1973], 1973: [1973, 2015], 2014: [2014, 9999] });

/**
 * @param {OfficesRegistry} registry
 * @param {CouncilsRegistry} councils
 * @returns {Record<string, CouncilOffice[]>}  by council id; a council with none is left out
 */
export function browserCouncilOffices(registry, councils) {
  /** @type {Map<string, number[][]>} */
  const years = new Map();
  for (const doc of Object.values(registry.tenures)) {
    for (const t of doc.tenures) {
      const own = tenureDates(t).map((d) => Number(d.slice(0, 4)));
      if (own.length) years.set(t.officeId, [...(years.get(t.officeId) || []), own]);
    }
  }
  /** @type {Record<string, CouncilOffice[]>} */
  const out = {};
  for (const office of registry.offices.offices) {
    const order = COUNCIL_OFFICE_KINDS.indexOf(office.kind);
    if (order < 0) continue;
    for (const council of councilsForInstitution(councils, office.institution)) {
      const [from, before] = GENERATION_YEARS[council.generation] || [0, 9999];
      const held = (years.get(office.id) || []).filter((y) => Number(y[0]) >= from && Number(y[0]) < before);
      if (!held.length) continue;
      const all = held.flat();
      (out[council.id] ||= []).push({ id: office.id, name: office.name, kind: office.kind, records: held.length, first: Math.min(...all), last: Math.max(...all) });
    }
  }
  for (const list of Object.values(out)) list.sort((a, b) => COUNCIL_OFFICE_KINDS.indexOf(a.kind) - COUNCIL_OFFICE_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name));
  return out;
}
