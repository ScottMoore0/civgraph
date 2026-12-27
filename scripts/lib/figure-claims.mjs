// @ts-check
/**
 * What each layer of a contest's record proves about where its figures came from, as claims for
 * packages/core/src/figure-sources.mjs. For contests from before 25 Dec 2026, whose files do not say.
 *
 * It takes a source only where the record itself names it for that figure: the file says so
 * (`figureSources`); the file names one source and its note names no other; a count file or an
 * overlay read from a named book; a correction that names one source, or quotes the figure from one
 * of several. An address recorded at import is not proof: nobody recorded which figures came from it.
 * Where a correction changed a figure and does not say from which source, the figure is left unsaid.
 *
 * Pure. The layers are in the order the election manifest lays them (scripts/build/election-manifest).
 */
import { figuresHeld, operationFigures, ownCitations, pollFigure } from '@civgraph/core/figure-sources.mjs';
import { sameFigure } from '@civgraph/intake/disagreement-rule.mjs';
import { entriesOf } from './correction-disagreements.mjs';

/** A citation as a layer names it; matched to the contest's own list of sources by citationAt. @typedef {{ title?: string | null | undefined, url?: string | null | undefined, publisher?: string | null | undefined }} Named */
/** @typedef {{ figures: string[], from: Named | null, fill?: boolean }} Claim */
/** @typedef {Record<string, any>} Json  a record of a data file whose shape each reader below states */
/** @typedef {import('./correction-disagreements.mjs').FixRecord} FixRecord */

