// @ts-check
/**
 * The central index of sources: every source credit on the site (source-credits.mjs) tied to one row
 * of the private holdings list, and each row to what rests on it (owner, 25 Dec 2026). Pure: it is
 * given the rows and the credits and touches no file.
 *
 * A credit is tied by the rows' `match` rules, each kind of credit by one of them (RULE_FOR). Where
 * several rows fit, one is chosen in a stated order:
 *
 *   1. a source that is held, before one that is only cited: a cited-only row takes what no held one does;
 *   2. the rule that fits fewest credits of that kind, the most specific: a book before the archive
 *      it was read in, a series before its publisher;
 *   3. the row whose id comes first, so that the answer never depends on the list's order.
 *
 * The rows passed over are kept in `also` and reported (overlaps). A credit no rule fits may lean on
 * the thing it is on (its `of`): the source most of that thing's other credits lead to.
 */
import { NOT_TO_SAY, disclosureOf } from './holdings.mjs';
import { CREDIT_KINDS, WHOLE_MAP } from './source-credits.mjs';

/** @typedef {import('./holdings.mjs').Source} Source */
/** @typedef {import('./source-credits.mjs').Credit} Credit */
/** @typedef {import('./source-credits.mjs').CreditKind} CreditKind */
/** What one credit leads to: `row` is null where nothing fits; `by` says whether a rule fitted or the thing's other credits answered. @typedef {{ row: string | null, by?: 'rule' | 'of', also: string[] }} Tie */
/** What of one kind rests on a source: how many credits, and the things they are on. @typedef {{ credits: number, on: string[] }} Rests */
/** A credit that leads nowhere, and the reason where one has been given. @typedef {{ kind: CreditKind, id: string, text: string, why?: string }} Unresolved */
/**
 * @typedef {{
 *   coverage: Record<string, { credits: number, resolved: number, things: number, thingsResolved: number }>,
 *   sources: Record<string, Partial<Record<CreditKind, Rests>>>,
 *   overlaps: { kind: CreditKind, chosen: string, over: string[], credits: number, example: string }[],
 *   unresolved: Unresolved[]
 * }} SourceIndex
 */

/** The rule of a row that each kind of credit is tried on. */
const RULE_FOR = /** @type {const} */ ({
  citations: 'citations', corrections: 'citations', offices: 'citations', people: 'citations',
  maps: 'maps', statistics: 'statistics', records: 'records',
});

/** Whether the row stands for a source that is cited and not held. @param {Source} s */
const onlyCited = (s) => Boolean(s.citedOnly);

/** The thing another credit may lean on: the election of a contest, or the map. @param {Credit} c */
const thingOf = (c) => (c.kind === 'maps' ? `maps:${c.id}` : RULE_FOR[c.kind] === 'citations' && c.kind !== 'people' && c.kind !== 'offices' ? `contests:${c.id.split('/').slice(0, 2).join('/')}` : null);

/**
 * The row each credit leads to, in the credits' order.
 * @param {Source[]} sources @param {Credit[]} credits
 * @returns {Tie[]}
 */
