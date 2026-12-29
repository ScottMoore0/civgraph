#!/usr/bin/env node
/**
 * Civgraph's open election data (owner decision O-A, 29 Nov 2026): downloads of every election's
 * results, built from the local records build (tmp/records/civgraph-records.sqlite,
 * `npm run records:build`). It never reads live D1. Two sets of files, each under one licence
 * (owner decision of 1 Dec 2026, option 2): the main files, CC BY 4.0, and the share-alike files,
 * CC BY-SA 4.0, for the contests whose result comes from a share-alike source, or may do (29 Dec
 * 2026): Wikipedia, the Department of Housing's open data portal (its results books), ElectionsNI.
 *
 *   node scripts/build/elections-app/open-data.mjs [--out-dir DIR] [--db FILE] [--data-root DIR] [--body SLUG]
 *       (npm run build:elections-open-data) Writes DIR (default tmp/open-data/elections, gitignored):
 *         index.json                 the release: licences, attribution, files with bytes, SHA-256 and
 *                                    licence, every election with its row counts and file names
 *         README.txt, datapackage.json   the licences, the attribution, every column described
 *         bulk/civgraph-elections-{candidacies,contests,counts}.csv.gz, -elections.csv, -withheld.csv
 *         bulk/civgraph-elections-share-alike-{candidacies,contests,counts}.csv.gz   (CC BY-SA 4.0)
 *         elections/<key>.csv        one row per candidacy (open-data-model.mjs CANDIDACY_COLUMNS)
 *         elections/<key>.json       the election, its contests with their sources, candidacies and counts
 *         elections/<key>-counts.csv one row per candidacy per count, where the contests have stages
 *         elections/<key>-share-alike.csv, .json, -counts.csv   the same for its share-alike contests
 *       DIR is what goes to R2 under data/elections-open-data/v1/ (site/apps/elections/config.js
 *       OPEN_DATA_PREFIX), with the owner's approval only.
 *   node scripts/build/elections-app/open-data.mjs --check [--out-dir DIR]
 *       Every file index.json names is on disk with its bytes and SHA-256 and under its set's
 *       licence, every contest rests on a source of its file's set, and no row holds a
 *       private-looking value. Skips (exit 0) when DIR has no index.json.
 *
 * The rule (data/elections/open-data-terms.json, open-data-model.mjs contestReuse): a contest goes
 * into the main files when the source of its result (who stood, the votes, who won) may be reused
 * under CC BY 4.0; into the share-alike files, whole, when that source is share-alike, or when it
 * can't be told and a share-alike source may have given it; one resting only on compilations with no
 * reuse licence, or on no source, is listed in withheld.csv with the reason and no figures. A source
 * that gives only the electors, the seats, the turnout or a date counts for that figure alone. Such a
 * figure taken from a share-alike source (an electorate read from Wikipedia) is left empty in the main
 * files and kept in the share-alike files, unless a source of the main files prints it too. Referendums are not in this release (their rows are
 * options, not candidates).
 *
 * --data-root: the checkout whose gitignored boundary files give the GSS codes (render/source-cache);
 * default this checkout, or CIVGRAPH_DATA_ROOT.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { deserialize } from 'flatgeobuf/lib/mjs/geojson.js';
import { SITE, recordPaths } from '@civgraph/config/node';
import { openSqliteHandle } from '@civgraph/storage/node';
import { OPEN_DATA_PREFIX } from '../../../site/apps/elections/config.js';
import { labelMap, walk } from './data.mjs';
import { contestFacts, parseMeta, toCsv, votesOf } from './model.mjs';
import {
  CANDIDACY_COLUMNS, CONTEST_COLUMNS, COUNT_COLUMNS, WITHHELD_COLUMNS, attribution, classifySource, contestReuse, contestRows, countRows,
  democracyClubBallotId, hasStages, privateValues, withheldFields,
} from './open-data-model.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const args = process.argv.slice(2);
const opt = (/** @type {string} */ name, /** @type {string | null} */ dflt = null) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const many = (/** @type {string} */ name) => args.flatMap((a, i) => (a === name && args[i + 1] ? [/** @type {string} */ (args[i + 1])] : []));

/**
 * @typedef {import('./open-data-model.mjs').FileSet} FileSet
 * @typedef {{ candidacies: any[], contests: any[], counts: any[], jsonContests: any[] }} ElectionSet  one election's rows in one set of files
 */

/**
 * The keys an election's files were published under before its polling date was corrected, or before
 * it was joined with another council's of the same day (Cookstown's of 1973): those
 * download addresses keep answering, with the current files (R13). Only keys changed since the
 * release began (29 Nov 2026).
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const OLD_FILE_KEYS = Object.freeze({
  'ireland-local__1999-06-11': ['ireland-local__1999-06-10'],
  'coleraine-borough-council__1946-10-16': ['coleraine-borough-council__1946-09-18'],
  'limavady-urban-district-council__1946-10-16': ['limavady-urban-district-council__1946-09-18'],
  'seanad-eireann__2001-12-18': ['seanad-eireann__2001-12-20'],
  'local-government-local-government-districts__1973-11-28': ['local-government-cookstown__1973-11-28'],
});

export const TERMS_FILE = 'data/elections/open-data-terms.json';
export const DEFAULT_OUT = 'tmp/open-data/elections';
/** The share-alike bulk files' path stem (CC BY-SA 4.0, owner decision of 1 Dec 2026, option 2). */
export const SHARE_ALIKE_BULK = 'bulk/civgraph-elections-share-alike';
/** The index's keys for an election's share-alike files. */
export const SHARE_ALIKE_FILES = Object.freeze({ csv: 'shareAlikeCsv', json: 'shareAlikeJson', counts: 'shareAlikeCounts' });
/** The columns of bulk/civgraph-elections-elections.csv (one row per election). */
export const ELECTION_COLUMNS = Object.freeze([
  'election_key', 'election', 'body', 'body_slug', 'kind', 'voting_system', 'date', 'contests', 'contests_share_alike', 'contests_withheld', 'candidacies',
  'csv_url', 'json_url', 'counts_url', 'share_alike_csv_url', 'share_alike_json_url', 'share_alike_counts_url', 'civgraph_url',
]);
const CONTEST_PREFIX = 'data/elections-source/data/elections/';
const WIKIPEDIA_HARVEST = 'data/review-inputs/wikipedia-cited-sources/contest-sources.json';

