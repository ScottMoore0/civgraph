/**
 * An election's layer id on the map's address (#layers=election-<body>-<date>). The map writes
 * the body slug as it always has, dropping accented letters ("Dáil Éireann" -> "dil-ireann");
 * Browse, the records and the Elections app write it with the accents folded ("dail-eireann").
 * Both name the same election, so a link from either opens it (Elections benchmark of 29 Nov
 * 2026, fix 2: "On the map" from a 2024 Dáil page found nothing). Pure: no DOM, no network.
 */

/**
 * The body slug the map writes (unchanged: published links use it).
 * @param {unknown} value
 */
export function mapElectionSlug(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s]+/g, '-')
    .replace(/-+/g, '-');
}

/**
 * The same slug with accents folded first, as Browse and the records write it.
 * @param {unknown} value
 */
export function foldedElectionSlug(value) {
  return mapElectionSlug(String(value || '').normalize('NFKD').replace(/[̀-ͯ]/g, ''));
}

/**
 * The layer id the map writes for an election; '' without a body and date.
 * @param {{ body?: unknown, date?: unknown } | null | undefined} entry
 */
export function electionLayerId(entry) {
  if (!entry?.body || !entry?.date) return '';
  return `election-${mapElectionSlug(entry.body)}-${entry.date}`;
}

/**
 * Whether a layer id names this election, in the map's form or the accent-folded one.
 * @param {{ body?: unknown, date?: unknown } | null | undefined} entry
 * @param {unknown} layerId
 */
export function isElectionLayerId(entry, layerId) {
  if (!layerId || !entry?.body || !entry?.date) return false;
  return layerId === electionLayerId(entry) || layerId === `election-${foldedElectionSlug(entry.body)}-${entry.date}`;
}
