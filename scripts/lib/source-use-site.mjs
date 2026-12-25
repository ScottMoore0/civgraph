// @ts-check
/**
 * What the site publishes, as source-use.mjs reads it: the last records build, the map catalogue,
 * the office and person files and the statistics of one checkout. It only reads.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, recordPaths } from '@civgraph/config/node';

/** @typedef {import('./source-use.mjs').Site} Site */
/** @typedef {import('./source-use.mjs').Published} Published */
/** @typedef {import('@civgraph/storage/node').RecordStore} RecordStore */

/** The fields of a map that name where it came from. */
const MAP_FIELDS = ['id', 'provider', 'references', 'sourceDownloads', 'sourceCredits', 'attribution', 'boundaryOrders', 'osniDownloads', 'files', 'licenceNote', 'dataNote', 'description', 'name'];
/** Where people, offices and party totals keep their citations, besides the records build. */
const FACT_FILES = ['data/offices', 'data/facts', 'data/elections/party-totals', 'data/database/division-citations.json', ...['dates', 'names', 'occupations', 'offices', 'relations'].map((k) => `data/elections/persons/reference-${k}.json`)];

/** @param {unknown} v @returns {v is Record<string, unknown>} */
export const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const words = (/** @type {unknown[]} */ ...parts) => parts.filter((p) => typeof p === 'string' && p).join(' ');

/** Every citation in a file: an object with a title, an address or a `cite` that is not itself an office or a list of holders. @param {unknown} value @param {string} id @param {Published[]} into */
export function citationsIn(value, id, into) {
  if (Array.isArray(value)) { for (const v of value) citationsIn(v, id, into); return; }
  if (!isObject(value)) return;
  if ((value['title'] || value['url'] || value['cite']) && !value['holders'] && !value['tenures']) into.push({ id, text: words(value['url'], value['author'], value['title'], value['cite'], value['publisher']) });
  for (const v of Object.values(value)) citationsIn(v, id, into);
}

/** The maps readers can open. @param {Record<string, unknown>[]} maps @returns {Published[]} */
export const shownMaps = (maps) => maps.filter((m) => !m['hidden'] && !m['retired'] && !m['replacedBy'])
  .map((m) => ({ id: String(m['id']), text: JSON.stringify(Object.fromEntries(MAP_FIELDS.filter((k) => m[k] !== undefined).map((k) => [k, m[k]]))) }));

/** The entries of a statistics file, each whole. @param {unknown} file @param {string} name @returns {Published[]} */
export function statisticsIn(file, name) {
  const entries = /** @type {unknown[]} */ (Array.isArray(file) ? file : isObject(file) ? Object.values(file).find((v) => Array.isArray(v)) ?? [file] : []);
  return entries.map((e, i) => ({ id: `${name}#${isObject(e) && e['id'] !== undefined ? String(e['id']) : i}`, text: JSON.stringify(e) }));
}

/** Where the records build of a checkout is: the same place as in this one, unless CIVGRAPH_RECORDS_DB names one elsewhere. @param {string} root */
export function recordsBuildOf(root) {
  const here = recordPaths().RECORDS_DB;
  const inside = path.relative(REPO_ROOT, here);
  return path.isAbsolute(inside) || inside.startsWith('..') ? here : path.join(root, inside);
}

/**
 * The JSON files of a checkout: `files` answers those at or under a path, none where it is not there.
 * @param {string} root
 */
export function dataFiles(root) {
  const read = (/** @type {string} */ rel) => /** @type {unknown} */ (JSON.parse(readFileSync(path.join(root, rel), 'utf8')));
  /** @param {string} rel @returns {string[]} */
  const files = (rel) => {
    if (!existsSync(path.join(root, rel))) return [];
    if (rel.endsWith('.json')) return [rel];
    return readdirSync(path.join(root, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() || e.name.endsWith('.json') ? files(`${rel}/${e.name}`) : []));
  };
  return { read, files };
}

/**
 * @param {string} root the checkout whose files are read
 * @param {RecordStore} store its last records build
 * @returns {Promise<Site>}
 */
