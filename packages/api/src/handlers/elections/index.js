/**
 * Election results served from D1 (binding ELECTIONS_DB), from the records tables
 * (scripts/records/, data design phase 2).
 *
 *   GET /_api/elections                                  -> { elections: [...] }  (index, date then key)
 *   GET /_api/elections?body=northern-ireland-assembly   -> filtered index
 *   GET /_api/elections?key=<key>                        -> one election + constituencies
 *   GET /_api/elections?key=<key>&constituency=<seq>     -> one constituency, candidates + counts
 *   GET /_api/elections?key=<key>&constituencyName=<name> -> the same, found by name (Browse contest pages)
 *   GET /_api/elections?key=<key>&contest=<slug>         -> the same, found by its Browse slug
 *   GET /_api/elections?key=<key>&format=bundle[&lite=1] -> the election bundle (the static file's shape)
 *
 * Views (the documents that were files):
 *   view=manifest                 render/metadata/elections-test2.json (resultUrl/summaryUrl stay as they were)
 *   view=summary&key=             render/metadata/elections-test2-summaries/<file>.json
 *   view=provenance&key=          render/metadata/election-provenance/<key>.json
 *   view=list[&body=&decade=&q=&limit=&offset=]   data/browse/elections-list.json, or a page of it
 *   view=detail&key=<slug|key>    data/browse/details/elections/<slug>.json
 *   view=contests&key=<slug|key>  data/browse/details/election-contests/<slug>.json
 *   view=record&slug=<slug>       one Browse election record: an election's detail item or a contest's
 *                                 entry (resolving the parent server-side; replaces election-contest-parents)
 *   view=citations&key=<key>[&constituency=<seq>|&constituencyName=<name>]
 *                                 the original sources of the results: one contest's citations, or an
 *                                 election's distinct sources with how many contests cite each
 *   view=citations&person=<id>    the citations of every contest a person stood in
 *   view=areas&key=<key|slug>     a national contest's results by area (the presidential elections by
 *                                 Dail constituency): per area, each candidate's figure at every count,
 *                                 the candidates named by their one national candidacy; areas [] when
 *                                 the election has none
 *   view=outgoing&key=<key|slug>  a general election's sitting members who lost their seats, and those
 *                                 who did not stand, for the bodies it can be worked out for
 *                                 (outgoing.js); held false, with empty lists, for any other
 *   view=elected-gender&key=<key|slug>
 *                                 how many of those elected at a general election are women and men,
 *                                 where every one has a sourced gender (elected-gender.js); else held false
 *   view=area-index               every place contests were held (a contest slug within a body):
 *                                 its name, how many contests and their first and last years
 *   view=open-data[&key=<key|slug>]
 *                                 the CC BY 4.0 open data release on the public bucket: its index,
 *                                 or one election's JSON (open-data.js)
 *   view=lookup&q=<postcode district or sector, townland or ED name> | &place=<place id>
 *                                 the place lookup: the places a name finds, and every contest held
 *                                 where the place lies, with its share there and who won (lookup.js)
 *   view=area-history&slug=<contest slug>
 *                                 every contest held under that slug, any body, oldest first, with
 *                                 its election, boundary map and candidates (the Elections app's
 *                                 area pages, 14 Nov 2026)
 *
 * A retired contest slug (packages/core/src/election-slug-aliases.js) in contest= or in a record
 * view's slug= answers 301 to the same request with the slug that replaced it; so does an
 * election's old key or slug in key=, where its polling date was corrected
 * (packages/core/src/election-date-renames.mjs). A retired council round's key or slug (13 Dec
 * 2026) answers 301 with its one by-election, or with /_api/lists filtered to its by-elections.
 *
 * Every list is ordered by stored columns that end in the key (data design 4.3): a delta load
 * reorders rowids, and SQLite promises no order without ORDER BY.
 */