export function tieCredits(sources, credits) {
  const byId = new Map(sources.map((s) => [s.id, s]));
  /** The rows whose rule fits a text, found once for each text. @type {Map<string, string[]>} */
  const fits = new Map();
  /** How many credits of a kind a row's rule fits. @type {Map<string, number>} */
  const breadth = new Map();
  /** @type {Map<string, { id: string, re: RegExp }[]>} */
  const rulesOf = new Map();
  for (const rule of new Set(Object.values(RULE_FOR))) {
    rulesOf.set(rule, sources.flatMap((s) => (s.match?.[rule] ? [{ id: s.id, re: new RegExp(s.match[rule], 'i') }] : [])));
  }
  const keys = credits.map((c) => `${RULE_FOR[c.kind]} ${c.text}`);
  credits.forEach((c, i) => {
    const key = /** @type {string} */ (keys[i]);
    let rows = fits.get(key);
    if (!rows) fits.set(key, rows = (rulesOf.get(RULE_FOR[c.kind]) ?? []).filter((r) => (c.part !== WHOLE_MAP || r.re.source.includes('"id"')) && r.re.test(c.text)).map((r) => r.id));
    for (const id of rows) { const at = `${c.kind} ${id}`; breadth.set(at, (breadth.get(at) ?? 0) + 1); }
  });
  const order = (/** @type {CreditKind} */ kind) => (/** @type {string} */ a, /** @type {string} */ b) => {
    const [x, y] = [/** @type {Source} */ (byId.get(a)), /** @type {Source} */ (byId.get(b))];
    return Number(onlyCited(x)) - Number(onlyCited(y)) || (breadth.get(`${kind} ${a}`) ?? 0) - (breadth.get(`${kind} ${b}`) ?? 0) || (a < b ? -1 : 1);
  };
  /** @type {Tie[]} */
  const ties = credits.map((c, i) => {
    const [row, ...also] = [...(fits.get(/** @type {string} */ (keys[i])) ?? [])].sort(order(c.kind));
    return row ? { row, by: 'rule', also } : { row: null, also: [] };
  });
  // Second, the credits that lean on the thing they are on.
  /** @type {Map<string, Map<string, number>>} */
  const rests = new Map();
  credits.forEach((c, i) => {
    const thing = thingOf(c);
    const row = ties[i]?.row;
    if (!thing || !row) return;
    const votes = rests.get(thing) ?? new Map();
    votes.set(row, (votes.get(row) ?? 0) + 1);
    rests.set(thing, votes);
  });
  return ties.map((t, i) => {
    const of = credits[i]?.of;
    const votes = !t.row && of && rests.get(of);
    if (!votes) return t;
    const [row, ...also] = [...votes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([id]) => id);
    return row ? { row, by: 'of', also } : t;
  });
}

/** How a credit is named where it leads nowhere. @param {{ kind: string, id: string, text: string }} u */
export const creditKey = (u) => `${u.kind} ${u.id} ${u.text}`;

/**
 * The index both ways, what is covered, what overlaps and what leads nowhere.
 * @param {Source[]} sources @param {Credit[]} credits @param {Unresolved[]} [known] the ones that lead nowhere for a stated reason
 * @returns {SourceIndex}
 */
export function buildIndex(sources, credits, known = []) {
  const ties = tieCredits(sources, credits);
  const why = new Map(known.map((u) => [creditKey(u), u.why]));
  /** @type {SourceIndex['coverage']} */
  const coverage = {};
  /** @type {Map<string, Map<CreditKind, { credits: number, on: Set<string> }>>} */
  const rows = new Map();
  /** @type {Map<string, SourceIndex['overlaps'][number]>} */
  const overlaps = new Map();
  /** @type {Map<string, Unresolved>} */
  const unresolved = new Map();
  for (const kind of CREDIT_KINDS) {
    /** Whether every credit of a thing leads to a row. @type {Map<string, boolean>} */
    const things = new Map();
    const line = coverage[kind] = { credits: 0, resolved: 0, things: 0, thingsResolved: 0 };
    credits.forEach((c, i) => {
      const { row, by, also } = /** @type {Tie} */ (ties[i]);
      if (c.kind !== kind || (c.part === WHOLE_MAP && !row)) return;
      line.credits += 1;
      things.set(c.id, (things.get(c.id) ?? true) && Boolean(row));
      if (!row) {
        const reason = why.get(creditKey(c));
        unresolved.set(creditKey(c), { kind, id: c.id, text: c.text, ...(reason ? { why: reason } : {}) });
        return;
      }
      line.resolved += 1;
      const kinds = rows.get(row) ?? new Map();
      const at = kinds.get(kind) ?? { credits: 0, on: new Set() };
      at.credits += 1;
      at.on.add(c.id);
      rows.set(row, kinds.set(kind, at));
      if (by === 'rule' && also.length) {
        const key = `${kind} ${row} ${also.join(' ')}`;
        const o = overlaps.get(key) ?? { kind, chosen: row, over: also, credits: 0, example: c.text.slice(0, 200) };
        o.credits += 1;
        overlaps.set(key, o);
      }
    });
    line.things = things.size;
    line.thingsResolved = [...things.values()].filter(Boolean).length;
  }
  return {
    coverage,
    sources: Object.fromEntries([...rows].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, kinds]) => [id, Object.fromEntries([...kinds].map(([kind, r]) => [kind, { credits: r.credits, on: [...r.on].sort() }]))])),
    overlaps: [...overlaps.values()].sort((a, b) => b.credits - a.credits || (a.chosen < b.chosen ? -1 : 1)),
    unresolved: [...unresolved.values()],
  };
}

