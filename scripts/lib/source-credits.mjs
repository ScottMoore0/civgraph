// @ts-check
/**
 * Every source credit on the site, one by one, as source-index.mjs ties them to the holdings list:
 * the citations of contests, corrections, offices and people, each part of a map's credits, the
 * source of each statistic and the sources listed in Browse. It only reads one checkout's data files
 * and its last records build. source-use-site.mjs reads the same places for "used on the site".
 */
import path from 'node:path';
import { dataFiles, isObject, statisticsIn } from './source-use-site.mjs';

/** @typedef {import('@civgraph/storage/node').RecordStore} RecordStore */
/** @typedef {'citations' | 'corrections' | 'offices' | 'people' | 'maps' | 'statistics' | 'records'} CreditKind */
/**
 * One credit. `id` is what it is on: a contest, a tenure, a person, a map, a statistic or a listed
 * source. `part` says which of the thing's credits it is, where that matters. `text` is what the
 * rules are tried on: address, archived address, author, title and publisher. `of` is for a credit
 * that may name no source of its own: the thing whose other credits then answer for it (`maps:` and
 * a map's id, or `contests:` and the body and date of an election).
 * @typedef {{ kind: CreditKind, id: string, part?: string, text: string, of?: string }} Credit
 */

/** The kinds of credit, in the order they are reported. */
export const CREDIT_KINDS = /** @type {readonly CreditKind[]} */ (['citations', 'corrections', 'offices', 'people', 'maps', 'statistics', 'records']);

const words = (/** @type {unknown[]} */ ...parts) => parts.flat().filter((p) => (typeof p === 'string' && p) || typeof p === 'number').join(' ');

/** The words of a citation-like object, or '' when it names nothing. @param {Record<string, unknown>} v */
const textOf = (v) => words(v['url'], v['pageUrl'], v['archiveUrl'], v['author'], v['authors'], v['title'], v['pageTitle'], v['cite'], v['citation'], v['publisher']);
const NAMES_SOURCE = ['title', 'pageTitle', 'url', 'pageUrl', 'cite', 'citation'];

