/**
 * The offices registry: data/offices/offices.json (institutions and offices) and
 * data/offices/tenures/*.json (who held them), which are data already and keep their schemas in
 * data/schemas (offices, tenures, citation). This module is their registry-side loader and views;
 * scripts/lib/facts-model.mjs keeps the person-level rules (check:facts).
 *
 * The loaded value: { offices: <offices.json>, tenures: { '<file>.json': <tenures doc>, ... } }.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { compareDatePrefix } from './dates.mjs';
import { PARTITION_DATE } from './election-bodies.mjs';

/** @typedef {import('@civgraph/types').OfficesRegistryRegistry} OfficesRegistry */
/** @typedef {import('@civgraph/types').CouncilsRegistry} CouncilsRegistry */
/** @typedef {import('@civgraph/types').Council} Council */
/** @typedef {import('@civgraph/types').Institution} Institution */
/** @typedef {import('@civgraph/types').Office} Office */
/** @typedef {import('@civgraph/types').Tenure} Tenure */

export const OFFICES_FILE = 'data/offices/offices.json';
export const TENURES_DIR = 'data/offices/tenures';

/**
 * Read the offices registry under `root`; loadRegistry checks the result against the schemas.
 * @param {string} root
 * @returns {{ offices: unknown, tenures: { [file: string]: unknown } }}
 */
export function assembleOffices(root) {
  /** @type {{ [file: string]: unknown }} */
  const tenures = {};
  for (const name of readdirSync(path.join(root, TENURES_DIR)).filter((n) => n.endsWith('.json')).sort()) {
    tenures[name] = JSON.parse(readFileSync(path.join(root, TENURES_DIR, name), 'utf8'));
  }
  return { offices: JSON.parse(readFileSync(path.join(root, OFFICES_FILE), 'utf8')), tenures };
}

/** @type {(registry: OfficesRegistry) => Map<string, Institution>} */
export const institutionsById = (registry) => new Map(registry.offices.institutions.map((i) => [i.id, i]));
/** @type {(registry: OfficesRegistry) => Map<string, Office>} */
export const officesById = (registry) => new Map(registry.offices.offices.map((o) => [o.id, o]));
/** @type {(registry: OfficesRegistry) => Tenure[]} */
export const allTenures = (registry) => Object.values(registry.tenures).flatMap((doc) => doc.tenures);

/**
 * @typedef {NonNullable<OfficesRegistry['offices']['renames']>[number]} OfficeRename
 * @typedef {{ relation: 'from' | 'to', office: string | null, name: string, date: string, rename: OfficeRename }} OfficeRenameLink
 */

/**
 * The renames that join an office to the titles before and after it (offices.json `renames`: the
 * Irish ministers, one office per title, joined by the Alteration of Name of Department and Title
 * of Minister Orders), oldest first. `from`: the office was renamed from that title; `to`: it was
 * renamed to it. `office` is that title's office id, or null where offices.json holds none.
 * @param {Pick<OfficesRegistry['offices'], 'renames'>} offices  offices.json
 * @param {string} officeId
 * @returns {OfficeRenameLink[]}
 */
export function renamesOfOffice(offices, officeId) {
  /** @type {OfficeRenameLink[]} */
  const out = [];
  for (const r of offices.renames || []) {
    if (r.to === officeId) out.push({ relation: 'from', office: r.from ?? null, name: r.fromName, date: r.date, rename: r });
    if (r.from === officeId) out.push({ relation: 'to', office: r.to ?? null, name: r.toName, date: r.date, rename: r });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.relation === b.relation ? 0 : a.relation === 'from' ? -1 : 1));
}

/**
 * The offices of another church that had a bishop of the same see (offices.json `sees`), by name.
 * @param {Pick<OfficesRegistry['offices'], 'sees' | 'offices'>} offices  offices.json
 * @param {string} officeId
 * @returns {Office[]}
 */
