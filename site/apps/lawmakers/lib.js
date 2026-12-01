/**
 * The Lawmakers app's derivations (architecture rule R12: pure and tested; the views only render).
 * Unit test: lawmakers-app.test.mjs.
 */

/**
 * @typedef {{ from: string, to: string, election: string, title: string, number?: string, firstMeeting?: string,
 *   dissolution?: string, openings?: Opening[] }} Term
 *   a term: from one general election to the next (to is '' for the sitting term); where the legislature
 *   terms registry holds the chamber, its official name (number), first meeting and dissolution (to is
 *   then the dissolution), and the divisions on choosing the head of government at its opening
 * @typedef {{ division: string, date: string, outcome: string, ta: number, nil: number, staon: number, question: string }} Opening
 * @typedef {{ house: number, name: string, pollingDay?: string, election?: string, firstMeeting: string, dissolution: string | null,
 *   openingDivisions?: Array<{ division: string, date: string, outcome: string, ta: number, nil: number, staon: number, question?: string, debate?: string }> }} RegistryTerm
 */

/**
 * A body's terms from its elections: each general election opens a term that the next one
 * closes. By-elections and elections of other kinds open none.
 * @param {ReadonlyArray<{ key: string, date: string, kind?: string | null, displayTitle?: string }>} elections
 * @returns {Term[]} newest first
 */
export function termsFrom(elections) {
  const generals = elections.filter((e) => e.kind === 'general' && /^\d{4}-\d{2}-\d{2}$/.test(e.date))
    .slice().sort((a, b) => a.date.localeCompare(b.date));
  // One term per polling day (a general election spread over days is filed once per day in a few bodies).
  /** @type {typeof generals} */
  const days = [];
  for (const e of generals) if (!days.length || /** @type {(typeof generals)[number]} */ (days[days.length - 1]).date !== e.date) days.push(e);
  return days.map((e, i) => ({
    from: e.date, to: days[i + 1]?.date || '', election: e.key, title: e.displayTitle || e.key,
  })).reverse();
}

/**
 * A chamber's terms from the legislature terms registry, newest first, each joined to the general
 * election that returned it (its title from the chamber's elections, by key). Where the registry
 * holds no terms for the chamber, the terms from its elections (termsFrom).
 * @param {ReadonlyArray<RegistryTerm> | null | undefined} registry  the registry's terms, any order
 * @param {Term[]} fromElections  termsFrom of the chamber's elections
 * @returns {Term[]} newest first
 */
export function chamberTerms(registry, fromElections) {
  if (!registry?.length) return fromElections;
  const titles = new Map(fromElections.map((t) => [t.election, t.title]));
  return [...registry].sort((a, b) => b.house - a.house).map((t) => ({
    from: t.pollingDay || t.firstMeeting, to: t.dissolution || '', election: t.election || '',
    title: (t.election && titles.get(t.election)) || (t.pollingDay ? `General election, ${t.pollingDay}` : ''),
    number: t.name, firstMeeting: t.firstMeeting, dissolution: t.dissolution || '',
    openings: (t.openingDivisions || []).map((d) => ({
      division: d.division, date: d.date, outcome: d.outcome, ta: d.ta, nil: d.nil, staon: d.staon, question: d.question || d.debate || '',
    })),
  }));
}

/**
 * A snippet's text cut into runs, each marked or not, from the match offsets the API gives.
 * @param {string} text
 * @param {ReadonlyArray<readonly number[]>} marks [start, end] offsets into text
 * @returns {Array<{ text: string, mark: boolean }>}
 */
export function snippetRuns(text, marks) {
  /** @type {Array<{ text: string, mark: boolean }>} */
  const runs = [];
  let at = 0;
  const sorted = [...marks].filter((m) => m.length === 2).sort((a, b) => Number(a[0]) - Number(b[0]));
  for (const m of sorted) {
    const start = Math.max(at, Number(m[0]));
    const end = Math.min(text.length, Number(m[1]));
    if (end <= start) continue;
    if (start > at) runs.push({ text: text.slice(at, start), mark: false });
    runs.push({ text: text.slice(start, end), mark: true });
    at = end;
  }
  if (at < text.length) runs.push({ text: text.slice(at), mark: false });
  return runs;
}