/** @param {string} file */
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
/** @param {Buffer | string} bytes */
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const posix = (/** @type {string} */ p) => p.split(path.sep).join('/');

/**
 * Every contest's citations, by the contest file's path below data/elections-source/data/elections/.
 * @param {import('@civgraph/storage/node').SqliteHandle} db
 * @returns {Map<string, import('./open-data-model.mjs').Source[]>}
 */
function contestCitations(db) {
  /** @type {Map<string, import('./open-data-model.mjs').Source[]>} */
  const out = new Map();
  const rows = /** @type {any[]} */ (db.prepare(
    "SELECT subject_key, title, publisher, url, archive_url, host, kind, origin, scope, checked, citation FROM citations WHERE subject_type = 'contest' ORDER BY subject_key, ord",
  ).all());
  for (const r of rows) {
    const extra = parseMeta(r.citation);
    const list = out.get(r.subject_key) || [];
    list.push({
      title: r.title, publisher: r.publisher, url: r.url, archiveUrl: r.archive_url, host: r.host, kind: r.kind,
      origin: r.origin, scope: r.scope, checked: r.checked === 1 || r.checked === true,
      counts: r.origin === 'import' && (extra.supplies || []).includes('every count'),
      supplies: extra.supplies || [], check: extra.check || null, locator: extra.locator || null, edition: extra.edition || null,
    });
    out.set(r.subject_key, list);
  }
  return out;
}

/**
 * [election key, seq] -> its map feature (layer id, feature id), for the matched contests.
 * @param {import('@civgraph/storage/node').SqliteHandle} db
 */
function contestFeatures(db) {
  /** @type {Map<string, { layer: string, feature: string }>} */
  const out = new Map();
  for (const r of /** @type {any[]} */ (db.prepare('SELECT election_key, contest_seq, layer_id, feature_id FROM contest_features WHERE matched = 1').all())) {
    if (r.layer_id && r.feature_id !== null && r.feature_id !== undefined) out.set(`${r.election_key}|${r.contest_seq}`, { layer: r.layer_id, feature: String(r.feature_id) });
  }
  return out;
}

/**
 * [election key, seq] -> the contest's stored count record (the fields that name a figure's source).
 * @param {import('@civgraph/storage/node').SqliteHandle} db
 */
function figureSources(db) {
  /** @type {Map<string, Record<string, unknown>>} */
  const out = new Map();
  const rows = /** @type {any[]} */ (db.prepare(
    "SELECT election_key, contest_seq, json_extract(payload, '$.electorateSource') AS electorateSource FROM contest_animation WHERE json_extract(payload, '$.electorateSource') IS NOT NULL",
  ).all());
  for (const r of rows) out.set(`${r.election_key}|${r.contest_seq}`, { electorateSource: r.electorateSource });
  return out;
}

/**
 * Contest file -> which of its citations gave which figure, where the provenance build recorded it.
 * @param {import('@civgraph/storage/node').SqliteHandle} db
 */
function recordedFigures(db) {
  /** @type {Map<string, Record<string, number>>} */
  const out = new Map();
  const rows = /** @type {any[]} */ (db.prepare("SELECT source_file, json_extract(record, '$.figures') AS figures FROM contest_provenance WHERE json_extract(record, '$.figures') IS NOT NULL").all());
  for (const r of rows) out.set(r.source_file, JSON.parse(r.figures));
  return out;
}

/**
 * Layer id -> (feature id -> GSS code), for the layers the terms name a code property for, read
 * from their boundary files (render/metadata/maps-test.json gives each layer's file and id property).
 * @param {import('./open-data-model.mjs').Terms} terms
 * @param {string} dataRoot
 */
async function areaCodes(terms, dataRoot) {
  /** @type {Map<string, Map<string, string>>} */
  const out = new Map();
  const wanted = terms.areaCodes?.layers || {};
  if (!Object.keys(wanted).length) return out;
  const meta = readJson(path.join(REPO, 'render/metadata/maps-test.json'));
  /** @type {Map<string, Map<string, string>>} codes by source file, so alias layers share one read */
  const byFile = new Map();
  for (const layer of /** @type {any[]} */ (meta.layers || [])) {
    const property = wanted[layer.sourceMapId] || wanted[layer.aliasOf];
    if (!property || !layer.sourceFile) continue;
    const file = path.join(dataRoot, layer.sourceFile);
    if (!byFile.has(file)) {
      /** @type {Map<string, string>} */
      const codes = new Map();
      if (existsSync(file)) {
        for await (const f of deserialize(new Uint8Array(readFileSync(file)))) {
          const props = /** @type {Record<string, unknown>} */ (f.properties || {});
          const id = props[layer.promoteId || 'id'];
          const code = props[property];
          if (id !== undefined && id !== null && typeof code === 'string' && code) codes.set(String(id), code);
        }
      } else {
        console.warn(`open-data: no boundary file ${posix(path.relative(REPO, file))}; its GSS codes are left empty (--data-root)`);
      }
      byFile.set(file, codes);
    }
    out.set(layer.id, /** @type {Map<string, string>} */ (byFile.get(file)));
  }
  return out;
}

