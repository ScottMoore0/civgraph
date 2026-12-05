// Stage: official person ids and lifespan evidence attached to candidates.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './context.mjs';
import { normalizeName, readJson } from './records.mjs';
/** @typedef {import('./types.mjs').ContestResult} ContestResult */
/** @typedef {import('./types.mjs').ElectionEntry} ElectionEntry */
/** @typedef {import('./types.mjs').OfficialIdLink} OfficialIdLink */
/** @typedef {import('./types.mjs').LifespanCandidate} LifespanCandidate */

// Birth and death dates ElectionsIreland publishes for source person ids whose careers
// look impossible. Written by scripts/ingest/electionsireland/harvest_ei_candidate_ids.py --lifespans.
const EI_CANDIDATE_LIFESPANS = path.join(ROOT, 'data', 'elections', 'persons', 'ei-candidate-lifespans.json');

// Official person ids (data/elections/persons/official-person-ids.json): the Oireachtas member
// code, the NI Assembly's AIMS person id, the UK Parliament member id and Democracy Club's person
// id, as "<system>:<id>". One id is one person and two ids of one system are two people, which
// the person registry (build_person_registry_v2.py) reads from the candidacy's officialPersonIds.
const OFFICIAL_PERSON_IDS = path.join(ROOT, 'data', 'elections', 'persons', 'official-person-ids.json');
/** @type {Map<string, OfficialIdLink[]> | null} */
let officialIdIndex = null;
/**
 * @param {string} electionKeyValue
 * @param {ContestResult} result
 * @param {string} [fallbackConstituency]
 */
export function attachOfficialPersonIds(electionKeyValue, result, fallbackConstituency = '') {
  if (!officialIdIndex) {
    officialIdIndex = new Map();
    /** @type {OfficialIdLink[]} */
    const links = existsSync(OFFICIAL_PERSON_IDS) ? readJson(OFFICIAL_PERSON_IDS).links || [] : [];
    for (const l of links) {
      const k = `${l.election}::${normalizeName(l.constituency)}`;
      if (!officialIdIndex.has(k)) officialIdIndex.set(k, []);
      // Set on the line before when it was not there.
      /** @type {OfficialIdLink[]} */ (officialIdIndex.get(k)).push(l);
    }
  }
  const links = officialIdIndex.get(`${electionKeyValue}::${normalizeName(result?.constituency || fallbackConstituency)}`)
    || officialIdIndex.get(`${electionKeyValue}::${normalizeName(fallbackConstituency)}`);
  if (!links?.length || !Array.isArray(result?.candidates)) return result;
  for (const candidate of result.candidates) {
    // Two candidates of one name in a contest (the two Patrick O'Reillys of Cavan in 1951) are
    // told apart by the candidate id the link recorded, never by the name alone.
    const namesakes = result.candidates.filter((c) => c.name === candidate.name).length;
    const named = links.filter((l) => l.name === candidate.name);
    // The links of one name are one person unless one system gives two ids (the oireachtas and
    // wikidata links of one candidate are two links, not two people): the candidate id decides
    // only then, since a count sidecar numbers the candidates in its sheet's order.
    /** @type {Map<string, Set<string>>} */
    const systems = new Map();
    for (const l of named) systems.set(l.system, (systems.get(l.system) || new Set()).add(l.id));
    const twoPeople = [...systems.values()].some((ids) => ids.size > 1);
    const own = twoPeople || namesakes > 1 ? named.filter((l) => l.candidateId === String(candidate.id)) : named;
    const ids = [...new Set((own.length || namesakes > 1 ? own : links.filter((l) => l.candidateId === String(candidate.id) && normalizeName(l.name) === normalizeName(candidate.name)))
      .map((l) => `${l.system}:${l.id}`))].sort();
    if (ids.length) candidate['officialPersonIds'] = ids;
  }
  return result;
}

/** @type {Record<string, { born?: string, died?: string, url?: string }> | null} */
let eiLifespans = null;
function loadEiLifespans() {
  if (!eiLifespans) {
    eiLifespans = existsSync(EI_CANDIDATE_LIFESPANS) ? (/** @type {{ persons?: Record<string, { born?: string, died?: string, url?: string }> }} */ (readJson(EI_CANDIDATE_LIFESPANS)).persons || {}) : {};
  }
  return eiLifespans;
}

/**
 * Detach a candidacy from its source person id when the source's own lifespan for that
 * person rules it out.
 *
 * A source id is the best identity evidence in the data, but it is not infallible:
 * ElectionsIreland files a 2024 Laois candidate under ID 1021, which is Austin Stack,
 * born 1879 and dead since 1929, and its own page for 1021 gives both dates. Believing
 * the id over the dates would rebuild the 106-year career the ids were harvested to
 * break up. Only a stated lifespan decides anything here -- a contest after the death,
 * or before the age of 21. A long gap with no dates is left alone and stays flagged,
 * because splitting on it would be a guess.
 *
 * The id is kept on the candidacy as sourcePersonIdRejected, with the reason and the
 * page that gives the evidence, so the decision can be checked and reversed.
 * @template {{ candidates?: LifespanCandidate[], elected?: LifespanCandidate[] }} T
 * @param {ElectionEntry} entry
 * @param {T | null | undefined} result
 * @returns {T | null | undefined}
 */
export function applyLifespanEvidence(entry, result) {
  const lifespans = loadEiLifespans();
  const date = String(entry?.date || '');
  if (!date || !result) return result;
  const people = [...(result.candidates || []), ...(result.elected || [])];
  for (const candidate of people) {
    const id = candidate?.sourcePersonId;
    const life = id ? lifespans[id] : null;
    if (!life) continue;
    let reason = null;
    if (life.died && date > life.died) {
      reason = `contest ${date} is after the death recorded for ${id} (${life.died})`;
    } else if (life.born && Number(date.slice(0, 4)) - Number(life.born.slice(0, 4)) < 21) {
      reason = `contest ${date} is before ${id} turned 21 (born ${life.born})`;
    }
    if (!reason) continue;
    candidate.sourcePersonIdRejected = { id, reason, evidence: life.url };
    delete candidate.sourcePersonId;
  }
  return result;
}
