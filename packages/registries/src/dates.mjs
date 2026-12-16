/**
 * Dates of any precision (YYYY, YYYY-MM or YYYY-MM-DD) as the registries hold them. Pure: no I/O.
 */

/**
 * Compare two dates of any precision (year, month or day) on the part both give: '1970' and
 * '1970-01-11' are equal, so a date is never judged outside a period by a precision it lacks.
 * @param {string} a
 * @param {string} b
 * @returns {number} negative, 0 or positive
 */
export function compareDatePrefix(a, b) {
  const n = Math.min(a.length, b.length);
  const x = a.slice(0, n);
  const y = b.slice(0, n);
  return x < y ? -1 : x > y ? 1 : 0;
}