/**
 * Contest file -> the Wikipedia article its wikipedia-citation sources were harvested from (the
 * Wikipedia review file build-election-provenance.mjs reads), when that is one article.
 */
function tableArticles() {
  /** @type {Map<string, string>} */
  const out = new Map();
  const file = path.join(REPO, WIKIPEDIA_HARVEST);
  if (!existsSync(file)) return out;
  /** @type {Map<string, Set<string>>} */
  const seen = new Map();
  for (const row of /** @type {any[]} */ (readJson(file).contests || [])) {
    const contest = row?.civgraph?.file;
    const article = row?.wikipedia?.article;
    if (typeof contest !== 'string' || typeof article !== 'string' || !article) continue;
    const set = seen.get(contest) || new Set();
    set.add(article);
    seen.set(contest, set);
  }
  for (const [contest, set] of seen) if (set.size === 1) out.set(contest, /** @type {string} */ ([...set][0]));
  return out;
}

/** Person id -> its Wikidata link. */
function wikidataLinks() {
  const file = path.join(REPO, 'data/elections/persons/wikidata-persons.json');
  /** @type {Map<string, { qid: string, confidence: string }>} */
  const out = new Map();
  if (!existsSync(file)) return out;
  for (const [id, p] of Object.entries(/** @type {Record<string, any>} */ (readJson(file).persons || {}))) {
    if (p?.qid) out.set(String(id), { qid: p.qid, confidence: p.confidence });
  }
  return out;
}

/**
 * Build the release in memory.
 * @param {import('@civgraph/storage/node').SqliteHandle} db
 * @param {{ terms: import('./open-data-model.mjs').Terms, dataRoot: string, bodies?: string[] }} opts
 */
export async function buildRelease(db, { terms, dataRoot, bodies = [] }) {
  const lm = labelMap(db);
  const cites = contestCitations(db);
  const features = contestFeatures(db);
  const figures = figureSources(db);
  const recorded = recordedFigures(db);
  const codes = await areaCodes(terms, dataRoot);
  const wikidata = wikidataLinks();
  const harvested = tableArticles();
  /** @type {Record<FileSet, Map<string, import('./open-data-model.mjs').TermsRule>>} */
  const usedRules = { 'cc-by': new Map(), 'share-alike': new Map() };
  /** @type {Array<{ el: any, withheld: any[], sets: Record<FileSet, ElectionSet> }>} */
  const elections = [];
  walk(db, (el, contests) => {
    if (el.contest_type && el.contest_type !== 'election') return;
    if (el.placeholder) return;
    /** @type {() => ElectionSet} */
    const empty = () => ({ candidacies: [], contests: [], counts: [], jsonContests: [] });
    const out = { el, withheld: /** @type {any[]} */ ([]), sets: { 'cc-by': empty(), 'share-alike': empty() } };
    for (const c of contests) {
      const subject = String(c.row.source_file || '').startsWith(CONTEST_PREFIX) ? String(c.row.source_file).slice(CONTEST_PREFIX.length) : String(c.row.source_file || '');
      const sources = cites.get(subject) || [];
      const facts = contestFacts(c.row, c.meta, c.cands, { contestStatus: el.contest_status });
      const reuse = contestReuse(terms, sources, {
        tableArticle: harvested.get(subject) || null,
        figures: recorded.get(subject) || null,
        result: { candidates: c.cands.map((k) => ({ name: k.name, votes: votesOf(k), elected: !!k.elected })), counts: facts.hasStages, electorate: !!c.row.electorate },
      });
      if (!reuse.set) {
        out.withheld.push({ election_key: el.key, contest_seq: c.row.seq, contest: c.row.name, date: el.date, reason: reuse.reason });
        continue;
      }
      const set = out.sets[reuse.set];
      for (const r of reuse.rules) usedRules[reuse.set].set(r.id, r);
      const at = `${el.key}|${c.row.seq}`;
      const feature = features.get(at);
      const gss = feature ? codes.get(feature.layer)?.get(feature.feature) || null : null;
      const rows = contestRows({
        terms, el, contest: c.row, cands: c.cands, reuse, status: c.provenance, withheld: withheldFields(terms, figures.get(at) || null, reuse.set, { sources, figures: recorded.get(subject) || null, electorate: c.row.electorate }),
        gss, ballotId: democracyClubBallotId(sources), origin: SITE.origin, labelMap: lm, wikidata, facts: { unopposed: facts.unopposed, stages: facts.stages },
      });
      const counts = facts.hasStages ? countRows(el, c.row, c.cands) : [];
      set.candidacies.push(...rows.candidacies);
      set.contests.push(rows.contest);
      set.counts.push(...counts);
      set.jsonContests.push({
        ...Object.fromEntries(CONTEST_COLUMNS.filter((k) => !k.startsWith('election') && !['body', 'body_slug', 'kind', 'voting_system', 'date', 'year'].includes(k)).map((k) => [k, rows.contest[k]])),
        sources: sources.filter((s) => s.scope !== 'article').map((s) => ({ title: s.title || null, publisher: s.publisher || null, url: s.url || null, archiveUrl: s.archiveUrl || null, checked: !!s.checked })),
        candidates: rows.candidacies.map((r) => ({
          ...Object.fromEntries(CANDIDACY_COLUMNS.filter((k) => !CONTEST_COLUMNS.includes(k) || k === 'seats').map((k) => [k, r[k]])),
          counts: counts.filter((k) => k['contest_seq'] === c.row.seq && k['candidate'] === r['candidate'] && k['person_id'] === r['person_id'])
            .map((k) => ({ count: k['count'], total: k['total'], transfers: k['transfers'], status: k['status'] })),
        })),
      });
    }
    if (!out.sets['cc-by'].contests.length && !out.sets['share-alike'].contests.length && !out.withheld.length) return;
    elections.push(out);
  }, { bodies });
  return {
    elections,
    attribution: attribution(terms, usedRules['cc-by'].values(), 'cc-by'),
    shareAlike: attribution(terms, usedRules['share-alike'].values(), 'share-alike'),
  };
}

