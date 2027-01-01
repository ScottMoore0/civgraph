/**
 * Which contest is which: a contest among the rows of its own election or another one, by its names,
 * and the key an address or a link names it by. Every screen that looks a contest up asks here.
 *
 * A contest carries its area's other names too (featureAliases): an electoral area's include its
 * county, and in brackets is all that tells Athlone (Roscommon) from Athlone (Westmeath). Taking the
 * first row that shared any name showed the first area of the county (26 Dec 2026). So a row is its
 * own name's, and another name counts only where one contest has it.
 *
 * Pure: no DOM, no map.
 */
import { normalizeName, numberOrZero, round } from './election-domain.mjs';

/** @typedef {import('./election-domain.mjs').ContestResult} ContestResult */
/** @typedef {import('./election-domain.mjs').ResultCandidate} ResultCandidate */
/**
 * What a contest is looked up by.
 * @typedef {{
 *   constituency?: unknown, matchName?: unknown, featureName?: unknown, localBody?: unknown,
 *   featureAliases?: unknown[] | null, featureNames?: unknown[] | null,
 *   featureMatches?: Array<{ name?: unknown, aliases?: unknown[] } | null | undefined> | null
 * }} NamedContest
 */

/**
 * Every name a contest's area has, normalised.
 * @param {NamedContest} result
 * @returns {string[]}
 */
export function resultKeys(result) {
  return [
    result.matchName,
    result.featureName,
    result.constituency,
    ...(result.featureAliases || []),
    ...(result.featureNames || []),
    ...((result.featureMatches || []).flatMap((match) => [
      match?.name,
      ...(match?.aliases || [])
    ]))
  ].map(normalizeName).filter(Boolean);
}

/** A name with what is in its brackets kept, which normalizeName drops. @param {unknown} name */
const wholeName = (name) => normalizeName(String(name ?? '').replace(/[()]/g, ' '));

/**
 * The key a contest is linked and addressed by: its whole name, which no other contest of its
 * election has. Not its map label: the areas of a city can share one (Dublin's seven constituencies
 * of 1948), and every one of them then opened the first.
 * @param {{ constituency?: unknown, matchName?: unknown } | { [field: string]: unknown } | null | undefined} result
 * @returns {string}
 */
export function contestKey(result) {
  const { constituency, matchName } = /** @type {NamedContest} */ (result || {});
  return wholeName(constituency || matchName);
}

/**
 * The row a key names (contestKey, or a name an older address or another page gives): the one whose
 * name it is, else whose map label, else the only one it is another name of. Null when none is, or
 * when several share it as another name (a county).
 * @template {NamedContest} R
 * @param {R[]} rows
 * @param {unknown} key
 * @returns {R | null}
 */
export function rowForKey(rows, key) {
  const whole = wholeName(key);
  if (!whole) return null;
  const plain = normalizeName(key);
  const named = rows.find((row) => wholeName(row.constituency) === whole)
    || rows.find((row) => normalizeName(row.constituency) === plain)
    || rows.find((row) => normalizeName(row.matchName) === plain);
  if (named) return named;
  const shared = rows.filter((row) => resultKeys(row).includes(plain));
  return shared.length === 1 ? /** @type {R} */ (shared[0]) : null;
}

/** The names that are a contest's whole area: not those of the several areas that make it up (Leitrim's two divisions, or matchName when it is only the first component feature). @param {NamedContest} row */
const wholeAreaKeys = (row) => ((row.featureNames || []).length > 1 ? [row.constituency].map(normalizeName).filter(Boolean) : resultKeys(row));

/** Whether a ward's contest is for its alderman alone, which is never its councillors' ("Harryville Ward (Alderman)"). @param {NamedContest} row */
const forAldermen = (row) => /\(\s*alderm[ae]n\s*\)/i.test(String(row.constituency ?? ''));

/**
 * A function that says where a contest stands among the rows of an election: its own object, else the
 * row of its own name (and council), else the only row that shares a name with it. -1 when none does,
 * or when several do. The rows are indexed once, for a caller that asks for every contest.
 * @param {NamedContest[]} rows
 * @param {NamedContest[]} [peers] the rows of the contests' own election, where `rows` is another one: a name that several of them have says nothing
 * @returns {(result: NamedContest) => number}
 */