import { reportError } from '../_error.js';
import { currentElectionKey } from '@civgraph/core/election-date-renames.mjs';
import { resolveElectionSlugAlias, retiredRoundListParams, retiredRoundTarget } from '@civgraph/core/election-slug-aliases.js';
import {
  bundleObject, cachedJson, documentBody, electionAggregates, HEAVY_ANSWER, isMarker, parseJson, withoutMarkers,
} from '../_records.js';
import { binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { areaResultsAnswer } from '@civgraph/core/area-results.mjs';
import { foldSearchText } from '@civgraph/core/format.js';
import { literatureByCandidacy, literatureItems } from '@civgraph/core/election-literature.mjs';
import { ELECTIONS, ELECTIONS_API, ELECTION_CARDS } from '../../queries/elections.js';
import { lookupView } from './lookup.js';
import { openDataView } from './open-data.js';
import { electedGenderAnswer } from './elected-gender.js';
import { outgoingAnswer } from './outgoing.js';

// Bump whenever the RESPONSE SHAPE changes, not just when the data does: it is part of the
// cache key. elections-8: the records tables; ORDER BY on every list; the views above.
/** @typedef {import('../../types.js').ApiContext} ApiContext */
/** @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore */
/** @typedef {import('@civgraph/types').ApiV1.ElectionsListAnswer} ElectionsListAnswer */
/**
 * A bundle result as lite=1 trims it: the fields it drops and the two it adds.
 * @typedef {object} LiteResult
 * @property {unknown} [elected]
 * @property {unknown} [countGroup]
 * @property {{ Constituency?: { countGroup?: Array<{ Count_Number?: unknown }> } }} [animationPayload]
 * @property {number} [animationRowCount]
 * @property {boolean} [animationHasMultipleCounts]
 */

const CACHE_VERSION = 'elections-9';

// Fields of a contest that the constituency views never carried (they live in other tables).
const CONTEST_TABLE_FIELDS = ['candidates', 'countGroup', 'animationPayload', 'featureId', 'featureName', 'matchName', 'matched'];

/**
 * Columns first, then the stored record over them, as the old meta column was spread.
 * @param {Record<string, unknown> | null} row
 * @returns {Record<string, unknown> | null}
 */
function withMeta(row) {
  if (!row) return row;
  const { meta, ...rest } = row;
  const parsed = /** @type {Record<string, unknown> | null} */ (parseJson(meta));
  return parsed ? { ...rest, ...withoutMarkers(parsed) } : rest;
}

/** @param {Record<string, unknown>} row */
function contestRow(row) {
  const out = /** @type {Record<string, unknown>} */ (withTiedParties(withMeta(row)));
  for (const k of CONTEST_TABLE_FIELDS) delete out[k];
  return out;
}

/**
 * A contest's result with its tiedParties: the parties level on most seats, as the records hold
 * them on a tie, else null (API v1, added 13 Dec 2026; the records write it on a tie only).
 * @template {Record<string, unknown> | null} T
 * @param {T} result
 * @returns {T}
 */
export function withTiedParties(result) {
  if (!result || typeof result !== 'object') return result;
  return /** @type {T} */ ({ ...result, tiedParties: Array.isArray(result['tiedParties']) && result['tiedParties'].length > 1 ? result['tiedParties'] : null });
}

/**
 * An election summary with every row's tiedParties (withTiedParties).
 * @param {unknown} stored  the summary as stored (JSON text or parsed)
 */
function summaryWithTies(stored) {
  const summary = /** @type {Record<string, unknown> | null} */ (typeof stored === 'string' ? parseJson(stored) : stored);
  if (!summary || !Array.isArray(summary['results'])) return stored;
  return { ...summary, results: summary['results'].map((row) => withTiedParties(/** @type {Record<string, unknown>} */ (row))) };
}

/** @param {import('../../types.js').ApiContext} context */
export async function onRequestGet(context) {
  const moved = retiredSlugRedirect(new URL(context.request.url));
  if (moved) return moved;
  return cachedJson(context, CACHE_VERSION, () => handle(context), heavyAnswer(new URL(context.request.url)) ? HEAVY_ANSWER : {});
}

/**
 * Whether a request assembles a whole list (the elections list without a limit, the manifest, the
 * area index): megabytes of rows parsed and written again. Before 28 Nov 2026 these were rebuilt
 * with no gate and a five-minute edge life, so a burst of them (Browse's search fanned out to every
 * section at once) piled whole-list reads onto D1 and the isolate, and some answered 500 (Browse
 * review B1/G4). Now they go through the isolate's gate and keep their edge copy for the dataset's
 * life, as the old /data/browse file routes do.
 * @param {URL} url
 */
export function heavyAnswer(url) {
  const view = url.searchParams.get('view') || '';
  if (view === 'list') return !url.searchParams.get('limit') && !url.searchParams.has('format');
  return view === 'manifest' || view === 'area-index';
}

/**
 * The same request with a retired contest slug or election key replaced, as a 301, or null. contest= holds the
 * contest's own slug, so it is read with its election's slug in front (the key with "__" made
 * "-"); a record view's slug= is the whole slug.
 * @param {URL} url
 */
export function retiredSlugRedirect(url) {
  const params = url.searchParams;
  const view = (params.get('view') || '').trim();
  const key = (params.get('key') || '').trim();
  const target = new URL(url);
  // A retired council round (owner, 13 Dec 2026): a year of several by-elections answers with the
  // list of them (/_api/lists, the Elections list's own API, filtered to the year); a year of one
  // with that by-election, under whichever name the request used.
  const named = view === 'record' ? (params.has('slug') ? 'slug' : 'key') : 'key';
  const round = retiredRoundTarget((params.get(named) || '').trim());
  const listParams = round && 'list' in round ? retiredRoundListParams(params.get(named)) : null;
  if (listParams) {
    const list = new URL(url);
    list.pathname = url.pathname.replace(/elections\/?$/, 'lists');
    list.search = `?type=elections&${listParams.toString()}`;
    return movedTo(list);
  }
  if (round && 'key' in round) {
    target.searchParams.set(named, named === 'slug' ? round.slug : round.key);
    return movedTo(target);
  }
  if (view === 'record') {
    const name = params.has('slug') ? 'slug' : 'key';
    const slug = (params.get(name) || '').trim().replace(/__/g, '-');
    const resolved = slug ? resolveElectionSlugAlias(slug) : slug;
    if (!slug || resolved === slug.toLowerCase()) return null;
    target.searchParams.set(name, resolved);
  } else {
    const current = currentElectionKey(key);
    if (current !== key) {
      target.searchParams.set('key', current);
      return movedTo(target);
    }
    const contest = (params.get('contest') || '').trim().toLowerCase();
    if (!contest || !key || view) return null;
    const electionSlug = key.replace(/__/g, '-').toLowerCase();
    const full = `${electionSlug}-${contest}`;
    const resolved = resolveElectionSlugAlias(full);
    if (resolved === full || !resolved.startsWith(`${electionSlug}-`)) return null;
    target.searchParams.set('contest', resolved.slice(electionSlug.length + 1));
  }
  return movedTo(target);
}

/** A permanent redirect. @param {URL} target */
const movedTo = (target) => new Response(null, {
  status: 301,
  headers: { Location: target.toString(), 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*' },
});

/**
 * Case, accents and punctuation folded, so "Cork North-Central" finds "Cork North Central".
 * @param {unknown} value
 */
function foldName(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const json = (/** @type {unknown} */ payload, status = 200) => new Response(typeof payload === 'string' ? payload : JSON.stringify(payload), {
  status,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': status === 200 ? 'public, max-age=300' : 'no-store',
    'Access-Control-Allow-Origin': '*',
  },
});

/**
 * An election key from a key or a Browse slug (dail-eireann-2024-11-29).
 * @param {RecordStore} db
 * @param {string} value
 * @returns {Promise<string | null>}
 */
async function electionKeyFor(db, value) {
  if (!value) return null;
  const row = /** @type {{ key: string } | null} */ (await db.first(ELECTIONS_API.keyFor, [value]));
  return row?.key || null;
}

/**
 * Index rows by date, then key, as the queries order them (binary, as SQLite compares text).
 * @param {Array<Record<string, unknown>>} rows
 */
export function byDateThenKey(rows) {
  const cmp = (/** @type {unknown} */ a, /** @type {unknown} */ b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
  return rows.slice().sort((a, b) => cmp(a['date'], b['date']) || cmp(a['key'], b['key']));
}

/** @param {ApiContext} context */
async function handle(context) {
  const url = new URL(context.request.url);
  const key = (url.searchParams.get('key') || '').trim();
  const body = (url.searchParams.get('body') || '').trim();
  const view = (url.searchParams.get('view') || '').trim();
  let constituency = url.searchParams.get('constituency');
  const constituencyName = (url.searchParams.get('constituencyName') || '').trim();
  const contestSlugParam = (url.searchParams.get('contest') || '').trim();

  // The open data release is on the public bucket, not in the records (open-data.js).
  if (view === 'open-data') return openDataView(context.env, url, json);

  const bound = binding(context.env, 'ELECTIONS_DB');
  if (!bound) return json({ error: 'ELECTIONS_DB binding not configured' }, 503);
  // through the storage adapter (packages/storage/); the SQL is named in queries/elections.js
  /** @type {RecordStore} */
  const db = fromD1(bound);

  try {
    // The place lookup reads its names and shares from the public bucket, its contests from here.
    if (view === 'lookup') return await lookupView(db, context.env, url, json);
    if (view) return await handleView(db, view, url);

    // Index: every election, or those for one body. Ordered by date then key: 76 dates are
    // shared by several elections. The elections held as party totals only are in it too, marked
    // (queries/elections.js PARTY_TOTALS_COLS): they have a card but no r_elections row.
    if (!key) {
      const [records, totalsOnly] = await Promise.all(body
        ? [db.all(ELECTIONS_API.indexOfBody, [body]), db.all(ELECTIONS_API.partyTotalsIndexOfBody, [body])]
        : [db.all(ELECTIONS_API.index), db.all(ELECTIONS_API.partyTotalsIndex)]);
      const results = byDateThenKey([...(records || []), ...(totalsOnly || [])]);
      return json({ elections: results, count: results.length });
    }

    // A constituency by its Browse slug (contest=) or by name.
    if (contestSlugParam && (constituency === null || constituency === '')) {
      const row = await db.first(ELECTIONS_API.contestBySlug, [key, contestSlugParam.toLowerCase()]);
      if (!row) return json({ error: 'constituency not found' }, 404);
      constituency = String(row['seq']);
    }
    if (constituencyName && (constituency === null || constituency === '')) {
      const names = /** @type {Array<{ seq: number, name: string }>} */ (await db.all(ELECTIONS_API.contestNames, [key]));
      const wanted = foldName(constituencyName);
      const match = (names || []).find((row) => row.name === constituencyName)
        || (names || []).find((row) => foldName(row.name) === wanted);
      if (!match) return json({ error: 'constituency not found' }, 404);
      constituency = String(match.seq);
    }

    // One constituency, with its candidates and count rows.
    if (constituency !== null && constituency !== '') {
      const seq = Number(constituency);
      if (!Number.isInteger(seq)) return json({ error: 'constituency must be an integer' }, 400);
      const [cons, cands, counts, feature, anim] = await Promise.all([
        db.first(ELECTIONS_API.contest, [key, seq]),
        db.all(ELECTIONS_API.contestCandidates, [key, seq]),
        db.all(ELECTIONS_API.contestCounts, [key, seq]),
        db.first(ELECTIONS_API.contestFeature, [key, seq]),
        db.first(ELECTIONS.contestAnimation, [key, seq]),
      ]);
      if (!cons) return json({ error: 'constituency not found' }, 404);
      return json({
        constituency: contestRow(cons),
        feature: feature || null,
        candidates: cands.map(withMeta),
        counts,
        animationPayload: parseJson(anim?.['payload']),
      });
    }

    // Bundle mode: the static election bundle's shape, rebuilt from the rows exactly.
    if (url.searchParams.get('format') === 'bundle') {
      const lite = url.searchParams.get('lite') === '1';
      const bundle = await bundleObject(db, key);
      if (!bundle) return json({ error: 'election not found' }, 404);
      if (lite) {
        // lite=1 drops the two redundant structures (38.6% of a bundle): countGroup, which the
        // client derives from the animation payload, and `elected`, a subset of candidates no
        // client reads; the payload itself becomes two signals, fetched per constituency.
        for (const result of /** @type {{ results?: LiteResult[] }} */ (bundle).results || []) {
          delete result.elected;
          delete result.countGroup;
          const rows = result.animationPayload?.Constituency?.countGroup || [];
          delete result.animationPayload;
          result.animationRowCount = rows.length;
          result.animationHasMultipleCounts = rows.some((r) => Number(r.Count_Number) > 1);
        }
      }
      return json(bundle);
    }

    // One election: header plus its constituencies and their feature matches.
    const [election, cons, aggregates] = await Promise.all([
      db.first(ELECTIONS_API.election, [key]),
      db.all(ELECTIONS_API.electionContests, [key]),
      electionAggregates(db, key),
    ]);
    if (!election) return json({ error: 'election not found' }, 404);
    const head = /** @type {Record<string, unknown>} */ (withMeta(election));
    for (const k of ['matchedCount', 'unmatchedCount', 'loadable']) delete head[k];
    for (const [name, value] of aggregates) head[name] = value;
    const rows = cons.map((/** @type {Record<string, unknown>} */ row) => {
      const { featureId, featureName, matched, ...rest } = row;
      const mapped = contestRow(rest);
      return { ...mapped, featureId, featureName, matched: matched === 1 || matched === true };
    });
    return json({
      election: head,
      constituencies: rows,
      matchedCount: rows.filter((r) => r.matched).length,
      unmatchedCount: rows.filter((r) => !r.matched).length,
    });
  } catch (error) {
    return json({ error: 'Election query failed', ...reportError(context.env, 'elections', error) }, 500);
  }
}

const listFold = (/** @type {unknown} */ value) => foldSearchText(value || '');

/**
 * @param {RecordStore} db
 * @param {string} view
 * @param {URL} url
 */
async function handleView(db, view, url) {
  const key = (url.searchParams.get('key') || '').trim();
  switch (view) {
    case 'manifest': {
      const head = await documentBody(db, 'elections-test2.json');
      const results = /** @type {Array<{ entry: string }>} */ (await db.all(ELECTIONS_API.manifest));
      return json({ ...(head || {}), elections: results.map((r) => parseJson(r.entry)) });
    }
    case 'summary': {
      const k = await electionKeyFor(db, key);
      const row = k ? await db.first(ELECTIONS_API.summary, [k]) : null;
      return row ? json(summaryWithTies(row['summary'])) : json({ error: 'summary not found' }, 404);
    }
    case 'provenance': {
      const k = await electionKeyFor(db, key);
      const row = k ? await db.first(ELECTIONS_API.provenance, [k]) : null;
      return row ? json(row['shard']) : json({ error: 'provenance not found' }, 404);
    }
    case 'list': return json(await electionList(db, url));
    case 'detail': {
      const slug = await electionSlugFor(db, key);
      const row = slug ? await db.first(ELECTION_CARDS.detail, [slug]) : null;
      return row?.['detail'] ? json(`{"schemaVersion":1,"item":${row['detail']}}`) : json({ error: 'election not found' }, 404);
    }
    case 'contests': {
      const slug = await electionSlugFor(db, key);
      const row = slug ? await db.first(ELECTION_CARDS.contests, [slug]) : null;
      return row?.['contests'] ? json(`{"schemaVersion":1,"items":${row['contests']}}`) : json({ error: 'election not found' }, 404);
    }
    case 'record': return electionRecord(db, (url.searchParams.get('slug') || key).trim());
    case 'citations': return json(await citationsView(db, url));
    case 'areas': {
      const k = await electionKeyFor(db, key);
      const row = /** @type {{ key: string, displayTitle: string | null, body: string | null, date: string | null, modes: string | null } | null} */ (k ? await db.first(ELECTIONS_API.areaModes, [k]) : null);
      if (!row) return json({ error: 'election not found' }, 404);
      const modes = /** @type {Parameters<typeof areaResultsAnswer>[1]} */ (parseJson(row.modes, []));
      const national = Array.isArray(modes) && modes.some((m) => m?.dataKind === 'area-results')
        ? /** @type {Array<{ id: unknown, name: unknown, party: unknown, personId: unknown, personSlug?: unknown, colour?: unknown }>} */ (await db.all(ELECTIONS_API.contestCandidates, [row.key, 0]))
        : [];
      return json(areaResultsAnswer(row, modes, national));
    }
    case 'outgoing': {
      const answer = await outgoingAnswer(db, await electionKeyFor(db, key));
      return answer ? json(answer) : json({ error: 'election not found' }, 404);
    }
    case 'elected-gender': {
      const answer = await electedGenderAnswer(db, await electionKeyFor(db, key));
      return answer ? json(answer) : json({ error: 'election not found' }, 404);
    }
    case 'area-index': return json({ schemaVersion: 1, areas: await db.all(ELECTIONS_API.areaIndex) });
    case 'area-history': {
      const slug = (url.searchParams.get('slug') || '').trim().toLowerCase();
      if (!slug) return json({ error: 'slug is required' }, 400);
      const [contests, candidates] = await Promise.all([
        db.all(ELECTIONS_API.areaContests, [slug]),
        db.all(ELECTIONS_API.areaCandidates, [slug]),
      ]);
      if (!contests.length) return json({ error: 'area not found' }, 404);
      return json(areaHistoryAnswer(slug, /** @type {AreaContestRow[]} */ (contests), /** @type {AreaCandidateRow[]} */ (candidates)));
    }
    default: return json({ error: `unknown view ${view}` }, 400);
  }
}

/**
 * @typedef {Record<string, unknown> & { electionKey: string, seq: number, name: string, matched?: unknown }} AreaContestRow
 * @typedef {Record<string, unknown> & { electionKey: string, seq: number, elected?: unknown }} AreaCandidateRow
 */

/**
 * The area-history answer (view=area-history&slug=): every contest held under one contest slug,
 * oldest first, each with its candidates. `name` is the latest contest's. Pure, for the tests.
 * @param {string} slug
 * @param {AreaContestRow[]} contests
 * @param {AreaCandidateRow[]} candidates
 */
export function areaHistoryAnswer(slug, contests, candidates) {
  /** @type {Map<string, Array<Record<string, unknown>>>} */
  const byContest = new Map();
  for (const { electionKey, seq, ...candidate } of candidates) {
    const id = `${electionKey}|${seq}`;
    if (!byContest.has(id)) byContest.set(id, []);
    byContest.get(id)?.push({ ...candidate, elected: candidate.elected === 1 || candidate.elected === true });
  }
  return {
    schemaVersion: 1,
    slug,
    name: String(contests.at(-1)?.name || slug),
    contests: contests.map((c) => ({
      ...c,
      matched: c.matched === 1 || c.matched === true,
      candidates: byContest.get(`${c.electionKey}|${c.seq}`) || [],
    })),
  };
}

/**
 * The original sources of the results (QA H5, 11 Nov 2026): Browse and the record pages cite
 * these, never "Civgraph Browse election index", for a contest, an election or a person.
 * @param {RecordStore} db
 * @param {URL} url
 */
async function citationsView(db, url) {
  const person = (url.searchParams.get('person') || '').trim();
  if (person) {
    const rows = /** @type {Array<Record<string, unknown> & { electionKey: string, seq: number, constituency: string }>} */ (await db.all(ELECTIONS_API.personCitations, [person]));
    /** @type {Map<string, { electionKey: string, seq: number, constituency: string, citations: Record<string, unknown>[] }>} */
    const byContest = new Map();
    for (const { electionKey, seq, constituency, ...citation } of rows) {
      const id = `${electionKey}|${seq}`;
      if (!byContest.has(id)) byContest.set(id, { electionKey, seq, constituency, citations: [] });
      byContest.get(id)?.citations.push(citation);
    }
    // Election literature of the person's candidacies (w40-leaflets): a database without the table answers none.
    const literature = literatureByCandidacy(/** @type {Array<Record<string, unknown>>} */ (await db.all(ELECTIONS_API.personLiterature, [person]).catch(() => [])));
    return { person, candidacies: [...byContest.values()], literature };
  }
  const key = await electionKeyFor(db, (url.searchParams.get('key') || '').trim());
  if (!key) return { key: null, citations: [] };
  let seq = url.searchParams.get('constituency');
  const name = (url.searchParams.get('constituencyName') || '').trim();
  if ((seq === null || seq === '') && name) {
    const names = /** @type {Array<{ seq: number, name: string }>} */ (await db.all(ELECTIONS_API.contestNames, [key]));
    const match = names.find((row) => row.name === name) || names.find((row) => foldName(row.name) === foldName(name));
    seq = match ? String(match.seq) : null;
    if (seq === null) return { key, constituency: name, citations: [] };
  }
  if (seq !== null && seq !== '' && Number.isInteger(Number(seq))) {
    const [citations, literature] = await Promise.all([
      db.all(ELECTIONS_API.contestCitations, [key, Number(seq)]),
      db.all(ELECTIONS_API.contestLiterature, [key, Number(seq)]).catch(() => []),
    ]);
    return { key, seq: Number(seq), citations, literature: literatureItems(/** @type {Array<Record<string, unknown>>} */ (literature)) };
  }
  const [sources, count, literature] = await Promise.all([
    db.all(ELECTIONS_API.electionCitations, [key]),
    db.first(ELECTIONS_API.electionContestCount, [key]),
    db.all(ELECTIONS_API.electionLiterature, [key]).catch(() => []),
  ]);
  return {
    key, contests: Number(/** @type {{ n?: number } | null} */ (count)?.n) || 0, sources,
    literature: literatureItems(/** @type {Array<Record<string, unknown>>} */ (literature)),
  };
}

/**
 * The Browse slug of an election from its key or slug.
 * @param {RecordStore} db
 * @param {string | null} value
 * @returns {Promise<string | null>}
 */
async function electionSlugFor(db, value) {
  if (!value) return null;
  const row = /** @type {{ slug: string } | null} */ (await db.first(ELECTION_CARDS.slugFor, [value]));
  return row?.slug || null;
}

/**
 * One Browse election record by slug: an election's detail item, or a contest or overall entry.
 * @param {RecordStore} db
 * @param {string} slugIn
 */
async function electionRecord(db, slugIn) {
  let slug = String(slugIn || '');
  if (slug.includes('__')) slug = slug.replace(/__/g, '-');
  const card = /** @type {{ slug: string, entryKind: string | null, electionKey: string | null } | null} */ (await db.first(ELECTION_CARDS.card, [slug]));
  if (!card) return json({ error: 'not found', slug }, 404);
  if (card.entryKind === 'election') {
    const row = await db.first(ELECTION_CARDS.detail, [slug]);
    return row?.['detail'] ? json(`{"item":${row['detail']}}`) : json({ error: 'not found', slug }, 404);
  }
  const parent = await electionSlugFor(db, card.electionKey);
  const row = parent ? await db.first(ELECTION_CARDS.contests, [parent]) : null;
  const item = (/** @type {Array<{ slug?: unknown }> | null} */ (parseJson(row?.['contests'], [])) || []).find((/** @type {{ slug?: unknown }} */ entry) => entry.slug === slug);
  return item ? json({ item, parent }) : json({ error: 'not found', slug }, 404);
}

/**
 * data/browse/elections-list.json, whole (no limit) or one page of it. Filtered pages answer
 * from the columns: body (slug or name), decade ("1990s"), q (words over the search text).
 * @param {RecordStore} db
 * @param {URL} url
 * @returns {Promise<ElectionsListAnswer>}
 */
async function electionList(db, url) {
  const head = /** @type {ElectionsListAnswer} */ ((await documentBody(db, 'browse/elections-list.json')) || {});
  /** @type {string[]} */
  const where = [];
  /** @type {string[]} */
  const binds = [];
  const bind = (/** @type {string} */ v) => `?${binds.push(v)}`;
  const bodies = url.searchParams.getAll('body').map((v) => v.trim()).filter(Boolean);
  if (bodies.length) where.push(ELECTION_CARDS.bodyFilter(bodies.map(bind), bodies.map(bind)));
  const decades = url.searchParams.getAll('decade').map((v) => v.trim()).filter(Boolean);
  if (decades.length) where.push(ELECTION_CARDS.decadeFilter(decades.map(bind)));
  for (const word of listFold(url.searchParams.get('q')).split(/\s+/).filter(Boolean).slice(0, 8)) where.push(ELECTION_CARDS.wordFilter(bind(`%${word}%`)));
  where.push('list_card IS NOT NULL');
  const clause = `WHERE ${where.join(' AND ')}`;
  const limitRaw = url.searchParams.get('limit');
  const limit = limitRaw ? Math.min(Math.max(1, Number(limitRaw) || 50), 1000) : null;
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
  const page = limit ? ` LIMIT ${limit} OFFSET ${offset}` : '';
  const filtered = where.length > 1;
  const [rows, total] = /** @type {[Array<{ list_card: string }>, { n: number } | null]} */ (await Promise.all([
    db.all(ELECTION_CARDS.list(clause, page), binds),
    db.first(ELECTION_CARDS.listCount(clause), binds),
  ]));
  const items = rows.map((r) => /** @type {ElectionsListAnswer['items'][number]} */ (parseJson(r.list_card)));
  // The whole list keeps `of` (a contest's place of its election in the list) valid; a page or a
  // filtered list cannot, so its entries carry their election's fields instead.
  if (!limit && !filtered) return { ...head, items };
  return { ...head, total: total?.n ?? items.length, limit, offset, items, partial: true };
}

export { isMarker };
