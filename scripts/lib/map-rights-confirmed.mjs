// @ts-check
/**
 * What is wrong with the list of maps whose rights the owner has confirmed although their publisher
 * named no licence (config/map-rights-confirmed.json). A map belongs in it only with the publisher,
 * the date and the owner's own words, only while it shows no licence, and never beside an entry in
 * the pending list (data/database/map-licence-pending.json).
 */

/** @typedef {{ id?: unknown, publisher?: unknown, date?: unknown, ownerWords?: unknown }} Confirmed */

const FIELDS = /** @type {const} */ (['id', 'publisher', 'date', 'ownerWords']);
const filled = (/** @type {unknown} */ value) => typeof value === 'string' && value.trim() !== '';

/** A day that exists, written YYYY-MM-DD. @param {unknown} value */
function isDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

/**
 * @param {Confirmed[]} confirmed
 * @param {{ pending: Set<string>, unlicensed: Set<string> }} site  the pending list's ids, and the shown maps with no licence
 * @returns {string[]}
 */
export function confirmedRightsErrors(confirmed, { pending, unlicensed }) {
  /** @type {string[]} */
  const errors = [];
  const seen = new Set();
  confirmed.forEach((entry, i) => {
    const name = filled(entry.id) ? String(entry.id) : `entry ${i + 1}`;
    for (const field of FIELDS) if (!filled(entry[field])) errors.push(`${name}: no ${field}`);
    if (filled(entry.date) && !isDay(entry.date)) errors.push(`${name}: ${String(entry.date)} is not a date`);
    if (!filled(entry.id)) return;
    if (seen.has(name)) errors.push(`${name}: listed twice`);
    seen.add(name);
    if (pending.has(name)) errors.push(`${name}: is in the pending list too`);
    if (!unlicensed.has(name)) errors.push(`${name}: has a licence, or is not a map the site shows`);
  });
  return errors;
}
