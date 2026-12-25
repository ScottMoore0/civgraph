// @ts-check
/**
 * One source on the private holdings page, in words: its thread (its names elsewhere, how it came,
 * each move, its error rate, where the site uses it, what it disagrees with), then where its copies
 * are and the rest of its row. Pure; the lists above
 * it are holdings-desk.mjs, and scripts/build/holdings-page.mjs draws both.
 *
 * Two things another part of the pipeline makes are shown where they are there and left out where
 * they are not: the row's `disclosure`, and the central index of credits (INDEX_FILE).
 */
import { countNoun, dateText, numberText } from '@civgraph/core/format.js';

/** @typedef {import('./holdings.mjs').Source} Source */
/** @typedef {import('./second-copies.mjs').SecondCopy} SecondCopy */
/** @typedef {import('./holdings-desk.mjs').UsedRow} UsedRow */
/** @typedef {import('@civgraph/intake/disagreement-rule.mjs').Disagreement} Disagreement */
/** The part of the index read here: for each source, what of each kind rests on it. @typedef {{ sources: Record<string, Record<string, { credits: number, on: string[] }>> }} CreditIndex */
/** A label and its lines. @typedef {[string, string[]]} Line */

/** The central index of credits, beside the holdings list. */
export const INDEX_FILE = 'index.json';

/** The index as it was read, or null where it is not one. @param {unknown} value @returns {CreditIndex | null} */
export function creditIndex(value) {
  const sources = value && typeof value === 'object' ? /** @type {{ sources?: unknown }} */ (value).sources : null;
  if (!sources || typeof sources !== 'object' || Array.isArray(sources)) return null;
  const fits = Object.values(sources).every((kinds) => kinds && typeof kinds === 'object' && Object.values(kinds).every((r) => r && typeof r.credits === 'number' && Array.isArray(r.on)));
  return fits ? /** @type {CreditIndex} */ (value) : null;
}

/** How far a source has got. @type {Readonly<Record<string, string>>} */
export const STAGE_WORDS = Object.freeze({
  'not-held': 'Not held', raw: 'Downloaded', stored: 'Safely stored', extracted: 'Information taken out', cleaned: 'Tidied', checked: 'Checked', live: 'On the site', unknown: 'Not known',
});
/** @type {Readonly<Record<string, string>>} */
export const RIGHTS_WORDS = Object.freeze({ public: 'Can be shown', 'facts-only': 'Facts only', 'never-public': 'Never public', personal: 'Personal', unknown: 'Rights not known' });
/** @type {Readonly<Record<string, string>>} */
export const STORE_WORDS = Object.freeze({ C: 'Drive C', D: 'Drive D', E: 'Drive E', F: 'Drive F', H: 'Drive H', 'google-drive': 'Google Drive', r2: 'Cloudflare', github: 'GitHub', 'internet-archive': 'Internet Archive', d1: 'Site database', nowhere: 'Nowhere' });
/** The row's other short answers. @type {Readonly<Record<string, Readonly<Record<string, string>>>>} */
const ANSWERS = Object.freeze({
  hosting: { hosted: 'Hosted by Civgraph', linked: 'Linked to only', private: 'Not public', unknown: 'Not known' },
  again: { yes: 'Yes', part: 'Only some of it', no: 'No', unknown: 'Not known', 'not-held': 'Not held' },
  copy: { yes: 'Yes', part: 'Of some of it', no: 'No', 'not-held': 'Not held' },
  much: { none: 'none', part: 'some', all: 'all', unknown: 'not known', 'not-applicable': 'does not apply' },
  role: { derived: 'made from it' },
});
const say = (/** @type {string} */ kind, /** @type {string} */ value) => ANSWERS[kind]?.[value] ?? value;
/** @type {Readonly<Record<string, string>>} */
const MOVED_BY = Object.freeze({ owner: 'by you', session: 'in a work session', publish: 'by a publish', 'copy-tool': 'by the copying program' });
const NAMED = /** @type {const} */ ([['leads', 'in the list of leads'], ['plugins', 'in the import programs'], ['batches', 'in import batches'], ['datasets', 'in the data index']]);
/** @type {Readonly<Record<string, string>>} */
const KINDS = Object.freeze({ citations: 'contests', corrections: 'corrections', offices: 'offices', people: 'people', maps: 'maps', statistics: 'statistics', records: 'Browse records' });

/** @param {UsedRow | undefined} use @returns {string[]} */
function useLines(use) {
  if (!use) return ['Not worked out yet.'];
  const first = {
    used: `Used: ${use.words}.`, listed: `Only listed: ${use.words}.`, nowhere: 'Not found on the site.',
    'nothing-to-find': `Nothing to look for: ${use.words}.`, 'no-rule': 'We have no way to look for it yet.',
  }[use.state];
  return [first.replace(/\.\.$/, '.'), ...(use.examples.length ? [`For example: ${use.examples.map((e) => e.replace(/^\w+: /, '').replace(/\.json$/, '')).join('; ')}`] : []), ...(use.differs ? [`Does not match the list: ${use.differs}.`] : [])];
}

/** The row's `disclosure`: whether we may say we hold it. @type {Readonly<Record<string, string>>} */
const MAY_SAY = Object.freeze({ named: 'Yes', 'cite-only': 'No. It may be cited, but not said to be held', never: 'No. It is never mentioned' });

/** A size as a person reads it. @param {number | null} bytes */
function sizeText(bytes) {
  if (bytes === null) return 'size unknown';
  const [n, unit] = bytes >= 1e9 ? [bytes / 1e9, 'GB'] : bytes >= 1e6 ? [bytes / 1e6, 'MB'] : [Math.ceil(bytes / 1e3), 'kB'];
  return `${numberText(Math.round(Number(n) * 10) / 10)} ${unit}`;
}