/** A contest's key from the file its rows came from. @param {string} file */
const contestOf = (file) => file.replace(/^data\/elections-source\/data\/elections\//, '');

/**
 * A term of office that names its sources in its own list: its title is what the office was called,
 * or a note, and no source. An address of its own is still a credit, and so is the title of a term
 * with no source.
 * @param {Record<string, unknown>} v
 */
const titledTerm = (v) => typeof v['officeId'] === 'string' && Array.isArray(v['citations']) && v['citations'].some((c) => (isObject(c) ? textOf(c) : c))
  && NAMES_SOURCE.every((k) => k === 'title' || !v[k]);

/**
 * Every credit in a data file: an object that names a source by title, address or citation, and a
 * `source` or `volume` given as a key of the file's own list of works. A credit is on the nearest
 * thing above it that has a name: a contest file, a tenure, a person.
 * @param {unknown} value @param {{ kind: CreditKind, id: string, works?: Record<string, string>, notices?: Set<string> }} at
 * @param {Credit[]} into
 */
export function creditsIn(value, at, into) {
  if (Array.isArray(value)) { for (const v of value) creditsIn(v, at, into); return; }
  if (!isObject(value)) return;
  const file = value['sourceFile'];
  const here = typeof file === 'string' ? { ...at, id: contestOf(file) } : typeof value['personId'] === 'string' && typeof value['id'] === 'string' ? { ...at, id: value['id'] } : at;
  const holds = ['holders', 'tenures', 'institutions', 'offices', 'records', 'people'].some((k) => value[k] !== undefined);
  if (!holds && !titledTerm(value) && NAMES_SOURCE.some((k) => typeof value[k] === 'string' && value[k])) into.push({ kind: here.kind, id: here.id, text: textOf(value) });
  for (const key of ['source', 'volume']) {
    const work = value[key];
    if (typeof work === 'string' && /\D/.test(work)) into.push({ kind: here.kind, id: here.id, text: here.works?.[work] ?? work });
  }
  // a term may give a source as a key of the file's own notices, which are credits themselves; a key that is not there leads nowhere
  if (typeof value['officeId'] === 'string' && Array.isArray(value['citations'])) {
    for (const key of value['citations']) if (typeof key === 'string' && !here.works?.[key] && !here.notices?.has(key)) into.push({ kind: here.kind, id: here.id, text: key });
  }
  for (const [k, v] of Object.entries(value)) {
    if (k === 'sources' && here.works && at.id === here.id) continue; // the file's list of works: credited where each is used
    creditsIn(v, k === 'tenures' || k === 'people' ? here : named(here, k, value), into);
  }
}

/** Under a list keyed by id (people by person, tenures by tenure) each member is on its key. @param {{ kind: CreditKind, id: string, works?: Record<string, string>, notices?: Set<string> }} at @param {string} key @param {Record<string, unknown>} parent */
const named = (at, key, parent) => (/^(Q?\d+|[a-z-]+:.+:\d{4}.*)$/.test(key) && isObject(parent) ? { ...at, id: key } : at);

/** A file's own list of works by key. @param {unknown} file @returns {Record<string, string>} */
export function worksOf(file) {
  const list = isObject(file) && isObject(file['sources']) ? file['sources'] : {};
  return Object.fromEntries(Object.entries(list).map(([k, v]) => [k, isObject(v) ? textOf(v) : k]));
}

/** The keys of a file's own list of notices. @param {unknown} file @returns {Set<string>} */
export const noticesOf = (file) => new Set(isObject(file) && isObject(file['notices']) ? Object.keys(file['notices']) : []);

/** The parts of a map's credits that may name no source by themselves: who provides it, a file by its format, an order by its maker. */
const LEANS = new Set(['provider', 'sourceDownloads', 'osniDownloads', 'boundaryOrders']);
/** A reference that is only a file or a second copy of the data: its address names a host, not a source. */
const ONLY_A_FILE = /\barcgis\.com\/|\bmirror\b/i;

/** The part that stands for the map itself: only a rule on map ids is tried on it, and it is no credit where none fits. */
export const WHOLE_MAP = 'map';

/** The separate credits of a map. A licence statement names no source and is not one. @param {Record<string, unknown>} map @returns {Credit[]} */
export function mapCredits(map) {
  const id = String(map['id']);
  /** @type {Credit[]} */
  const out = [];
  const add = (/** @type {string} */ part, /** @type {string} */ text) => { if (text) out.push({ kind: 'maps', id, part, text, ...(LEANS.has(part) || ONLY_A_FILE.test(text) ? { of: `maps:${id}` } : {}) }); };
  out.push({ kind: 'maps', id, part: WHOLE_MAP, text: JSON.stringify({ id, provider: map['provider'] }) });
  for (const p of [map['provider']].flat()) add('provider', words(p));
  for (const part of ['references', 'sourceDownloads', 'osniDownloads']) {
    for (const r of [map[part] ?? []].flat()) if (isObject(r)) add(part, words(r['url'], r['file'], r['label'], part === 'references' ? r['note'] : ''));
  }
  for (const c of [map['sourceCredits'] ?? []].flat()) add('sourceCredits', isObject(c) ? words(c['url'], c['label'], c['name'], c['title']) : words(c));
  const said = words(map['attribution']);
  if (said && !isLicenceStatement(said)) add('attribution', said);
  if (map['boundaryOrders']) add('boundaryOrders', 'boundary orders made by the Local Government Board');
  return out;
}

/** Whether an attribution only says what licence the data is under. @param {string} text */
export const isLicenceStatement = (text) => text.split(/(?<=\.)\s+(?=[A-Z])/).every((s) => /^Contains (Irish Public Sector Data|public sector information) licensed under|^Released under an? /i.test(s));

/** @param {unknown} file @param {string} name @returns {Credit[]} */
export function statisticCredits(file, name) {
  return statisticsIn(file, name).flatMap(({ id, text }) => {
    const e = /** @type {Record<string, unknown>} */ (JSON.parse(text));
    /** @type {Credit[]} */
    const out = [];
    const add = (/** @type {string} */ part, /** @type {unknown} */ v) => {
      const said = isObject(v) ? words(v['url'], v['label'], v['title'], v['publisher']) : words(v);
      if (said) out.push({ kind: 'statistics', id: id.split('#')[1] ?? id, part, text: said });
    };
    for (const s of [e['source']].flat()) add('source', s);
    if (!e['source']) add('provider', e['provider']);
    for (const r of [e['references'] ?? []].flat()) add('references', r);
    return out;
  });
}

/** What a listing in Browse is a file of, where it is Civgraph's own file of an election or a map. @param {string} id */
export function listedFileOf(id) {
  const [, what, name] = /^(election|map)-source:(.+)$/.exec(id) ?? [];
  if (!name) return undefined;
  return what === 'map' ? `maps:${name}` : `contests:${name.replace(/^local-government-.+?(?=__)/, 'local-government').replace('__', '/')}`;
}

/**
 * Every credit on the site.
 * @param {string} root the checkout whose files are read
 * @param {RecordStore} store its last records build
 * @returns {Promise<Credit[]>}
 */
export async function readCredits(root, store) {
  const { read, files } = dataFiles(root);
  /** @type {Credit[]} */
  const out = [];
  for (const r of await store.all('SELECT subject_key, url, archive_url, title, publisher, origin FROM citations ORDER BY subject_key, ord')) {
    out.push({ kind: r['origin'] === 'correction' ? 'corrections' : 'citations', id: String(r['subject_key']), text: words(r['url'], r['archive_url'], r['title'], r['publisher']) });
  }
  const fromFiles = (/** @type {CreditKind} */ kind, /** @type {string[]} */ rels) => {
    for (const rel of rels.flatMap(files)) { const f = read(rel); creditsIn(f, { kind, id: path.posix.basename(rel, '.json'), works: worksOf(f), notices: noticesOf(f) }, out); }
  };
  fromFiles('corrections', ['data/elections/corrections']);
  fromFiles('offices', ['data/offices/offices.json', 'data/offices/tenures', 'data/elections/party-totals', 'data/database/division-citations.json']);
  fromFiles('people', ['data/facts', 'data/elections/persons/reference-names.json']);
  const works = Object.assign({}, ...files('data/elections/persons').filter((f) => /\/reference-/.test(f)).map((f) => worksOf(read(f))));
  for (const r of await store.all('SELECT person_id, value FROM person_facts ORDER BY person_id, kind, ord')) creditsIn(JSON.parse(String(r['value'])), { kind: 'people', id: String(r['person_id']), works }, out);
  const catalogue = read('data/database/maps.json');
  const maps = /** @type {Record<string, unknown>[]} */ (isObject(catalogue) && Array.isArray(catalogue['maps']) ? catalogue['maps'] : []);
  for (const m of maps) if (!m['hidden'] && !m['retired'] && !m['replacedBy']) out.push(...mapCredits(m));
  for (const f of files('data/database/data-entries')) out.push(...statisticCredits(read(f), f));
  for (const r of await store.all("SELECT id, provider, category, title, json_extract(card, '$.url') AS url FROM sources ORDER BY slug")) {
    const of = listedFileOf(String(r['id']));
    out.push({ kind: 'records', id: String(r['id']), ...(of ? { of } : {}), text: [r['id'], r['provider'], r['category'], r['title'], r['url'] ?? ''].join('|') });
  }
  return out;
}
