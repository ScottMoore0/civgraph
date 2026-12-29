/**
 * How far an election contest's sources check it, and which of them comes first (owner's coordinator,
 * 26 Dec 2026). A return of the register can agree with the electorate and say nothing of the votes: it is
 * cited, with what it was compared for, but it does not make the contest "verified", and it does not
 * stand before the source of the votes.
 */

/**
 * The fields read here.
 * @typedef {{ checked: boolean, origin: string, scope?: string | null, electorateOnly?: true }} Ranked
 */

const SCOPES = /** @type {Record<string, number>} */ ({ 'this contest': 3, 'same section': 2, article: 1 });
const CITED = new Set(['wikipedia-citation', 'bibliography', 'web-check', 'correction', 'ballot-paper']);

/** Whether everything a source was compared for, or supplied, is the electorate. @param {string[] | undefined} what */
export const onlyElectorate = (what) => Boolean(what?.length) && /** @type {string[]} */ (what).every((w) => w === 'electorate');

/** Whether everything a source supplied is the electorate or the number who voted: neither says anything of the votes. @param {string[] | undefined} what */
export const onlyVoters = (what) => Boolean(what?.length) && /** @type {string[]} */ (what).every((w) => w === 'electorate' || w === 'total poll');

/**
 * The note of a source that gave a figure the contest did not have, in the words the referendums' sources
 * use ("All agree; total poll and spoilt votes added from it."): after what the source is already cited for, or alone.
 * @param {string} what @param {string | null} [note]
 */
export function addedNote(what, note) {
  return note ? `${note.replace(/\.$/, '')}; ${what} added from it.` : `${what.charAt(0).toUpperCase()}${what.slice(1)} added from it.`;
}

/** @typedef {{ url: string | null, title?: string | null | undefined, check: string | null, added?: string | undefined }} Cited */

/**
 * A contest's sources with those of its corrections: one already cited is not cited twice, but says what was added from it.
 * @template {Cited} S
 * @param {S[]} sources @param {S[]} corrections @returns {S[]}
 */
export function withCorrections(sources, corrections) {
  const out = [...sources];
  for (const s of corrections) {
    const at = out.findIndex((p) => (p.url && p.url === s.url) || (!p.url && !s.url && p.title === s.title));
    const cited = out[at];
    if (!cited) out.push(s);
    else if (s.added) out[at] = { ...cited, check: addedNote(s.added, cited.check) };
  }
  return out;
}

/** Checked before unchecked. @param {Ranked} a @param {Ranked} b */
const byChecked = (a, b) => Number(b.checked) - Number(a.checked);

/**
 * The order of a contest's sources in its record: checked before unchecked, equals as the layers gave
 * them. Where a source of the electorate alone would come first, the next source of more goes before it;
 * nothing else moves.
 * @template {Ranked} T @param {T[]} sources @returns {T[]}
 */
export function ordered(sources) {
  const out = [...sources].sort(byChecked);
  const at = out.findIndex((s) => !s.electorateOnly);
  if (at > 0) out.unshift(...out.splice(at, 1));
  return out;
}

/**
 * The one source shown with the contest: checked before unchecked, then the narrowest citation; a source
 * of the electorate alone only where there is no other.
 * @template {Ranked} T @param {T[]} sources @returns {T | undefined}
 */
export function best(sources) {
  const others = sources.filter((s) => !s.electorateOnly);
  // a null scope finds no rank
  return [...(others.length ? others : sources)]
    .sort((a, b) => byChecked(a, b) || (SCOPES[b.scope ?? ''] ?? 0) - (SCOPES[a.scope ?? ''] ?? 0))[0];
}

/** verified: a source was compared for more than the electorate. @param {Ranked[]} sources @returns {'verified' | 'cited' | 'recorded' | 'unsourced'} */
export function statusOf(sources) {
  if (sources.some((s) => s.checked && !s.electorateOnly)) return 'verified';
  if (sources.some((s) => CITED.has(s.origin))) return 'cited';
  return sources.length ? 'recorded' : 'unsourced';
}
