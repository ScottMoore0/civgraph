#!/usr/bin/env node
/**
 * Civgraph's open election data (owner decision O-A, 29 Nov 2026): CC BY 4.0 downloads of every
 * election's results, built from the local records build (tmp/records/civgraph-records.sqlite,
 * `npm run records:build`). It never reads live D1.
 *
 *   node scripts/build/elections-app/open-data.mjs [--out-dir DIR] [--db FILE] [--data-root DIR] [--body SLUG]
 *       (npm run build:elections-open-data) Writes DIR (default tmp/open-data/elections, gitignored):
 *         index.json                 the release: licence, attribution, files with bytes and SHA-256,
 *                                    every election with its row counts and file names
 *         README.txt, datapackage.json   the licence, the attribution, every column described
 *         bulk/civgraph-elections-{candidacies,contests,counts}.csv.gz, -elections.csv, -withheld.csv
 *         elections/<key>.csv        one row per candidacy (open-data-model.mjs CANDIDACY_COLUMNS)
 *         elections/<key>.json       the election, its contests with their sources, candidacies and counts
 *         elections/<key>-counts.csv one row per candidacy per count, where the contests have stages
 *       DIR is what goes to R2 under data/elections-open-data/v1/ (site/apps/elections/config.js
 *       OPEN_DATA_PREFIX), with the owner's approval only.
 *   node scripts/build/elections-app/open-data.mjs --check [--out-dir DIR]
 *       Every file index.json names is on disk with its bytes and SHA-256, and no row holds a
 *       private-looking value. Skips (exit 0) when DIR has no index.json.
 *
 * The rule (data/elections/open-data-terms.json, open-data-model.mjs contestReuse): a contest goes
 * in when one of its supporting sources may be reused; one resting only on share-alike sources or
 * on compilations with no reuse licence is listed in withheld.csv, with no figures. A figure taken
 * from such a source (an electorate read from Wikipedia) is left empty. Referendums are not in this
 * release (their rows are options, not candidates).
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
import { contestFacts, parseMeta, toCsv } from './model.mjs';
import {
  CANDIDACY_COLUMNS, CONTEST_COLUMNS, COUNT_COLUMNS, WITHHELD_COLUMNS, attribution, contestReuse, contestRows, countRows,
  democracyClubBallotId, hasStages, privateValues, withheldFields,
} from './open-data-model.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const args = process.argv.slice(2);
const opt = (/** @type {string} */ name, /** @type {string | null} */ dflt = null) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const many = (/** @type {string} */ name) => args.flatMap((a, i) => (a === name && args[i + 1] ? [/** @type {string} */ (args[i + 1])] : []));

