// @ts-check
/**
 * Where on the site each source of the holdings list (scripts/lib/holdings.mjs) is used: worked out
 * from what the site publishes, never typed (owner, 25 Dec 2026). A row's `match` says how the
 * source is recognised; source-use-site.mjs reads what is published; this compares them and touches
 * no file.
 *
 * Being listed is not being used. A source whose files are only listed among Browse's sources is
 * `listed`; one that a contest, a person, an office, a map or a statistic rests on is `used`.
 *
 * Its limits: it finds sources that are named. It cannot tell that a figure came from one that is
 * not, and a rule can be too wide or too narrow, so an example is given with every answer.
 */

/** @typedef {import('./holdings.mjs').Source} Source */
/** @typedef {import('./holdings.mjs').Match} Match */
/** A published thing and the text a rule is tried on. @typedef {{ id: string, text: string }} Published */
/** Something counted in code rather than found by a rule. @typedef {{ n: number, what: string }} Counted */
/**
 * What the site publishes. `citations` are on contests (`id` is the contest); `facts` are the
 * citations of people, offices and party totals; `statistics` the figures; `records` Browse's list of sources.
 * @typedef {{ citations: Published[], facts: Published[], maps: Published[], statistics: Published[], records: Published[], counts: Record<string, Counted> }} Site
 */
/** @typedef {'used' | 'listed' | 'nowhere' | 'nothing-to-find' | 'no-rule'} UseState */
/**
 * One source's answer. `found` has only what is above nought; `why` is the row's own reason where
 * there is nothing to find; `differs` says where the row's stage.live and the answer disagree.
 * @typedef {{
 *   id: string, state: UseState,
 *   found: { citations?: number, contests?: number, facts?: number, maps?: number, statistics?: number, records?: number, counts?: Counted[] },
 *   examples: string[], why?: string, differs?: string
 * }} SourceUse
 */

/** The parts of a rule that show use, and what each is tried on: a citation rule on people, offices and party totals too. */
const USES = /** @type {const} */ ([
  ['citations', 'citations'], ['citations', 'facts'], ['maps', 'maps'], ['statistics', 'statistics'],
]);

/** @param {string} rule @param {Published[]} things */
const hits = (rule, things) => { const re = new RegExp(rule, 'i'); return things.filter((t) => re.test(t.text)); };

/** Where the row says it stands and what was found, when they disagree. @param {Source} source @param {UseState} state */
function difference(source, state) {
  if (source.citedOnly) return undefined; // nothing of it is held, so its stage says nothing
  const { live } = source.stage;
  const said = live === 'part' || live === 'all';
  if (state === 'used' && !said) return `the list says live: ${live}, but it is used`;
  if ((state === 'nowhere' || state === 'listed') && said) return `the list says live: ${live}, but ${state === 'listed' ? 'it is only listed' : 'nothing was found'}`;
  return undefined;
}

/**
 * @param {Source} source @param {Site} site
 * @returns {SourceUse}
 */
export function sourceUse(source, site) {
  const { match } = source;
  if (!match || !Object.keys(match).length) return { id: source.id, state: 'no-rule', found: {}, examples: [] };
  if (match.none) return { id: source.id, state: 'nothing-to-find', found: {}, examples: [], why: match.none };
  /** @type {SourceUse['found']} */
  const found = {};
  /** @type {string[]} */
  const examples = [];
  for (const [rule, place] of USES) {
    const things = match[rule] ? hits(match[rule], site[place]) : [];
    const [first] = things;
    if (!first) continue;
    found[place] = things.length;
    if (place === 'citations') found.contests = new Set(things.map((t) => t.id)).size;
    examples.push(`${place}: ${first.id}`);
  }
  for (const name of match.counts ?? []) {
    const counted = site.counts[name];
    if (!counted) throw new Error(`${source.id}: match.counts names ${name}, which nothing counts (${Object.keys(site.counts).join(', ')})`);
    if (counted.n > 0) (found.counts ??= []).push(counted);
  }
  const used = Object.keys(found).length > 0;
  const listed = match.records ? hits(match.records, site.records) : [];
  if (listed[0]) { found.records = listed.length; examples.push(`records: ${listed[0].id}`); }
  /** @type {UseState} */
  const state = used ? 'used' : listed.length ? 'listed' : 'nowhere';
  const differs = difference(source, state);
  return { id: source.id, state, found, examples, ...(differs ? { differs } : {}) };
}