/**
 * An election's JSON download of one set of files: the election, its contests with their sources,
 * candidacies and counts; the CC BY 4.0 one also lists the withheld contests and points to the
 * share-alike file, when there is one.
 * @param {import('./open-data-model.mjs').Terms} terms
 * @param {any} el
 * @param {ElectionSet} set
 * @param {FileSet} which
 * @param {any[]} withheld
 * @param {{ contests: number, json: string } | null} shareAlike
 */
function electionJson(terms, el, set, which, withheld, shareAlike) {
  const lic = which === 'share-alike' ? terms.shareAlike.licence : terms.licence;
  return {
    schemaVersion: 1,
    licence: { id: lic.id, url: lic.url, credit: lic.credit },
    election: {
      key: el.key, title: el.display_title || el.key, body: el.body || el.body_slug, bodySlug: el.body_slug, kind: el.kind || null,
      votingSystem: el.voting_system || null, date: el.date, civgraphUrl: el.slug ? `${SITE.origin}/elections/${el.slug}/` : null,
    },
    withheld: which === 'cc-by' ? withheld.map((w) => ({ contest: w.contest, reason: w.reason })) : [],
    ...(shareAlike ? { shareAlike: { licence: terms.shareAlike.licence.id, contests: shareAlike.contests, json: shareAlike.json, url: `${SITE.dataOrigin}/${OPEN_DATA_PREFIX}${shareAlike.json}` } } : {}),
    contests: set.jsonContests,
  };
}

/**
 * Write the release to outDir; returns the index.
 * @param {Awaited<ReturnType<typeof buildRelease>>} release
 * @param {string} outDir
 * @param {import('./open-data-model.mjs').Terms} terms
 */