export async function readSite(root, store) {
  const { read, files } = dataFiles(root);
  /** One field of a file; undefined where the checkout has not the file. @param {string} rel @param {string} key @returns {unknown} */
  const field = (rel, key) => { const f = existsSync(path.join(root, rel)) ? read(rel) : undefined; return isObject(f) ? f[key] : undefined; };
  const size = (/** @type {unknown} */ v) => (Array.isArray(v) ? v.length : isObject(v) ? Object.keys(v).length : 0);
  const count = async (/** @type {string} */ sql) => Number(await store.value(sql));

  const citations = (await store.all('SELECT subject_key, url, archive_url, title, publisher FROM citations ORDER BY subject_key, ord'))
    .map((r) => ({ id: String(r['subject_key']), text: words(r['url'], r['archive_url'], r['title'], r['publisher']) }));
  /** @type {Published[]} */
  const facts = [];
  for (const f of FACT_FILES.flatMap(files)) citationsIn(read(f), f, facts);
  for (const r of await store.all('SELECT person_id, value FROM person_facts')) citationsIn(JSON.parse(String(r['value'])), `person ${String(r['person_id'])}`, facts);
  const maps = shownMaps(/** @type {Record<string, unknown>[]} */ (field('data/database/maps.json', 'maps') ?? []));
  // The Census Explorer's own files are one figure set each: the newest dated edition is the one served.
  const explorer = ['bundle', 'roi'].flatMap((kind) => files('data/census').filter((f) => new RegExp(`^data/census/explorer-${kind}-\\d{4}-\\d{2}-\\d{2}\\.json$`).test(f)).sort().slice(-1));
  const statistics = [
    ...files('data/database/data-entries').flatMap((f) => statisticsIn(read(f), f)), // data-entries.json is these files joined
    ...explorer.map((f) => ({ id: f, text: readFileSync(path.join(root, f), 'utf8') })),
  ];
  const records = (await store.all('SELECT id, provider, category, title FROM sources ORDER BY slug'))
    .map((r) => ({ id: String(r['id']), text: [r['id'], r['provider'], r['category'], r['title']].join('|') }));

  const cited = (/** @type {RegExp} */ contest, /** @type {RegExp} */ source, /** @type {string} */ what) => ({ n: citations.filter((c) => contest.test(c.id) && source.test(c.text)).length, what });
  const ledger = /** @type {{ id: string, extracted?: { counts?: Record<string, number> } }[] | undefined} */ (field('data/database/source-ledger.json', 'sources'));
  const ledgerCount = (/** @type {string} */ id, /** @type {string} */ key) => {
    const row = Array.isArray(ledger) ? ledger.find((s) => s.id === id) : undefined;
    return Number(row?.extracted?.counts?.[key] ?? 0);
  };
  const routes = field('site/_routes.json', 'include');
  const page = (/** @type {string} */ route, /** @type {string} */ what) => ({ n: Array.isArray(routes) && routes.includes(route) ? 1 : 0, what });
  return {
    citations, facts, maps, statistics, records,
    counts: {
      contests: { n: await count('SELECT count(*) FROM contests'), what: 'contests published' },
      contestsNorthernIreland: { n: await count("SELECT count(*) FROM contests WHERE election_key GLOB 'northern-ireland-*' OR election_key GLOB 'parliament-of-northern-ireland*' OR election_key GLOB 'local-government-*'"), what: 'contests of the Northern Ireland bodies since 1921 and the districts since 1973' },
      divisions: { n: await count('SELECT count(*) FROM divisions'), what: 'divisions' },
      divisionsOireachtas: { n: await count("SELECT count(*) FROM divisions WHERE body IN ('dail', 'seanad')"), what: 'Dáil and Seanad divisions' },
      divisionsAssembly: { n: await count("SELECT count(*) FROM divisions WHERE body = 'niassembly'"), what: 'Assembly divisions' },
      divisionsStormont: { n: await count("SELECT count(*) FROM divisions WHERE body = 'stormont'"), what: 'Stormont divisions' },
      electionLiterature: { n: await count('SELECT count(*) FROM election_literature'), what: 'links on contests' },
      pointCloudLayers: { n: await count("SELECT count(*) FROM layers WHERE layer_id LIKE '%pointcloud%' OR layer_id LIKE '%lidar%'"), what: 'point-cloud layers' },
      registerEntries2001to2010: { n: await count("SELECT count(*) FROM register_entries WHERE elected_body = 'Assembly' AND substr(date, 1, 4) IN ('2001', '2007', '2009', '2010')"), what: 'register entries of 2001, 2007, 2009 and 2010' },
      personsOnWikidata: { n: size(field('data/elections/persons/wikidata-persons.json', 'persons')), what: 'people linked to Wikidata' },
      portraits: { n: size(field('data/portraits/person-portraits.json', 'persons')), what: 'portraits' },
      councilMinuteBooks: { n: size(field('data/database/council-minute-books.json', 'volumes')), what: 'minute books listed with links' },
      describedMaps: { n: maps.filter((m) => /"description":"[^"]/.test(m.text)).length, what: 'maps with a description, by any author' },
      irishSpeakerStatistics: { n: statistics.filter((s) => s.id.startsWith('data/database/data-entries/irish-county.json')).length, what: 'statistics of Irish speakers by county' },
      proniCatalogueRecords: { n: ledgerCount('proni-ecatalogue', 'records'), what: 'catalogue records' },
      wordsInParliament: { n: ledgerCount('civgraph-words-in-parliament', 'objects'), what: 'files of the word search' },
      qubCatalogue: page('/qub', 'catalogue search page (/qub)'),
      councilContestsBefore1973: cited(/^(?!dail|seanad|ireland|house|european|local-government|northern)[a-z-]+(council|commissioners|aldermen)[^/]*\/1(8|9)/, /./, 'citations on Northern Ireland council contests before 1973'),
      volumesLocal: cited(/^ireland-local\//, /housing\.gov\.ie|results? (book|volume)/i, 'citations on local contests'),
      volumesEuropean: cited(/^(ireland-european|european-parliament)\//, /housing\.gov\.ie|opendata/i, 'citations on European contests'),
      volumesPresidential: cited(/^ireland-president\//, /presidential|housing/i, 'citations on presidential contests'),
      volumesSeanad: cited(/^seanad/, /housing\.gov|certificate|general election.*seanad|returning officer/i, 'citations on Seanad contests'),
    },
  };
}