/** @param {Source} s @param {SecondCopy | undefined} copy @returns {Line[]} */
function copyLines(s, copy) {
  const status = copy?.status ?? '';
  const places = s.locations.map((l) => {
    const facts = [say('role', l.role), l.files === null ? 'files not counted' : `${numberText(l.files)} ${l.files === 1 ? 'file' : 'files'}`, sizeText(l.bytes), ...(l.measured ? [`counted ${dateText(l.measured)}`] : []), ...(l.verified ? [`matched ${dateText(l.verified)}`] : [])];
    return `${STORE_WORDS[l.store] ?? l.store}: ${l.path} (${facts.join(', ')})${l.note ? `. ${l.note}` : ''}`;
  });
  return [
    ['Copies', places],
    ['Second copy', status ? [say('copy', status)] : []],
    ['Copies last matched', status === 'yes' || status === 'part' ? [copy?.lastMatched ? dateText(copy.lastMatched) : 'Not recorded'] : []],
    ['Only one copy of', copy?.single ?? []],
    ['Can be downloaded again', [say('again', s.replaceable)]],
  ];
}

/** What the row itself says. @param {Source} s @returns {Line[]} */
const rowLines = (s) => [
  ['What we have', [s.completeness.held]],
  ['What exists', [s.completeness.exists]],
  ['Gaps', [s.completeness.gaps]],
  ['Progress', [s.stage.amounts, `Taken out: ${say('much', s.stage.extracted)}. On the site: ${say('much', s.stage.live)}.`]],
  ['Publisher', [s.publisher]],
  ['Address', [s.url ?? '']],
  ['Rights', [s.rights.terms]],
  ['Your decisions', s.rights.decisions.map((d) => `${dateText(d.date)}: ${d.text}`)],
  ['Public or not', [say('hosting', s.hosting)]],
  ['Public source list', [s.public ? 'Listed' : s.coveredBy ? `Under ${s.coveredBy}` : 'Not listed']],
  ['Last looked at', [`${s.upkeep.lastChecked === 'unknown' ? 'No date' : dateText(s.upkeep.lastChecked)}: ${s.upkeep.how}`]],
  ['Scripts', s.stage.scripts],
  ['Feeds', s.stage.feeds],
  ['Notes', [s.notes ?? '']],
  ['Its name in the list', [s.id]],
];

/**
 * @param {Source} source
 * @param {{ copy?: SecondCopy | undefined, used?: UsedRow | undefined, named?: Disagreement[] | null, index?: CreditIndex | null }} beside
 *   `named`: the disagreements that name it, null where there is no log
 * @returns {Line[]} only the lines that have something to say
 */
export function threadOf(source, { copy, used, named = null, index = null }) {
  const { download: d, quality: q } = source;
  const { disclosure } = /** @type {{ disclosure?: string }} */ (source);
  const open = (named ?? []).filter((x) => x.state !== 'settled').length;
  const credits = Object.entries(index?.sources[source.id] ?? {}).map(([kind, r]) => `${countNoun(r.credits, 'credit')} on ${numberText(r.on.length)} ${KINDS[kind] ?? kind}`);
  /** @type {Line[]} */
  const lines = [
    ['Next step', [source.upkeep.nextStep]],
    ['Names elsewhere', NAMED.flatMap(([kind, where]) => (source.aka?.[kind]?.length ? [`${source.aka[kind].join(', ')} (${where})`] : []))],
    ['May we say we hold it', disclosure ? [MAY_SAY[disclosure] ?? disclosure] : []],
    ['Downloaded', d ? [`${dateText(d.date)}, from ${d.from}`, `Licence as read on ${dateText(d.licenceRead)}: ${d.licence}`, `List of files: ${d.manifest}`, ...(d.note ? [d.note] : [])] : []],
    ['History', source.history?.length ? source.history.map((m) => `${dateText(m.date)}: ${STAGE_WORDS[m.stage] ?? m.stage}, ${MOVED_BY[m.by] ?? m.by}. Proof: ${m.proof}`) : ['No dated moves recorded.']],
    ['Error rate', q ? [`${countNoun(q.errors, 'error')} in ${numberText(q.sample)} checked (${numberText(Math.round((q.errors / q.sample) * 1000) / 10)}%), ${dateText(q.date)}. ${q.how}`] : ['Not measured.']],
    ['Where the site uses it', [...useLines(used), ...credits]],
    ['Disagreements', named ? [named.length ? `${numberText(open)} open, ${numberText(named.length - open)} settled` : 'None recorded.'] : ['The disagreements file is not here.']],
    ...copyLines(source, copy),
    ...rowLines(source),
  ];
  return lines.flatMap(([label, values]) => { const said = values.filter(Boolean); return said.length ? [/** @type {Line} */ ([label, said])] : []; });
}

/**
 * Every source's thread, by id.
 * @param {{ sources: Source[], copies?: ReadonlyMap<string, SecondCopy>, used: { sources: UsedRow[] } | null, log: Disagreement[] | null, index?: CreditIndex | null }} from
 * @returns {Record<string, Line[]>}
 */
export function threadsOf({ sources, copies, used, log, index = null }) {
  const uses = new Map((used?.sources ?? []).map((u) => [u.id, u]));
  /** @type {Map<string, Disagreement[]>} */
  const named = new Map();
  for (const d of log ?? []) for (const id of new Set(d.values.map((v) => v.source))) if (id) named.set(id, [...(named.get(id) ?? []), d]);
  return Object.fromEntries(sources.map((s) => [s.id, threadOf(s, { copy: copies?.get(s.id), used: uses.get(s.id), named: log && (named.get(s.id) ?? []), index })]));
}