/**
 * The words of a search, for marking them in a speech's full text: the bare words and phrases,
 * without the excluded ones and the OR operator, folded to lower case.
 * @param {string} q
 * @returns {string[]}
 */
export function highlightTerms(q) {
  /** @type {string[]} */
  const out = [];
  const re = /(-)?"([^"]+)"|(-)?(\S+)/g;
  let m;
  while ((m = re.exec(q || '')) !== null) {
    if (m[1] || m[3] || m[4] === 'OR') continue;
    const t = String(m[2] ?? m[4] ?? '').replace(/[*"()]/g, '').trim().toLowerCase();
    if (t.length >= 2) out.push(t);
  }
  return [...new Set(out)];
}

/**
 * The [start, end] offsets in a text of whole-word occurrences of the terms, accents folded as the
 * index folds them (a text whose folding changes its length is left unmarked).
 * @param {string} text
 * @param {readonly string[]} terms
 * @returns {Array<[number, number]>}
 */
export function findTerms(text, terms) {
  if (!terms.length || !text) return [];
  const fold = (/** @type {string} */ s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // Folding by NFD then dropping the marks keeps one character a base character, so offsets match.
  const plain = Array.from(text).map((ch) => fold(ch) || ch).join('');
  if (plain.length !== text.length) return [];
  /** @type {Array<[number, number]>} */
  const out = [];
  for (const term of terms) {
    const t = fold(term);
    let from = 0;
    while (t && (from = plain.indexOf(t, from)) >= 0) {
      const before = from === 0 || !/[\p{L}\p{N}]/u.test(/** @type {string} */ (plain[from - 1]));
      const after = from + t.length >= plain.length || !/[\p{L}\p{N}]/u.test(/** @type {string} */ (plain[from + t.length]));
      if (before && after) out.push([from, from + t.length]);
      from += t.length;
    }
  }
  return out.sort((a, b) => a[0] - b[0]).filter((m, i, all) => i === 0 || m[0] >= /** @type {[number, number]} */ (all[i - 1])[1]);
}

/**
 * A member's elections to one body, from their People card: the years elected and the last party.
 * @param {{ elections?: ReadonlyArray<{ key: string, date?: string, party?: string, elected: boolean, constituency?: string }> }} card
 * @param {string} bodySlug
 * @returns {{ years: number[], party: string, constituency: string }}
 */
export function memberSummary(card, bodySlug) {
  const mine = (card.elections || []).filter((e) => e.elected && e.key.startsWith(`${bodySlug}__`))
    .slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const last = mine[mine.length - 1];
  return {
    years: [...new Set(mine.map((e) => Number(String(e.date || '').slice(0, 4))).filter((y) => y > 0))],
    party: last?.party || '',
    constituency: last?.constituency || '',
  };
}

/**
 * A division's outcome as words: the result the source gives, else worked out from the lobbies.
 * @param {{ result: string, ayes: number, noes: number }} d
 */
export function divisionOutcome(d) {
  const r = String(d.result || '').replace(/\s*\(derived\)\s*$/i, '').trim();
  if (r) return r;
  if (d.ayes > d.noes) return 'Carried';
  if (d.noes > d.ayes) return 'Lost';
  return '';
}

/**
 * The paging of a list: which page, how many pages, and the offsets of the neighbours.
 * @param {number} offset @param {number} size @param {number} total
 */
export function paging(offset, size, total) {
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pages, Math.floor(offset / size) + 1);
  return { page, pages, prev: page > 1 ? (page - 2) * size : null, next: page < pages ? page * size : null };
}