/** What was found, in words. @param {SourceUse} use @returns {string} */
export function inWords({ state, found, why }) {
  const n = (/** @type {number} */ x) => x.toLocaleString('en-GB'); // arch-ok R10: a private report on the owner's machine, never on the site
  const of = (/** @type {number | undefined} */ x, /** @type {string} */ one, /** @type {string} */ many) => x && `${n(x)} ${x === 1 ? one : many}`;
  const words = [
    of(found.contests, 'contest', 'contests'), of(found.facts, 'citation on people, offices and party totals', 'citations on people, offices and party totals'),
    of(found.maps, 'map', 'maps'), of(found.statistics, 'statistic', 'statistics'),
    ...(found.counts ?? []).map((c) => `${n(c.n)} ${c.what}`), of(found.records, 'listed record', 'listed records'),
  ].filter(Boolean);
  if (words.length) return words.join('; ');
  return why ?? (state === 'no-rule' ? 'no rule to look for it by' : 'nowhere');
}

/**
 * A suggested use of a source, best first in the file (unused.json, beside the holdings list and as
 * private as it). `skip` says why it is not to be offered: waiting for a publish, or no use for it.
 * @typedef {{ id: string, use: string, size: string, needs: string, skip?: string }} Suggestion
 */
/** `shown`: the sources offered in each month, by YYYY-MM. @typedef {{ suggestions: Suggestion[], shown: Record<string, string[]> }} Unused */

/** The rights under which a source may be used on the site at all. */
const USABLE = new Set(['public', 'facts-only']);

/**
 * The month's unused sources to look at, with a use for each: held, free to use, found nowhere on
 * the site (or only listed) and not blocked by rights or an outside body. The ones offered longest
 * ago, or never, come first, then the better suggestions, so the list goes round. A month already
 * chosen is answered as it was, less what has come into use since.
 * @param {{ sources: Source[], uses: SourceUse[], unused: Unused, month: string, many?: number }} from
 * @returns {{ id: string, use: string, size: string, needs: string }[]}
 */
export function unusedPicks({ sources, uses, unused, month, many = 5 }) {
  const stateOf = new Map(uses.map((u) => [u.id, u.state]));
  /** @type {Map<string, string>} */
  const lastShown = new Map();
  for (const m of Object.keys(unused.shown).sort()) if (m < month) for (const id of unused.shown[m] ?? []) lastShown.set(id, m);
  const rank = new Map(unused.suggestions.map((s, i) => [s.id, i]));
  const bySuggestion = new Map(unused.suggestions.map((s) => [s.id, s]));
  const able = sources.filter((s) => {
    const state = stateOf.get(s.id);
    const blocked = s.blockedBy?.who === 'rights' || s.blockedBy?.who === 'outside';
    return (state === 'nowhere' || state === 'listed') && USABLE.has(s.rights.class) && s.stage.reached !== 'not-held'
      && s.replaceable !== 'not-held' && !blocked && !bySuggestion.get(s.id)?.skip;
  });
  const already = unused.shown[month];
  const order = (/** @type {Source} */ s) => rank.get(s.id) ?? Infinity;
  const chosen = already
    ? already.flatMap((id) => able.find((s) => s.id === id) ?? [])
    : able.sort((a, b) => (lastShown.get(a.id) ?? '').localeCompare(lastShown.get(b.id) ?? '') || order(a) - order(b) || a.id.localeCompare(b.id)).slice(0, many);
  return chosen.map((s) => {
    const { use, size, needs } = bySuggestion.get(s.id) ?? { use: 'No use suggested yet', size: '?', needs: s.upkeep.nextStep };
    return { id: s.id, use, size, needs };
  });
}