export function writeRelease(release, outDir, terms) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(path.join(outDir, 'elections'), { recursive: true });
  mkdirSync(path.join(outDir, 'bulk'), { recursive: true });
  const base = `${SITE.dataOrigin}/${OPEN_DATA_PREFIX}`;
  const ccBy = terms.licence.id;
  const sa = terms.shareAlike.licence.id;
  /** @type {Array<{ path: string, bytes: number, sha256: string, licence: string, rows?: number }>} */
  const files = [];
  const put = (/** @type {string} */ rel, /** @type {string | Buffer} */ body, /** @type {string} */ licence, /** @type {number} */ rows = -1) => {
    const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
    writeFileSync(path.join(outDir, rel), bytes);
    files.push({ path: rel, bytes: bytes.length, sha256: sha256(bytes), licence, ...(rows >= 0 ? { rows } : {}) });
  };
  // One election's file, and the same file under each name the release published it by.
  const putElection = (/** @type {string} */ key, /** @type {string} */ ending, /** @type {string} */ body, /** @type {string} */ licence, /** @type {number} */ rows = -1) => {
    for (const name of [key, ...(OLD_FILE_KEYS[key] || [])]) put(`elections/${name}${ending}`, body, licence, rows);
  };
  /** @type {() => { candidacies: any[], contests: any[], counts: any[] }} */
  const none = () => ({ candidacies: [], contests: [], counts: [] });
  /** @type {Record<FileSet, { candidacies: any[], contests: any[], counts: any[] }>} */
  const all = { 'cc-by': none(), 'share-alike': none() };
  /** @type {any[]} */
  const withheld = [];
  /** @type {any[]} */
  const electionRows = [];
  /** @type {any[]} */
  const indexElections = [];
  for (const e of release.elections) {
    const key = e.el.key;
    /** @type {Record<string, string>} */
    const own = {};
    const cb = e.sets['cc-by'];
    const ss = e.sets['share-alike'];
    // The share-alike files first, so the CC BY 4.0 JSON can point to them.
    if (ss.contests.length) {
      putElection(key, '-share-alike.csv', toCsv([...CANDIDACY_COLUMNS], ss.candidacies), sa, ss.candidacies.length);
      own[SHARE_ALIKE_FILES.csv] = `elections/${key}-share-alike.csv`;
      putElection(key, '-share-alike.json', `${JSON.stringify(electionJson(terms, e.el, ss, 'share-alike', [], null))}\n`, sa);
      own[SHARE_ALIKE_FILES.json] = `elections/${key}-share-alike.json`;
      if (hasStages(ss.counts)) {
        putElection(key, '-share-alike-counts.csv', toCsv([...COUNT_COLUMNS], ss.counts), sa, ss.counts.length);
        own[SHARE_ALIKE_FILES.counts] = `elections/${key}-share-alike-counts.csv`;
      }
    }
    if (cb.candidacies.length) {
      putElection(key, '.csv', toCsv([...CANDIDACY_COLUMNS], cb.candidacies), ccBy, cb.candidacies.length);
      own['csv'] = `elections/${key}.csv`;
    }
    const pointer = ss.contests.length ? { contests: ss.contests.length, json: /** @type {string} */ (own[SHARE_ALIKE_FILES.json]) } : null;
    putElection(key, '.json', `${JSON.stringify(electionJson(terms, e.el, cb, 'cc-by', e.withheld, pointer))}\n`, ccBy);
    own['json'] = `elections/${key}.json`;
    if (hasStages(cb.counts)) {
      putElection(key, '-counts.csv', toCsv([...COUNT_COLUMNS], cb.counts), ccBy, cb.counts.length);
      own['counts'] = `elections/${key}-counts.csv`;
    }
    for (const which of /** @type {FileSet[]} */ (['cc-by', 'share-alike'])) {
      all[which].candidacies.push(...e.sets[which].candidacies);
      all[which].contests.push(...e.sets[which].contests);
      all[which].counts.push(...e.sets[which].counts);
    }
    withheld.push(...e.withheld);
    const url = (/** @type {string} */ k) => (own[k] ? base + own[k] : '');
    const row = {
      election_key: key, election: e.el.display_title || key, body: e.el.body || e.el.body_slug, body_slug: e.el.body_slug,
      kind: e.el.kind || '', voting_system: e.el.voting_system || '', date: e.el.date,
      contests: cb.contests.length, contests_share_alike: ss.contests.length, contests_withheld: e.withheld.length, candidacies: cb.candidacies.length,
      csv_url: url('csv'), json_url: url('json'), counts_url: url('counts'),
      share_alike_csv_url: url(SHARE_ALIKE_FILES.csv), share_alike_json_url: url(SHARE_ALIKE_FILES.json), share_alike_counts_url: url(SHARE_ALIKE_FILES.counts),
      civgraph_url: e.el.slug ? `${SITE.origin}/elections/${e.el.slug}/` : '',
    };
    electionRows.push(row);
    indexElections.push({
      key, slug: e.el.slug || null, title: row.election, body: row.body, bodySlug: row.body_slug, date: row.date,
      contests: row.contests, shareAlike: row.contests_share_alike, withheld: row.contests_withheld, candidacies: row.candidacies, files: own,
    });
  }
  const { 'cc-by': main, 'share-alike': shared } = all;
  put('bulk/civgraph-elections-elections.csv', toCsv([...ELECTION_COLUMNS], electionRows), ccBy, electionRows.length);
  put('bulk/civgraph-elections-candidacies.csv.gz', gzipSync(toCsv([...CANDIDACY_COLUMNS], main.candidacies), { level: 9 }), ccBy, main.candidacies.length);
  put('bulk/civgraph-elections-contests.csv.gz', gzipSync(toCsv([...CONTEST_COLUMNS], main.contests), { level: 9 }), ccBy, main.contests.length);
  put('bulk/civgraph-elections-counts.csv.gz', gzipSync(toCsv([...COUNT_COLUMNS], main.counts), { level: 9 }), ccBy, main.counts.length);
  put('bulk/civgraph-elections-withheld.csv', toCsv([...WITHHELD_COLUMNS], withheld), ccBy, withheld.length);
  put(`${SHARE_ALIKE_BULK}-candidacies.csv.gz`, gzipSync(toCsv([...CANDIDACY_COLUMNS], shared.candidacies), { level: 9 }), sa, shared.candidacies.length);
  put(`${SHARE_ALIKE_BULK}-contests.csv.gz`, gzipSync(toCsv([...CONTEST_COLUMNS], shared.contests), { level: 9 }), sa, shared.contests.length);
  put(`${SHARE_ALIKE_BULK}-counts.csv.gz`, gzipSync(toCsv([...COUNT_COLUMNS], shared.counts), { level: 9 }), sa, shared.counts.length);
  const a = release.attribution;
  const s = release.shareAlike;
  const counted = { main, shared, withheld };
  put('README.txt', readme(a, s, counted, terms), ccBy);
  put('datapackage.json', `${JSON.stringify(dataPackage(a, s), null, 1)}\n`, ccBy);
  const isShared = (/** @type {{ path: string }} */ f) => f.path.startsWith(`${SHARE_ALIKE_BULK}-`);
  const index = {
    schemaVersion: 1,
    title: 'Civgraph election results',
    licence: a.licence,
    attribution: { credits: a.credits, statements: a.statements },
    excludedSources: a.excluded,
    baseUrl: base,
    api: `${SITE.origin}/api/v1/elections?view=open-data`,
    totals: {
      elections: electionRows.length, contests: main.contests.length, contestsShareAlike: shared.contests.length, contestsWithheld: withheld.length,
      candidacies: main.candidacies.length, candidaciesShareAlike: shared.candidacies.length, countRows: main.counts.length, countRowsShareAlike: shared.counts.length,
    },
    bulk: files.filter((f) => (f.path.startsWith('bulk/') && !isShared(f)) || f.path === 'README.txt' || f.path === 'datapackage.json'),
    shareAlike: {
      licence: s.licence,
      attribution: { credits: s.credits, statements: s.statements },
      sources: a.elsewhere.map((x) => ({ name: x.name, licence: x.licence })),
      bulk: files.filter(isShared),
    },
    elections: indexElections,
    files,
  };
  writeFileSync(path.join(outDir, 'index.json'), `${JSON.stringify(index)}\n`);
  return index;
}

