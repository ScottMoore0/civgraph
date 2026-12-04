/**
 * Links out (Elections benchmark improvement 9, approved 29 Nov 2026): an election's official result
 * volume and a candidacy's leaflet or manifesto, where a held source gives the link (the
 * election-context registry: data/registries/election-context.json). Links only, never copies.
 * Pure: unit test elections-app-improve.test.mjs.
 */
import { foldArea } from './notional.js';

/** The words of the links (each a line of data/i18n/strings/elections.txt). */
export const LINKS_TEXT = Object.freeze({
  volume: 'Official result volume',
  volumeNote: 'The official printed results, at the publisher\'s site.',
  literatureHeading: 'Leaflets and manifestos',
  literatureLead: 'Election literature of this contest\'s candidates, at the archive that holds it (a link: Civgraph keeps no copy).',
});

/**
 * @typedef {import('../../../pkg/registries/src/browser/election-context-facts.mjs').ResultVolume} ResultVolume
 * @typedef {import('../../../pkg/registries/src/browser/election-context-facts.mjs').LiteratureLink} LiteratureLink
 */

/** @param {Record<string, ResultVolume>} volumes @param {string} electionKey */
export const volumeFor = (volumes, electionKey) => volumes[electionKey] || null;

/**
 * The literature links of one contest's candidates: matched by election, contest name (folded) and
 * the candidate's person id, else their name.
 * @param {LiteratureLink[]} links @param {string} electionKey @param {string} contest
 * @param {Array<{ name: string, personId: string | null }>} rows
 * @returns {Array<LiteratureLink & { row: { name: string, personId: string | null } }>}
 */
export function literatureFor(links, electionKey, contest, rows) {
  const here = links.filter((l) => l.election === electionKey && foldArea(l.contest) === foldArea(contest));
  return here.flatMap((l) => {
    const row = rows.find((r) => (l.personId && r.personId === l.personId) || foldArea(r.name) === foldArea(l.candidate));
    return row ? [{ ...l, row }] : [];
  });
}