export function contestMatcher(rows, peers = rows) {
  /** Contests by a key, each key to the places they stand. @param {NamedContest[]} of @param {(row: NamedContest) => string[]} keysOf */
  const index = (of, keysOf) => {
    /** @type {Map<string, number[]>} */
    const at = new Map();
    of.forEach((row, i) => { for (const key of new Set(keysOf(row))) at.set(key, [...(at.get(key) || []), i]); });
    return at;
  };
  const key = (/** @type {string[]} */ ...parts) => parts.join('\u0000');
  const office = (/** @type {NamedContest} */ r) => (forAldermen(r) ? 'aldermen' : '');
  const name = (/** @type {NamedContest} */ r) => normalizeName(r.constituency);
  const body = (/** @type {NamedContest} */ r) => normalizeName(r.localBody || '');
  // In order: the whole name (normalizeName drops what is in brackets), the map's label, the name
  // within its council, the name.
  /** @type {Array<(r: NamedContest) => string>} */
  const tests = [
    (r) => key(wholeName(r.constituency), body(r)),
    (r) => key(name(r), office(r), body(r), normalizeName(r.matchName)),
    (r) => key(name(r), office(r), body(r)),
    (r) => key(name(r), office(r)),
  ];
  const indexes = tests.map((test) => index(rows, (r) => (name(r) ? [test(r)] : [])));
  /** The same among the contests' own election: one that several of them answer to picks none of them. @type {Array<Map<string, number[]>> | null} */
  let own = null;
  /** @type {Map<string, number[]> | null} */
  let others = null;
  /** @type {Map<string, number[]>} */
  let peersOthers = new Map();
  return (result) => {
    const self = rows.indexOf(result);
    if (self >= 0) return self;
    if (name(result)) {
      for (const [i, test] of tests.entries()) {
        const at = indexes[i]?.get(test(result)) || [];
        if (at.length !== 1) continue;
        own ??= tests.map((t) => index(peers, (r) => [t(r)]));
        if ((own[i]?.get(test(result))?.length || 0) < 2) return /** @type {number} */ (at[0]);
      }
      if (indexes[3]?.has(tests[3]?.(result) || '')) return -1;
    }
    if (!others) {
      others = index(rows, wholeAreaKeys);
      peersOthers = index(peers, wholeAreaKeys);
    }
    const found = new Set();
    for (const k of wholeAreaKeys(result)) if ((peersOthers.get(k)?.length || 0) < 2) for (const i of others.get(k) || []) if (office(/** @type {NamedContest} */ (rows[i])) === office(result)) found.add(i);
    return found.size === 1 ? [...found][0] : -1;
  };
}

/**
 * Where one contest stands among the rows of an election (contestMatcher).
 * @param {NamedContest[]} rows
 * @param {NamedContest} result
 * @param {NamedContest[]} [peers]
 * @returns {number}
 */
export function contestIndex(rows, result, peers = rows) {
  return contestMatcher(rows, peers)(result);
}

/**
 * @param {ResultCandidate} [candidate]
 * @returns {string}
 */
function candidateCompareKey(candidate = {}) {
  return normalizeName(candidate.name || candidate.candidateName || candidate['Candidate_Name'] || candidate.id || '');
}

/**
 * The current results with each contest's and candidate's previous result and the change.
 * @param {ContestResult[]} [currentResults]
 * @param {ContestResult[]} [previousResults]
 */
export function compareResults(currentResults = [], previousResults = []) {
  const indexOf = contestMatcher(previousResults, currentResults);
  // First preferences no source gives are null: no change is worked out from them.
  const known = (/** @type {ResultCandidate} */ c) => c.firstPrefs !== null && c.firstPrefs !== undefined;
  return currentResults.map((result) => {
    const previous = previousResults[indexOf(result)];
    const previousCandidates = new Map((previous?.candidates || []).map((candidate) => [
      candidateCompareKey(candidate),
      candidate
    ]));
    const candidates = (result.candidates || []).map((candidate) => {
      const previousCandidate = previousCandidates.get(candidateCompareKey(candidate));
      const currentFirstPrefPct = result.validPoll && known(candidate) ? numberOrZero(candidate.firstPrefs) / result.validPoll * 100 : null;
      const previousFirstPrefPct = previous?.validPoll && previousCandidate && known(previousCandidate) ? numberOrZero(previousCandidate.firstPrefs) / previous.validPoll * 100 : null;
      return {
        ...candidate,
        previous: previousCandidate ? {
          firstPrefs: previousCandidate.firstPrefs,
          firstPrefPct: previousFirstPrefPct,
          finalVotes: previousCandidate.finalVotes,
          elected: previousCandidate.elected,
          status: previousCandidate.status
        } : null,
        deltas: previousCandidate ? {
          firstPrefs: known(candidate) && known(previousCandidate) ? numberOrZero(candidate.firstPrefs) - numberOrZero(previousCandidate.firstPrefs) : null,
          firstPrefPct: currentFirstPrefPct !== null && previousFirstPrefPct !== null ? round(currentFirstPrefPct - previousFirstPrefPct, 2) : null,
          finalVotes: numberOrZero(candidate.finalVotes) - numberOrZero(previousCandidate.finalVotes)
        } : null
      };
    });
    return {
      ...result,
      candidates,
      previous: previous ? {
        leadingParty: previous.leadingParty,
        winnerParty: previous.winnerParty,
        leadingVotes: previous.leadingVotes,
        leadingPct: previous.leadingPct,
        turnoutPct: previous.turnoutPct,
        seatsWon: previous.seatsWon,
        validPoll: previous.validPoll,
        candidates: previous.candidates || []
      } : null,
      deltas: previous ? {
        leadingVotes: result.leadingVotes === null || previous.leadingVotes === null ? null : numberOrZero(result.leadingVotes) - numberOrZero(previous.leadingVotes),
        leadingPct: result.leadingPct !== null && previous.leadingPct !== null ? round(Number(result.leadingPct) - Number(previous.leadingPct), 2) : null,
        turnoutPct: result.turnoutPct !== null && previous.turnoutPct !== null ? round(Number(result.turnoutPct) - Number(previous.turnoutPct), 2) : null,
        seatsWon: numberOrZero(result.seatsWon) - numberOrZero(previous.seatsWon),
        validPoll: result.validPoll === null || previous.validPoll === null ? null : numberOrZero(result.validPoll) - numberOrZero(previous.validPoll)
      } : null
    };
  });
}