export const TERMS_FILE = 'data/elections/open-data-terms.json';
export const DEFAULT_OUT = 'tmp/open-data/elections';
const CONTEST_PREFIX = 'data/elections-source/data/elections/';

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
      locator: extra.locator || null, edition: extra.edition || null,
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
  const codes = await areaCodes(terms, dataRoot);
  const wikidata = wikidataLinks();
  /** @type {Map<string, import('./open-data-model.mjs').TermsRule>} */
  const usedRules = new Map();
  /** @type {Array<{ el: any, candidacies: any[], contests: any[], counts: any[], json: any, withheld: any[] }>} */
  const elections = [];
  walk(db, (el, contests) => {
    if (el.contest_type && el.contest_type !== 'election') return;
    if (el.placeholder) return;
    const out = { el, candidacies: /** @type {any[]} */ ([]), contests: /** @type {any[]} */ ([]), counts: /** @type {any[]} */ ([]), json: /** @type {any} */ (null), withheld: /** @type {any[]} */ ([]) };
    /** @type {any[]} */
    const jsonContests = [];
    for (const c of contests) {
      const subject = String(c.row.source_file || '').startsWith(CONTEST_PREFIX) ? String(c.row.source_file).slice(CONTEST_PREFIX.length) : String(c.row.source_file || '');
      const sources = cites.get(subject) || [];
      const reuse = contestReuse(terms, sources);
      if (!reuse.included) {
        out.withheld.push({ election_key: el.key, contest_seq: c.row.seq, contest: c.row.name, date: el.date, reason: reuse.reason });
        continue;
      }
      for (const r of reuse.rules) usedRules.set(r.id, r);
      const at = `${el.key}|${c.row.seq}`;
      const feature = features.get(at);
      const gss = feature ? codes.get(feature.layer)?.get(feature.feature) || null : null;
      const facts = contestFacts(c.row, c.meta, c.cands, { contestStatus: el.contest_status });
      const rows = contestRows({
        terms, el, contest: c.row, cands: c.cands, reuse, status: c.provenance, withheld: withheldFields(terms, figures.get(at) || null),
        gss, ballotId: democracyClubBallotId(sources), origin: SITE.origin, labelMap: lm, wikidata, facts: { unopposed: facts.unopposed, stages: facts.stages },
      });
      const counts = facts.hasStages ? countRows(el, c.row, c.cands) : [];
      out.candidacies.push(...rows.candidacies);
      out.contests.push(rows.contest);
      out.counts.push(...counts);
      jsonContests.push({
        ...Object.fromEntries(CONTEST_COLUMNS.filter((k) => !k.startsWith('election') && !['body', 'body_slug', 'kind', 'voting_system', 'date', 'year'].includes(k)).map((k) => [k, rows.contest[k]])),
        sources: sources.filter((s) => s.scope !== 'article').map((s) => ({ title: s.title || null, publisher: s.publisher || null, url: s.url || null, archiveUrl: s.archiveUrl || null, checked: !!s.checked })),
        candidates: rows.candidacies.map((r) => ({
          ...Object.fromEntries(CANDIDACY_COLUMNS.filter((k) => !CONTEST_COLUMNS.includes(k) || k === 'seats').map((k) => [k, r[k]])),
          counts: counts.filter((k) => k['contest_seq'] === c.row.seq && k['candidate'] === r['candidate'] && k['person_id'] === r['person_id'])
            .map((k) => ({ count: k['count'], total: k['total'], transfers: k['transfers'], status: k['status'] })),
        })),
      });
    }
    if (!out.contests.length && !out.withheld.length) return;
    out.json = {
      schemaVersion: 1,
      licence: { id: terms.licence.id, url: terms.licence.url, credit: terms.licence.credit },
      election: {
        key: el.key, title: el.display_title || el.key, body: el.body || el.body_slug, bodySlug: el.body_slug, kind: el.kind || null,
        votingSystem: el.voting_system || null, date: el.date, civgraphUrl: el.slug ? `${SITE.origin}/elections/${el.slug}/` : null,
      },
      withheld: out.withheld.map((w) => ({ contest: w.contest, reason: w.reason })),
      contests: jsonContests,
    };
    elections.push(out);
  }, { bodies });
  return { elections, attribution: attribution(terms, usedRules.values()) };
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
  /** @type {Array<{ path: string, bytes: number, sha256: string, rows?: number }>} */
  const files = [];
  const put = (/** @type {string} */ rel, /** @type {string | Buffer} */ body, /** @type {number} */ rows = -1) => {
    const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
    writeFileSync(path.join(outDir, rel), bytes);
    files.push({ path: rel, bytes: bytes.length, sha256: sha256(bytes), ...(rows >= 0 ? { rows } : {}) });
  };
  const all = { candidacies: /** @type {any[]} */ ([]), contests: /** @type {any[]} */ ([]), counts: /** @type {any[]} */ ([]), withheld: /** @type {any[]} */ ([]) };
  /** @type {any[]} */
  const electionRows = [];
  /** @type {any[]} */
  const indexElections = [];
  for (const e of release.elections) {
    const key = e.el.key;
    /** @type {Record<string, string>} */
    const own = {};
    if (e.candidacies.length) {
      put(`elections/${key}.csv`, toCsv([...CANDIDACY_COLUMNS], e.candidacies), e.candidacies.length);
      own['csv'] = `elections/${key}.csv`;
    }
    put(`elections/${key}.json`, `${JSON.stringify(e.json)}\n`);
    own['json'] = `elections/${key}.json`;
    if (hasStages(e.counts)) {
      put(`elections/${key}-counts.csv`, toCsv([...COUNT_COLUMNS], e.counts), e.counts.length);
      own['counts'] = `elections/${key}-counts.csv`;
    }
    all.candidacies.push(...e.candidacies);
    all.contests.push(...e.contests);
    all.counts.push(...e.counts);
    all.withheld.push(...e.withheld);
    const row = {
      election_key: key, election: e.el.display_title || key, body: e.el.body || e.el.body_slug, body_slug: e.el.body_slug,
      kind: e.el.kind || '', voting_system: e.el.voting_system || '', date: e.el.date,
      contests: e.contests.length, contests_withheld: e.withheld.length, candidacies: e.candidacies.length,
      csv_url: own['csv'] ? base + own['csv'] : '', json_url: base + own['json'], counts_url: own['counts'] ? base + own['counts'] : '',
      civgraph_url: e.el.slug ? `${SITE.origin}/elections/${e.el.slug}/` : '',
    };
    electionRows.push(row);
    indexElections.push({
      key, slug: e.el.slug || null, title: row.election, body: row.body, bodySlug: row.body_slug, date: row.date,
      contests: row.contests, withheld: row.contests_withheld, candidacies: row.candidacies, files: own,
    });
  }
  const ELECTION_COLUMNS = ['election_key', 'election', 'body', 'body_slug', 'kind', 'voting_system', 'date', 'contests', 'contests_withheld', 'candidacies', 'csv_url', 'json_url', 'counts_url', 'civgraph_url'];
  put('bulk/civgraph-elections-elections.csv', toCsv(ELECTION_COLUMNS, electionRows), electionRows.length);
  put('bulk/civgraph-elections-candidacies.csv.gz', gzipSync(toCsv([...CANDIDACY_COLUMNS], all.candidacies), { level: 9 }), all.candidacies.length);
  put('bulk/civgraph-elections-contests.csv.gz', gzipSync(toCsv([...CONTEST_COLUMNS], all.contests), { level: 9 }), all.contests.length);
  put('bulk/civgraph-elections-counts.csv.gz', gzipSync(toCsv([...COUNT_COLUMNS], all.counts), { level: 9 }), all.counts.length);
  put('bulk/civgraph-elections-withheld.csv', toCsv([...WITHHELD_COLUMNS], all.withheld), all.withheld.length);
  const a = release.attribution;
  put('README.txt', readme(a, all, terms));
  put('datapackage.json', `${JSON.stringify(dataPackage(a, ELECTION_COLUMNS), null, 1)}\n`);
  const index = {
    schemaVersion: 1,
    title: 'Civgraph election results',
    licence: a.licence,
    attribution: { credits: a.credits, statements: a.statements },
    excludedSources: a.excluded,
    baseUrl: base,
    api: `${SITE.origin}/api/v1/elections?view=open-data`,
    totals: { elections: electionRows.length, contests: all.contests.length, contestsWithheld: all.withheld.length, candidacies: all.candidacies.length, countRows: all.counts.length },
    bulk: files.filter((f) => f.path.startsWith('bulk/') || f.path === 'README.txt' || f.path === 'datapackage.json'),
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
  party: 'Party label as printed in the source',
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
  contests: 'Contests in the downloads',
  contests_withheld: 'Contests left out (bulk/civgraph-elections-withheld.csv)',
  candidacies: 'Candidacy rows',
  csv_url: 'The election\'s CSV',
  json_url: 'The election\'s JSON',
  counts_url: 'The election\'s count-by-count CSV',
});

