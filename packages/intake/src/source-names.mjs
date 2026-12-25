// @ts-check
/**
 * Every source id of a plug-in or a batch is a source Civgraph knows: a row of the private holdings
 * list, by its own id or by a name it records for that row (`aka`). The list is not in the
 * repository, so the look-up is handed in (scripts/intake/intake.mjs); where there is no list, as
 * in CI, the ids are not judged and a note says so.
 */

/** The ids no row goes by; null where there is no list. @typedef {(ids: readonly string[]) => string[] | null} UnknownSources */

export const NO_LIST = 'the source names were not checked: the holdings list is not on this machine';

/**
 * @param {readonly { id: string }[]} sources
 * @param {UnknownSources} [unknownSources] left out by a caller that does not judge names
 * @returns {{ errors: string[], notes: string[] }}
 */
export function sourceNameProblems(sources, unknownSources) {
  if (!unknownSources) return { errors: [], notes: [] };
  const unknown = unknownSources([...new Set(sources.map((s) => s.id))]);
  if (!unknown) return { errors: [], notes: [NO_LIST] };
  return { errors: unknown.map((id) => `source ${id} is not in the holdings list: add its row, or its name under aka of the row it is`), notes: [] };
}