/** The column descriptions (README and datapackage). */
export const COLUMN_NOTES = Object.freeze({
  election_key: 'Civgraph election key: body slug, two underscores, polling date',
  election: 'Election title',
  body: 'Elected body',
  body_slug: 'Elected body, as a slug',
  kind: 'general, by-election, local, and so on',
  voting_system: 'Voting system (stv-hare, fptp, block, ...)',
  date: 'Polling date (YYYY-MM-DD)',
  year: 'Polling year',
  contest_seq: 'Contest number within the election',
  contest: 'Constituency, ward, division or other area, as named for this election',
  contest_slug: 'Contest slug, as in the Civgraph address',
  area_gss_code: 'GSS code of the boundary area, where the boundary layer carries one',
  democracyclub_ballot_id: 'Democracy Club ballot id, where a Democracy Club page is cited',
  candidate: 'Candidate name',
  person_id: 'Civgraph person id',
  electionsireland_id: 'ElectionsIreland.org candidate id',
  oireachtas_member_code: 'Houses of the Oireachtas member code',
  niassembly_person_id: 'Northern Ireland Assembly (AIMS) person id',
  uk_parliament_member_id: 'UK Parliament member id',
  democracyclub_person_id: 'Democracy Club person id',
  wikidata_qid: 'Wikidata item of the person',
  party: 'Party label on file: the label printed in the source, or the party it is read as',
  party_as_printed: 'The source\'s own wording where it is on file, as printed ("Indp. Un."). For Northern Ireland councils from 1973 to 1997 it is the wording of the Electoral Office\'s result sheet, not necessarily the ballot paper\'s; empty where nothing was printed or none is on file',
  party_id: 'Civgraph party id',
  party_name: 'Civgraph party name',
  outcome: 'elected, elected unopposed, excluded or not elected',
  unopposed: 'true when the contest was not polled',
  votes: 'Votes, or first-preference votes under STV; empty when there was no poll',
  share: 'Votes as a percentage of the valid poll',
  final_votes: 'Votes at the last count the candidate was in',
  stages: 'Number of counts with figures',
  seats: 'Seats filled in the contest (candidacies files: the contest\'s seats)',
  candidates: 'Number of candidates',
  electorate: 'Electorate',
  turnout_pct: 'Turnout, per cent',
  quota: 'STV quota',
  valid_poll: 'Valid poll',
  rejected_official_mark: 'Ballot papers rejected for want of official mark (Northern Ireland, where held; the rejected and postal columns are the Electoral Office booklets\' own)',
  rejected_more_than_one: 'Ballot papers rejected for voting for more than one candidate',
  rejected_identifiable: 'Ballot papers rejected for writing or mark by which voter could be identified',
  rejected_uncertain: 'Ballot papers rejected as unmarked or void for uncertainty',
  rejected_total: 'Ballot papers rejected, all reasons',
  postal_issued: 'Postal ballot papers issued',
  postal_replacements: 'Postal ballot papers issued under the regulation on replacement papers, included in postal_issued',
  postal_returned_too_late_to_replace: 'Postal ballot papers returned too late for another to be issued',
  postal_received_in_time: 'Covering envelopes received before the close of the poll',
  postal_received_late: 'Covering envelopes received after the close of the poll',
  postal_undelivered: 'Covering envelopes returned as undelivered',
  postal_not_received: 'Covering envelopes not received',
  postal_counted: 'Postal ballot papers included in the count of ballot papers',
  postal_envelopes_rejected: 'Cases in which the covering envelope or its contents were marked "rejected"',
  proxy_votes: 'Proxy votes; not in the postal columns',
  ballot_papers_source: 'Source of the rejected, postal and proxy columns',
  source_status: 'verified (figures checked against the source), cited, or recorded',
  source: 'The source the row rests on',
  source_url: 'Its address',
  credit: 'Credit the source asks for, if any',
  civgraph_url: 'The contest on Civgraph',
  count: 'Count (stage) number',
  total: 'Votes at this count',
  transfers: 'Votes transferred at this count',
  status: 'Status at this count',
  reason: 'Why the contest is not in the downloads',
  contests: 'Contests in the CC BY 4.0 files',
  contests_share_alike: 'Contests in the share-alike (CC BY-SA 4.0) files',
  contests_withheld: 'Contests left out (bulk/civgraph-elections-withheld.csv)',
  candidacies: 'Candidacy rows in the CC BY 4.0 files',
  csv_url: 'The election\'s CSV (CC BY 4.0)',
  json_url: 'The election\'s JSON (CC BY 4.0)',
  counts_url: 'The election\'s count-by-count CSV (CC BY 4.0)',
  share_alike_csv_url: 'The election\'s share-alike CSV (CC BY-SA 4.0)',
  share_alike_json_url: 'The election\'s share-alike JSON (CC BY-SA 4.0)',
  share_alike_counts_url: 'The election\'s share-alike count-by-count CSV (CC BY-SA 4.0)',
});

/** @typedef {{ candidacies: any[], contests: any[], counts: any[] }} SetRows */

/**
 * @param {ReturnType<typeof attribution>} a  the CC BY 4.0 files' attribution
 * @param {ReturnType<typeof attribution>} s  the share-alike files' attribution
 * @param {{ main: SetRows, shared: SetRows, withheld: any[] }} rows
 * @param {import('./open-data-model.mjs').Terms} terms
 */
