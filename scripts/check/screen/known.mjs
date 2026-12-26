/** The screen comparison's known differences: counts by screen and check, then election, which only fall. Pure. */

/** @typedef {Record<string, Record<string, number>>} Known */
/** @typedef {{ kind: string, election: string, found: number, known: number }} Change */

/**
 * @param {Array<{ screen: string, check: string, election: string }>} findings
 * @param {Known} known
 * @param {(election: string) => boolean} compared whether this run compared the election
 * @returns {{ counts: Known, more: Change[], gone: Change[] }} more: beyond what is known; gone: known, and no longer found
 */
export function knownDifferences(findings, known, compared) {
  /** @type {Known} */
  const counts = {};
  for (const f of findings) {
    const of = (counts[`${f.screen} ${f.check}`] ??= {});
    of[f.election] = (of[f.election] || 0) + 1;
  }
  /** @type {Change[]} */
  const more = [];
  /** @type {Change[]} */
  const gone = [];
  for (const kind of new Set([...Object.keys(counts), ...Object.keys(known)])) {
    for (const election of new Set([...Object.keys(counts[kind] || {}), ...Object.keys(known[kind] || {})])) {
      if (!compared(election)) continue;
      const found = counts[kind]?.[election] || 0;
      const held = known[kind]?.[election] || 0;
      if (found > held) more.push({ kind, election, found, known: held });
      if (found < held) gone.push({ kind, election, found, known: held });
    }
  }
  return { counts, more, gone };
}
