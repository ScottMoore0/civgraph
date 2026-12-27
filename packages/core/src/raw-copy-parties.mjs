// The imported candidates inside a contest's raw copy (`animationPayload.candidates`) under the parties
// the contest shows (owner, 26 Dec 2026: "Correct these"). The corrections are laid on the count rows
// wherever a contest has them, so the imported list beside those rows kept its old labels: 197 of them
// were in the public data service on 24 Dec 2026. The label is now taken from the finished candidates,
// whichever step corrected it (a source-checked fix, Walker, a label interpretation, a count table).

/** @typedef {{ [field: string]: unknown }} Row */

/** @param {unknown} name */
const key = (name) => String(name ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The payload with each imported candidate under the party shown for them; the payload itself is not
 * changed. Two of one name are told apart by their first preferences. A name the contest spells another
 * way, or one it leaves out, keeps the import's label. The Ceann Comhairle returned automatically was
 * marked only by the import's party ("Ceann Comhairle (Speaker)"): he takes the flag the count rows use.
 * @template {{ candidates?: Row[] } | null | undefined} P
 * @param {P} payload
 * @param {ReadonlyArray<{ name?: unknown, party?: unknown, firstPrefs?: unknown, autoReturnedCeannComhairle?: unknown }>} shown
 * @returns {P}
 */
export function withShownParties(payload, shown) {
  if (!payload || !Array.isArray(payload.candidates) || !payload.candidates.length) return payload;
  /** @type {Map<string, Array<(typeof shown)[number]>>} */
  const byName = new Map();
  for (const candidate of shown) {
    const name = key(candidate.name);
    byName.set(name, [...(byName.get(name) || []), candidate]);
  }
  const candidates = payload.candidates.map((row) => {
    const named = byName.get(key(row['name'])) || [];
    const candidate = named.length > 1 ? named.find((c) => Number(c.firstPrefs) === Number(row['first_pref'])) : named[0];
    if (!candidate) return row;
    const party = candidate.party ?? '';
    const flag = candidate.autoReturnedCeannComhairle && !row['Auto_Returned_Ceann_Comhairle'];
    if (party === (row['party'] ?? '') && !flag) return row;
    return { ...row, party, ...(flag ? { Auto_Returned_Ceann_Comhairle: '1' } : {}) };
  });
  return { ...payload, candidates };
}