function readme(a, s, rows, terms) {
  const { main, shared, withheld } = rows;
  /** @type {Map<string, number>} */
  const reasons = new Map();
  for (const w of withheld) reasons.set(w.reason, (reasons.get(w.reason) || 0) + 1);
  const lines = [
    'Civgraph election results',
    '',
    'Two sets of files, each under one licence. No file holds rows under both, and each contest is in one set only:',
    'in the main files when the source of its result (candidates, votes, who won) may be reused under CC BY 4.0, in the',
    'share-alike files when that source is share-alike or may be, else left out (bulk/civgraph-elections-withheld.csv).',
    '',
    `1. The main files: ${a.licence.name} (${a.licence.url}).`,
    `Credit: ${a.licence.credit}.`,
    '',
    'Sources used with credit:',
    ...a.credits.map((c) => `- ${c}`),
    '',
    'Licence statements:',
    ...a.statements.map((x) => `- ${x}`),
    '',
    `Rows: ${main.contests.length} contests, ${main.candidacies.length} candidacies, ${main.counts.length} count rows.`,
    'Files:',
    '- bulk/civgraph-elections-candidacies.csv.gz: one row per candidacy',
    '- bulk/civgraph-elections-contests.csv.gz: one row per contest',
    '- bulk/civgraph-elections-counts.csv.gz: one row per candidacy per count',
    '- elections/<election_key>.csv, .json, -counts.csv: one election',
    'A figure read from a share-alike source (an electorate taken from Wikipedia, and the turnout worked from it) is',
    'left empty in these files.',
    '',
    `2. The share-alike files: ${s.licence.name} (${s.licence.url}).`,
    `Credit: ${s.licence.credit}.`,
    'The contests whose results come from share-alike sources, or may do: the Irish Department of Housing open data',
    'portal (CC BY-SA 4.0), Wikipedia (CC BY-SA 4.0) and ElectionsNI. Each row cites its source in the source column (a',
    "Wikipedia row as Wikipedia, '<article>', with the work the article cites for its table where it names one) and",
    'credits it in the credit column (Wikipedia: Wikipedia contributors and the article). Anything made from these',
    'files must be shared alike.',
    '',
    'Share-alike sources:',
    ...a.elsewhere.map((x) => `- ${x.name}${x.licence ? ` (${x.licence})` : ''}`),
    '',
    'Credits:',
    ...s.credits.map((c) => `- ${c}`),
    '',
    `Rows: ${shared.contests.length} contests, ${shared.candidacies.length} candidacies, ${shared.counts.length} count rows.`,
    'Files:',
    `- ${SHARE_ALIKE_BULK}-candidacies.csv.gz: one row per candidacy`,
    `- ${SHARE_ALIKE_BULK}-contests.csv.gz: one row per contest`,
    `- ${SHARE_ALIKE_BULK}-counts.csv.gz: one row per candidacy per count`,
    '- elections/<election_key>-share-alike.csv, -share-alike.json, -share-alike-counts.csv: one election',
    'An election\'s main JSON names its share-alike JSON (shareAlike) when it has one.',
    '',
    `Left out: ${withheld.length} contests, listed in bulk/civgraph-elections-withheld.csv with the reason and no figures:`,
    ...[...reasons.entries()].sort((x, y) => y[1] - x[1]).map(([r, n]) => `- ${n}: ${r}`),
    '',
    'Sources used to cross-check only, whose figures are in neither set:',
    ...a.excluded.map((x) => `- ${x.name}${x.licence ? ` (${x.licence})` : ''}: ${x.why}`),
    '',
    'Every row names the source it rests on (source, source_url) and its status.',
    'bulk/civgraph-elections-elections.csv (CC BY 4.0): one row per election, with the addresses of its files in both sets.',
    '',
    'Columns:',
    ...Object.entries(COLUMN_NOTES).map(([k, v]) => `- ${k}: ${v}`),
    '',
    `Terms: ${TERMS_FILE} in the Civgraph source (main files ${terms.licence.id}; share-alike files ${terms.shareAlike.licence.id}).`,
    '',
  ];
  return lines.join('\n');
}

/**
 * A Frictionless data package describing the bulk files, each resource with its licence.
 * @param {ReturnType<typeof attribution>} a  the CC BY 4.0 files' attribution
 * @param {ReturnType<typeof attribution>} s  the share-alike files' attribution
 */
function dataPackage(a, s) {
  const field = (/** @type {string} */ name) => ({ name, description: /** @type {Record<string, string>} */ (COLUMN_NOTES)[name] || '' });
  const lic = (/** @type {import('./open-data-model.mjs').Licence} */ l) => [{ name: l.id, path: l.url, title: l.name }];
  const res = (/** @type {string} */ name, /** @type {string} */ file, /** @type {ReadonlyArray<string>} */ cols, /** @type {boolean} */ gz, /** @type {import('./open-data-model.mjs').Licence} */ l) => ({
    name, path: file, format: 'csv', mediatype: 'text/csv', encoding: 'utf-8', ...(gz ? { compression: 'gz' } : {}), licenses: lic(l), schema: { fields: cols.map(field) },
  });
  return {
    name: 'civgraph-elections',
    title: 'Civgraph election results',
    homepage: `${SITE.origin}/elections/`,
    licenses: lic(a.licence),
    sources: [...a.credits, ...a.statements, ...s.credits].map((title) => ({ title })),
    resources: [
      res('elections', 'bulk/civgraph-elections-elections.csv', ELECTION_COLUMNS, false, a.licence),
      res('candidacies', 'bulk/civgraph-elections-candidacies.csv.gz', CANDIDACY_COLUMNS, true, a.licence),
      res('contests', 'bulk/civgraph-elections-contests.csv.gz', CONTEST_COLUMNS, true, a.licence),
      res('counts', 'bulk/civgraph-elections-counts.csv.gz', COUNT_COLUMNS, true, a.licence),
      res('withheld', 'bulk/civgraph-elections-withheld.csv', WITHHELD_COLUMNS, false, a.licence),
      res('share-alike-candidacies', `${SHARE_ALIKE_BULK}-candidacies.csv.gz`, CANDIDACY_COLUMNS, true, s.licence),
      res('share-alike-contests', `${SHARE_ALIKE_BULK}-contests.csv.gz`, CONTEST_COLUMNS, true, s.licence),
      res('share-alike-counts', `${SHARE_ALIKE_BULK}-counts.csv.gz`, COUNT_COLUMNS, true, s.licence),
    ],
  };
}