/**
 * @param {ReturnType<typeof attribution>} a
 * @param {{ candidacies: any[], contests: any[], counts: any[], withheld: any[] }} all
 * @param {import('./open-data-model.mjs').Terms} terms
 */
function readme(a, all, terms) {
  const lines = [
    'Civgraph election results',
    '',
    `Licence: ${a.licence.name} (${a.licence.url}).`,
    `Credit: ${a.licence.credit}.`,
    '',
    'Sources used with credit:',
    ...a.credits.map((c) => `- ${c}`),
    '',
    'Licence statements:',
    ...a.statements.map((s) => `- ${s}`),
    '',
    'Not included: figures that rest only on these sources, which are used to cross-check only:',
    ...a.excluded.map((x) => `- ${x.name}${x.licence ? ` (${x.licence})` : ''}: ${x.why}`),
    `Contests left out for this reason are listed in bulk/civgraph-elections-withheld.csv (${all.withheld.length}), with no figures.`,
    '',
    `Rows: ${all.contests.length} contests, ${all.candidacies.length} candidacies, ${all.counts.length} count rows.`,
    'Every row names the source it rests on (source, source_url) and its status.',
    '',
    'Files:',
    '- bulk/civgraph-elections-elections.csv: one row per election, with the addresses of its files',
    '- bulk/civgraph-elections-candidacies.csv.gz: one row per candidacy',
    '- bulk/civgraph-elections-contests.csv.gz: one row per contest',
    '- bulk/civgraph-elections-counts.csv.gz: one row per candidacy per count',
    '- elections/<election_key>.csv, .json, -counts.csv: one election',
    '',
    'Columns:',
    ...Object.entries(COLUMN_NOTES).map(([k, v]) => `- ${k}: ${v}`),
    '',
    `Terms: ${TERMS_FILE} in the Civgraph source (schema ${terms.licence.id}).`,
    '',
  ];
  return lines.join('\n');
}