/** Works a note can name. Party names are left out: "Independent", "Unionist" and "Nationalist" are also newspapers' names. */
const WORKS = /\b(?:Whig|News-?Letter|BNL|Telegraph|Herald|Times|Mail|Journal|Sentinel|Reporter|Chronicle|Star|Press|Standard|Observer|Recorder|Constitution|Irish News|Examiner|Spectator|Leader|Argus|Gazette|Wikipedia|ElectionsIreland|IrelandElection|ARK|Walker|Gallagher|Elliott|Oireachtas|Department|Electoral Office|History of Parliament|Thom|Hansard|Boothroyd|Whyte|(?:an)?other (?:source|paper|newspaper|report))\b/gi;
/** A day, but not one of the days the citations themselves were worked on. */
const DAY = /\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b(?! 202[5-9])/gi;
/** The source was read against figures already held, not for them. */
const READ_AGAINST = /\bagrees? with the figures|\bfiled here|\bcompared with (?:the|our|ours)\b/i;
const letters = (/** @type {string} */ s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Whether a note names a work, or another day's issue, that the citation is not.
 * @param {string} note @param {Named} source @param {{ days?: boolean }} [options]
 */
export function namesAnother(note, source, { days = false } = {}) {
  const own = `${source.title ?? ''} ${source.publisher ?? ''}`;
  const works = letters(own);
  if ([...note.matchAll(WORKS)].some(([work]) => !works.includes(letters(work)))) return true;
  if (!days) return false;
  const day = (/** @type {RegExpMatchArray} */ m) => `${Number(m[1])} ${String(m[2]).toLowerCase()}`;
  const ownDays = new Set([...own.matchAll(DAY)].map(day));
  return [...note.matchAll(DAY)].some((m) => !ownDays.has(day(m)));
}

const LABELS_READ = /\blabels?\b|\bpart(?:y|ies)\b|\b(?:every|all) (?:name and )?figures?\b/i;
const FIGURES_READ = /\bfigures?\b|\bvotes?\b|\bvalid poll\b|\bcounts?\b|\belectors\b|\btranscri/i;
const WALKER_1801 = /^read from Walker's printed page\b/;

/**
 * What the contest file itself says.
 * @param {Json} doc the contest file
 * @param {{ walker1801: Named | null, reviewedVotes: Set<string> }} context the volume the 1801-31 import was read from, and the candidates whose votes were settled between it and another work
 * @returns {{ claims: Claim[], why: string }} why: the kind of proof, or what is missing
 */
export function fileClaims(doc, { walker1801, reviewedVotes }) {
  const own = ownCitations(doc);
  if (doc['figureSources']) {
    // Checked by the intake and by the figure-sources check, so each number has its citation.
    return { claims: Object.entries(doc['figureSources']).map(([figure, n]) => ({ figures: [figure], from: own[Number(n) - 1] ?? null })), why: 'said in the file' };
  }
  if (walker1801 && WALKER_1801.test(String(doc['checked'] ?? ''))) {
    const rows = /** @type {Json[]} */ (doc['Constituency']?.countGroup ?? []);
    const settled = rows.some((r) => reviewedVotes.has(r['candidateName']));
    return { claims: [{ figures: ['all'], from: walker1801 }, ...(settled ? [{ figures: ['votes'], from: null }] : [])], why: "read from Walker's page" };
  }
  const source = doc['source'];
  if (!source?.title) return { claims: [], why: own.length ? 'only an address or list recorded at import' : 'the file names no source' };
  // The same work twice (source and sources; source and its own page's address) is one source.
  const host = (/** @type {unknown} */ url) => /^https?:\/\/(?:www\.)?([^/]+)/.exec(String(url ?? ''))?.[1];
  const others = own.slice(1).filter((s) => !(s.publisher && s.publisher === source.publisher) && !(host(s.url) && (host(s.url) === host(source.url) || letters(source.publisher ?? '').includes(letters(String(host(s.url)))))));
  if (others.length) return { claims: [], why: 'the file names several sources' };
  if (!String(source.check ?? '').trim()) return { claims: [], why: 'the file does not say what was read from its source' };
  if (READ_AGAINST.test(source.check)) return { claims: [], why: 'its source was read against figures already held' };
  // The days in the other notes are those of the election; in the check they are a newspaper's.
  const notes = [doc['note'], doc['sourceNote'], doc['countSourceNote'], doc['electorateSource'], doc['electorateNote'], doc['correctionNote']].filter((n) => typeof n === 'string').join(' ');
  if (namesAnother(source.check, source, { days: true }) || namesAnother(notes, source)) return { claims: [], why: "the file's notes name another source" };
  // The check says what was read: a list of names proves no party label, and no figure.
  /** @type {string[]} */
  const unread = [];
  const inferred = /** @type {Json[]} */ ([...(doc['Constituency']?.countGroup ?? []), ...(doc['candidates'] ?? [])]).some((r) => r['partyInferred'] || r['partyBasis']);
  if (inferred || !LABELS_READ.test(source.check)) unread.push('party');
  if (!FIGURES_READ.test(source.check)) unread.push('votes', 'counts', 'electorate', 'totalPoll', 'validPoll', 'spoiled', 'quota');
  const held = figuresHeld(doc);
  const unproved = unread.filter((f) => held.has(/** @type {import('@civgraph/core/figure-sources.mjs').Figure} */ (f)));
  return { claims: [{ figures: ['all'], from: source }, ...(unproved.length ? [{ figures: unproved, from: null }] : [])], why: unproved.length ? 'one source, for what its check says was read' : 'one source' };
}

/** What a count file laid over the contest gives. @param {Json} counts @returns {Claim[]} */
export function countClaims(counts) {
  if (!Array.isArray(counts['candidates']) || Number(counts['numCounts'] || 0) < 2) return [];
  const figures = Object.entries(counts['meta'] ?? {}).flatMap(([field, value]) => (value === null ? [] : pollFigure(field) ?? []));
  const elected = counts['candidates'].some((c) => Number(c.electedAt || 0) > 0) ? ['elected'] : [];
  return [{ figures: ['votes', 'counts', ...elected, ...figures], from: { title: counts['pageTitle'], url: counts['pageUrl'], publisher: counts['source'] } }];
}

/** The claims the overlays of reviewed figures make, by contest file, in the order the manifest lays them. @param {(name: string) => Json | null} read a file of data/elections/corrections @param {(id: string) => Named | null} volume a volume of walker-volumes.json @returns {Map<string, Claim[]>} */
export function overlayClaims(read, volume) {
  /** @type {Map<string, Claim[]>} */
  const out = new Map();
  /** @param {Json} r @param {string[]} figures @param {Named | null | undefined} from @param {boolean} [fill] */
  const add = (r, figures, from, fill = false) => {
    const key = contestFile(r['sourceFile']);
    out.set(key, [...(out.get(key) ?? []), { figures, from: from ?? null, ...(fill ? { fill } : {}) }]);
  };
  const records = (/** @type {string} */ name) => /** @type {Json[]} */ (read(name)?.['records'] ?? []);
  const applied = (/** @type {Json} */ r) => r['status'] === 'applied';
  const fileSource = (/** @type {string} */ name) => { const doc = read(name); return doc?.['provenance']?.source ?? doc?.['source']; };

  for (const r of records('ni-local-valid-poll-corrections.json')) {
    const from = { title: r['source']?.pageTitle, url: r['source']?.pageUrl };
    add(r, ['validPoll', ...(r['spoilt'] == null ? [] : ['spoiled'])], from);
    add(r, ['totalPoll'], null);
    if (r['electorate'] != null) add(r, ['electorate'], from, true);
  }
  for (const r of records('walker-electorate-review.json')) if (applied(r)) add(r, ['electorate'], r['source']);
  for (const r of records('walker-pre1918-electorates.json')) if (!r['heldAgrees']) add(r, ['electorate'], r['source'] ?? fileSource('walker-pre1918-electorates.json'), true);
  for (const r of records('gallagher-dail-electorates.json')) {
    if (r['decision'] === 'gallagher' || r['status'] === 'fill') add(r, ['electorate'], volume('gallagher-1922-44'), r['decision'] !== 'gallagher');
  }
  for (const r of records('dail-electorates-1948-89.json')) {
    if (r['status'] === 'replace' || r['status'] === 'fill') add(r, ['electorate'], volume(r['volume']), r['status'] === 'fill');
    if (r['status'] !== 'kept' && r['totalPoll'] != null && r['spoilt'] != null) add(r, ['totalPoll', 'spoiled'], volume(r['volume']));
  }
  for (const r of records('wikipedia-electorates.json')) add(r, ['electorate'], r['source'], true);
  for (const r of records('elliott-stormont-electorates.json')) add(r, ['electorate'], volume('elliott-1921-72'), true);
  for (const r of records('walker-1973-electorates.json')) if (applied(r)) add(r, ['electorate'], volume('ihs-walker-1973'), r['replaces'] == null);
  for (const r of records('walker-seat-corrections.json')) if (applied(r)) { add(r, ['seats'], fileSource('walker-seat-corrections.json')); add(r, ['elected'], null); }
  for (const r of records('walker-party-corrections.json')) if (applied(r)) add(r, [`party@${r['candidate']}`], fileSource('walker-party-corrections.json'));
  for (const r of records('walker-1832-1880-figure-corrections.json')) {
    if (applied(r)) add(r, [r['field'] === 'votes' ? `votes@${r['candidate']}` : r['field']], fileSource('walker-1832-1880-figure-corrections.json'));
  }
  return out;
}

const contestFile = (/** @type {unknown} */ file) => String(file ?? '').replace(/\\/g, '/').replace('data/elections-source/data/elections/', '');

/** Whether an operation is on the contest file's own fields, which a count file then covers. @param {Json} op */
const onTheFile = (op) => op['op'] === 'replaceCandidates' || (op['op'] === 'set' && (String(op['path']).startsWith('meta.') || op['path'] === 'seats'));

/** The figures a log field names: "party of Olive Craig", "valid poll". @param {string} field */
function loggedFigure(field) {
  const [, what, name] = /^(party|first preferences) of (.+)$/.exec(field) ?? [];
  if (name) return `${what === 'party' ? 'party' : 'votes'}@${name}`;
  return /** @type {Record<string, string>} */ ({ electorate: 'electorate', 'valid poll': 'validPoll', 'total poll': 'totalPoll', 'rejected papers': 'spoiled', quota: 'quota', seats: 'seats' })[field] ?? null;
}

/**
 * What a source-checked fix proves: everything it sets, where it names one source and its reason
 * no other; otherwise only the figures it quotes from one of its sources.
 * @param {FixRecord & Json} record
 * @param {unknown} imported the contest file
 * @param {(a: string, b: string) => boolean} sameParty whether a label a citation quotes is the party the record gives
 * @returns {{ file: Claim[], rows: Claim[], why: string }} the claims on the file's own fields, and the rest
 */
export function fixClaims(record, imported, sameParty) {
  const cited = [record.source, ...(record.additionalSources ?? [])].filter((s) => s?.title);
  const said = record['figureSources'];
  const one = record.source?.title && cited.length === 1 && !namesAnother(String(record.reason ?? ''), /** @type {Named} */ (record.source));
  /** @type {Claim[]} */
  const file = [];
  /** @type {Claim[]} */
  const rows = [];
  for (const op of record.operations ?? []) {
    const figures = operationFigures(op);
    // One row known only by its id: the figure is one candidate's, and nothing here says whose.
    const oneRow = op.op === 'candidateById' && figures.some((f) => !f.includes('@'));
    if (figures.length) (onTheFile(op) ? file : rows).push({ figures, from: one && !oneRow ? record.source ?? null : null });
    // The new rows carry names, parties and winners too, which the record does not say the source gave.
    if (op.op === 'replaceCountRows') rows.push({ figures: ['candidates', 'party', 'elected'], from: null });
  }
  if (said) {
    rows.push(...Object.entries(said).map(([figure, n]) => ({ figures: [figure], from: cited[Number(n) - 1] ?? null })));
    return { file, rows, why: 'said in the correction' };
  }
  if (one) return { file, rows, why: 'one source' };
  if (!cited.length) return { file, rows, why: 'the correction names no source' };
  let quoted = 0;
  for (const d of entriesOf(record, { file: '', imported, rowOf: () => null, sameParty, date: '' })) {
    const figure = loggedFigure(d.field);
    // `note` marks a value credited by the file's definition, not quoted from the source.
    const at = d.values.findIndex((v, i) => i < cited.length && v.value !== null && sameFigure(v.value, d.choice) && !/what it prints is not quoted/.test(v.note ?? ''));
    if (figure === null || at < 0) continue;
    quoted += 1;
    rows.push({ figures: [figure], from: cited[at] ?? null });
  }
  return { file, rows, why: quoted ? 'some figures quoted from one of several sources' : 'the correction names several sources' };
}

/** The electorate the 1801-32 import took from the History of Parliament. @param {Json} citation @returns {Claim[]} */
export const hopClaims = (citation) => ((citation['supplies'] ?? []).some((/** @type {string} */ s) => /^the (?:estimated )?electorate(?: \(|$)/.test(s)) ? [{ figures: ['electorate'], from: { title: citation['title'], url: citation['url'] } }] : []);

const page = (/** @type {unknown} */ url) => String(url ?? '').replace(/#.*$/, '');

/** Where a citation is in a contest's sources, counted from 1, or null. @param {Named[]} sources @param {Named | null} from @returns {number | null} */
export function citationAt(sources, from) {
  if (!from) return null;
  const tests = [
    (/** @type {Named} */ s) => Boolean(from.url) && s.url === from.url,
    (/** @type {Named} */ s) => Boolean(from.title) && s.title === from.title && (!from.url || !s.url),
    (/** @type {Named} */ s) => Boolean(from.url) && page(s.url) === page(from.url),
  ];
  for (const test of tests) {
    const at = sources.findIndex(test);
    if (at >= 0) return at + 1;
  }
  return null;
}