/**
 * The sources of one thing on the site (a contest, a map, a statistic, a person, an office), from
 * the index. `key` may be the start of a contest's key: a whole election.
 * @param {SourceIndex} index @param {string} key
 * @returns {{ source: string, kind: string, on: string[] }[]}
 */
export function sourcesOf(index, key) {
  const start = `${key.replace(/\/$/, '')}/`;
  return Object.entries(index.sources).flatMap(([source, kinds]) => Object.entries(kinds).flatMap(([kind, { on }]) => {
    const hit = on.filter((id) => id === key || id.startsWith(start));
    return hit.length ? [{ source, kind, on: hit }] : [];
  }));
}

/** The credits that lead nowhere for a reason written by hand, and the most there may be. @typedef {{ most: number, known: Unresolved[] }} KnownUnresolved */

/**
 * The credits that lead nowhere, against the known ones. `fresh` has no reason and is a fault.
 * `known` is what to keep: a reason whose credit now has a row, or has gone, is dropped, and `most`
 * falls with it, so the count only falls.
 * @param {Pick<SourceIndex, 'unresolved'>} index @param {KnownUnresolved} before
 * @returns {{ fresh: Unresolved[], over: number, settled: Unresolved[], after: KnownUnresolved }}
 */
export function againstKnown({ unresolved }, before) {
  const now = new Set(unresolved.map(creditKey));
  const told = new Set(before.known.map(creditKey));
  const known = before.known.filter((u) => now.has(creditKey(u)));
  return {
    fresh: unresolved.filter((u) => !told.has(creditKey(u))),
    over: Math.max(0, unresolved.length - before.most),
    settled: before.known.filter((u) => !now.has(creditKey(u))),
    after: { most: Math.min(before.most, known.length), known },
  };
}

/** Words that say we have the thing, not only that it is cited; a link to our own copy says it too. */
const SAYS_HELD = /\b(held by|we hold|our (own )?cop(y|ies)|civgraph(['’]s)? copy|we have|mirror(ed)?|downloaded|private copy)\b|\/\/(\w+\.)?civgraph\.net\/data\//i;

/**
 * Where the site names or leads to a source that may only be cited, or not mentioned at all. `says`:
 * `held` where the words or a link say we have it, `listed` where Browse lists it as a source record,
 * `named` where it is only cited. A report for the owner: nothing public is changed by it.
 * @typedef {{ source: string, disclosure: string, says: 'held' | 'listed' | 'named', kind: CreditKind, credits: number, on: string[], example: string }} Disclosed
 * @param {Source[]} sources @param {Credit[]} credits
 * @param {Record<string, string>} [words] by source: a regular expression for its name, for a source no rule finds
 * @returns {Disclosed[]}
 */
export function disclosures(sources, credits, words = {}) {
  const quiet = new Map(sources.filter((s) => NOT_TO_SAY.includes(disclosureOf(s))).map((s) => [s.id, disclosureOf(s)]));
  const named = Object.entries(words).filter(([id]) => quiet.has(id)).map(([id, re]) => /** @type {const} */ ([id, new RegExp(re, 'i')]));
  const ties = tieCredits(sources, credits);
  /** @type {Map<string, Disclosed & { ids: Set<string> }>} */
  const out = new Map();
  credits.forEach((c, i) => {
    const { row, by, also } = /** @type {Tie} */ (ties[i]);
    const led = [...(row && by === 'rule' ? [row] : []), ...(by === 'rule' ? also : [])].filter((id) => quiet.has(id));
    for (const source of new Set([...led, ...named.filter(([, re]) => re.test(c.text)).map(([id]) => id)])) {
      const says = SAYS_HELD.test(c.text) ? 'held' : c.kind === 'records' ? 'listed' : 'named';
      const key = `${source} ${says} ${c.kind}`;
      const d = out.get(key) ?? { source, disclosure: String(quiet.get(source)), says, kind: c.kind, credits: 0, on: [], example: c.text.slice(0, 200), ids: new Set() };
      d.credits += 1;
      d.ids.add(c.id);
      out.set(key, d);
    }
  });
  const order = ['held', 'listed', 'named'];
  return [...out.values()].map(({ ids, ...d }) => ({ ...d, on: [...ids].sort() }))
    .sort((a, b) => order.indexOf(a.says) - order.indexOf(b.says) || (a.source < b.source ? -1 : a.source > b.source ? 1 : b.credits - a.credits));
}