/**
 * A Frictionless data package describing the bulk files.
 * @param {ReturnType<typeof attribution>} a
 * @param {string[]} electionColumns
 */
function dataPackage(a, electionColumns) {
  const field = (/** @type {string} */ name) => ({ name, description: /** @type {Record<string, string>} */ (COLUMN_NOTES)[name] || '' });
  const res = (/** @type {string} */ name, /** @type {string} */ file, /** @type {ReadonlyArray<string>} */ cols, /** @type {boolean} */ gz) => ({
    name, path: file, format: 'csv', mediatype: 'text/csv', encoding: 'utf-8', ...(gz ? { compression: 'gz' } : {}), schema: { fields: cols.map(field) },
  });
  return {
    name: 'civgraph-elections',
    title: 'Civgraph election results',
    homepage: `${SITE.origin}/elections/`,
    licenses: [{ name: a.licence.id, path: a.licence.url, title: a.licence.name }],
    sources: [...a.credits.map((title) => ({ title })), ...a.statements.map((title) => ({ title }))],
    resources: [
      res('elections', 'bulk/civgraph-elections-elections.csv', electionColumns, false),
      res('candidacies', 'bulk/civgraph-elections-candidacies.csv.gz', CANDIDACY_COLUMNS, true),
      res('contests', 'bulk/civgraph-elections-contests.csv.gz', CONTEST_COLUMNS, true),
      res('counts', 'bulk/civgraph-elections-counts.csv.gz', COUNT_COLUMNS, true),
      res('withheld', 'bulk/civgraph-elections-withheld.csv', WITHHELD_COLUMNS, false),
    ],
  };
}

/**
 * The release on disk is what its index says, and holds no private-looking value.
 * @param {string} outDir
 * @returns {{ problems: string[], checked: number }}
 */
export function checkRelease(outDir) {
  const indexFile = path.join(outDir, 'index.json');
  if (!existsSync(indexFile)) return { problems: [], checked: 0 };
  const index = readJson(indexFile);
  /** @type {string[]} */
  const problems = [];
  for (const f of index.files) {
    const file = path.join(outDir, f.path);
    if (!existsSync(file)) { problems.push(`${f.path}: missing`); continue; }
    const bytes = readFileSync(file);
    if (bytes.length !== f.bytes || sha256(bytes) !== f.sha256) problems.push(`${f.path}: not the bytes index.json names`);
  }
  for (const e of index.elections) {
    if (!e.files.json) continue;
    const doc = readJson(path.join(outDir, e.files.json));
    const rows = doc.contests.flatMap((/** @type {any} */ c) => c.candidates);
    for (const hit of privateValues(CANDIDACY_COLUMNS, rows).slice(0, 3)) problems.push(`${e.files.json}: private-looking value ${hit}`);
  }
  return { problems, checked: index.files.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = path.resolve(REPO, opt('--out-dir', DEFAULT_OUT) || DEFAULT_OUT);
  if (args.includes('--check')) {
    const { problems, checked } = checkRelease(outDir);
    if (problems.length) {
      console.error(`FAIL: election open data (${problems.length} problem(s)):\n- ${problems.slice(0, 40).join('\n- ')}`);
      process.exit(1);
    }
    console.log(checked ? `PASS: election open data (${checked} files as index.json says, no private values)` : `skip: no release at ${posix(path.relative(REPO, outDir))}`);
    process.exit(0);
  }
  const dbFile = path.resolve(REPO, opt('--db', recordPaths().RECORDS_DB) || '');
  if (!existsSync(dbFile)) {
    console.error(`No records build at ${dbFile}: run npm run records:build, or pass --db.`);
    process.exit(1);
  }
  const terms = readJson(path.join(REPO, TERMS_FILE));
  const dataRoot = path.resolve(opt('--data-root', process.env['CIVGRAPH_DATA_ROOT'] || REPO) || REPO);
  const release = await buildRelease(openSqliteHandle(dbFile, { readOnly: true }), { terms, dataRoot, bodies: many('--body') });
  const index = writeRelease(release, outDir, terms);
  const t = index.totals;
  console.log(`open data: ${t.elections} elections, ${t.contests} contests (${t.contestsWithheld} withheld), ${t.candidacies} candidacies, ${t.countRows} count rows, ${index.files.length} files -> ${posix(path.relative(REPO, outDir))}`);
}