/**
 * The release on disk is what its index says; every file is under one licence, the share-alike
 * licence exactly for the share-alike files; every contest of an election's JSON rests on a
 * source of that file's set (none of the CC BY 4.0 files on a share-alike source); and no row
 * holds a private-looking value.
 * @param {string} outDir
 * @param {import('./open-data-model.mjs').Terms} terms
 * @returns {{ problems: string[], checked: number }}
 */
export function checkRelease(outDir, terms) {
  const indexFile = path.join(outDir, 'index.json');
  if (!existsSync(indexFile)) return { problems: [], checked: 0 };
  const index = readJson(indexFile);
  /** @type {string[]} */
  const problems = [];
  const ccBy = terms.licence.id;
  const sa = terms.shareAlike.licence.id;
  const sharedPath = (/** @type {string} */ p) => p.startsWith(`${SHARE_ALIKE_BULK}-`) || /^elections\/.+-share-alike(-counts)?\.(csv|json)$/.test(p);
  /** @type {Map<string, string>} */
  const licenceOf = new Map();
  for (const f of index.files) {
    const file = path.join(outDir, f.path);
    licenceOf.set(f.path, f.licence);
    const want = sharedPath(f.path) ? sa : ccBy;
    if (f.licence !== want) problems.push(`${f.path}: licence ${f.licence || 'none'}, should be ${want}`);
    if (!existsSync(file)) { problems.push(`${f.path}: missing`); continue; }
    const bytes = readFileSync(file);
    if (bytes.length !== f.bytes || sha256(bytes) !== f.sha256) problems.push(`${f.path}: not the bytes index.json names`);
  }
  for (const e of index.elections) {
    for (const [k, which] of /** @type {Array<[string, FileSet]>} */ ([['json', 'cc-by'], [SHARE_ALIKE_FILES.json, 'share-alike']])) {
      const rel = e.files[k];
      if (!rel) continue;
      const doc = readJson(path.join(outDir, rel));
      if (doc.licence?.id !== licenceOf.get(rel)) problems.push(`${rel}: says licence ${doc.licence?.id}, index.json ${licenceOf.get(rel)}`);
      for (const c of doc.contests) {
        const set = c.source_url ? classifySource(terms, { url: c.source_url }).set : null;
        if (set && set !== which) problems.push(`${rel}: ${c.contest} rests on ${c.source_url} (${set}), in the ${which} files`);
      }
      const rows = doc.contests.flatMap((/** @type {any} */ c) => c.candidates);
      for (const hit of privateValues(CANDIDACY_COLUMNS, rows).slice(0, 3)) problems.push(`${rel}: private-looking value ${hit}`);
    }
  }
  return { problems, checked: index.files.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = path.resolve(REPO, opt('--out-dir', DEFAULT_OUT) || DEFAULT_OUT);
  const terms = readJson(path.join(REPO, TERMS_FILE));
  if (args.includes('--check')) {
    const { problems, checked } = checkRelease(outDir, terms);
    if (problems.length) {
      console.error(`FAIL: election open data (${problems.length} problem(s)):\n- ${problems.slice(0, 40).join('\n- ')}`);
      process.exit(1);
    }
    console.log(checked ? `PASS: election open data (${checked} files as index.json says, each under its set's licence, no private values)` : `skip: no release at ${posix(path.relative(REPO, outDir))}`);
    process.exit(0);
  }
  const dbFile = path.resolve(REPO, opt('--db', recordPaths().RECORDS_DB) || '');
  if (!existsSync(dbFile)) {
    console.error(`No records build at ${dbFile}: run npm run records:build, or pass --db.`);
    process.exit(1);
  }
  const dataRoot = path.resolve(opt('--data-root', process.env['CIVGRAPH_DATA_ROOT'] || REPO) || REPO);
  const release = await buildRelease(openSqliteHandle(dbFile, { readOnly: true }), { terms, dataRoot, bodies: many('--body') });
  const index = writeRelease(release, outDir, terms);
  const t = index.totals;
  console.log(`open data: ${t.elections} elections; CC BY 4.0 ${t.contests} contests, ${t.candidacies} candidacies, ${t.countRows} count rows; CC BY-SA 4.0 ${t.contestsShareAlike} contests, ${t.candidaciesShareAlike} candidacies, ${t.countRowsShareAlike} count rows; ${t.contestsWithheld} withheld; ${index.files.length} files -> ${posix(path.relative(REPO, outDir))}`);
}