export function sameSeeOffices(offices, officeId) {
  const ids = new Set((offices.sees || []).filter((s) => s.offices.includes(officeId)).flatMap((s) => s.offices));
  if (!ids.size) return [];
  const own = offices.offices.find((o) => o.id === officeId)?.institution;
  return offices.offices.filter((o) => ids.has(o.id) && o.institution !== own).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The offices of one institution, in file order.
 * @param {OfficesRegistry} registry
 * @param {string} institutionId
 * @returns {Office[]}
 */
export function officesOfInstitution(registry, institutionId) {
  return registry.offices.offices.filter((o) => o.institution === institutionId);
}

/**
 * The tenures of one office, in file order.
 * @param {OfficesRegistry} registry
 * @param {string} officeId
 * @returns {Tenure[]}
 */
export function tenuresOfOffice(registry, officeId) {
  return allTenures(registry).filter((t) => t.officeId === officeId);
}

/**
 * The councils-registry council an offices institution stands for, or null when it stands for
 * none (Dublin, Cork) or for a succession of councils (Belfast: councilsForInstitution).
 * @param {CouncilsRegistry} councilsRegistry
 * @param {string} institutionId
 * @returns {Council | null}
 */
export function councilForInstitution(councilsRegistry, institutionId) {
  const found = councilsForInstitution(councilsRegistry, institutionId);
  return found.length === 1 ? /** @type {Council} */ (found[0]) : null;
}

/**
 * Every council an offices institution stands for, in registry order.
 * @param {CouncilsRegistry} councilsRegistry
 * @param {string} institutionId
 * @returns {Council[]}
 */
export function councilsForInstitution(councilsRegistry, institutionId) {
  return councilsRegistry.councils.filter((c) => c.officesInstitution === institutionId);
}

/** One dated jurisdiction of an institution. @typedef {NonNullable<Institution['jurisdictions']>[number]} JurisdictionPeriod */

/**
 * The dates a tenure is known by: its start (or the date it is first seen in post) and its end
 * (or the last date it is seen in post), those it has.
 * @param {Tenure} t
 * @returns {string[]}
 */
export function tenureDates(t) {
  return /** @type {string[]} */ ([t.start || t.startBy, t.end || t.stillInPostOn].filter((d) => typeof d === 'string' && d !== ''));
}

/**
 * Whether every date falls within the period (its from, to its until if it has one).
 * @param {JurisdictionPeriod} period
 * @param {string[]} dates
 * @returns {boolean}
 */
export function withinPeriod(period, dates) {
  return dates.every((d) => compareDatePrefix(d, period.from) >= 0 && (!period.until || compareDatePrefix(d, period.until) <= 0));
}

/**
 * The periods with those that follow on from each other made one: a period that begins where the one
 * before it ends (the Green Party in Northern Ireland, a party of its own and then a region of the
 * island's) is one run, and an office may be held across the join.
 * @param {JurisdictionPeriod[]} periods  of one jurisdiction
 * @returns {JurisdictionPeriod[]}
 */
export function joinedPeriods(periods) {
  /** @type {JurisdictionPeriod[]} */
  const out = [];
  for (const p of [...periods].sort((a, b) => compareDatePrefix(a.from, b.from))) {
    const last = out[out.length - 1];
    if (last && last.until === p.from) {
      const { until: _joined, ...run } = last;
      out[out.length - 1] = p.until ? { ...run, until: p.until } : run;
    } else out.push(p);
  }
  return out;
}

/**
 * Whether an office of a jurisdiction, held on these dates, fits its institution: an institution
 * without jurisdictions takes offices of its own one only; one with jurisdictions takes an office
 * whose tenure falls within a period, or a run of joined periods, of the office's jurisdiction (an office no one has held: any
 * period of it).
 * @param {Institution} inst
 * @param {string} jurisdiction  the office's
 * @param {string[] | null} dates  a tenure's (tenureDates), or null for the office alone
 * @returns {boolean}
 */
export function jurisdictionFits(inst, jurisdiction, dates) {
  if (!inst.jurisdictions) return inst.jurisdiction === jurisdiction;
  const periods = joinedPeriods(inst.jurisdictions.filter((p) => p.jurisdiction === jurisdiction));
  return dates ? periods.some((p) => withinPeriod(p, dates)) : periods.length > 0;
}

/**
 * The rules on an institution's own periods: each cited or noted, from before until, a Northern
 * Ireland period from partition (PARTITION_DATE) at the earliest, and the institution's own
 * jurisdiction among them.
 * @param {Institution} inst
 * @returns {string[]} errors
 */
export function periodErrors(inst) {
  /** @type {string[]} */
  const errors = [];
  if (!inst.jurisdictions) return errors;
  for (const p of inst.jurisdictions) {
    const at = `institutions: ${inst.id} ${p.jurisdiction} from ${p.from}`;
    if (!p.note && !p.citations) errors.push(`${at} has neither a citation nor a note`);
    if (p.until && compareDatePrefix(p.until, p.from) < 0) errors.push(`${at} ends before it begins (${p.until})`);
    if (p.jurisdiction === 'northern-ireland' && compareDatePrefix(p.from, PARTITION_DATE) < 0) errors.push(`${at} begins before partition (${PARTITION_DATE})`);
  }
  if (!inst.jurisdictions.some((p) => p.jurisdiction === inst.jurisdiction)) errors.push(`institutions: ${inst.id} is ${inst.jurisdiction}, which none of its jurisdictions is`);
  return errors;
}

/**
 * The registry-level rules: ids unique, every office's institution and every tenure's office
 * resolves, an office's jurisdiction is its institution's, or, for an institution with dated
 * jurisdictions (a party on both sides of the border), every tenure of the office falls within a
 * period of the office's jurisdiction (jurisdictionFits, periodErrors).
 * @param {OfficesRegistry} registry
 * @returns {string[]} errors
 */
export function checkOffices(registry) {
  /** @type {string[]} */
  const errors = [];
  /** @type {(items: Array<{ id: string }>, what: string) => void} */
  const unique = (items, what) => {
    /** @type {Set<string>} */
    const seen = new Set();
    for (const item of items) { if (seen.has(item.id)) errors.push(`${what}: duplicate id ${item.id}`); seen.add(item.id); }
  };
  unique(registry.offices.institutions, 'institutions');
  unique(registry.offices.offices, 'offices');
  unique(allTenures(registry), 'tenures');
  const institutions = institutionsById(registry);
  for (const inst of registry.offices.institutions) errors.push(...periodErrors(inst));
  for (const o of registry.offices.offices) {
    const inst = institutions.get(o.institution);
    if (!inst) errors.push(`offices: ${o.id} names unknown institution ${o.institution}`);
    else if (!jurisdictionFits(inst, o.jurisdiction, null)) errors.push(`offices: ${o.id} is ${o.jurisdiction}, its institution ${inst.id} ${inst.jurisdictions ? inst.jurisdictions.map((p) => p.jurisdiction).join(' and ') : inst.jurisdiction}`);
  }
  const offices = officesById(registry);
  for (const [file, doc] of Object.entries(registry.tenures)) {
    for (const t of doc.tenures) {
      const o = offices.get(t.officeId);
      if (!o) { errors.push(`tenures/${file}: ${t.id} names unknown office ${t.officeId}`); continue; }
      const inst = institutions.get(o.institution);
      if (inst?.jurisdictions && !jurisdictionFits(inst, o.jurisdiction, tenureDates(t))) {
        errors.push(`tenures/${file}: ${t.id} (${tenureDates(t).join(' to ')}) falls in no ${o.jurisdiction} period of ${inst.id}`);
      }
    }
  }
  return errors;
}
